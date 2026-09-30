import { useEffect, useRef, useState } from "react";
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import "./App.css";
// Registers the Chart.js building blocks the chart components need - must
// happen before any chart renders, so this import is purely for its
// side effect (it has no exports we use directly).
import "./utils/chartSetup.js";
import {
  calculateAverageEAR,
  createBlinkDetector,
  EAR_THRESHOLD,
  calculateMouthAspectRatio,
  createYawnDetector,
  MAR_THRESHOLD,
  computeHeadPose,
  createHeadNodDetector,
} from "./utils/fatigue.js";
import {
  createCalibrationSession,
  createPerclosTracker,
  createMicrosleepTracker,
  computeRawFatigueScore,
  applyEma,
  getFatigueState,
  HEAD_PITCH_PAUSE_DEG,
  FATIGUE_EVENT_WINDOW_MS,
  CALIBRATION_EAR_THRESHOLD_RATIO,
} from "./utils/fatigueScore.js";
import {
  createAlertCooldownTracker,
  createBreakSuggestionRotator,
  createMasterAudioChain,
  setMasterVolume,
  playMildAlert,
  playHighAlert,
  playMicrosleepAlert,
  playTestSound,
} from "./utils/alerts.js";
import {
  createSessionRecorder,
  isSessionWorthSaving,
  AUTOSAVE_INTERVAL_MS,
} from "./utils/session.js";
import { saveSession, generateSessionId } from "./utils/storage.js";
import {
  isSmallScreen,
  isTouchDevice,
  getCameraConstraints,
  getCameraErrorMessage,
  requestWakeLock,
} from "./utils/device.js";
import { getStoredTheme, getSystemTheme, applyTheme } from "./utils/theme.js";
import FatigueLineChart from "./components/FatigueLineChart.jsx";
import StateTimeChart from "./components/StateTimeChart.jsx";
import SummaryCards from "./components/SummaryCards.jsx";
import HistoryTab from "./components/HistoryTab.jsx";
import PerformancePanel from "./components/PerformancePanel.jsx";
import "./styles/dashboard.css";

// The session summary's shape before any samples have been recorded yet -
// used as the initial state and after starting a fresh session.
const EMPTY_SUMMARY = {
  avgScore: 0,
  peakScore: 0,
  totalBlinks: 0,
  totalYawns: 0,
  totalNods: 0,
  totalMicrosleeps: 0,
  totalAlerts: 0,
  secondsAlert: 0,
  secondsMild: 0,
  secondsHigh: 0,
};

// localStorage keys for the settings saved between visits.
const SOUND_ENABLED_STORAGE_KEY = "webvision.soundEnabled";
const NOTIFICATIONS_ENABLED_STORAGE_KEY = "webvision.notificationsEnabled";
const ALERT_VOLUME_STORAGE_KEY = "webvision.alertVolume";
// Volume slider's starting position (70%) before the user has touched it.
const DEFAULT_ALERT_VOLUME = 0.7;

// Reads a "true"/"false" string setting back out of localStorage, falling
// back to `defaultValue` the first time (before the user has touched it).
function readStoredBoolean(key, defaultValue) {
  const raw = localStorage.getItem(key);
  return raw === null ? defaultValue : raw === "true";
}

// Reads a numeric setting (the volume slider) back out of localStorage.
function readStoredNumber(key, defaultValue) {
  const raw = localStorage.getItem(key);
  const parsed = raw === null ? NaN : parseFloat(raw);
  return Number.isNaN(parsed) ? defaultValue : parsed;
}

// Where MediaPipe's face landmark model file lives.
// This is Google's own public model, so we can just point at it directly
// instead of downloading and shipping it ourselves.
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

// On phones we deliberately run detection slower than the screen's refresh
// rate (which requestAnimationFrame would otherwise match, e.g. 60fps) -
// running the face model that often drains battery and can overheat a phone
// for no real benefit, since fatigue doesn't change frame-to-frame anyway.
// ~18fps is comfortably inside the "15 to 20 fps" target.
const MOBILE_TARGET_FPS = 18;
const MOBILE_FRAME_INTERVAL_MS = 1000 / MOBILE_TARGET_FPS;

// navigator.vibrate() patterns, in milliseconds, alternating
// [vibrate, pause, vibrate, pause, ...]. Microsleep gets a busier pattern
// so it feels more urgent than plain High fatigue by touch alone (useful
// since a phone that's face-down or in a pocket can't be seen or heard as
// easily as it can be felt).
const VIBRATE_PATTERN_HIGH_FATIGUE = [300];
const VIBRATE_PATTERN_MICROSLEEP = [200, 100, 200, 100, 200];

// Opens the front camera and reports the result back through callbacks,
// instead of setting any React state itself. Kept as a plain top-level
// function (not something declared inside the component) so it's obviously
// just a DOM/browser API wrapper - the two places that need to actually
// start the camera (mounting, and coming back from the background) each
// keep their own small "what do I do with the result" callback nearby,
// which is also just easier to follow than one giant shared handler.
async function openCamera(videoElement, { onSuccess, onFailure }) {
  // getUserMedia() throws its own confusing error if the page isn't served
  // securely, so that's checked here first with a clearer message.
  // isSecureContext is true for both https:// pages and http://localhost
  // (handy for local development).
  if (!window.isSecureContext) {
    onFailure({ name: "insecure" });
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia(getCameraConstraints());
    if (videoElement) videoElement.srcObject = stream;
    onSuccess(stream);
  } catch (err) {
    onFailure(err);
  }
}

// A tiny hook for elements that need to animate OUT before disappearing
// (used below for the fatigue alert banner). A plain `{condition && <div>}`
// can only animate IN - once `condition` goes false, React removes the
// element on the very next render, before any CSS transition/animation
// gets a chance to actually play. This hook keeps the element mounted for
// `exitDurationMs` longer, giving it time to run a "leaving" CSS animation
// first, and only then reports that it's safe to stop rendering it.
function useDelayedUnmount(isOpen, exitDurationMs) {
  const [shouldRender, setShouldRender] = useState(isOpen);
  // Remembers what isOpen was on the last render, so the block below can
  // tell "isOpen just changed" apart from "isOpen is the same as always" -
  // this has to be state, not a ref, since refs can't be read during
  // render.
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

  // Opening needs no delay - "adjusting state during rendering" (a
  // pattern React's own docs describe: calling setState directly in the
  // render body, guarded so it only fires on the render where something
  // actually changed) shows it immediately, without waiting for an effect
  // to run first.
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) setShouldRender(true);
  }

  // Closing DOES need a real delay, so the CSS "leaving" animation has
  // time to play - that has to live in an effect. setShouldRender(false)
  // is called from inside the setTimeout callback (not directly in the
  // effect body), which is what keeps this from triggering React's
  // "don't call setState synchronously inside an effect" check.
  useEffect(() => {
    if (isOpen) return undefined;
    const timeoutId = setTimeout(() => setShouldRender(false), exitDurationMs);
    return () => clearTimeout(timeoutId);
  }, [isOpen, exitDurationMs]);

  return shouldRender;
}

export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  // --- Theme (light/dark) state ---
  // Starts from the user's saved choice, or the OS/browser's current
  // setting if they've never toggled it. Note this does NOT write
  // anything to the page or localStorage by itself - see
  // handleToggleTheme below, which calls applyTheme() only once the user
  // actually clicks the toggle. Until then, index.css's own
  // prefers-color-scheme media query keeps following the system setting
  // live (even if it changes while the tab is open), which we'd lose if
  // we stamped an explicit theme attribute on mount here.
  const [theme, setTheme] = useState(() => getStoredTheme() ?? getSystemTheme());

  const [status, setStatus] = useState("Starting camera...");
  const [ear, setEar] = useState(0);
  const [blinkCount, setBlinkCount] = useState(0);
  const [blinksPerMinute, setBlinksPerMinute] = useState(0);
  const [mar, setMar] = useState(0);
  const [yawnCount, setYawnCount] = useState(0);
  const [pitch, setPitch] = useState(0);
  const [nodCount, setNodCount] = useState(0);

  // --- Milestone 6 display state ---
  const [faceDetected, setFaceDetected] = useState(false);
  const [perclos, setPerclos] = useState(0);
  const [microsleepActive, setMicrosleepActive] = useState(false);
  const [fatigueScore, setFatigueScore] = useState(0);
  const [fatigueState, setFatigueState] = useState("Alert");
  // 'idle' -> 'running' -> 'done'. Kept in state purely to re-render the
  // calibration button/countdown; the detection loop reads calibrationStatusRef
  // instead (see note on that ref below).
  const [calibrationStatus, setCalibrationStatus] = useState("idle");
  const [calibrationSecondsLeft, setCalibrationSecondsLeft] = useState(0);

  // --- Milestone 7 alert state ---
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState(() =>
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );
  const [soundEnabled, setSoundEnabled] = useState(() =>
    readStoredBoolean(SOUND_ENABLED_STORAGE_KEY, true)
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState(() =>
    readStoredBoolean(NOTIFICATIONS_ENABLED_STORAGE_KEY, true)
  );
  // Alert volume slider, 0 (silent) to 1 (MASTER_VOLUME_MAX, alerts.js's ceiling).
  const [alertVolume, setAlertVolume] = useState(() =>
    readStoredNumber(ALERT_VOLUME_STORAGE_KEY, DEFAULT_ALERT_VOLUME)
  );
  const [currentBreakTip, setCurrentBreakTip] = useState("");
  const [snoozeSecondsLeft, setSnoozeSecondsLeft] = useState(0);

  // --- Mobile-friendliness state ---
  // A friendly camera error message (permission denied, no camera, etc.),
  // shown separately from `status` so the two can't get overwritten by
  // whichever effect happens to run last. Whether the page is secure
  // (HTTPS, or localhost) never changes while the page is open, so that
  // one case is checked straight away here instead of inside an effect.
  const [cameraError, setCameraError] = useState(() =>
    window.isSecureContext ? null : getCameraErrorMessage({ name: "insecure" })
  );
  // True while the tab is hidden or the phone is locked - the detection
  // loop skips all its work in that state (see detectFrame below), so this
  // just drives the "Monitoring paused" message instead of the score
  // silently freezing with no explanation.
  const [monitoringPaused, setMonitoringPaused] = useState(false);

  // --- Performance debug panel state ---
  // Hidden by default. Starts visible if the page was opened with
  // ?debug=1 in the URL (handy for testing on a phone, where there's no
  // easy way to click a tiny checkbox before the camera prompt appears) -
  // otherwise it's just the checkbox in the settings row further down.
  const [showPerformancePanel, setShowPerformancePanel] = useState(
    () => new URLSearchParams(window.location.search).get("debug") === "1"
  );
  // Whether this device has a touch screen - computed once, it never
  // changes while the page is open.
  const [isTouch] = useState(() => isTouchDevice());
  // The numbers actually shown in the panel, refreshed once a second (see
  // the reporting effect below) - NOT updated every detection frame, so
  // displaying them doesn't cost an extra re-render 15-60 times a second.
  const [perfStats, setPerfStats] = useState({
    fps: 0,
    avgLatencyMs: 0,
    minLatencyMs: 0,
    maxLatencyMs: 0,
    videoWidth: 0,
    videoHeight: 0,
  });

  // --- Milestone 8 dashboard/session state ---
  const [activeTab, setActiveTab] = useState("live"); // "live" | "history"
  // Only updated ~every SAMPLE_INTERVAL_MS (see recordFrame's return value
  // below), so the Live chart/cards re-render on that slow cadence instead
  // of on every detection frame.
  const [liveChartSamples, setLiveChartSamples] = useState([]);
  const [currentSummary, setCurrentSummary] = useState(EMPTY_SUMMARY);
  // Bumped whenever the current session is saved, so HistoryTab knows to
  // refetch from IndexedDB.
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [storageError, setStorageError] = useState(null);
  // A brief note shown near the Stop/Start session button when a save was
  // skipped because the session was too short/empty (see isSessionWorthSaving
  // in utils/session.js) - just so testing this doesn't look like silent
  // data loss. Cleared automatically after a few seconds.
  const [sessionDiscardedNotice, setSessionDiscardedNotice] = useState("");
  // The current session's start time, kept as plain state (not read from
  // sessionRecorderRef.current.getSnapshot(...), which does array work we
  // don't want running on every render - this component re-renders on
  // every detection frame via setEar/setMar/etc. above).
  // The very first session's start time is computed once, right here -
  // this is React's sanctioned spot for one-time impure initialization
  // (the same as `useState(() => Date.now())` in React's own docs), unlike
  // calling Date.now() directly in the render body or inside an effect.
  const [sessionStartTime, setSessionStartTime] = useState(() => Date.now());
  // Set only once the session is stopped, so the "Duration" card freezes
  // instead of continuing to count up after Stop session is clicked.
  const [sessionEndTime, setSessionEndTime] = useState(null);
  // A session is active from the very first render onwards.
  const [sessionActive, setSessionActive] = useState(true);
  // Ticks once a second while a session is active, purely so the "Duration"
  // card can update live without calling Date.now() directly during render
  // (which React's purity rules disallow) - this is the recommended
  // pattern instead: subscribe in an effect, call setState from the
  // subscription's callback.
  const [liveNowMs, setLiveNowMs] = useState(() => Date.now());

  // --- Detector/tracker instances, created once and mutated in place ---
  // These live in refs (not useState) because:
  //   1. detectFrame() runs inside a requestAnimationFrame loop started by an
  //      effect with an empty dependency array, so it only "sees" state values
  //      from the render it was created in - refs avoid that staleness.
  //   2. The "Start Calibration" button (a plain onClick handler) needs to be
  //      able to rebuild blinkDetector/headNodDetector with calibrated values,
  //      and refs let it do that without re-running the whole detection effect.
  const blinkDetectorRef = useRef(createBlinkDetector());
  const yawnDetectorRef = useRef(createYawnDetector());
  const headNodDetectorRef = useRef(createHeadNodDetector());
  const perclosTrackerRef = useRef(createPerclosTracker());
  const microsleepTrackerRef = useRef(createMicrosleepTracker());
  const calibrationSessionRef = useRef(null);
  const calibrationStatusRef = useRef("idle"); // source of truth read inside detectFrame
  // Current eye-closed threshold. Starts at the library default and becomes
  // 0.7 * baseline EAR once calibration finishes (CALIBRATION_EAR_THRESHOLD_RATIO).
  const earThresholdRef = useRef(EAR_THRESHOLD);
  // Manually-set pitch baseline from calibration, if any. Until calibration
  // runs, we fall back to headNodDetector's own auto-calibrated baseline.
  const manualPitchBaselineRef = useRef(null);
  // Holds the previous smoothed fatigue score between frames (EMA state).
  const fatigueScoreRef = useRef(0);
  // Current microsleep flag, read synchronously within the same frame it's
  // computed (the setMicrosleepActive state setter is async, so it can't be
  // read back later in the same detectFrame() call).
  const microsleepActiveRef = useRef(false);

  // --- Mobile-friendliness refs ---
  // The live camera MediaStream, kept in a ref (not a local effect
  // variable) so the visibility-resume handler can check whether its video
  // track has died (some phones kill the camera while backgrounded) and
  // restart it.
  const streamRef = useRef(null);
  // The Screen Wake Lock sentinel, or null if unsupported/not currently
  // held. The browser auto-releases this whenever the tab is hidden, so it
  // must be re-requested when the tab becomes visible again (see the
  // visibility effect below).
  const wakeLockRef = useRef(null);
  // Whether the viewport currently counts as "phone-sized", re-checked on
  // resize/orientation change. Read inside detectFrame (which closes over
  // the render it was created in, same reason the other detector refs
  // exist) so rotating the phone takes effect immediately.
  const isMobileRef = useRef(isSmallScreen());
  // The rAF timestamp detectFrame last actually ran the (expensive) face
  // detection at - used to throttle to MOBILE_TARGET_FPS on phones.
  const lastDetectTimeRef = useRef(0);

  // --- Performance debug panel refs ---
  // Mirrors showPerformancePanel state, read inside detectFrame (same
  // reason soundEnabledRef/notificationsEnabledRef exist below) so
  // measuring only starts/stops the instant the checkbox is toggled.
  const showPerformancePanelRef = useRef(showPerformancePanel);
  // How many detection frames were processed, and their total latency
  // (added together, in ms), since the last once-a-second report - reset
  // to 0 every second by the reporting effect below. Plain refs (not
  // state) so counting a frame is just a cheap ref write, not a re-render.
  const perfFrameCountRef = useRef(0);
  const perfLatencySumRef = useRef(0);
  // The fastest and slowest single detection call seen so far this
  // session - unlike the two refs above, these are NEVER reset back to 0
  // (that would defeat the point of tracking a session-wide min/max).
  // minLatency starts at Infinity so the very first real measurement is
  // guaranteed to be smaller and become the new minimum.
  const perfMinLatencyRef = useRef(Infinity);
  const perfMaxLatencyRef = useRef(0);

  // --- Milestone 7 alert refs ---
  // The real AudioContext, created lazily on the user's first click (browsers
  // block audio that isn't started from a user gesture). Shared by every
  // alert sound - we only ever create one.
  const audioContextRef = useRef(null);
  // The master gain node every note plays through (see createMasterAudioChain
  // in utils/alerts.js). Its level is set from the volume slider.
  const masterGainRef = useRef(null);
  // Decides whether a Mild/High fatigue alert is allowed to fire right now,
  // enforcing ALERT_COOLDOWN_SECONDS and the snooze window.
  const alertCooldownTrackerRef = useRef(createAlertCooldownTracker());
  // Hands back one break suggestion at a time, rotating every few seconds.
  const breakRotatorRef = useRef(createBreakSuggestionRotator());
  // Mirrors of the sound/notifications toggles, read inside detectFrame()
  // (which closes over the render it was created in, same reason
  // calibrationStatusRef exists above) so a toggle takes effect immediately.
  const soundEnabledRef = useRef(soundEnabled);
  const notificationsEnabledRef = useRef(notificationsEnabled);

  // --- Milestone 8 dashboard/session refs ---
  // Accumulates this session's samples/events/summary. Lives in a ref (not
  // state) for the same reason the detector refs above do: detectFrame()
  // runs inside a requestAnimationFrame loop set up once, so it needs a
  // stable object it can call methods on every frame without re-renders.
  const sessionRecorderRef = useRef(createSessionRecorder());
  const currentSessionIdRef = useRef(null);
  // Mirrors `sessionActive` so the visibility/beforeunload listeners further
  // down (set up once, on mount) always see the current value.
  const sessionActiveRef = useRef(false);

  // Saves a session snapshot to IndexedDB, but only if it's actually worth
  // keeping (see isSessionWorthSaving in utils/session.js - too short, or
  // never had a single sample, gets silently skipped instead of cluttering
  // History). Shared by the autosave timer and Stop session, so both agree
  // on what counts as "too short to bother with". Declared up here (before
  // the effects that call it) rather than down near the other handlers, so
  // there's no forward-reference to a function that closes over state.
  function persistSessionIfWorthKeeping(snapshot, nowMs) {
    if (!isSessionWorthSaving(snapshot, nowMs)) {
      setSessionDiscardedNotice("Session too short to save (less than 10s of data).");
      setTimeout(() => setSessionDiscardedNotice(""), 4_000);
      return;
    }
    saveSession(snapshot).then((result) => {
      if (result.ok) {
        setStorageError(null);
        setHistoryRefreshKey((n) => n + 1);
      } else {
        setStorageError(result.error);
      }
    });
  }

  // Makes the canvas's pixel dimensions match the video's actual captured
  // resolution (video.videoWidth/videoHeight - the real pixels coming from
  // the camera, not its on-screen CSS size). The landmark coordinates from
  // MediaPipe are 0-1 fractions of this, so the canvas must match it
  // exactly or the green dots drift away from the face. Called every
  // detection frame (in case the camera's resolution ever changes) and
  // again on resize/orientationchange, so a phone rotation is picked up
  // immediately instead of waiting for the next frame.
  function syncCanvasSize() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) return;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
  }

  // --- Effect 1: turn the webcam on ---
  useEffect(() => {
    // What to do with openCamera's result, specifically for this first
    // "turn the camera on" attempt on mount.
    function start() {
      openCamera(videoRef.current, {
        onSuccess: (stream) => {
          streamRef.current = stream;
          setCameraError(null);
          setStatus("Camera is on");
        },
        onFailure: (err) => {
          setCameraError(getCameraErrorMessage(err));
          setStatus("Camera error");
        },
      });
    }
    start();

    // cleanup: turn the camera off when the page closes
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  // Keeps the canvas aligned with the video, and the mobile-FPS-cap flag
  // up to date, whenever the window resizes or the phone is rotated.
  // (detectFrame also calls syncCanvasSize every frame as a fallback, but
  // that only happens ~18 times a second on phones - this listener makes a
  // rotation line up immediately instead of up to ~55ms late.)
  useEffect(() => {
    function handleViewportChange() {
      isMobileRef.current = isSmallScreen();
      syncCanvasSize();
    }
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("orientationchange", handleViewportChange);
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("orientationchange", handleViewportChange);
    };
  }, []);

  // Requests the Screen Wake Lock once on mount, so the phone's screen
  // doesn't turn off/lock while WebVision is watching for fatigue (a locked
  // screen would stop the camera and give false "no face" readings). Released
  // on unmount - the browser also releases it automatically whenever the tab
  // is hidden, which is why the visibility effect below re-requests it.
  useEffect(() => {
    requestWakeLock().then((lock) => {
      wakeLockRef.current = lock;
    });
    return () => {
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, []);

  // Drives the "Monitoring paused" message and handles coming back from the
  // background: re-acquires the wake lock (the browser silently drops it
  // while hidden) and restarts the camera if the phone stopped it outright.
  // Kept separate from the existing autosave visibility effect further
  // down, which only cares about saving - not about pausing/resuming.
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.hidden) {
        setMonitoringPaused(true);
        return;
      }
      setMonitoringPaused(false);

      // Some mobile browsers stop the camera track entirely while the app
      // is backgrounded (rather than just pausing it) - if that happened,
      // start a fresh stream now that we're back.
      const track = streamRef.current?.getVideoTracks?.()[0];
      if (!track || track.readyState === "ended") {
        openCamera(videoRef.current, {
          onSuccess: (stream) => {
            streamRef.current = stream;
            setCameraError(null);
            setStatus("Camera is on");
          },
          onFailure: (err) => {
            setCameraError(getCameraErrorMessage(err));
            setStatus("Camera error");
          },
        });
      }

      if (!wakeLockRef.current) {
        requestWakeLock().then((lock) => {
          wakeLockRef.current = lock;
        });
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  // Keep the alert refs in sync whenever the user flips a settings toggle.
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);
  useEffect(() => {
    notificationsEnabledRef.current = notificationsEnabled;
  }, [notificationsEnabled]);
  useEffect(() => {
    sessionActiveRef.current = sessionActive;
  }, [sessionActive]);
  useEffect(() => {
    showPerformancePanelRef.current = showPerformancePanel;
  }, [showPerformancePanel]);

  // Reports the Performance panel's numbers once a second - only while the
  // panel is actually visible, so a hidden panel costs nothing beyond the
  // one boolean check in detectFrame (see showPerformancePanelRef there).
  useEffect(() => {
    if (!showPerformancePanel) return undefined;

    // Start this second's counting fresh, so the very first report after
    // turning the panel on reflects real data from just now - not some
    // leftover count from whenever the ref was last written.
    perfFrameCountRef.current = 0;
    perfLatencySumRef.current = 0;

    const intervalId = setInterval(() => {
      const frames = perfFrameCountRef.current;
      const avgLatencyMs = frames > 0 ? perfLatencySumRef.current / frames : 0;
      setPerfStats({
        fps: frames,
        avgLatencyMs,
        // minLatency is still Infinity if no frame has been measured yet
        // (e.g. the camera hasn't started) - show 0 instead of "Infinity".
        minLatencyMs:
          perfMinLatencyRef.current === Infinity ? 0 : perfMinLatencyRef.current,
        maxLatencyMs: perfMaxLatencyRef.current,
        videoWidth: videoRef.current?.videoWidth ?? 0,
        videoHeight: videoRef.current?.videoHeight ?? 0,
      });
      // Reset only the per-second counters for the next window - min/max
      // stay as-is, since they track the whole session.
      perfFrameCountRef.current = 0;
      perfLatencySumRef.current = 0;
    }, 1_000);

    return () => clearInterval(intervalId);
  }, [showPerformancePanel]);

  // Starts the very first session, once (monitoring "starting" and a
  // session "starting" are the same moment, per Milestone 8). Refs must
  // only ever be touched in an effect/handler, never during render, so
  // this is an effect - but it makes no setState calls, since
  // sessionStartTime/sessionEndTime/sessionActive already got their
  // correct starting values from useState above. The `if` guard just
  // stops React 19 StrictMode's dev-only double-invoke from starting two
  // sessions back to back.
  useEffect(() => {
    if (currentSessionIdRef.current === null) {
      currentSessionIdRef.current = generateSessionId();
      sessionRecorderRef.current.start(sessionStartTime);
    }
  }, [sessionStartTime]);

  // Ticks liveNowMs once a second while a session is active, so the
  // "Duration" card can count up without any component ever calling
  // Date.now() directly during render.
  useEffect(() => {
    if (!sessionActive) return undefined;
    const intervalId = setInterval(() => setLiveNowMs(Date.now()), 1_000);
    return () => clearInterval(intervalId);
  }, [sessionActive]);

  // Autosaves the in-progress session every AUTOSAVE_INTERVAL_MS - page-close
  // events aren't reliable, so this periodic save is the real safety net.
  // Only runs while a session is actually active (restarts cleanly whenever
  // sessionActive flips, which is rare enough that this is simpler than
  // reading a ref inside a single always-running interval).
  useEffect(() => {
    if (!sessionActive) return undefined;

    const intervalId = setInterval(() => {
      const snapshot = sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current);
      persistSessionIfWorthKeeping(snapshot, Date.now());
    }, AUTOSAVE_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [sessionActive]);

  // Best-effort save for when the user actually leaves - not fully reliable
  // (the browser can terminate the page before an async IndexedDB write
  // finishes), which is exactly why the autosave above exists as the real
  // safety net. Costs nothing to also try here.
  useEffect(() => {
    function saveNow() {
      if (!sessionActiveRef.current) return;
      const snapshot = sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current);
      // No notice/refresh-key bump here (unlike persistSessionIfWorthKeeping)
      // - the page is hidden or closing, so there's no one around to see a
      // notice, and updating unrelated state during beforeunload is pointless.
      if (isSessionWorthSaving(snapshot, Date.now())) {
        saveSession(snapshot);
      }
    }
    function handleVisibilityChange() {
      if (document.hidden) saveNow();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("beforeunload", saveNow);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("beforeunload", saveNow);
    };
  }, []);

  // Ticks the break-suggestion rotation and the snooze countdown on their
  // own timer, independent of the face-detection loop above - otherwise
  // both would silently freeze whenever no face is being detected (e.g. the
  // user briefly looks away while snoozed), even though the snooze itself
  // is tracked by wall-clock time under the hood and keeps expiring on
  // schedule regardless.
  useEffect(() => {
    const intervalId = setInterval(() => {
      const now = performance.now();
      breakRotatorRef.current.tick(now);
      setCurrentBreakTip(breakRotatorRef.current.getCurrent());
      setSnoozeSecondsLeft(
        Math.ceil(alertCooldownTrackerRef.current.getSnoozeRemainingMs(now) / 1000)
      );
    }, 500);
    return () => clearInterval(intervalId);
  }, []);

  // --- Effect 2: load the face landmark model and start detecting ---
  useEffect(() => {
    let faceLandmarker = null;
    let animationFrameId = null;
    let cancelled = false;
    // Throttles the temporary pitch console.log to once per second (see below).
    let lastPitchLogTime = 0;

    async function setupFaceLandmarker() {
      // FilesetResolver downloads the WASM files that MediaPipe needs
      // to actually run the AI model inside the browser.
      const filesetResolver = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
      );

      // Create the face landmark detector itself. "VIDEO" mode tells it
      // to expect a continuous stream of frames (as opposed to single images).
      faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
        baseOptions: {
          modelAssetPath: MODEL_URL,
        },
        runningMode: "VIDEO",
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
      });

      if (cancelled) {
        faceLandmarker.close();
        return;
      }

      // Once the model is ready, start the detect-and-draw loop. Scheduled
      // via requestAnimationFrame (rather than calling detectFrame()
      // directly) so it receives a real rAF timestamp on its very first
      // call too - detectFrame's mobile FPS throttle compares against that.
      animationFrameId = requestAnimationFrame(detectFrame);
    }

    function detectFrame(rafTimestamp) {
      // Always reschedule first, so a `return` further down (hidden tab,
      // FPS throttle, video not ready) never accidentally stops the loop
      // for good.
      animationFrameId = requestAnimationFrame(detectFrame);

      // Skip all detection work while the tab is hidden or the phone is
      // locked - there's no point running an AI model against a video
      // element nobody can see, and it would otherwise drain battery in
      // the background. Nothing gets recorded this frame, so no "zero"
      // scores sneak into the session (see recordFrame's faceDetected
      // guard in session.js, which this relies on by simply never calling it).
      if (document.hidden) return;

      // On phones, deliberately run the (expensive) face model slower than
      // the screen's refresh rate - see MOBILE_TARGET_FPS above.
      if (isMobileRef.current) {
        const elapsed = rafTimestamp - lastDetectTimeRef.current;
        if (elapsed < MOBILE_FRAME_INTERVAL_MS) return;
      }
      lastDetectTimeRef.current = rafTimestamp;

      const video = videoRef.current;
      const canvas = canvasRef.current;

      // If the video isn't actually playing yet, just try again next frame.
      if (!video || video.readyState < 2) {
        return;
      }

      syncCanvasSize();

      // Run the model on the current video frame. `performance.now()` gives
      // it a timestamp so it knows this frame comes after the last one.
      // The timestamp is captured in a variable first (instead of calling
      // performance.now() directly inside detectForVideo like before) so
      // it can also be reused just below to time how long detection took -
      // same value, no behavior change for the model itself.
      const detectStartMs = performance.now();
      const result = faceLandmarker.detectForVideo(video, detectStartMs);

      // --- Performance measurement (Performance debug panel) ---
      // Only does any work when the panel is actually turned on, so the
      // detection loop pays nothing extra (beyond this one boolean check)
      // in the default, hidden case.
      if (showPerformancePanelRef.current) {
        const latencyMs = performance.now() - detectStartMs;
        perfFrameCountRef.current += 1;
        perfLatencySumRef.current += latencyMs;
        if (latencyMs < perfMinLatencyRef.current) perfMinLatencyRef.current = latencyMs;
        if (latencyMs > perfMaxLatencyRef.current) perfMaxLatencyRef.current = latencyMs;
      }

      // Draw the landmarks on top of the video.
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (result.faceLandmarks.length > 0) {
        const landmarks = result.faceLandmarks[0]; // landmarks of the first (only) face
        ctx.fillStyle = "#00ff00";
        for (const point of landmarks) {
          // point.x and point.y are fractions (0 to 1) of the video size,
          // so multiply by canvas size to get actual pixel positions.
          const x = point.x * canvas.width;
          const y = point.y * canvas.height;
          ctx.beginPath();
          ctx.arc(x, y, 1.5, 0, 2 * Math.PI);
          ctx.fill();
        }

        const now = performance.now();

        // Raw EAR/MAR for this frame (always computed/displayed, regardless
        // of calibration or pause state below).
        const avgEAR = calculateAverageEAR(landmarks, canvas.width, canvas.height);
        const avgMAR = calculateMouthAspectRatio(landmarks, canvas.width, canvas.height);
        setEar(avgEAR);
        setMar(avgMAR);

        // Head pose / pitch (needed below for both nod detection and the
        // "looking down" pause check, so compute it before anything else).
        let currentPitch = null;
        if (result.facialTransformationMatrixes.length > 0) {
          const headPose = computeHeadPose(result.facialTransformationMatrixes[0]);
          currentPitch = headPose.pitch;
          // TEMPORARY: verify which direction pitch moves when tilting the head down.
          // See the sign-direction comment on computeHeadPose in fatigue.js for how to
          // flip it if "down" turns out to increase pitch instead of decreasing it.
          if (now - lastPitchLogTime >= 1000) {
            lastPitchLogTime = now;
            console.log(`[pitch check] pitch=${currentPitch.toFixed(1)}deg`);
          }
          const didNod = headNodDetectorRef.current.update(currentPitch, now);
          setPitch(currentPitch);
          setNodCount(headNodDetectorRef.current.getNodCount());
          if (didNod) sessionRecorderRef.current.recordEvent("nod", Date.now());
        }

        // --- Calibration: feed samples while running, apply results once done ---
        if (calibrationStatusRef.current === "running" && currentPitch !== null) {
          const { remainingMs, isDone } = calibrationSessionRef.current.update(
            avgEAR,
            avgMAR,
            currentPitch,
            now
          );
          setCalibrationSecondsLeft(Math.ceil(remainingMs / 1000));

          if (isDone) {
            const { baselineEAR, baselinePitch } = calibrationSessionRef.current.getResults();
            const newThreshold = baselineEAR * CALIBRATION_EAR_THRESHOLD_RATIO;

            earThresholdRef.current = newThreshold;
            manualPitchBaselineRef.current = baselinePitch;

            // Rebuild the detectors that depend on the calibrated values.
            blinkDetectorRef.current = createBlinkDetector({ threshold: newThreshold });
            headNodDetectorRef.current = createHeadNodDetector({ initialBaseline: baselinePitch });
            perclosTrackerRef.current = createPerclosTracker();
            microsleepTrackerRef.current = createMicrosleepTracker();
            fatigueScoreRef.current = 0;

            setBlinkCount(0);
            setNodCount(0);

            calibrationStatusRef.current = "done";
            setCalibrationStatus("done");
          }
        }

        // --- Pause condition: don't trust EAR while looking away or yawning ---
        const pitchBaseline =
          manualPitchBaselineRef.current !== null
            ? manualPitchBaselineRef.current
            : headNodDetectorRef.current.getBaseline();
        const isPitchOff =
          currentPitch !== null &&
          pitchBaseline !== null &&
          Math.abs(currentPitch - pitchBaseline) > HEAD_PITCH_PAUSE_DEG;
        const isYawning = avgMAR > MAR_THRESHOLD;
        const isPaused = isPitchOff || isYawning;

        // Yawn detection always runs (it's what defines isYawning above, and
        // yawns should still be counted/feed the fatigue score either way).
        const didYawn = yawnDetectorRef.current.update(avgMAR, now);
        setYawnCount(yawnDetectorRef.current.getYawnCount());
        if (didYawn) sessionRecorderRef.current.recordEvent("yawn", Date.now());

        // True only on the exact frame a microsleep begins (set inside the
        // block below) - this is what's allowed to bypass the alert
        // cooldown, never "a microsleep happens to still be going on".
        let microsleepJustStarted = false;

        if (!isPaused) {
          const didBlink = blinkDetectorRef.current.update(avgEAR, now);
          if (didBlink) sessionRecorderRef.current.recordEvent("blink", Date.now());

          const isClosed = avgEAR < earThresholdRef.current;
          perclosTrackerRef.current.update(isClosed, now);
          // Read the previous frame's flag before overwriting it, so a
          // microsleep event is logged once per episode (the moment it
          // starts), not on every frame it continues. microsleepJustStarted
          // is also used below to let the very first alert of a microsleep
          // skip the cooldown - see the comment there for why that used to
          // be wrong.
          const wasMicrosleepActive = microsleepActiveRef.current;
          microsleepActiveRef.current = microsleepTrackerRef.current.update(isClosed, now);
          setMicrosleepActive(microsleepActiveRef.current);
          if (!wasMicrosleepActive && microsleepActiveRef.current) {
            microsleepJustStarted = true;
            sessionRecorderRef.current.recordEvent("microsleep", Date.now());
          }
        }
        setBlinkCount(blinkDetectorRef.current.getBlinkCount());
        setBlinksPerMinute(blinkDetectorRef.current.getBlinksPerMinute(now));

        // --- Fatigue score: PERCLOS + recent yawns + recent nods, smoothed ---
        const currentPerclos = perclosTrackerRef.current.getPerclos();
        const yawnsInWindow = yawnDetectorRef.current.getYawnsInWindow(now, FATIGUE_EVENT_WINDOW_MS);
        const nodsInWindow = headNodDetectorRef.current.getNodsInWindow(now, FATIGUE_EVENT_WINDOW_MS);
        const rawScore = computeRawFatigueScore({
          perclos: currentPerclos,
          yawnsInWindow,
          nodsInWindow,
        });
        const smoothedScore = applyEma(fatigueScoreRef.current, rawScore);
        fatigueScoreRef.current = smoothedScore;

        setPerclos(currentPerclos);
        setFatigueScore(smoothedScore);
        // Kept as a local variable (not just React state) so the alert
        // check right below always sees this frame's value immediately -
        // setFatigueState() is async and wouldn't be readable yet.
        const currentFatigueState = getFatigueState(smoothedScore, microsleepActiveRef.current);
        setFatigueState(currentFatigueState);
        setFaceDetected(true);

        // --- Alerts: beep/notify if allowed (only while a face is actually
        // being read, so a frozen/stale fatigue state can't trigger one) ---
        if (currentFatigueState === "Mild fatigue" || currentFatigueState === "High fatigue") {
          // A microsleep STARTING is urgent enough to skip the cooldown
          // (but not the snooze - see createAlertCooldownTracker's comment
          // on why). This used to read microsleepActiveRef.current instead
          // of microsleepJustStarted, which stays true for every frame of
          // an entire microsleep (2-4+ seconds at ~30fps) - that made the
          // cooldown check get skipped on every one of those frames, so a
          // single microsleep logged/played dozens of "alerts" instead of
          // one. microsleepJustStarted is only true on the one frame the
          // microsleep begins, so the bypass now only ever applies once.
          const bypassCooldown = microsleepJustStarted;
          const alertAllowed = alertCooldownTrackerRef.current.shouldFire(currentFatigueState, now, {
            bypassCooldown,
          });

          if (alertAllowed) {
            sessionRecorderRef.current.recordEvent("alert", Date.now());

            if (soundEnabledRef.current && audioContextRef.current && masterGainRef.current) {
              if (currentFatigueState === "High fatigue" && microsleepActiveRef.current) {
                playMicrosleepAlert(audioContextRef.current, masterGainRef.current);
              } else if (currentFatigueState === "High fatigue") {
                playHighAlert(audioContextRef.current, masterGainRef.current);
              } else {
                playMildAlert(audioContextRef.current, masterGainRef.current);
              }
            }

            // Vibration is its own alert channel, separate from sound/
            // notifications - it works even when sound is muted or
            // notifications are unsupported/blocked, which matters most on
            // a phone that might be face-down or in a pocket. Not every
            // browser/device supports navigator.vibrate, so this is
            // checked before calling it (it's simply undefined where
            // unsupported, e.g. desktop Safari).
            if (currentFatigueState === "High fatigue" && navigator.vibrate) {
              navigator.vibrate(
                microsleepActiveRef.current
                  ? VIBRATE_PATTERN_MICROSLEEP
                  : VIBRATE_PATTERN_HIGH_FATIGUE
              );
            }

            const canNotify =
              typeof Notification !== "undefined" && Notification.permission === "granted";
            if (
              currentFatigueState === "High fatigue" &&
              notificationsEnabledRef.current &&
              document.hidden &&
              canNotify
            ) {
              new Notification("WebVision", {
                body: microsleepActiveRef.current
                  ? "Microsleep detected"
                  : "High fatigue detected",
              });
            }
          }
        }

        // --- Session recording: cheap every frame; only touches chart
        // state roughly every SAMPLE_INTERVAL_MS (see recordFrame's comment
        // in session.js) so the 30fps loop above is never slowed down by a
        // chart re-render. Date.now() is used here (not `now`/performance.now())
        // because sessions need real calendar timestamps for display.
        const newSample = sessionRecorderRef.current.recordFrame({
          nowMs: Date.now(),
          score: smoothedScore,
          perclos: currentPerclos,
          ear: avgEAR,
          bpm: blinkDetectorRef.current.getBlinksPerMinute(now),
          fatigueState: currentFatigueState,
          // Always true here - this whole branch only runs when a face was
          // found this frame (see the `else` below). Passed explicitly so
          // recordFrame can never silently treat a future "no face" call
          // path as a real 0 score (see its comment in session.js).
          faceDetected: true,
        });
        if (newSample) {
          setLiveChartSamples(sessionRecorderRef.current.getLiveWindow(Date.now()));
          setCurrentSummary(
            sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current).summary
          );
        }
      } else {
        // No face this frame: don't update the fatigue score, just flag it.
        setFaceDetected(false);
      }
    }

    setupFaceLandmarker();

    // cleanup: stop the loop and free the model when the page closes
    return () => {
      cancelled = true;
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      if (faceLandmarker) faceLandmarker.close();
    };
  }, []);

  // Creates the shared AudioContext (+ its master gain/filter chain) on
  // first use, and resumes it if the browser suspended it. Must be called
  // directly from a click handler - browsers refuse to start audio that
  // wasn't triggered by a user gesture.
  function unlockAudio() {
    if (!audioContextRef.current) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      audioContextRef.current = new AudioContextClass();
      const { masterGain } = createMasterAudioChain(audioContextRef.current);
      masterGainRef.current = masterGain;
      setMasterVolume(masterGainRef.current, alertVolume);
    }
    if (audioContextRef.current.state === "suspended") {
      audioContextRef.current.resume();
    }
    setAudioUnlocked(true);
  }

  function handleStartCalibration() {
    unlockAudio();
    calibrationSessionRef.current = createCalibrationSession();
    calibrationStatusRef.current = "running";
    setCalibrationStatus("running");
  }

  function handleEnableNotifications() {
    if (typeof Notification === "undefined") return;
    Notification.requestPermission().then(setNotificationPermission);
  }

  function handleSnooze() {
    alertCooldownTrackerRef.current.snooze(performance.now());
  }

  // Plays a short preview so the user can judge the volume slider. Also
  // unlocks audio, so this button works even before "Enable alerts" is
  // clicked - a button click is a user gesture too.
  function handleTestSound() {
    unlockAudio();
    playTestSound(audioContextRef.current, masterGainRef.current);
  }

  function handleVolumeChange(event) {
    const next = Number(event.target.value);
    setAlertVolume(next);
    localStorage.setItem(ALERT_VOLUME_STORAGE_KEY, String(next));
    // Update the live master gain immediately, if audio has been unlocked,
    // so dragging the slider is heard in real time.
    if (masterGainRef.current) {
      setMasterVolume(masterGainRef.current, next);
    }
  }

  function handleToggleSound() {
    setSoundEnabled((prev) => {
      const next = !prev;
      localStorage.setItem(SOUND_ENABLED_STORAGE_KEY, String(next));
      return next;
    });
  }

  function handleToggleNotifications() {
    setNotificationsEnabled((prev) => {
      const next = !prev;
      localStorage.setItem(NOTIFICATIONS_ENABLED_STORAGE_KEY, String(next));
      return next;
    });
  }

  // Flips between light and dark. Unlike the other toggles above, this one
  // both updates React state (so the toggle button's icon/label changes)
  // AND calls applyTheme() (so the page's colors actually change, and the
  // choice is remembered for next time - see theme.js).
  function handleToggleTheme() {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      applyTheme(next);
      return next;
    });
  }

  // Shows/hides the Performance debug panel. Not saved to localStorage
  // (unlike the toggles above) - it's a one-off debug view, so it's fine
  // for it to reset back to hidden on the next page load.
  function handleToggleShowPerformancePanel() {
    setShowPerformancePanel((prev) => !prev);
  }

  // Ends the current session and saves its final record. Camera/detection
  // keep running unchanged - this only closes out the saved history entry.
  function handleStopSession() {
    const nowMs = Date.now();
    sessionRecorderRef.current.stop(nowMs);
    const finalSnapshot = sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current);
    persistSessionIfWorthKeeping(finalSnapshot, nowMs);
    setSessionActive(false);
    setSessionEndTime(nowMs);
  }

  // Begins a brand new session recording (fresh samples/events/summary).
  function handleStartNewSession() {
    const nowMs = Date.now();
    currentSessionIdRef.current = generateSessionId();
    sessionRecorderRef.current.start(nowMs);
    setSessionStartTime(nowMs);
    setSessionEndTime(null);
    setLiveNowMs(nowMs);
    setLiveChartSamples([]);
    setCurrentSummary(EMPTY_SUMMARY);
    setSessionActive(true);
  }

  const scorePercent = Math.round(fatigueScore);
  // Which color the fatigue text/bar should be, expressed as a CSS class
  // (see .fatigue-state-* in App.css) instead of an inline style - the
  // colors themselves live in App.css and must be kept in sync with
  // STATE_COLORS (used by the charts), noted there.
  const fatigueStateClass =
    fatigueState === "High fatigue"
      ? "fatigue-state-high"
      : fatigueState === "Mild fatigue"
      ? "fatigue-state-mild"
      : "fatigue-state-alert";
  const sessionElapsedSeconds = ((sessionEndTime ?? liveNowMs) - sessionStartTime) / 1000;

  // --- Alert banner enter/leave animation bookkeeping ---
  // Whether the banner SHOULD be showing right now, purely based on the
  // current fatigue state.
  const alertBannerOpen = fatigueState !== "Alert";
  // Whether it should still be RENDERED right now - stays true a little
  // longer than alertBannerOpen so the CSS "leaving" animation has time to
  // play (see useDelayedUnmount above).
  const shouldRenderAlertBanner = useDelayedUnmount(alertBannerOpen, 350);
  // Remembers which state (and whether it was a microsleep) the banner was
  // last actually showing. Needed because by the time the banner is
  // animating OUT, fatigueState has usually already flipped back to
  // "Alert" - without this, the text/color would jump to the wrong thing
  // for the last 350ms of the animation instead of finishing what it was
  // already showing. This uses state (not a ref) because refs can't be
  // read during render - it's the same "adjusting state during rendering"
  // pattern as useDelayedUnmount above: only calls setState when the
  // banner is open AND the content actually changed, so it doesn't loop.
  const [lastAlertContent, setLastAlertContent] = useState(() => ({
    state: fatigueState,
    microsleep: microsleepActive,
  }));
  if (
    alertBannerOpen &&
    (fatigueState !== lastAlertContent.state || microsleepActive !== lastAlertContent.microsleep)
  ) {
    setLastAlertContent({ state: fatigueState, microsleep: microsleepActive });
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>WebVision</h1>
        {/* Shows the CURRENT theme (sun = light, moon = dark) - clicking it
            switches to the other one. aria-label/title spell out the
            action for screen readers and mouse hover tooltips, since an
            emoji alone isn't reliably announced. */}
        <button
          type="button"
          className="theme-toggle"
          onClick={handleToggleTheme}
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
        >
          {theme === "dark" ? "🌙" : "☀️"}
        </button>
      </header>

      <div className="tabs">
        <button
          type="button"
          className={activeTab === "live" ? "tab-button tab-button-active" : "tab-button"}
          onClick={() => setActiveTab("live")}
        >
          Live
        </button>
        <button
          type="button"
          className={activeTab === "history" ? "tab-button tab-button-active" : "tab-button"}
          onClick={() => setActiveTab("history")}
        >
          History
        </button>
        {/* The sliding underline - see .tabs-underline in dashboard.css.
            It's a separate element (not a border on each button) so it can
            visibly slide between them instead of just popping over. */}
        <span
          className={activeTab === "history" ? "tabs-underline tabs-underline-history" : "tabs-underline"}
          aria-hidden="true"
        />
      </div>

      {storageError && <p className="storage-error">{storageError}</p>}

      {/* The Live panel holds the <video>/<canvas> and every Milestone 1-7
          control - it stays mounted even while History is showing, so the
          camera and detection loop are never interrupted by switching tabs. */}
      <div className={activeTab === "live" ? "tab-panel" : "tab-panel tab-panel-hidden"}>
        {/* This wrapper lets us stack the canvas exactly on top of the video.
            Its border acts as a "status ring" that changes color with the
            fatigue state (see .video-wrapper.fatigue-state-* in App.css) -
            but only once a face is actually being read; a green "you're
            fine" ring before that would be misleading, so it stays a
            neutral gray (.video-ring-neutral) until faceDetected is true. */}
        <div className={`video-wrapper ${!faceDetected ? "video-ring-neutral" : fatigueStateClass}`}>
          <video ref={videoRef} autoPlay playsInline muted className="video-el" />
          {/* The canvas is drawn on top of the video, mirrored the same way,
              so the green dots line up with the face in the video. */}
          <canvas ref={canvasRef} className="canvas-overlay" />
          {/* A friendly animated placeholder while the camera is still
              starting up, instead of a blank box. `status` already exists
              for other purposes (see Effect 1) - no new state needed. */}
          {status === "Starting camera..." && !cameraError && (
            <div className="video-skeleton" aria-hidden="true" />
          )}
        </div>

        <p className="status-text">{status}</p>
        {/* A friendly, specific message for camera problems (permission
            denied, no camera, camera already in use, insecure page) -
            shown instead of a raw browser error string. */}
        {cameraError && <p className="camera-error">{cameraError}</p>}
        {/* Shown whenever the tab is hidden or the phone screen locks -
            detection is fully paused then (see detectFrame's document.hidden
            check), so this explains why the numbers below have stopped
            moving instead of looking like the app has frozen. */}
        {monitoringPaused && (
          <p className="paused-banner">Monitoring paused - it will resume automatically once this tab is visible again.</p>
        )}

        <div className="calibration-row">
          <button
            type="button"
            className={calibrationStatus === "running" ? "btn btn-primary btn-loading" : "btn btn-primary"}
            onClick={handleStartCalibration}
            disabled={calibrationStatus === "running"}
          >
            {/* The spinning ring only shows while calibration is actually
                running - see .btn-spinner in App.css. */}
            {calibrationStatus === "running" && <span className="btn-spinner" aria-hidden="true" />}
            {calibrationStatus === "running"
              ? `Calibrating... ${calibrationSecondsLeft}s`
              : calibrationStatus === "done"
              ? "Recalibrate"
              : "Start Calibration"}
          </button>
          <button type="button" className="btn btn-primary" onClick={sessionActive ? handleStopSession : handleStartNewSession}>
            {sessionActive ? "Stop session" : "Start new session"}
          </button>
        </div>

        {sessionDiscardedNotice && <p className="session-discarded-notice">{sessionDiscardedNotice}</p>}

        {/* Alert controls: unlock sound, ask for notification permission, snooze. */}
        <div className="controls-row">
          <button type="button" className="btn btn-secondary" onClick={unlockAudio} disabled={audioUnlocked}>
            {audioUnlocked ? "Alerts enabled" : "Enable alerts"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleEnableNotifications}
            disabled={notificationPermission !== "default"}
          >
            {notificationPermission === "granted"
              ? "Notifications on"
              : notificationPermission === "denied"
              ? "Notifications blocked"
              : notificationPermission === "unsupported"
              ? "Notifications unsupported"
              : "Enable notifications"}
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleSnooze} disabled={snoozeSecondsLeft > 0}>
            {snoozeSecondsLeft > 0 ? `Snoozed (${snoozeSecondsLeft}s)` : "Snooze 5 minutes"}
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleTestSound}>
            Test sound
          </button>
        </div>

        {/* Some browsers (notably iOS Safari) don't support the
            Notification API at all - the "Notifications unsupported"
            button above already says so, but this spells it out so it's
            clear sound/vibration still work fine without it. */}
        {notificationPermission === "unsupported" && (
          <p className="notice-text">
            Notifications aren't supported in this browser - sound and vibration alerts will still work.
          </p>
        )}

        {/* Settings: sound / notification toggles + volume, saved to localStorage. */}
        <div className="settings-row">
          <label className="settings-item">
            <input type="checkbox" checked={soundEnabled} onChange={handleToggleSound} /> Sound alerts
          </label>
          <label className="settings-item">
            <input type="checkbox" checked={notificationsEnabled} onChange={handleToggleNotifications} /> Browser
            notifications
          </label>
          <label className="settings-item">
            <input
              type="checkbox"
              checked={showPerformancePanel}
              onChange={handleToggleShowPerformancePanel}
            />{" "}
            Show performance
          </label>
          <label className="settings-item">
            Alert volume
            <input
              type="range"
              className="volume-slider"
              min={0}
              max={1}
              step={0.01}
              value={alertVolume}
              onChange={handleVolumeChange}
            />
            {Math.round(alertVolume * 100)}%
          </label>
        </div>

        {/* Alert banner: hidden on Alert, amber on Mild fatigue, red on High
            fatigue/microsleep. Shows a rotating break suggestion. Slides/
            fades in and out (see useDelayedUnmount + lastAlertRef above,
            and .alert-banner-enter/.alert-banner-leaving in App.css). */}
        {shouldRenderAlertBanner && (
          <div
            className={
              "alert-banner " +
              (lastAlertContent.state === "High fatigue" ? "alert-banner-high" : "alert-banner-mild") +
              " " +
              (alertBannerOpen ? "alert-banner-enter" : "alert-banner-leaving")
            }
          >
            <p className="alert-banner-title">
              {lastAlertContent.state === "High fatigue"
                ? lastAlertContent.microsleep
                  ? "Microsleep detected"
                  : "High fatigue detected"
                : "Mild fatigue detected"}
            </p>
            <p className="alert-banner-tip">Take a break: {currentBreakTip}</p>
          </div>
        )}

        {/* Fatigue score + PERCLOS. Frozen (not updating) whenever no face is
            detected, per the "pause the score" requirement. */}
        <div className="fatigue-panel">
          {!faceDetected ? (
            <p className="no-face-message">No face detected</p>
          ) : (
            <>
              <div className="fatigue-row">
                <span>
                  Fatigue: <strong className={fatigueStateClass}>{fatigueState}</strong>
                </span>
                <span>{scorePercent} / 100</span>
              </div>
              <div className="fatigue-bar-track">
                {/* --fill-percent is a CSS custom property, not a literal
                    style property - the actual width/color rules live in
                    App.css (.fatigue-bar-fill, .fatigue-state-*), this just
                    hands over the one per-frame number CSS can't know on
                    its own. */}
                <div
                  className={`fatigue-bar-fill ${fatigueStateClass}`}
                  style={{ "--fill-percent": `${scorePercent}%` }}
                />
              </div>
              <p className="perclos-text">
                PERCLOS: {perclos.toFixed(1)}%
                {microsleepActive && <span className="microsleep-tag">Microsleep detected</span>}
              </p>
            </>
          )}
        </div>

        <div className="stats-row">
          <p>EAR: {ear.toFixed(3)}</p>
          <p>Blinks: {blinkCount}</p>
          <p>Blinks/min: {blinksPerMinute}</p>
          <p>MAR: {mar.toFixed(3)}</p>
          <p>Yawns: {yawnCount}</p>
          <p>Pitch: {pitch.toFixed(1)}&deg;</p>
          <p>Nods: {nodCount}</p>
        </div>

        {/* Performance debug panel - hidden unless the checkbox above (or
            ?debug=1 in the URL) turns it on. */}
        {showPerformancePanel && (
          <PerformancePanel
            fps={perfStats.fps}
            avgLatencyMs={perfStats.avgLatencyMs}
            minLatencyMs={perfStats.minLatencyMs}
            maxLatencyMs={perfStats.maxLatencyMs}
            videoWidth={perfStats.videoWidth}
            videoHeight={perfStats.videoHeight}
            isTouch={isTouch}
          />
        )}

        {/* Dashboard: rolling 5-minute chart + this session's summary so far. */}
        <h2>Current session</h2>
        <SummaryCards
          durationSeconds={sessionElapsedSeconds}
          avgScore={currentSummary.avgScore}
          peakScore={currentSummary.peakScore}
          totalBlinks={currentSummary.totalBlinks}
          totalYawns={currentSummary.totalYawns}
          totalNods={currentSummary.totalNods}
          totalMicrosleeps={currentSummary.totalMicrosleeps}
          totalAlerts={currentSummary.totalAlerts}
        />
        <div className="charts-row">
          <FatigueLineChart samples={liveChartSamples} startTime={sessionStartTime} />
          <StateTimeChart
            secondsAlert={currentSummary.secondsAlert}
            secondsMild={currentSummary.secondsMild}
            secondsHigh={currentSummary.secondsHigh}
          />
        </div>
      </div>

      <div className={activeTab === "history" ? "tab-panel" : "tab-panel tab-panel-hidden"}>
        <HistoryTab refreshKey={historyRefreshKey} />
      </div>
    </div>
  );
}
