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
import { STATE_COLORS } from "./utils/theme.js";
import FatigueLineChart from "./components/FatigueLineChart.jsx";
import StateTimeChart from "./components/StateTimeChart.jsx";
import SummaryCards from "./components/SummaryCards.jsx";
import HistoryTab from "./components/HistoryTab.jsx";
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

export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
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

  // --- Effect 1: turn the webcam on (unchanged from before) ---
  useEffect(() => {
    let stream = null;
    let cancelled = false;

    async function startCamera() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: "user" },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        videoRef.current.srcObject = stream;
        setStatus("Camera is on");
      } catch (err) {
        setStatus("Could not access camera: " + err.message);
      }
    }

    startCamera();

    // cleanup: turn the camera off when the page closes
    return () => {
      cancelled = true;
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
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

      // Once the model is ready, start the detect-and-draw loop.
      detectFrame();
    }

    function detectFrame() {
      const video = videoRef.current;
      const canvas = canvasRef.current;

      // If the video isn't actually playing yet, just try again next frame.
      if (!video || video.readyState < 2) {
        animationFrameId = requestAnimationFrame(detectFrame);
        return;
      }

      // Make the canvas the same pixel size as the video, so the landmark
      // coordinates (which are 0-1 fractions of the video size) line up.
      if (canvas.width !== video.videoWidth) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }

      // Run the model on the current video frame. `performance.now()` gives
      // it a timestamp so it knows this frame comes after the last one.
      const result = faceLandmarker.detectForVideo(video, performance.now());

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

      // Schedule the next frame, keeping the loop going.
      animationFrameId = requestAnimationFrame(detectFrame);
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
  const barColor = STATE_COLORS[fatigueState] ?? STATE_COLORS.Alert;
  const sessionElapsedSeconds = ((sessionEndTime ?? liveNowMs) - sessionStartTime) / 1000;

  return (
    <div className="app">
      <h1>WebVision</h1>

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
      </div>

      {storageError && <p className="storage-error">{storageError}</p>}

      {/* The Live panel holds the <video>/<canvas> and every Milestone 1-7
          control - it stays mounted even while History is showing, so the
          camera and detection loop are never interrupted by switching tabs. */}
      <div className={activeTab === "live" ? "tab-panel" : "tab-panel tab-panel-hidden"}>
        {/* This wrapper lets us stack the canvas exactly on top of the video */}
        <div className="video-wrapper">
          <video ref={videoRef} autoPlay playsInline muted className="video-el" />
          {/* The canvas is drawn on top of the video, mirrored the same way,
              so the green dots line up with the face in the video. */}
          <canvas ref={canvasRef} className="canvas-overlay" />
        </div>

        <p className="status-text">{status}</p>

        <div className="calibration-row">
          <button type="button" className="btn" onClick={handleStartCalibration} disabled={calibrationStatus === "running"}>
            {calibrationStatus === "running"
              ? `Calibrating... ${calibrationSecondsLeft}s`
              : calibrationStatus === "done"
              ? "Recalibrate"
              : "Start Calibration"}
          </button>
          <button type="button" className="btn" onClick={sessionActive ? handleStopSession : handleStartNewSession}>
            {sessionActive ? "Stop session" : "Start new session"}
          </button>
        </div>

        {sessionDiscardedNotice && <p className="session-discarded-notice">{sessionDiscardedNotice}</p>}

        {/* Alert controls: unlock sound, ask for notification permission, snooze. */}
        <div className="controls-row">
          <button type="button" className="btn" onClick={unlockAudio} disabled={audioUnlocked}>
            {audioUnlocked ? "Alerts enabled" : "Enable alerts"}
          </button>
          <button
            type="button"
            className="btn"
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
          <button type="button" className="btn" onClick={handleSnooze} disabled={snoozeSecondsLeft > 0}>
            {snoozeSecondsLeft > 0 ? `Snoozed (${snoozeSecondsLeft}s)` : "Snooze 5 minutes"}
          </button>
          <button type="button" className="btn" onClick={handleTestSound}>
            Test sound
          </button>
        </div>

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

        {/* Alert banner: hidden on Alert, yellow on Mild fatigue, red on High
            fatigue/microsleep. Shows a rotating break suggestion. */}
        {fatigueState !== "Alert" && (
          <div className={fatigueState === "High fatigue" ? "alert-banner alert-banner-high" : "alert-banner alert-banner-mild"}>
            <p className="alert-banner-title">
              {fatigueState === "High fatigue"
                ? microsleepActive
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
                  Fatigue: <strong style={{ color: barColor }}>{fatigueState}</strong>
                </span>
                <span>{scorePercent} / 100</span>
              </div>
              <div className="fatigue-bar-track">
                <div className="fatigue-bar-fill" style={{ width: `${scorePercent}%`, background: barColor }} />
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
