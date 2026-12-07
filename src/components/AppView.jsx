import { useEffect, useRef, useState } from "react";
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import "../App.css";
// Registers the Chart.js building blocks the chart components need - must
// happen before any chart renders, so this import is purely for its
// side effect (it has no exports we use directly).
import "../utils/chartSetup.js";
import {
  calculateAverageEAR,
  createBlinkDetector,
  EAR_THRESHOLD,
  calculateMouthAspectRatio,
  createYawnDetector,
  MAR_THRESHOLD,
  computeHeadPose,
  createHeadNodDetector,
} from "../utils/fatigue.js";
import { createBlinkQualityTracker } from "../utils/blinkQuality.js";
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
} from "../utils/fatigueScore.js";
import {
  MICROSLEEP_ACTIVE_HOLD_MS,
  ALERT_RECOVERY_HOLD_MS,
  createAlertCooldownTracker,
  createBreakSuggestionRotator,
  DRIVER_MILD_SUGGESTIONS,
  DRIVER_HIGH_SUGGESTIONS,
  createMasterAudioChain,
  setMasterVolume,
  playMildAlert,
  playDistractionChime,
  playEyeBreakChime,
  playWakeUpBeeps,
  playTestSound,
} from "../utils/alerts.js";
import { resolveAttentionTransition, resolveFatigueBannerPresentation } from "../utils/alertRecovery.js";
import { createAlarmController, decideAlarmAction } from "../utils/alarmController.js";
import { createVoiceAnnouncer } from "../utils/voice.js";
import { createWakeUpLoop } from "../utils/wakeUpLoop.js";
import { createDistractionDetector } from "../utils/attention.js";
import { createFatigueForecaster } from "../utils/forecast.js";
import { createEyeBreakScheduler, computeNextEyeBreakText } from "../utils/eyeBreak.js";
import { isMonitoringActive } from "../utils/monitoring.js";
import {
  createSessionRecorder,
  isSessionWorthSaving,
  buildSessionCsv,
  AUTOSAVE_INTERVAL_MS,
} from "../utils/session.js";
import { downloadTextFile } from "../utils/downloadFile.js";
import { saveSession, generateSessionId, deleteSessionsByOwner } from "../utils/storage.js";
import { useAuth } from "../hooks/useAuth.js";
import ProfilePage from "./auth/ProfilePage.jsx";
import {
  isSmallScreen,
  isTouchDevice,
  getCameraConstraints,
  getFallbackCameraConstraints,
  getCameraErrorMessage,
  isPermissionDeniedError,
  requestWakeLock,
  exitFullscreen,
  lockLandscapeOrientation,
  unlockOrientation,
} from "../utils/device.js";
import { ChartIcon, DownloadIcon } from "./icons/Icons.jsx";
import { useReportDownload } from "../utils/report/useReportDownload.js";
import AppShell from "./shell/AppShell.jsx";
import CameraStage from "./CameraStage.jsx";
import LiveLeftColumn from "./live/LiveLeftColumn.jsx";
import LiveScoreColumn from "./live/LiveScoreColumn.jsx";
import AnalyticsPanel from "./AnalyticsPanel.jsx";
import HistoryTab from "./HistoryTab.jsx";
import PerformancePanel from "./PerformancePanel.jsx";
import SettingsDrawer from "./SettingsDrawer.jsx";
import DriverModeAck from "./live/DriverModeAck.jsx";
import DriverSetupModal, { DRIVER_NAME_STORAGE_KEY, TRIP_TYPE_STORAGE_KEY } from "./live/driver/DriverSetupModal.jsx";
import "../styles/dashboard.css";
import "../styles/live-page.css";
import "../styles/driver-mode.css";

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
  totalDistractions: 0,
  secondsDistracted: 0,
  avgBlinkDurationMs: 0,
  slowBlinks: 0,
  avgBlinkRate: 0,
  earlyWarnings: 0,
  forecastHits: 0,
  forecastMisses: 0,
  eyeBreaksPrompted: 0,
  eyeBreaksTaken: 0,
  eyeBreaksSkipped: 0,
  secondsFocused: 0,
};

// Early-warning toast fires at most once per this many ms - same "don't
// spam" idea as alerts.js's ALERT_COOLDOWN_SECONDS, just a much longer
// window since this is a trend prediction, not a moment-to-moment alert.
const FORECAST_WARNING_COOLDOWN_MS = 5 * 60 * 1000;

// How many recent events to keep in `liveEvents` state - plenty for the
// Live page's short "recent events" feed, capped so a long session's full
// event history (which the session recorder itself keeps unbounded)
// doesn't re-render against an ever-growing array.
const LIVE_EVENTS_LIMIT = 30;

// Once minutesToHigh drops to this or below, the early-warning toast fires
// (if it hasn't already, and cooldown/priority allow it).
const FORECAST_WARNING_THRESHOLD_MIN = 5;

// A resolved early warning counts as a "hit" if High fatigue is actually
// reached within this many times the originally predicted minutes - a
// generous window (predictions this far out are inherently fuzzy), floored
// at a minimum so a last-second (e.g. 1-minute) prediction still gets a
// fair window rather than an unreasonably tight one.
const FORECAST_HIT_WINDOW_MULTIPLIER = 2;
const FORECAST_HIT_WINDOW_MIN_MINUTES = 3;

// Distraction/away alerts use their OWN cooldown tracker (see
// distractionCooldownTrackerRef below), independent of the fatigue alert
// cooldown - at least this long between distraction/away toasts+chimes.
const DISTRACTION_ALERT_COOLDOWN_SECONDS = 20;

// localStorage keys for the settings saved between visits.
const SOUND_ENABLED_STORAGE_KEY = "webvision.soundEnabled";
const NOTIFICATIONS_ENABLED_STORAGE_KEY = "webvision.notificationsEnabled";
const ALERT_VOLUME_STORAGE_KEY = "webvision.alertVolume";
// Volume slider's starting position (70%) before the user has touched it.
const DEFAULT_ALERT_VOLUME = 0.7;
// Voice alerts (see src/utils/voice.js) and Driver mode's one-time safety
// notice - both new, so (per their own spec) they wrap every localStorage
// call in try/catch, unlike the older keys above.
const VOICE_ALERTS_ENABLED_STORAGE_KEY = "webvision.voiceAlertsEnabled";
const DRIVER_MODE_ACKNOWLEDGED_STORAGE_KEY = "webvision.driverModeAcknowledged";
// Eye-break reminders - same safe (try/catch) localStorage convention as
// the two keys above.
const EYE_BREAK_ENABLED_STORAGE_KEY = "webvision.eyeBreakRemindersEnabled";
const EYE_BREAK_INTERVAL_MINUTES_STORAGE_KEY = "webvision.eyeBreakIntervalMinutes";
const DEFAULT_EYE_BREAK_INTERVAL_MINUTES = 20;
// Auto-ends (and saves) a running session after this many minutes with no
// face detected / camera off - 0 means "Off". See the no-face branch in
// detectFrame below for where this is actually enforced.
const AUTO_END_MINUTES_STORAGE_KEY = "webvision.autoEndSessionMinutes";
const DEFAULT_AUTO_END_MINUTES = 10;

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

// Same idea as readStoredBoolean, but tolerates localStorage throwing
// (private browsing, storage disabled) by just falling back to
// `defaultValue` instead - used for the two new Driver-mode-related keys.
function readStoredBooleanSafe(key, defaultValue) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? defaultValue : raw === "true";
  } catch {
    return defaultValue;
  }
}
function writeStoredBooleanSafe(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Ignore - this setting just won't persist across reloads this time.
  }
}

// Numeric analogue of readStoredBooleanSafe/writeStoredBooleanSafe above,
// for the eye-break interval setting.
function readStoredNumberSafe(key, defaultValue) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw === null ? NaN : parseFloat(raw);
    return Number.isNaN(parsed) ? defaultValue : parsed;
  } catch {
    return defaultValue;
  }
}
function writeStoredNumberSafe(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Ignore - this setting just won't persist across reloads this time.
  }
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

// How long detection can go without finding a face before the live view
// swaps to the "Can't see your face" overlay (see noFaceSinceRef below).
// Long enough that a brief glance away or a blink-heavy frame doesn't
// trigger it, short enough that it's clearly tied to what just happened.
const NO_FACE_TIMEOUT_MS = 6_000;

// Opens the front camera and reports the result back through callbacks,
// instead of setting any React state itself. Kept as a plain top-level
// function (not something declared inside the component) so it's obviously
// just a DOM/browser API wrapper.
async function openCamera(videoElement, { onSuccess, onFailure }) {
  console.log("[Camera] Verifying security context and getUserMedia API availability...");
  if (typeof window !== "undefined" && !window.isSecureContext) {
    console.error("[Camera] Insecure context: page is not served over HTTPS or localhost.");
    onFailure({ name: "insecure", message: "Insecure context" });
    return;
  }
  if (!navigator?.mediaDevices?.getUserMedia) {
    console.error("[Camera] navigator.mediaDevices.getUserMedia is not available.");
    onFailure({ name: "insecure", message: "getUserMedia is not supported or permitted in this context" });
    return;
  }

  let stream;
  const primaryConstraints = getCameraConstraints();
  const fallbackConstraints = getFallbackCameraConstraints();

  try {
    console.log("[Camera] Requesting getUserMedia with primary constraints:", primaryConstraints);
    stream = await navigator.mediaDevices.getUserMedia(primaryConstraints);
    console.log("[Camera] Primary getUserMedia succeeded:", stream.id);
  } catch (primaryErr) {
    console.warn(
      `[Camera] Primary constraints failed (${primaryErr.name}: ${primaryErr.message}). Retrying with fallback constraints:`,
      fallbackConstraints
    );
    try {
      stream = await navigator.mediaDevices.getUserMedia(fallbackConstraints);
      console.log("[Camera] Fallback getUserMedia succeeded with { video: true }:", stream.id);
    } catch (fallbackErr) {
      console.error("[Camera] Fallback getUserMedia also failed:", fallbackErr);
      onFailure(fallbackErr);
      return;
    }
  }

  if (videoElement && stream) {
    try {
      videoElement.srcObject = stream;
      videoElement.setAttribute("autoplay", "");
      videoElement.setAttribute("muted", "");
      videoElement.setAttribute("playsinline", "");
      videoElement.autoplay = true;
      videoElement.muted = true;
      videoElement.playsInline = true;
      console.log("[Camera] Awaiting videoElement.play()...");
      await videoElement.play();
      console.log("[Camera] videoElement.play() resolved successfully.");
    } catch (playErr) {
      console.warn("[Camera] videoElement.play() warning:", playErr);
    }
  }

  onSuccess(stream);
}

// The actual monitoring screen - camera consent, live detection, the
// dashboard. Everything the detection/scoring/alert/session engine does
// (see the detectFrame function inside the camera effect below) is
// unchanged from before this restructuring; what changed is WHEN it's
// allowed to start (only after the user clicks "Turn on camera", not on
// mount) and how the page around it is laid out.
export default function AppView({ onExit, driverEntry = false, driverDetails = null, onDriverModeHashSync, onOpenAuth }) {
  const { currentUser, currentUserId, isGuest, signOut, legacyImportCandidate } = useAuth();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const videoWrapperRef = useRef(null);
  // The .video-frame div - see syncVideoAspect below for why this needs its
  // own ref (CSS custom properties set here are inherited by .video-wrapper/
  // .video-el inside it, AND read by .video-frame's own aspect-ratio rule).
  const videoFrameRef = useRef(null);

  // --- Camera consent / lifecycle state ---
  // 0 = camera off/idle. Incrementing this (see handleTurnOnCamera and
  // handleRetryCamera) is what starts the whole open-camera -> load-model
  // -> detect sequence in the effect further down - React re-runs that
  // effect on every increment, running its own cleanup first each time,
  // which is exactly what makes Retry able to cleanly redo everything.
  const [cameraAttempt, setCameraAttempt] = useState(0);
  // The detailed status shown in CameraStage.
  const [cameraState, setCameraState] = useState("idle");
  const [cameraErrorMessage, setCameraErrorMessage] = useState(null);
  const [isPermissionDenied, setIsPermissionDenied] = useState(false);

  const [ear, setEar] = useState(0);
  const [blinksPerMinute, setBlinksPerMinute] = useState(0);
  // Rolling blink-quality stats (see blinkQuality.js) - avgBlinkDurationMs
  // stays null (render "-") until hasEnoughBlinkData flips true.
  const [avgBlinkDurationMs, setAvgBlinkDurationMs] = useState(null);
  const [hasEnoughBlinkData, setHasEnoughBlinkData] = useState(false);
  const [mar, setMar] = useState(0);
  const [pitch, setPitch] = useState(0);
  // Display-only mirror of the per-frame `currentYaw` local (computed every
  // frame already, for distraction detection) - added purely so the Live
  // page's Head card can show it per the redesign's "Head (pitch/yaw)"
  // spec; computeHeadPose itself and every detection/distraction decision
  // that already reads currentYaw are completely unchanged.
  const [yaw, setYaw] = useState(0);

  // --- Distraction / attention state ---
  const [attentionStatus, setAttentionStatus] = useState("focused"); // "focused" | "distracted" | "away"
  // Drives DistractionToast / DriverAlertBanner - null means nothing to show.
  // Transitions to `{ attentionRecovered: true }` for ALERT_RECOVERY_HOLD_MS on
  // justExited before clearing to null.
  const [attentionAlertType, setAttentionAlertType] = useState(null);
  const [attentionRecovered, setAttentionRecovered] = useState(false);
  // Completed distraction/away episodes for the LIVE chart's shaded bands -
  // mirrors how liveChartSamples is maintained (updated whenever an episode
  // closes), separate from currentSummary.totalDistractions/secondsDistracted.
  const [liveDistractionEpisodes, setLiveDistractionEpisodes] = useState([]);

  // --- Fatigue forecast state ---
  // The MetricGroup's "Trend" row text - only ever set when the rounded
  // text actually changes (see the forecast block in detectFrame) so this
  // doesn't re-render on every frame.
  const [forecastText, setForecastText] = useState("Gathering data…");
  // Mirrors forecasterRef's latest result for display (the Forecast card's
  // detail rows) and for the live chart's dashed projection - `{ trend,
  // slopePerMin, r2, minutesToHigh } | null`. Unlike forecastText, this
  // isn't diffed before setting (it's a handful of cheap numbers, not
  // something whose re-render cost matters).
  const [liveForecast, setLiveForecast] = useState(null);
  // Drives ForecastToast - `{ minutes } | null`. Always a FRESH object on
  // each firing (not reused) so DistractionToast's own "same value twice
  // doesn't restart the effect" pitfall never applies here.
  const [forecastWarning, setForecastWarning] = useState(null);

  // --- Milestone 6 display state ---
  const [faceDetected, setFaceDetected] = useState(false);
  const [perclos, setPerclos] = useState(0);
  // Already computed every frame for the fatigue score (see detectFrame's
  // own yawnsInWindow local below) - this just surfaces that same value
  // for the Live page's "Yawns" metric tile, same "already-computed,
  // just not yet in state" pattern perclos itself follows. Named
  // differently from detectFrame's own local `yawnsInWindow` purely to
  // avoid shadowing it.
  const [yawnsInWindowCount, setYawnsInWindowCount] = useState(0);
  const [microsleepActive, setMicrosleepActive] = useState(false);
  // Holds the microsleep alert visually active for MICROSLEEP_ACTIVE_HOLD_MS
  // ("active") right after eyes reopen, then switches to calm recovered UI
  // ("recovered") for ALERT_RECOVERY_HOLD_MS before clearing to null.
  const [microsleepHoldPhase, setMicrosleepHoldPhase] = useState(null); // null | "active" | "recovered"
  // Mirrors alarmControllerRef.current.isRinging() for render - a ref alone
  // wouldn't re-render the toast's Silence button when the alarm starts/
  // stops. Only ever set via the startAlarm()/stopAlarm() helpers below, so
  // it can't drift from the controller's real state.
  const [alarmRinging, setAlarmRinging] = useState(false);
  const [fatigueScore, setFatigueScore] = useState(0);
  const [fatigueState, setFatigueState] = useState("Alert");
  // 'idle' -> 'running' -> 'done'. Kept in state purely to re-render the
  // calibration button/countdown; the detection loop reads calibrationStatusRef
  // instead (see note on that ref below).
  const [calibrationStatus, setCalibrationStatus] = useState("idle");
  const [calibrationSecondsLeft, setCalibrationSecondsLeft] = useState(0);

  // --- Milestone 7 alert state ---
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
  const [currentBreakTip, setCurrentBreakTip] = useState(DRIVER_MILD_SUGGESTIONS[0]);
  const [driverHighTip, setDriverHighTip] = useState(DRIVER_HIGH_SUGGESTIONS[0]);
  const [snoozeSecondsLeft, setSnoozeSecondsLeft] = useState(0);

  // --- Voice alerts state ---
  // null = the user has never explicitly touched this toggle - the
  // EFFECTIVE value (computed below, near fatigueStateClass) then follows
  // isDriverMode: off in the normal view, on in Driver mode. The moment
  // the user flips it (in either view), it becomes a sticky true/false
  // choice that no longer follows isDriverMode at all.
  const [voiceAlertsUserChoice, setVoiceAlertsUserChoice] = useState(() => {
    try {
      const raw = localStorage.getItem(VOICE_ALERTS_ENABLED_STORAGE_KEY);
      return raw === null ? null : raw === "true";
    } catch {
      return null;
    }
  });

  // --- Eye-break reminder state ---
  // Whether the "Eye-break reminders" toggle is on - default true, unlike
  // voiceAlertsUserChoice above this never depends on Driver mode (Driver
  // mode disables the feature outright regardless of this setting - see
  // isDriverModeRef's use in detectFrame).
  const [eyeBreakRemindersEnabled, setEyeBreakRemindersEnabled] = useState(() =>
    readStoredBooleanSafe(EYE_BREAK_ENABLED_STORAGE_KEY, true)
  );
  const [eyeBreakIntervalMinutes, setEyeBreakIntervalMinutes] = useState(() =>
    readStoredNumberSafe(EYE_BREAK_INTERVAL_MINUTES_STORAGE_KEY, DEFAULT_EYE_BREAK_INTERVAL_MINUTES)
  );
  const [autoEndSessionMinutes, setAutoEndSessionMinutes] = useState(() =>
    readStoredNumberSafe(AUTO_END_MINUTES_STORAGE_KEY, DEFAULT_AUTO_END_MINUTES)
  );
  // Mirrors eyeBreakSchedulerRef's current state for render - one of the
  // scheduler's own state strings, or null before calibration/while
  // disabled. Only ever set via the guarded "prev === next ? prev : next"
  // idiom in handleEyeBreakTransitions below, same as forecastText.
  const [eyeBreakPromptState, setEyeBreakPromptState] = useState(null);
  const [eyeBreakVerifiedSeconds, setEyeBreakVerifiedSeconds] = useState(0);
  // The Attention card's "Next eye break" row text - same "only update on
  // an actual change" idiom as forecastText.
  const [nextEyeBreakText, setNextEyeBreakText] = useState("—");
  // Pure display math over the scheduler's own getFocusedMs()/
  // getMsUntilDue() getters (eyeBreak.js) - drives the Eye break card's
  // thin progress bar. Not the scheduler's real state in any way; see
  // refreshNextEyeBreakText below for how it's computed.
  const [eyeBreakProgressPercent, setEyeBreakProgressPercent] = useState(0);

  // --- Driver mode state ---
  const [isDriverMode, setIsDriverMode] = useState(false);
  const [driverModeAckOpen, setDriverModeAckOpen] = useState(false);
  const [driverSetupModalOpen, setDriverSetupModalOpen] = useState(false);
  const [driverName, setDriverName] = useState(() => {
    if (driverDetails?.driverName) return driverDetails.driverName;
    try {
      return localStorage.getItem(DRIVER_NAME_STORAGE_KEY) || currentUser?.fullName || "";
    } catch {
      return currentUser?.fullName || "";
    }
  });
  const [tripType, setTripType] = useState(() => {
    if (driverDetails?.tripType) return driverDetails.tripType;
    try {
      return localStorage.getItem(TRIP_TYPE_STORAGE_KEY) || "Commute";
    } catch {
      return "Commute";
    }
  });
  const driverNameRef = useRef(driverName);
  useEffect(() => {
    driverNameRef.current = driverName;
  }, [driverName]);
  const tripTypeRef = useRef(tripType);
  useEffect(() => {
    tripTypeRef.current = tripType;
  }, [tripType]);

  const [prevDriverDetails, setPrevDriverDetails] = useState(driverDetails);
  if (driverDetails !== prevDriverDetails) {
    setPrevDriverDetails(driverDetails);
    if (driverDetails?.driverName) setDriverName(driverDetails.driverName);
    if (driverDetails?.tripType) setTripType(driverDetails.tripType);
  }

  // Captured ONLY at mount, never re-read after - whether this particular
  // AppView instance was just born straight into Driver mode via the
  // home page's dedicated #drive route (a fresh session, camera-
  // permission-first flow), as opposed to Driver mode being entered later
  // from the sidebar/control-bar on an already-running dashboard session.
  // A later change to the `driverEntry` prop (e.g. App.jsx's hash-sync
  // effect flipping #app<->#drive while this is already mounted) must
  // NOT retrigger the fresh-entry sequence below - that may only ever
  // happen once, right when this component is born from the landing page.
  const [isDriveRouteEntry] = useState(() => driverEntry);
  // Set only by the fresh-entry mount effect below, right before opening
  // the one-time ack - tells handleAcknowledgeDriverMode to also start the
  // camera the instant it's acknowledged, instead of leaving the user on
  // an idle "Turn on camera" screen. Never set on the sidebar/control-bar
  // entry path, so that path's ack flow stays byte-identical to before.
  const pendingDriverAutoStartRef = useRef(false);
  // Screenshot/test-only override of what's DISPLAYED (see the
  // window.__driverModeDebug effect below) - never touches detection, the
  // fatigue score, or any alert/session logic. Stays null (byte-identical
  // to every value it could override) unless a ?debug=1 page explicitly
  // calls into the debug hook, so production behavior can't be affected.
  const [debugOverride, setDebugOverride] = useState(null);

  // --- Mobile-friendliness state ---
  // True while the tab is hidden or the phone is locked - the detection
  // loop skips all its work in that state (see detectFrame below), so this
  // just drives the "Monitoring paused" message instead of the score
  // silently freezing with no explanation.
  const [monitoringPaused, setMonitoringPaused] = useState(false);

  // --- Performance debug panel state ---
  // Hidden by default. Starts visible if the page was opened with
  // ?debug=1 in the URL (handy for testing on a phone, where there's no
  // easy way to find the settings drawer before the camera prompt
  // appears) - otherwise it's just the checkbox inside SettingsDrawer.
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
  // Which sidebar/bottom-tab-bar page is showing - replaces the old
  // activeTab ("live"|"history") + isAnalyticsOpen (a separate dock
  // toggle) with one model now that Analytics/History/Settings are all
  // real pages/drawer reached the same way (AppShell.jsx). All three page
  // panels stay mounted at all times (see the tab-panel/tab-panel-hidden
  // CSS toggle below) - the camera/video element and detection loop never
  // remount when this changes.
  const [activePage, setActivePage] = useState("live"); // "live" | "analytics" | "history" | "profile"
  // Whether the Settings drawer is open - fully independent of
  // activePage (it's a drawer over whichever page is showing, not a page
  // itself).
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Only updated ~every SAMPLE_INTERVAL_MS (see recordFrame's return value
  // below), so the Analytics panel's chart/cards re-render on that slow
  // cadence instead of on every detection frame. Kept updating regardless
  // of whether the Analytics panel is actually visible (see
  // AnalyticsPanel.jsx) - that's what lets it show full history the
  // moment it's switched on.
  const [liveChartSamples, setLiveChartSamples] = useState([]);
  const [currentSummary, setCurrentSummary] = useState(EMPTY_SUMMARY);
  // Display-only mirror of sessionRecorderRef's own `events` array, capped
  // to the most recent entries - feeds the Live page's "recent events"
  // feed (RecentEventsFeed.jsx). Refreshed at the exact same two points
  // that already recompute currentSummary from a fresh getSnapshot() call
  // (recordSessionEvent below, and the distraction-episode-ended branch in
  // handleAttentionTransitions), so this never needs its own recording
  // logic - it just also reads `.events` off a snapshot already being
  // built for another reason.
  const [liveEvents, setLiveEvents] = useState([]);
  // Bumped whenever the current session is saved, so HistoryTab knows to
  // refetch from IndexedDB.
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  // HistoryTab stays mounted (just hidden) the whole time, so it never
  // naturally refetches after the one-time legacy-session import
  // reassigns ownership behind its back (LegacyImportPrompt lives in
  // App.jsx, outside this component, resolved via AuthContext) - bump the
  // same refresh key used for session saves the instant the prompt
  // resolves (candidate goes from set to null), so the newly-owned
  // sessions actually show up without needing a reload.
  const prevLegacyImportCandidateRef = useRef(legacyImportCandidate);
  useEffect(() => {
    if (prevLegacyImportCandidateRef.current && !legacyImportCandidate) {
      setHistoryRefreshKey((n) => n + 1);
    }
    prevLegacyImportCandidateRef.current = legacyImportCandidate;
  }, [legacyImportCandidate]);
  const [storageError, setStorageError] = useState(null);
  // A brief note shown near the session controls when a save was skipped
  // because the session was too short/empty (see isSessionWorthSaving in
  // utils/session.js) - just so testing this doesn't look like silent
  // data loss. Cleared automatically after a few seconds.
  const [sessionDiscardedNotice, setSessionDiscardedNotice] = useState("");
  // The current session's start time. Unlike before this restructuring,
  // there's no session (and so no start time) until calibration actually
  // finishes - see beginSessionRecording below - so this starts at null,
  // not Date.now().
  const [sessionStartTime, setSessionStartTime] = useState(null);
  // No session is active until calibration finishes (see
  // beginSessionRecording) - unlike before this restructuring, this no
  // longer starts true.
  const [sessionActive, setSessionActive] = useState(false);

  // --- Detector/tracker instances, created once and mutated in place ---
  // These live in refs (not useState) because:
  //   1. detectFrame() runs inside a requestAnimationFrame loop started by an
  //      effect, so it only "sees" state values from the render it was
  //      created in - refs avoid that staleness.
  //   2. The "Start Calibration" button (a plain onClick handler) needs to be
  //      able to rebuild blinkDetector/headNodDetector with calibrated values,
  //      and refs let it do that without re-running the whole detection effect.
  const blinkDetectorRef = useRef(createBlinkDetector());
  const blinkQualityRef = useRef(createBlinkQualityTracker());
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
  // Manually-set yaw baseline from calibration, if any. Unlike pitch above,
  // there's no auto-calibrating detector fallback for yaw - distraction
  // detection is gated on calibration being done anyway (see detectFrame),
  // so this is only ever read once it's a real number.
  const manualYawBaselineRef = useRef(null);
  // Holds the previous smoothed fatigue score between frames (EMA state).
  const fatigueScoreRef = useRef(0);
  // Current microsleep flag, read synchronously within the same frame it's
  // computed (the setMicrosleepActive state setter is async, so it can't be
  // read back later in the same detectFrame() call).
  const microsleepActiveRef = useRef(false);
  // Mirrors fatigueState, same reason as microsleepActiveRef above - needed
  // by the no-face branch's distraction/away handling (see detectFrame's
  // `else` block) to know whether a fatigue toast is still showing from
  // before the face was lost, without reading stale closure state.
  const fatigueStateRef = useRef("Alert");
  const microsleepHoldPhaseRef = useRef(null);
  const fatigueRecoveryTimerRef = useRef(null);

  // --- Distraction / attention refs ---
  const distractionDetectorRef = useRef(createDistractionDetector());
  // The detector's last result object, read synchronously within the same
  // frame it's computed - same reason microsleepActiveRef exists above.
  const distractionResultRef = useRef({
    status: "focused",
    justEnteredDistracted: false,
    justEnteredAway: false,
    justExited: false,
  });
  // Mirrors attentionStatus so setAttentionStatus is only called on an
  // actual change, not every frame (see detectFrame's distraction block).
  const attentionStatusRef = useRef("focused");
  // Mirrors attentionAlertType synchronously so rAF handlers and
  // handleForecastWarning see the latest transition within the same frame.
  const attentionAlertTypeRef = useRef(null);
  const attentionRecoveryTimerRef = useRef(null);
  // Own cooldown tracker for distraction/away toasts+chimes, independent of
  // alertCooldownTrackerRef (fatigue alerts) below.
  const distractionCooldownTrackerRef = useRef(
    createAlertCooldownTracker({ cooldownSeconds: DISTRACTION_ALERT_COOLDOWN_SECONDS })
  );

  // --- Fatigue forecast refs ---
  // Tracks the same physiological score history fatigueScoreRef's EMA does,
  // so it's reset wherever fatigueScoreRef is reset (calibration finishing,
  // full camera-off) and NOT on a plain "Restart session" - see the reset
  // sites themselves for why.
  const forecasterRef = useRef(createFatigueForecaster());
  // Early warnings that have fired but whose hit/miss outcome isn't known
  // yet: { event, firedAtPerfMs, predictedMinutes, windowMs }[]. Resolved
  // (and removed) a few lines into detectFrame's face-found branch, once
  // either High fatigue is reached in time (hit) or the window elapses
  // (miss) - anything still here when a session ends/restarts just stays
  // "pending" (no outcome field), per forecastWarning's own spec.
  const pendingForecastWarningsRef = useRef([]);
  // performance.now()-style timestamp of the last early-warning toast, so
  // the 5-minute cooldown below can be checked without a state read.
  const lastEarlyWarningAtMsRef = useRef(-Infinity);
  // The previous frame's minutesToHigh, purely so the warning can be
  // edge-detected (fires once on the frame it first drops to <= 5, not
  // every frame it stays there).
  const prevMinutesToHighRef = useRef(null);

  // --- Eye-break reminder refs ---
  const eyeBreakSchedulerRef = useRef(
    createEyeBreakScheduler({ intervalMs: eyeBreakIntervalMinutes * 60_000 })
  );
  // Mirrors eyeBreakRemindersEnabled, read inside detectFrame's rAF closure
  // (same reason voiceAlertsEnabledRef/soundEnabledRef exist).
  const eyeBreakRemindersEnabledRef = useRef(eyeBreakRemindersEnabled);
  // Mirrors eyeBreakIntervalMinutes, read when detectFrame's calibration-
  // done branch first constructs the scheduler for a session - same
  // staleness reasoning as every other detector-affecting setting ref.
  const eyeBreakIntervalMinutesRef = useRef(eyeBreakIntervalMinutes);
  // Mirrors autoEndSessionMinutes, read inside detectFrame's rAF closure -
  // same staleness reasoning as every other detector-affecting setting ref.
  const autoEndSessionMinutesRef = useRef(autoEndSessionMinutes);
  // True exactly while a break is due/being verified/just completed -
  // read synchronously, same frame it's set, by handleAttentionTransitions
  // to suppress distraction/away toasts+chimes+voice+episode recording for
  // the duration of a break (see handleEyeBreakTransitions below).
  const eyeBreakPromptVisibleRef = useRef(false);

  // --- Mobile-friendliness refs ---
  // The live camera MediaStream, kept in a ref (not a local effect
  // variable) so the visibility-resume handler can check whether its video
  // track has died (some phones kill the camera while backgrounded) and
  // restart it.
  const streamRef = useRef(null);
  // Timestamp (performance.now()) of the moment a face was last NOT found,
  // or null while a face is currently being found (or detection hasn't
  // started yet). Read/written only inside detectFrame - see
  // NO_FACE_TIMEOUT_MS above for what it drives.
  const noFaceSinceRef = useRef(null);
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
  // Mirrors "is the camera supposed to be on right now" (cameraAttempt > 0),
  // read by the visibility-resume effect (which has empty deps, so it
  // needs a ref to see the current value) - without this, that effect
  // would try to reopen the camera after coming back from the background
  // even if the user had explicitly turned it off before backgrounding.
  const cameraOnRef = useRef(false);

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
  // The looping High-fatigue/microsleep alarm (see utils/alarmController.js)
  // - created once, alongside masterGain, inside unlockAudio(). Exactly one
  // instance ever exists, which is part of what makes "only one alarm can
  // ring at a time" hold.
  const alarmControllerRef = useRef(null);
  // Sticky, per-episode bookkeeping for the alarm's own start/stop decision
  // (see decideAlarmAction) - whether a microsleep was ever part of the
  // CURRENT ring, and whether the user/app explicitly silenced it. Both
  // reset automatically once the episode ends (fatigueState drops below
  // High).
  const ringingForMicrosleepRef = useRef(false);
  const alarmSilencedRef = useRef(false);
  // Timestamp the eyes most recently became continuously open, or null
  // while closed - feeds decideAlarmAction's microsleep-recovery condition
  // (a 1-continuous-second confirmation, separate from the microsleep
  // tracker's own instant isClosed flip - see its update site below).
  const eyesOpenSinceRef = useRef(null);
  // Decides whether a Mild/High fatigue alert is allowed to fire right now,
  // enforcing ALERT_COOLDOWN_SECONDS and the snooze window.
  const alertCooldownTrackerRef = useRef(createAlertCooldownTracker());
  // Hands back one driving suggestion at a time, rotating every few seconds.
  const breakRotatorRef = useRef(
    createBreakSuggestionRotator({ suggestions: DRIVER_MILD_SUGGESTIONS })
  );
  const driverHighRotatorRef = useRef(
    createBreakSuggestionRotator({ suggestions: DRIVER_HIGH_SUGGESTIONS })
  );
  // Mirrors of the sound/notifications toggles, read inside detectFrame()
  // (which closes over the render it was created in, same reason
  // calibrationStatusRef exists above) so a toggle takes effect immediately.
  const soundEnabledRef = useRef(soundEnabled);
  const notificationsEnabledRef = useRef(notificationsEnabled);
  // The alarm's own looping siren (see utils/alarmController.js) - created
  // lazily inside unlockAudio(), alongside audioContextRef/masterGainRef.
  const voiceAnnouncerRef = useRef(null);
  // The microsleep "Wake up! -> beep beep -> ..." cadence (see
  // utils/wakeUpLoop.js) - also created lazily inside unlockAudio(), since
  // it wraps voiceAnnouncerRef/alarmControllerRef/masterGainRef.
  const wakeUpLoopRef = useRef(null);
  // Mirrors the EFFECTIVE voiceAlertsEnabled value (computed below from
  // voiceAlertsUserChoice + isDriverMode), same reason soundEnabledRef
  // exists - detectFrame's rAF loop closes over the render it was created
  // in, so a toggle (or entering/exiting Driver mode) needs a ref to take
  // effect immediately.
  const voiceAlertsEnabledRef = useRef(false);
  // Same staleness reason as the ref above - startAlarm()/stopAlarm() are
  // called from inside detectFrame's closure too, so they read these
  // instead of the alertVolume/isDriverMode state variables directly.
  const alertVolumeRef = useRef(alertVolume);
  const isDriverModeRef = useRef(false);
  // Recovery-voice edge-detect: true once fatigueState has been "High
  // fatigue" at any point during the current episode, reset the moment the
  // "Welcome back" message actually fires (fatigueState back to "Alert").
  const wasHighFatigueRef = useRef(false);

  // --- Milestone 8 dashboard/session refs ---
  // Accumulates this session's samples/events/summary. Lives in a ref (not
  // state) for the same reason the detector refs above do: detectFrame()
  // runs inside a requestAnimationFrame loop, so it needs a stable object
  // it can call methods on every frame without re-renders.
  const sessionRecorderRef = useRef(createSessionRecorder());
  const currentSessionIdRef = useRef(null);
  // Who the CURRENT session belongs to - a user id, or "guest". Set once
  // in beginSessionRecording from whoever is signed in at that moment, so
  // signing out mid-session still attributes the whole session to the
  // person who started it (signing out stops the session first anyway -
  // see handleSignOut below).
  const currentSessionOwnerRef = useRef("guest");
  // Mirrors `sessionActive` so the visibility/beforeunload listeners further
  // down (set up once, on mount) always see the current value.
  const sessionActiveRef = useRef(false);

  // Saves a session snapshot to IndexedDB, but only if it's actually worth
  // keeping (see isSessionWorthSaving in utils/session.js - too short, or
  // never had a single sample, gets silently skipped instead of cluttering
  // History). Shared by the autosave timer and "Turn off camera", so both
  // agree on what counts as "too short to bother with". Declared up here
  // (before the effects that call it) rather than down near the other
  // handlers, so there's no forward-reference to a function that closes
  // over state.
  function persistSessionIfWorthKeeping(snapshot, nowMs) {
    if (!isSessionWorthSaving(snapshot, nowMs)) {
      setSessionDiscardedNotice("Session too short to save (less than 10s of data).");
      setTimeout(() => setSessionDiscardedNotice(""), 4_000);
      return;
    }
    saveSession({
      ...snapshot,
      ownerId: currentSessionOwnerRef.current,
      driverName: driverNameRef.current || undefined,
      tripType: tripTypeRef.current || undefined,
    }).then((result) => {
      if (result.ok) {
        setStorageError(null);
        setHistoryRefreshKey((n) => n + 1);
      } else {
        setStorageError(result.error);
      }
    });
  }

  // Settings' "Clear history" button (Data section) - scoped to whoever
  // is CURRENTLY signed in (or guest), not a global wipe - once sessions
  // are owner-tagged, a global deleteAllSessions() here would silently
  // delete other local accounts' history too. Bumping historyRefreshKey is
  // what tells HistoryTab to refetch, so its list stays in sync regardless
  // of which button triggered the deletion (HistoryTab's own "Delete all
  // data" button uses the same deleteSessionsByOwner call).
  async function handleClearHistory() {
    if (!window.confirm("Delete all of your session history? This cannot be undone.")) return;
    const result = await deleteSessionsByOwner(currentUserId ?? "guest");
    if (result.ok) {
      setHistoryRefreshKey((n) => n + 1);
    } else {
      setStorageError(result.error);
    }
  }

  // Starts a brand-new session recording (fresh samples/events/summary).
  // Called from two places: the moment calibration finishes (see
  // detectFrame's calibration isDone branch below - a session isn't
  // considered "real" until the detectors are actually calibrated), and
  // the manual "Restart session" button for resetting mid-monitoring
  // without recalibrating.
  function beginSessionRecording(nowMs) {
    currentSessionIdRef.current = generateSessionId();
    currentSessionOwnerRef.current = currentUserId ?? "guest";
    sessionRecorderRef.current.start(nowMs);
    setSessionStartTime(nowMs);
    setLiveChartSamples([]);
    setCurrentSummary(EMPTY_SUMMARY);
    setLiveDistractionEpisodes([]);
    setLiveEvents([]);
    setSessionActive(true);
    // A new session's events array is empty, so any warning still pending
    // from the PREVIOUS session (which - whether this call came from
    // calibration finishing or a manual restart - is gone without being
    // resolved) can never be resolved against it either; clear it rather
    // than let it linger unresolved forever. The forecaster itself (the
    // underlying score trend) is deliberately NOT reset here - see its own
    // reset sites for why a restart keeps it going.
    pendingForecastWarningsRef.current = [];
    lastEarlyWarningAtMsRef.current = -Infinity;
  }

  // Records a notable event AND immediately refreshes currentSummary from
  // it - unlike recordFrame's sample/chart updates (which only need to
  // happen roughly every SAMPLE_INTERVAL_MS), a count like "total blinks"
  // should reflect a just-recorded event right away. Without this,
  // currentSummary (what the Analytics panel reads) only picked up a new
  // event on the NEXT 5s sample tick, while the live HUD chip counters
  // (blinkCount/yawnCount/nodCount, updated every frame) were already
  // current - so Analytics visibly lagged the real counter by up to 5s.
  function recordSessionEvent(type, nowMs, extra = {}) {
    // Same gate as the recordFrame call below: no real session exists until
    // calibration is done, and "Stop session" should actually stop
    // recording even though the camera/detection loop keeps running.
    if (!isMonitoringActive(calibrationStatusRef.current) || !sessionActiveRef.current) return null;
    // Returned so a caller (forecastWarning's hit/miss tracking) can later
    // mutate this exact event (e.g. add an `outcome` field) - every other
    // existing call site already ignores this return value.
    const event = sessionRecorderRef.current.recordEvent(type, nowMs, extra);
    const snapshot = sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current);
    setCurrentSummary(snapshot.summary);
    setLiveEvents(snapshot.events.slice(-LIVE_EVENTS_LIMIT));
    return event;
  }

  function clearAttentionRecoveryTimer() {
    if (attentionRecoveryTimerRef.current !== null) {
      clearTimeout(attentionRecoveryTimerRef.current);
      attentionRecoveryTimerRef.current = null;
    }
  }

  function clearFatigueRecoveryTimer() {
    if (fatigueRecoveryTimerRef.current !== null) {
      clearTimeout(fatigueRecoveryTimerRef.current);
      fatigueRecoveryTimerRef.current = null;
    }
  }

  function setAttentionBanner(type, recovered = false) {
    attentionAlertTypeRef.current = type;
    setAttentionAlertType(type);
    setAttentionRecovered(recovered);
  }

  function setMicrosleepPhase(phase) {
    microsleepHoldPhaseRef.current = phase;
    setMicrosleepHoldPhase(phase);
  }

  function handleMicrosleepTransition(wasActive, nextActive) {
    if (!wasActive && nextActive) {
      clearFatigueRecoveryTimer();
      setMicrosleepPhase(null);
      clearAttentionRecoveryTimer();
      setAttentionBanner(null, false);
      return true;
    }

    if (wasActive && !nextActive) {
      // Eyes reopened - stop the Wake-up/beep loop right away, even though
      // the siren itself may keep going briefly (EYES_RECOVERED_MS debounce)
      // and the visual "Microsleep detected" alert stays active for
      // MICROSLEEP_ACTIVE_HOLD_MS before switching to the post-recovery
      // "You fell asleep" notice for ALERT_RECOVERY_HOLD_MS.
      wakeUpLoopRef.current?.stop();
      window.speechSynthesis?.cancel();

      clearFatigueRecoveryTimer();
      setMicrosleepPhase("active");
      fatigueRecoveryTimerRef.current = setTimeout(() => {
        setMicrosleepPhase("recovered");
        fatigueRecoveryTimerRef.current = setTimeout(() => {
          fatigueRecoveryTimerRef.current = null;
          setMicrosleepPhase(null);
        }, ALERT_RECOVERY_HOLD_MS);
      }, MICROSLEEP_ACTIVE_HOLD_MS);
    }

    return false;
  }

  // Reacts to a distraction-detector state transition (see
  // distractionDetectorRef.current.update's return value in detectFrame):
  // starts/ends the session-recorder episode, shows the active toast + plays
  // the chime, and on exit transitions into a calm post-recovery notice
  // ("You were distracted" / "You were away") for ALERT_RECOVERY_HOLD_MS
  // instead of vanishing in 0ms.
  function handleAttentionTransitions(result, nowMs, fatigueToastOpen) {
    // Suppressed entirely while an eye break is actively due/being
    // verified/just completed - no episode start/end, no toast, no chime,
    // no voice. Relies on eyeBreakPromptVisibleRef already reflecting THIS
    // frame's eye-break result, which is why detectFrame updates the
    // eye-break scheduler before calling this function.
    if (eyeBreakPromptVisibleRef.current) return;

    if (result.justEnteredDistracted || result.justEnteredAway) {
      const type = result.justEnteredAway ? "away" : "distracted";
      if (isMonitoringActive(calibrationStatusRef.current) && sessionActiveRef.current) {
        sessionRecorderRef.current.startDistractionEpisode(Date.now(), type);
      }

      const isSnoozed = distractionCooldownTrackerRef.current.isSnoozed(nowMs);
      const transition = resolveAttentionTransition({
        currentType: attentionAlertTypeRef.current,
        result,
        isSnoozed,
        fatigueBannerOpen: fatigueToastOpen || microsleepHoldPhaseRef.current !== null,
        eyeBreakActive: false,
      });

      if (transition) {
        clearAttentionRecoveryTimer();
        setAttentionBanner(transition.nextType, transition.nextRecovered);

        const audioAllowed = distractionCooldownTrackerRef.current.shouldFire("distraction", nowMs);
        if (audioAllowed) {
          if (soundEnabledRef.current && audioContextRef.current && masterGainRef.current) {
            playDistractionChime(audioContextRef.current, masterGainRef.current);
          }
          if (soundEnabledRef.current && voiceAlertsEnabledRef.current) {
            if (type === "away") {
              voiceAnnouncerRef.current?.announceAway(nowMs);
            } else {
              voiceAnnouncerRef.current?.announceDistracted(nowMs);
            }
          }
        }
      }
    }

    if (result.justExited) {
      const transition = resolveAttentionTransition({
        currentType: attentionAlertTypeRef.current,
        result,
        fatigueBannerOpen: fatigueToastOpen || microsleepHoldPhaseRef.current !== null,
        eyeBreakActive: false,
      });

      if (transition) {
        clearAttentionRecoveryTimer();
        setAttentionBanner(transition.nextType, transition.nextRecovered);
        if (transition.startRecoveryTimer) {
          attentionRecoveryTimerRef.current = setTimeout(() => {
            attentionRecoveryTimerRef.current = null;
            setAttentionBanner(null, false);
          }, ALERT_RECOVERY_HOLD_MS);
        }
      }

      if (isMonitoringActive(calibrationStatusRef.current) && sessionActiveRef.current) {
        sessionRecorderRef.current.endDistractionEpisode(Date.now());
        const snapshot = sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current);
        setCurrentSummary(snapshot.summary);
        setLiveDistractionEpisodes(snapshot.distractionEpisodes);
      }
    }
  }

  // Refreshes the Attention card's "Next eye break" row from current
  // settings/scheduler state. Called both after a real scheduler update()
  // AND from detectFrame's "disabled/Driver mode" branch (where update()
  // never runs at all), so the row still reflects "Off"/"Off (Driver
  // mode)" immediately rather than showing a stale countdown.
  function refreshNextEyeBreakText({ calibrated, driverMode }) {
    const text = computeNextEyeBreakText(eyeBreakSchedulerRef.current, {
      enabled: eyeBreakRemindersEnabledRef.current,
      calibrated,
      driverMode,
    });
    setNextEyeBreakText((prev) => (prev === text ? prev : text));

    // Ratio-based (focusedMs / (focusedMs + msUntilDue)) rather than
    // focusedMs/intervalMs, so this stays correct regardless of which
    // intervalMs a given scheduler instance was built with (it's
    // recreated with a user-configurable interval elsewhere) - pure
    // display math over two already-computed getters, never touching the
    // scheduler itself.
    const focusedMs = eyeBreakSchedulerRef.current.getFocusedMs();
    const msUntilDue = eyeBreakSchedulerRef.current.getMsUntilDue();
    const totalMs = focusedMs + msUntilDue;
    const progressPercent = calibrated && totalMs > 0 ? Math.min(100, (focusedMs / totalMs) * 100) : 0;
    setEyeBreakProgressPercent((prev) => (prev === progressPercent ? prev : progressPercent));
  }

  // Reacts to an eyeBreakSchedulerRef.current.update() result (see
  // detectFrame): records the prompt/done events, plays the chime/voice,
  // and refreshes the render state the toast + "Next eye break" row read.
  // `nowMs` is performance.now()-style for the voice announcer, matching
  // handleAttentionTransitions' own usage; session events still use
  // Date.now() (see recordSessionEvent's own reasoning).
  function handleEyeBreakTransitions(result, nowMs) {
    eyeBreakPromptVisibleRef.current =
      result.state === "breakDue" || result.state === "verifying" || result.state === "done";

    if (result.justBecamePromptDue) {
      recordSessionEvent("eyeBreakPrompt", Date.now());
      // A break becoming due claims the shared toast slot for itself -
      // clear any lingering distraction/forecast toast so they don't
      // visually overlap it (see the priority chain in CameraStage.jsx).
      clearAttentionRecoveryTimer();
      setAttentionBanner(null, false);
      setForecastWarning(null);
      if (soundEnabledRef.current && voiceAlertsEnabledRef.current) {
        voiceAnnouncerRef.current?.announceEyeBreak(nowMs);
      }
    }
    if (result.justCompleted) {
      recordSessionEvent("eyeBreakDone", Date.now());
      if (soundEnabledRef.current && audioContextRef.current && masterGainRef.current) {
        playEyeBreakChime(audioContextRef.current, masterGainRef.current);
      }
      if (soundEnabledRef.current && voiceAlertsEnabledRef.current) {
        voiceAnnouncerRef.current?.announceEyeBreakDone(nowMs);
      }
    }

    setEyeBreakPromptState((prev) => (prev === result.state ? prev : result.state));
    const verifiedSeconds = Math.ceil(eyeBreakSchedulerRef.current.getVerifiedAwayMs() / 1000);
    setEyeBreakVerifiedSeconds((prev) => (prev === verifiedSeconds ? prev : verifiedSeconds));

    // handleEyeBreakTransitions is only ever called from detectFrame's
    // calibration-done, non-Driver-mode branches - see its call sites.
    refreshNextEyeBreakText({ calibrated: true, driverMode: false });
  }

  // User pressed "Skip" on the eye-break toast: resets the timer and
  // records the skip, same way a completed/ignored break resets itself.
  function handleSkipEyeBreak() {
    eyeBreakSchedulerRef.current.skip();
    recordSessionEvent("eyeBreakSkipped", Date.now());
    eyeBreakPromptVisibleRef.current = false;
    setEyeBreakPromptState(null);
    setEyeBreakVerifiedSeconds(0);
  }

  // Fires the early-warning toast at most once per FORECAST_WARNING_COOLDOWN_MS,
  // the moment minutesToHigh first drops to FORECAST_WARNING_THRESHOLD_MIN or
  // below (edge-detected via prevMinutesToHighRef, updated unconditionally
  // below regardless of whether a warning actually fires this frame).
  // `nowPerfMs` is performance.now()-style (matches the cooldown trackers'
  // own usage); `nowDateMs` is Date.now()-style (session events need real
  // calendar time, same reasoning as recordSessionEvent elsewhere).
  function handleForecastWarning(currentFatigueState, minutesToHigh, nowPerfMs, nowDateMs, fatigueToastOpen) {
    const prevMinutesToHigh = prevMinutesToHighRef.current;
    prevMinutesToHighRef.current = minutesToHigh;

    if (currentFatigueState === "High fatigue") return; // never warn once already there
    if (minutesToHigh === null || minutesToHigh > FORECAST_WARNING_THRESHOLD_MIN) return;
    if (prevMinutesToHigh !== null && prevMinutesToHigh <= FORECAST_WARNING_THRESHOLD_MIN) return; // already warned for this episode

    // Same single-overlay-slot priority as DistractionToast: a fatigue
    // toast wins, then a distraction toast, then this.
    if (fatigueToastOpen || attentionAlertTypeRef.current !== null) return;
    if (nowPerfMs - lastEarlyWarningAtMsRef.current < FORECAST_WARNING_COOLDOWN_MS) return;

    lastEarlyWarningAtMsRef.current = nowPerfMs;
    const roundedMinutes = Math.round(minutesToHigh);
    setForecastWarning({ minutes: roundedMinutes });
    if (soundEnabledRef.current && audioContextRef.current && masterGainRef.current) {
      playMildAlert(audioContextRef.current, masterGainRef.current);
    }
    if (soundEnabledRef.current && voiceAlertsEnabledRef.current) {
      voiceAnnouncerRef.current?.announceEarlyWarning(nowPerfMs);
    }

    const warningEvent = recordSessionEvent("forecastWarning", nowDateMs, { predictedMinutes: roundedMinutes });
    if (warningEvent) {
      const windowMinutes = Math.max(FORECAST_HIT_WINDOW_MIN_MINUTES, minutesToHigh * FORECAST_HIT_WINDOW_MULTIPLIER);
      pendingForecastWarningsRef.current.push({
        event: warningEvent,
        firedAtPerfMs: nowPerfMs,
        windowMs: windowMinutes * 60_000,
      });
    }
  }

  // Resolves any early warnings whose outcome is now knowable: a hit if
  // High fatigue was reached within the warning's own window, a miss once
  // that window has elapsed without it. Anything neither resolves to just
  // stays in the list ("pending"), which is also what happens if the
  // session stops/restarts first (see the reset sites) - a pending
  // forecastWarning event never gets an `outcome`, so it's excluded from
  // both hits and misses by construction (session.js's own summary tallies).
  function resolvePendingForecastWarnings(currentFatigueState, nowPerfMs) {
    if (pendingForecastWarningsRef.current.length === 0) return;
    pendingForecastWarningsRef.current = pendingForecastWarningsRef.current.filter((pending) => {
      if (currentFatigueState === "High fatigue") {
        pending.event.outcome = "hit";
        return false;
      }
      if (nowPerfMs - pending.firedAtPerfMs > pending.windowMs) {
        pending.event.outcome = "miss";
        return false;
      }
      return true;
    });
  }

  // Makes the canvas's pixel dimensions match the video's actual captured
  // resolution (video.videoWidth/videoHeight - the real pixels coming from
  // the camera, not its on-screen CSS size). The landmark coordinates from
  // MediaPipe are 0-1 fractions of this, so the canvas must match it
  // Canvas resolution & display scaling: sizes the canvas drawing buffer
  // scaled by devicePixelRatio using ResizeObserver and the container's
  // rendered size, while drawing landmarks in the video's intrinsic
  // coordinate space (videoWidth x videoHeight).
  function syncCanvasSize() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const wrapper = videoWrapperRef.current || videoFrameRef.current;
    if (!video || !canvas || !video.videoWidth) return;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const rect = wrapper ? wrapper.getBoundingClientRect() : null;
    const targetWidth = rect && rect.width > 0 ? Math.round(rect.width * dpr) : video.videoWidth;
    const targetHeight = rect && rect.height > 0 ? Math.round(rect.height * dpr) : video.videoHeight;
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }
  }

  // Sets --video-aspect on the container from the REAL stream's own resolution
  // the moment loadedmetadata fires, falling back to 4/3.
  function syncVideoAspect() {
    const video = videoRef.current;
    const frame = videoFrameRef.current;
    const wrapper = videoWrapperRef.current;
    if (!video || !frame) return;
    const aspect =
      video.videoWidth && video.videoHeight
        ? `${video.videoWidth} / ${video.videoHeight}`
        : "4 / 3";
    if (frame.style.getPropertyValue("--video-aspect") !== aspect) {
      frame.style.setProperty("--video-aspect", aspect);
    }
    if (wrapper && wrapper.style.getPropertyValue("--video-aspect") !== aspect) {
      wrapper.style.setProperty("--video-aspect", aspect);
    }
  }

  // Keeps the canvas aligned with the video, and handles orientation change
  // and window resize without restarting the camera or detection loop;
  // debounces expensive DOM queries with requestAnimationFrame.
  useEffect(() => {
    let animId = null;
    let syncTimer1 = null;
    let syncTimer2 = null;

    function debouncedSync() {
      if (animId) cancelAnimationFrame(animId);
      animId = requestAnimationFrame(() => {
        isMobileRef.current = isSmallScreen();
        syncVideoAspect();
        syncCanvasSize();
      });
    }

    function handleOrientationChange() {
      debouncedSync();
      clearTimeout(syncTimer1);
      clearTimeout(syncTimer2);
      // Staggered follow-ups to account for mobile orientation animation
      // settling and CSS transitions on .video-frame (350ms)
      syncTimer1 = setTimeout(debouncedSync, 100);
      syncTimer2 = setTimeout(debouncedSync, 380);
    }

    window.addEventListener("resize", debouncedSync);
    window.addEventListener("orientationchange", handleOrientationChange);
    const screenOrientation = typeof screen !== "undefined" ? screen.orientation : null;
    if (screenOrientation && typeof screenOrientation.addEventListener === "function") {
      screenOrientation.addEventListener("change", handleOrientationChange);
    }

    const wrapper = videoWrapperRef.current || videoFrameRef.current;
    let resizeObserver = null;
    if (typeof ResizeObserver !== "undefined" && wrapper) {
      resizeObserver = new ResizeObserver(() => {
        debouncedSync();
      });
      resizeObserver.observe(wrapper);
    }

    return () => {
      if (animId) cancelAnimationFrame(animId);
      clearTimeout(syncTimer1);
      clearTimeout(syncTimer2);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener("resize", debouncedSync);
      window.removeEventListener("orientationchange", handleOrientationChange);
      if (screenOrientation && typeof screenOrientation.removeEventListener === "function") {
        screenOrientation.removeEventListener("change", handleOrientationChange);
      }
    };
  }, []);

  // Keeps cameraOnRef in sync, for the visibility-resume effect below.
  useEffect(() => {
    cameraOnRef.current = cameraAttempt > 0;
  }, [cameraAttempt]);

  // Requests the Screen Wake Lock while the camera is on, so the phone's
  // screen doesn't turn off/lock while WebVision is watching for fatigue
  // (a locked screen would stop the camera and give false "no face"
  // readings). Released automatically (by this same effect's cleanup)
  // the moment the camera turns off or the component unmounts - the
  // browser also releases it by itself whenever the tab is hidden, which
  // is why the visibility effect below re-requests it.
  useEffect(() => {
    if (cameraAttempt === 0) return undefined;
    requestWakeLock().then((lock) => {
      wakeLockRef.current = lock;
    });
    return () => {
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, [cameraAttempt]);

  const savedScrollYRef = useRef(0);

  // Driver mode: landscape lock while active (see driver-mode.css's own
  // comment for why min-height/scroll-locking the page is what actually
  // gives it a full-viewport look - NOT the real Fullscreen API, which is
  // never auto-requested any more: Edge's scareware blocker flags pages
  // that go fullscreen via script AND play an alarm, which is exactly what
  // this page can do. Real fullscreen is now only ever entered via the
  // user's own click on DriverMode.jsx's Fullscreen button - a genuine user
  // gesture satisfies both Edge's heuristic and the API itself. The
  // existing wake lock (above) is untouched - it's already held for as
  // long as the camera is on, Driver mode or not.
  useEffect(() => {
    if (!isDriverMode) return undefined;

    savedScrollYRef.current = window.scrollY;
    // Reset scroll immediately despite html { scroll-behavior: smooth; } so
    // .page-enter isn't caught mid-scroll when driver-mode-no-scroll locks overflow.
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    document.documentElement.classList.add("driver-mode-no-scroll");
    document.body.classList.add("driver-mode-no-scroll");
    lockLandscapeOrientation();

    // Reset and enforce viewport scale: if the mobile browser was previously
    // zoomed in (e.g. from input focus auto-zoom or pinch gestures), setting
    // maximum-scale=1.0 and user-scalable=no forces mobile Safari and Chrome to
    // immediately reset visualViewport.scale back to 1.0 (un-zooming), and prevents
    // accidental double-tap zoom while driving.
    const metaViewport = document.querySelector('meta[name="viewport"]');
    const originalViewportContent = metaViewport ? metaViewport.getAttribute("content") : null;
    if (metaViewport) {
      metaViewport.setAttribute(
        "content",
        "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover"
      );
    }
    if (window.visualViewport && window.visualViewport.scale !== 1) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }

    // Keep Driver mode in sync if the user uses browser Back to leave #drive -> #app.
    function handleHashChange() {
      if (window.location.hash === "#app") setIsDriverMode(false);
    }
    window.addEventListener("hashchange", handleHashChange);

    return () => {
      window.removeEventListener("hashchange", handleHashChange);
      document.documentElement.classList.remove("driver-mode-no-scroll");
      document.body.classList.remove("driver-mode-no-scroll");
      if (metaViewport && originalViewportContent) {
        metaViewport.setAttribute("content", originalViewportContent);
      }
      exitFullscreen();
      unlockOrientation();
      if (savedScrollYRef.current > 0) {
        window.scrollTo({ top: savedScrollYRef.current, left: 0, behavior: "instant" });
      }
    };
  }, [isDriverMode]);

  // Keeps the URL hash in agreement with isDriverMode whenever it's
  // toggled from inside the app (sidebar/control-bar) rather than via a
  // fresh #drive visit - purely for the back button/refresh to behave
  // sanely. See App.jsx's syncDriveHash: it only ever touches the hash
  // string, never the mounted route group, so this can't cause a remount.
  useEffect(() => {
    onDriverModeHashSync?.(isDriverMode);
  }, [isDriverMode, onDriverModeHashSync]);

  // Fresh #drive entry (the home page's own "Driver mode" pill - never the
  // sidebar/control-bar path, see isDriveRouteEntry's own comment above):
  // engage Driver mode's display immediately, then either show the
  // one-time safety ack first (camera starts only once acknowledged - see
  // handleAcknowledgeDriverMode below) or, if already acknowledged on a
  // past visit, start the camera right away. Runs exactly once, at mount.
  useEffect(() => {
    if (!isDriveRouteEntry) return;
    // This is a genuine one-time imperative sequence (open a dialog
    // conditional on localStorage, or start the camera - which itself
    // unlocks the AudioContext/primes speech synthesis, real side effects
    // that can't run during render), not state derivable from props/prior
    // state - the lint rule below is tuned for the latter and doesn't
    // have a good way to express this one.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsDriverMode(true);
    const acknowledged = readStoredBooleanSafe(DRIVER_MODE_ACKNOWLEDGED_STORAGE_KEY, false);
    if (!acknowledged) {
      setDriverModeAckOpen(true);
      pendingDriverAutoStartRef.current = true;
    } else {
      handleTurnOnCamera();
    }
    // Deliberately mount-only (see isDriveRouteEntry's own comment) -
    // handleTurnOnCamera's identity changing on later renders is
    // irrelevant, since this effect itself never runs again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const debugAttentionTransitionRef = useRef(null);
  const debugMicrosleepTransitionRef = useRef(null);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("debug") !== "1") return;
    debugAttentionTransitionRef.current = (result) =>
      handleAttentionTransitions(
        result,
        performance.now(),
        fatigueStateRef.current !== "Alert" || microsleepHoldPhaseRef.current !== null
      );
    debugMicrosleepTransitionRef.current = (nextActive) => {
      const wasActive = microsleepActiveRef.current;
      microsleepActiveRef.current = nextActive;
      setMicrosleepActive(nextActive);
      const nextFatigueState = nextActive ? "High fatigue" : "Alert";
      fatigueStateRef.current = nextFatigueState;
      setFatigueState(nextFatigueState);
      handleMicrosleepTransition(wasActive, nextActive);
    };
  });

  // Screenshot/test-only debug hook, reusing the SAME ?debug=1 convention
  // the Performance panel above already uses rather than inventing a
  // second query param. Lets scripts/screenshot-driver-mode.mjs force a
  // state/open Driver mode without a real camera or face (which headless
  // Chromium can't produce - see that script's own comment). Absent
  // entirely when ?debug=1 isn't in the URL, so this can't run in
  // production by accident.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("debug") !== "1") return undefined;
    // Merges onto whatever's already there (spread first) rather than
    // replacing the object outright - CameraStage.jsx/DriverMode.jsx add
    // their own keys to this same object from their own ?debug=1-gated
    // effects (camera-preview/landmark toggles, exit-confirm/summary-card
    // overrides), and React fires child effects before parent effects on
    // mount, so this effect can't assume it runs first.
    window.__driverModeDebug = {
      ...window.__driverModeDebug,
      enterDriverMode: () => setIsDriverMode(true),
      exitDriverMode: () => setIsDriverMode(false),
      openDriverSetup: () => setDriverSetupModalOpen(true),
      closeDriverSetup: () => setDriverSetupModalOpen(false),
      forceSessionActive: (active) => setSessionActive(active),
      showAck: () => setDriverModeAckOpen(true),
      hideAck: () => setDriverModeAckOpen(false),
      forceFatigueState: (state, { microsleep = false, recovered = false } = {}) =>
        setDebugOverride((prev) => ({
          ...prev,
          fatigueState: state,
          microsleep,
          fatigueRecovered: recovered,
        })),
      forceAttentionAlertType: (type, { recovered = false } = {}) =>
        setDebugOverride((prev) => ({
          ...prev,
          attentionAlertType: type,
          attentionRecovered: recovered,
        })),
      triggerAttentionTransition: (result) => debugAttentionTransitionRef.current?.(result),
      triggerMicrosleepTransition: (active) => debugMicrosleepTransitionRef.current?.(active),
      forceForecastWarning: (warning) => setDebugOverride((prev) => ({ ...prev, forecastWarning: warning })),
      forceForecastText: (text) => setDebugOverride((prev) => ({ ...prev, forecastText: text })),
      // Substitutes only the Driver-styled calibration screen's DISPLAYED
      // values - never calibrationStatusRef/the real calibration session,
      // same display-only contract as every other forceX here.
      forceCalibrationStatus: (status, secondsLeft = 0) =>
        setDebugOverride((prev) => ({ ...prev, calibrationStatus: status, calibrationSecondsLeft: secondsLeft })),
      forceSessionStartTime: (time) => setDebugOverride((prev) => ({ ...prev, sessionStartTime: time })),
      forceLiveEvents: (events) => setDebugOverride((prev) => ({ ...prev, liveEvents: events })),
      // Substitutes only the eye-break toast/row's DISPLAYED values (see
      // the effectiveEyeBreak* variables below) - never the real
      // scheduler, same "display-only override" contract as every other
      // forceX above. `state` is one of eyeBreak.js's own state strings,
      // or null for nothing to show.
      forceEyeBreakState: (state, { verifiedSeconds = 0, nextText } = {}) =>
        setDebugOverride((prev) => ({
          ...prev,
          eyeBreakState: state,
          eyeBreakVerifiedSeconds: verifiedSeconds,
          eyeBreakNextText: nextText,
        })),
      clear: () => setDebugOverride(null),
    };
    return () => {
      delete window.__driverModeDebug;
    };
  }, []);

  // Drives the "Monitoring paused" message and handles coming back from the
  // background: re-acquires the wake lock (the browser silently drops it
  // while hidden) and restarts the camera stream if the phone stopped it
  // outright - but only if the camera was actually supposed to be on
  // (cameraOnRef) - otherwise there's nothing to resume.
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.hidden) {
        setMonitoringPaused(true);
        return;
      }
      setMonitoringPaused(false);

      if (!cameraOnRef.current) return;

      // Some mobile browsers stop the camera track entirely while the app
      // is backgrounded (rather than just pausing it) - if that happened,
      // start a fresh stream now that we're back.
      const track = streamRef.current?.getVideoTracks?.()[0];
      if (!track || track.readyState === "ended") {
        openCamera(videoRef.current, {
          onSuccess: (stream) => {
            streamRef.current = stream;
            setCameraErrorMessage(null);
            setCameraState("live");
          },
          onFailure: (err) => {
            setCameraErrorMessage(getCameraErrorMessage(err));
            setIsPermissionDenied(isPermissionDeniedError(err));
            setCameraState(isPermissionDeniedError(err) ? "denied" : "error");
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
    // Takes effect immediately, mid-ring, not just for the next alert.
    if (!soundEnabled) stopAlarm();
  }, [soundEnabled]);
  useEffect(() => {
    notificationsEnabledRef.current = notificationsEnabled;
  }, [notificationsEnabled]);
  useEffect(() => {
    alertVolumeRef.current = alertVolume;
  }, [alertVolume]);
  useEffect(() => {
    isDriverModeRef.current = isDriverMode;
    voiceAnnouncerRef.current?.setDriverMode(isDriverMode);
  }, [isDriverMode]);
  useEffect(() => {
    sessionActiveRef.current = sessionActive;
  }, [sessionActive]);
  useEffect(() => {
    attentionAlertTypeRef.current = attentionAlertType;
  }, [attentionAlertType]);

  // Ensure any active post-recovery hold timers are cancelled on unmount.
  useEffect(() => {
    const attentionTimer = attentionRecoveryTimerRef;
    const fatigueTimer = fatigueRecoveryTimerRef;
    return () => {
      clearTimeout(attentionTimer.current);
      clearTimeout(fatigueTimer.current);
    };
  }, []);
  useEffect(() => {
    eyeBreakRemindersEnabledRef.current = eyeBreakRemindersEnabled;
  }, [eyeBreakRemindersEnabled]);
  useEffect(() => {
    eyeBreakIntervalMinutesRef.current = eyeBreakIntervalMinutes;
  }, [eyeBreakIntervalMinutes]);
  useEffect(() => {
    autoEndSessionMinutesRef.current = autoEndSessionMinutes;
  }, [autoEndSessionMinutes]);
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

  // Ticks once a second while a session is active, so the Duration card
  // (now active monitoring time - secondsAlert+Mild+High, see currentSummary
  // below) counts up live without any component ever calling Date.now()
  // directly during render. msSpentInState is already updated every
  // detected frame inside the recorder - this just surfaces that already-
  // live number into React state regularly, instead of only on the next 5s
  // chart sample or discrete blink/yawn/etc. event.
  useEffect(() => {
    if (!sessionActive) return undefined;
    const intervalId = setInterval(() => {
      setCurrentSummary(sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current).summary);
    }, 1_000);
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
        saveSession({
          ...snapshot,
          ownerId: currentSessionOwnerRef.current,
          driverName: driverNameRef.current || undefined,
          tripType: tripTypeRef.current || undefined,
        });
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
      if (isDriverModeRef.current) {
        breakRotatorRef.current.tick(now);
        setCurrentBreakTip(breakRotatorRef.current.getCurrent());
        driverHighRotatorRef.current.tick(now);
        setDriverHighTip(driverHighRotatorRef.current.getCurrent());
      }
      setSnoozeSecondsLeft(
        Math.ceil(alertCooldownTrackerRef.current.getSnoozeRemainingMs(now) / 1000)
      );
    }, 500);
    return () => clearInterval(intervalId);
  }, []);

  // Auto-clear forecast early warnings after a short display window so
  // Driver Mode's read-only alert banner (which has no Dismiss button)
  // doesn't stay stuck on "Fatigue rising." indefinitely.
  useEffect(() => {
    if (!forecastWarning) return undefined;
    const timeoutId = setTimeout(() => setForecastWarning(null), 7000);
    return () => clearTimeout(timeoutId);
  }, [forecastWarning]);

  // --- Camera + model + detection lifecycle ---
  // Runs the whole "open camera -> load model -> start detecting" sequence
  // whenever cameraAttempt goes from 0 to something else, or increments
  // again (Retry) - React runs this effect's own cleanup (stop tracks,
  // cancel the frame loop, close the model) before each re-run, so a Retry
  // always starts completely fresh. While cameraAttempt is 0 (camera off),
  // this effect does nothing at all.
  useEffect(() => {
    if (cameraAttempt === 0) return undefined;

    let faceLandmarker = null;
    let animationFrameId = null;
    let cancelled = false;
    // Throttles the temporary pitch console.log to once per second (see below).
    let lastPitchLogTime = 0;
    // True once detectFrame has actually seen a decoded video frame -
    // that's the point cameraState flips to "live" (see the readyState
    // check inside detectFrame below), not merely once the model has
    // loaded. Local to this effect, fresh for every cameraAttempt.
    let madeFirstFrame = false;
    // Captured once, here, so the cleanup function below reads a stable
    // reference instead of videoRef.current (which the linter correctly
    // points out could theoretically point somewhere else - or be null -
    // by the time cleanup actually runs).
    const videoElement = videoRef.current;

    function handleCameraFailure(err) {
      if (cancelled) return;
      console.error("[Camera] getUserMedia failed with error:", err);
      setCameraErrorMessage(getCameraErrorMessage(err));
      setIsPermissionDenied(isPermissionDeniedError(err));
      setCameraState(isPermissionDeniedError(err) ? "denied" : "error");
    }

    function handleModelFailure(err) {
      if (cancelled) return;
      console.error("[Model] Model initialization failed. Error details:", err);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoElement) videoElement.srcObject = null;
      setCameraErrorMessage(
        "Could not load the face detection model. Check your internet connection or CDN access, then click Retry."
      );
      setIsPermissionDenied(false);
      setCameraState("error");
    }

    function start() {
      console.log(`[Camera] Starting camera request sequence (attempt ${cameraAttempt})...`);
      noFaceSinceRef.current = null;
      setCameraState("requesting");
      setCameraErrorMessage(null);
      setIsPermissionDenied(false);
      openCamera(videoRef.current, {
        onSuccess: (stream) => {
          if (cancelled) {
            console.log("[Camera] Stream acquired but component was cancelled, stopping tracks.");
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;
          if (videoRef.current && !videoRef.current.srcObject) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch((e) => console.warn("[Camera] video.play() deferred warning:", e));
          }
          console.log("[Camera] Stream ready. Transitioning to loading-model state...");
          setCameraState("loading-model");
          setupFaceLandmarker();
        },
        onFailure: handleCameraFailure,
      });
    }

    async function setupFaceLandmarker() {
      console.log("[Model] Starting FaceLandmarker setup...");
      try {
        console.log("[Model] Step 1/2: Fetching WASM fileset from jsdelivr CDN...");
        const wasmStart = performance.now();
        const filesetResolver = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
        );
        console.log(`[Model] Step 1/2 complete: WASM fileset resolved in ${(performance.now() - wasmStart).toFixed(0)}ms.`);

        console.log("[Model] Step 2/2: Downloading FaceLandmarker task model from:", MODEL_URL);
        const modelStart = performance.now();
        faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath: MODEL_URL,
          },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFacialTransformationMatrixes: true,
        });
        console.log(
          `[Model] Step 2/2 complete: FaceLandmarker created successfully in ${(performance.now() - modelStart).toFixed(0)}ms.`
        );
      } catch (err) {
        console.error("[Model] Error during FaceLandmarker creation:", err);
        handleModelFailure(err);
        return;
      }

      if (cancelled) {
        console.log("[Model] Effect was cancelled while loading model; closing FaceLandmarker.");
        faceLandmarker.close();
        return;
      }

      console.log("[Model] FaceLandmarker ready. Commencing frame detection loop.");
      animationFrameId = requestAnimationFrame(detectFrame);

      // Pause detection when the tab is hidden and resume when visible
      document.addEventListener("visibilitychange", handleTabVisibilityChange);
    }

    function handleTabVisibilityChange() {
      if (document.hidden) {
        if (animationFrameId) {
          cancelAnimationFrame(animationFrameId);
          animationFrameId = null;
        }
      } else {
        if (!animationFrameId && faceLandmarker && videoRef.current && videoRef.current.readyState >= 2) {
          animationFrameId = requestAnimationFrame(detectFrame);
        }
      }
    }

    function detectFrame(rafTimestamp) {
      // Pause detection when the tab is hidden
      if (document.hidden) return;

      // Always reschedule next frame
      animationFrameId = requestAnimationFrame(detectFrame);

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

      if (!madeFirstFrame) {
        madeFirstFrame = true;
        setCameraState("live");
      }

      syncCanvasSize();
      syncVideoAspect();

      // Run the model on the current video frame.
      const detectStartMs = performance.now();
      const result = faceLandmarker.detectForVideo(video, detectStartMs);

      // --- Performance measurement (Performance debug panel) ---
      if (showPerformancePanelRef.current) {
        const latencyMs = performance.now() - detectStartMs;
        perfFrameCountRef.current += 1;
        perfLatencySumRef.current += latencyMs;
        if (latencyMs < perfMinLatencyRef.current) perfMinLatencyRef.current = latencyMs;
        if (latencyMs > perfMaxLatencyRef.current) perfMaxLatencyRef.current = latencyMs;
      }

      // Draw the landmarks on top of the video in the video's intrinsic coordinate space.
      const ctx = canvas.getContext("2d");
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (result.faceLandmarks.length > 0) {
        if (noFaceSinceRef.current !== null) {
          noFaceSinceRef.current = null;
          setCameraState("live");
        }
        const landmarks = result.faceLandmarks[0]; // landmarks of the first face

        // Scale context from video's intrinsic resolution to high-DPI canvas buffer
        const scaleX = canvas.width / (video.videoWidth || 1);
        const scaleY = canvas.height / (video.videoHeight || 1);
        ctx.scale(scaleX, scaleY);

        ctx.fillStyle = "#00ff00";
        for (const point of landmarks) {
          // Point coordinates drawn directly in video's intrinsic space
          const x = point.x * video.videoWidth;
          const y = point.y * video.videoHeight;
          ctx.beginPath();
          ctx.arc(x, y, 2, 0, 2 * Math.PI);
          ctx.fill();
        }
        ctx.restore();

        const now = performance.now();

        // A face WAS found this frame
        setFaceDetected(true);

        // Raw EAR/MAR calculated in the video's intrinsic coordinate space
        const avgEAR = calculateAverageEAR(landmarks, video.videoWidth, video.videoHeight);
        const avgMAR = calculateMouthAspectRatio(landmarks, video.videoWidth, video.videoHeight);
        setEar(avgEAR);
        setMar(avgMAR);

        // Head pose / pitch+yaw (needed below for nod detection, the
        // "looking down" pause check, and distraction detection, so compute
        // it before anything else).
        let currentPitch = null;
        let currentYaw = null;
        if (result.facialTransformationMatrixes.length > 0) {
          const headPose = computeHeadPose(result.facialTransformationMatrixes[0]);
          currentPitch = headPose.pitch;
          currentYaw = headPose.yaw;
          // TEMPORARY: verify which direction pitch moves when tilting the head down.
          // See the sign-direction comment on computeHeadPose in fatigue.js for how to
          // flip it if "down" turns out to increase pitch instead of decreasing it.
          if (now - lastPitchLogTime >= 1000) {
            lastPitchLogTime = now;
            console.log(`[pitch check] pitch=${currentPitch.toFixed(1)}deg`);
          }
          // Raw pitch/yaw display always updates, same as avgEAR/avgMAR
          // above - only the nod DETECTOR (which feeds the fatigue score)
          // is gated on calibration being done.
          setPitch(currentPitch);
          setYaw(currentYaw);
          if (isMonitoringActive(calibrationStatusRef.current)) {
            const didNod = headNodDetectorRef.current.update(currentPitch, now);
            if (didNod) recordSessionEvent("nod", Date.now());
          }
        }

        // --- Calibration: feed samples while running, apply results once done ---
        if (calibrationStatusRef.current === "running" && currentPitch !== null) {
          const { remainingMs, isDone } = calibrationSessionRef.current.update(
            avgEAR,
            avgMAR,
            currentPitch,
            currentYaw,
            now
          );
          setCalibrationSecondsLeft(Math.ceil(remainingMs / 1000));

          if (isDone) {
            const { baselineEAR, baselinePitch, baselineYaw } = calibrationSessionRef.current.getResults();
            const newThreshold = baselineEAR * CALIBRATION_EAR_THRESHOLD_RATIO;

            earThresholdRef.current = newThreshold;
            manualPitchBaselineRef.current = baselinePitch;
            manualYawBaselineRef.current = baselineYaw;

            // Rebuild the detectors that depend on the calibrated values.
            blinkDetectorRef.current = createBlinkDetector({ threshold: newThreshold });
            blinkQualityRef.current = createBlinkQualityTracker();
            headNodDetectorRef.current = createHeadNodDetector({ initialBaseline: baselinePitch });
            perclosTrackerRef.current = createPerclosTracker();
            microsleepTrackerRef.current = createMicrosleepTracker();
            fatigueScoreRef.current = 0;
            // The forecaster tracks this same score history, so it resets
            // on the same lifecycle fatigueScoreRef does - old (pre-
            // calibration) score history shouldn't bias the regression.
            forecasterRef.current = createFatigueForecaster();
            setForecastText("Gathering data…");
            setLiveForecast(null);

            // First real construction of the eye-break scheduler for this
            // session - "only runs after calibration" is what this moment
            // IS, same reasoning as forecasterRef/beginSessionRecording
            // right above/below.
            eyeBreakSchedulerRef.current = createEyeBreakScheduler({
              intervalMs: eyeBreakIntervalMinutesRef.current * 60_000,
            });
            eyeBreakPromptVisibleRef.current = false;
            setEyeBreakPromptState(null);
            setEyeBreakVerifiedSeconds(0);

            setBlinksPerMinute(0);
            setAvgBlinkDurationMs(null);
            setHasEnoughBlinkData(false);

            calibrationStatusRef.current = "done";
            setCalibrationStatus("done");

            // The session officially starts now - see beginSessionRecording's
            // comment for why this moved here instead of starting at mount.
            beginSessionRecording(Date.now());
          }
        }

        // Score/PERCLOS/microsleep/alerts/forecast/distraction/eye-break
        // must never run or display before calibration is actually done -
        // see monitoring.js. The else branch below keeps every display
        // value at a neutral "not monitoring yet" state every frame, so a
        // stale score/state/alarm from a previous session (or an earlier,
        // now-superseded calibration) can never linger on screen - see
        // resetDetectionState for the complementary reset on camera/
        // calibration START.
        if (isMonitoringActive(calibrationStatusRef.current)) {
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
          if (didYawn) recordSessionEvent("yawn", Date.now());

          // True only on the exact frame a microsleep begins (set inside the
          // block below) - this is what's allowed to bypass the alert
          // cooldown, never "a microsleep happens to still be going on".
          let microsleepJustStarted = false;

          if (!isPaused) {
            const didBlink = blinkDetectorRef.current.update(avgEAR, now);
            if (didBlink) {
              const blinkDurationMs = blinkDetectorRef.current.getLastBlinkDurationMs();
              recordSessionEvent("blink", Date.now(), { durationMs: blinkDurationMs });
              blinkQualityRef.current.recordBlink(blinkDurationMs, now);
            }

            const isClosed = avgEAR < earThresholdRef.current;
            perclosTrackerRef.current.update(isClosed, now);

            // How long the eyes have been continuously OPEN - feeds the
            // looping alarm's own microsleep-recovery condition below (a full
            // continuous second, deliberately slower than the microsleep
            // tracker's instant isClosed flip, so one noisy frame right as
            // someone wakes up can't prematurely cut the alarm). Scoped
            // inside this same !isPaused guard as isClosed itself, for the
            // same reason the microsleep tracker's own update is - EAR is
            // untrusted while paused, so this shouldn't advance then either.
            if (isClosed) {
              eyesOpenSinceRef.current = null;
            } else if (eyesOpenSinceRef.current === null) {
              eyesOpenSinceRef.current = now;
            }

            // Read the previous frame's flag before overwriting it, so a
            // microsleep event is logged once per episode (the moment it
            // starts), not on every frame it continues. microsleepJustStarted
            // is also used below to let the very first alert of a microsleep
            // skip the cooldown - see the comment there for why that used to
            // be wrong.
            const wasMicrosleepActive = microsleepActiveRef.current;
            microsleepActiveRef.current = microsleepTrackerRef.current.update(isClosed, now);
            setMicrosleepActive(microsleepActiveRef.current);
            if (handleMicrosleepTransition(wasMicrosleepActive, microsleepActiveRef.current)) {
              microsleepJustStarted = true;
              recordSessionEvent("microsleep", Date.now());
            }
          }
          setBlinksPerMinute(blinkDetectorRef.current.getBlinksPerMinute(now));

          // Rounded before setState so React's Object.is bailout actually skips a
          // re-render when nothing meaningfully changed, instead of a fresh float
          // (which can differ by a tiny fraction frame-to-frame) always re-rendering.
          const blinkQualitySnapshot = blinkQualityRef.current.getSnapshot(now);
          const roundedAvgBlinkDurationMs =
            blinkQualitySnapshot.avgBlinkDurationMs == null
              ? null
              : Math.round(blinkQualitySnapshot.avgBlinkDurationMs);
          setAvgBlinkDurationMs(roundedAvgBlinkDurationMs);
          setHasEnoughBlinkData(blinkQualitySnapshot.hasEnoughData);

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
          setYawnsInWindowCount(yawnsInWindow);
          setFatigueScore(smoothedScore);
          // Kept as a local variable (not just React state) so the alert
          // check right below always sees this frame's value immediately -
          // setFatigueState() is async and wouldn't be readable yet.
          const currentFatigueState = getFatigueState(smoothedScore, microsleepActiveRef.current);
          fatigueStateRef.current = currentFatigueState;
          setFatigueState(currentFatigueState);

          // --- Distraction / attention: yaw+pitch vs. calibrated baseline ---
          // Calibration being done is already guaranteed by the outer gate
          // this whole section now lives inside - skipped entirely while a
          // microsleep is active, though: eyes-closed drowsiness logic takes
          // priority, so the distraction state machine is simply frozen (not
          // evaluated) for frames like that, rather than racing it for the
          // same "what's wrong right now" slot.
          if (!microsleepActiveRef.current) {
            if (currentPitch !== null && currentYaw !== null) {
              const yawBaselineForAttention = manualYawBaselineRef.current ?? 0;
              const pitchBaselineForAttention = manualPitchBaselineRef.current ?? 0;
              const attentionResult = distractionDetectorRef.current.update({
                yawOffsetDeg: currentYaw - yawBaselineForAttention,
                pitchDropDeg: pitchBaselineForAttention - currentPitch,
                faceDetected: true,
                nowMs: now,
              });
              distractionResultRef.current = attentionResult;
              if (attentionResult.status !== attentionStatusRef.current) {
                attentionStatusRef.current = attentionResult.status;
                setAttentionStatus(attentionResult.status);
              }
              handleAttentionTransitions(attentionResult, now, currentFatigueState !== "Alert");

              // --- Eye-break reminder: only while enabled and not in Driver
              // mode (there is no flag for either inside eyeBreak.js itself -
              // simply not calling update() is what pauses it, same as
              // document.hidden already pauses every detector for free).
              if (eyeBreakRemindersEnabledRef.current && !isDriverModeRef.current) {
                const eyeBreakResult = eyeBreakSchedulerRef.current.update({
                  nowMs: now,
                  faceDetected: true,
                  attentionStatus: attentionResult.status,
                  yawOffsetDeg: currentYaw - yawBaselineForAttention,
                  pitchDropDeg: pitchBaselineForAttention - currentPitch,
                });
                handleEyeBreakTransitions(eyeBreakResult, now);
              } else {
                eyeBreakPromptVisibleRef.current = false;
                refreshNextEyeBreakText({ calibrated: true, driverMode: isDriverModeRef.current });
              }
            }
          }

          // --- Fatigue forecast: fit a trend line to the smoothed score, and
          // warn before High if it's genuinely rising (see utils/forecast.js).
          // Calibration being done is already guaranteed by the outer gate -
          // unlike distraction above, this keeps running straight through a
          // microsleep, since the trend itself doesn't stop being real just
          // because the eyes are briefly closed for a couple of seconds.
          {
            const forecast = forecasterRef.current.update(smoothedScore, now);
            const forecastReady = forecasterRef.current.isReady(now);
            // Once already in High fatigue, a "time to reach High" projection
            // is moot - say so plainly instead of showing a stale/confusing
            // trend read. Below 1 minute, "~0 min" would misleadingly read as
            // "no time left" rather than "almost there" - "imminent" instead.
            const nextForecastText =
              currentFatigueState === "High fatigue"
                ? "Already in High fatigue"
                : !forecastReady
                ? "Gathering data…"
                : forecast.trend === "rising"
                ? forecast.minutesToHigh != null
                  ? forecast.minutesToHigh < 1
                    ? "High fatigue imminent"
                    : `Rising (High in ~${Math.round(forecast.minutesToHigh)} min)`
                  : "Stable"
                : forecast.trend === "falling"
                ? "Falling"
                : "Stable";
            setForecastText((prev) => (prev === nextForecastText ? prev : nextForecastText));
            const minutesToHighForDisplay = forecastReady ? forecast.minutesToHigh : null;
            setLiveForecast(forecastReady ? forecast : null);

            resolvePendingForecastWarnings(currentFatigueState, now);
            handleForecastWarning(
              currentFatigueState,
              minutesToHighForDisplay,
              now,
              Date.now(),
              currentFatigueState !== "Alert" || microsleepHoldPhaseRef.current !== null
            );
          }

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
              recordSessionEvent("alert", Date.now());

              // Mild still plays its own one-shot note here, exactly as
              // before. High fatigue/microsleep's sound is the continuous
              // alarm below instead - it must not wait for this cooldown
              // (otherwise a sustained danger would stay silent for up to a
              // minute at a time), so it's handled separately, unconditionally,
              // every frame.
              if (currentFatigueState === "Mild fatigue") {
                if (soundEnabledRef.current && audioContextRef.current && masterGainRef.current) {
                  playMildAlert(audioContextRef.current, masterGainRef.current);
                }
                if (soundEnabledRef.current && voiceAlertsEnabledRef.current) {
                  voiceAnnouncerRef.current?.announceMild(now);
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
                  body: isDriverModeRef.current
                    ? microsleepActiveRef.current
                      ? "Microsleep detected — pull over immediately and park safely."
                      : "High fatigue detected — pull over at the next safe stop and rest."
                    : microsleepActiveRef.current
                    ? "Microsleep detected"
                    : "High fatigue detected",
                });
              }
            }
          }

          // --- Recovery voice announcement (High fatigue -> back to Alert) ---
          // Purely observes currentFatigueState's own transitions - nothing
          // here computes or changes the fatigue score/state itself. Fires
          // once per episode (latches true the moment High is seen, fires
          // and resets the moment Alert is reached again), so a session that
          // dips High -> Mild -> Alert still gets exactly one "Welcome back".
          if (currentFatigueState === "High fatigue") {
            wasHighFatigueRef.current = true;
          } else if (currentFatigueState === "Alert" && wasHighFatigueRef.current) {
            wasHighFatigueRef.current = false;
            if (soundEnabledRef.current && voiceAlertsEnabledRef.current) {
              voiceAnnouncerRef.current?.announceRecovery(now);
            }
          }

          // --- The looping alarm (High fatigue / microsleep) ------------------
          // Independent of the cooldown tracker above (which still only
          // throttles session recording/notifications to once per 60s) - a
          // continuous danger alarm must start the instant High fatigue
          // begins and keep ringing through it, not wait for a cooldown
          // window. See decideAlarmAction's own comment for the exact rules;
          // this just stores its returned sticky flags back into their refs
          // and acts on its decision. navigator.vibrate is handled entirely
          // inside the alarm controller now (repeating while it rings,
          // cancelled when it stops), not here.
          const eyesOpenDurationMs =
            eyesOpenSinceRef.current === null ? 0 : now - eyesOpenSinceRef.current;
          const alarmDecision = decideAlarmAction({
            fatigueState: currentFatigueState,
            microsleepActive: microsleepActiveRef.current,
            eyesOpenDurationMs,
            isRinging: alarmControllerRef.current?.isRinging() ?? false,
            ringingForMicrosleep: ringingForMicrosleepRef.current,
            silenced: alarmSilencedRef.current,
            soundEnabled: soundEnabledRef.current,
            isSnoozed: alertCooldownTrackerRef.current.isSnoozed(now),
          });
          ringingForMicrosleepRef.current = alarmDecision.ringingForMicrosleep;
          alarmSilencedRef.current = alarmDecision.silenced;
          if (alarmDecision.action === "start") {
            startAlarm();
          } else if (alarmDecision.action === "stop") {
            stopAlarm();
          }

          // --- Session recording: cheap every frame; only touches chart
          // state roughly every SAMPLE_INTERVAL_MS (see recordFrame's comment
          // in session.js) so the 30fps loop above is never slowed down by a
          // chart re-render. Date.now() is used here (not `now`/performance.now())
          // because sessions need real calendar timestamps for display.
          //
          // Calibration being done is already guaranteed by the outer gate -
          // this only additionally needs the session to still be active
          // (otherwise "Stop session" wouldn't actually stop recording while
          // the camera/detection loop keeps running). Recording frames before
          // calibration finished used to let samples/events land in the
          // recorder (and then in liveChartSamples/currentSummary) while
          // sessionStartTime was still null, which is exactly how a sample's
          // raw epoch timestamp ended up formatted as if it were an elapsed
          // duration, and how secondsAlert/Mild/High could already be
          // nonzero while the Duration card still read 0.
          if (sessionActiveRef.current) {
            const newSample = sessionRecorderRef.current.recordFrame({
              nowMs: Date.now(),
              score: smoothedScore,
              perclos: currentPerclos,
              ear: avgEAR,
              bpm: blinkDetectorRef.current.getBlinksPerMinute(now),
              avgBlinkMs: blinkQualitySnapshot.hasEnoughData ? roundedAvgBlinkDurationMs : 0,
              fatigueState: currentFatigueState,
              // Always true here - this whole branch only runs when a face was
              // found this frame (see the `else` below). Passed explicitly so
              // recordFrame can never silently treat a future "no face" call
              // path as a real 0 score (see its comment in session.js).
              faceDetected: true,
              // Set synchronously earlier this same frame by the distraction
              // block above - feeds session.js's secondsFocused accumulator.
              attentionStatus: attentionStatusRef.current,
            });
            if (newSample) {
              setLiveChartSamples(sessionRecorderRef.current.getLiveWindow(Date.now()));
              setCurrentSummary(
                sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current).summary
              );
            }
          }
        } else {
          setBlinksPerMinute(0);
          setAvgBlinkDurationMs(null);
          setHasEnoughBlinkData(false);
          setPerclos(null);
          setYawnsInWindowCount(0);
          setFatigueScore(null);
          fatigueStateRef.current = null;
          setFatigueState(null);
          microsleepActiveRef.current = false;
          setMicrosleepActive(false);
        }
      } else {
        // No face this frame: don't update the fatigue score, just flag it.
        setFaceDetected(false);

        const now = performance.now();
        if (noFaceSinceRef.current === null) {
          noFaceSinceRef.current = now;
        } else if (now - noFaceSinceRef.current > NO_FACE_TIMEOUT_MS) {
          setCameraState("no-face");
        }
        // Auto-end: a SEPARATE, much longer timeout from the 6s UI-state
        // one above - 0 means "Off" (see SettingsDrawer). Ends the session
        // using the LAST face-present moment (noFaceSinceRef.current
        // itself, performance.now()-based) as the end time, converted to
        // Date.now()'s epoch since handleStopSession/session.js use real
        // calendar timestamps - so a long away period is never logged as
        // "still active" the whole time.
        const autoEndMs = autoEndSessionMinutesRef.current * 60_000;
        if (
          autoEndMs > 0 &&
          sessionActiveRef.current &&
          noFaceSinceRef.current !== null &&
          now - noFaceSinceRef.current > autoEndMs
        ) {
          handleStopSession(Date.now() - (now - noFaceSinceRef.current));
          setSessionDiscardedNotice(
            `Session ended automatically after ${autoEndSessionMinutesRef.current} min away.`
          );
          setTimeout(() => setSessionDiscardedNotice(""), 4_000);
        }

        // "Away" only engages once a real session is running - same gate
        // as the face-found distraction block above.
        if (isMonitoringActive(calibrationStatusRef.current)) {
          const attentionResult = distractionDetectorRef.current.update({
            faceDetected: false,
            nowMs: now,
          });
          distractionResultRef.current = attentionResult;
          if (attentionResult.status !== attentionStatusRef.current) {
            attentionStatusRef.current = attentionResult.status;
            setAttentionStatus(attentionResult.status);
          }
          handleAttentionTransitions(attentionResult, now, fatigueStateRef.current !== "Alert");

          if (eyeBreakRemindersEnabledRef.current && !isDriverModeRef.current) {
            const eyeBreakResult = eyeBreakSchedulerRef.current.update({
              nowMs: now,
              faceDetected: false,
              attentionStatus: attentionResult.status,
            });
            handleEyeBreakTransitions(eyeBreakResult, now);
          } else {
            eyeBreakPromptVisibleRef.current = false;
            refreshNextEyeBreakText({ calibrated: true, driverMode: isDriverModeRef.current });
          }
        }
      }
    }

    start();

    // cleanup: stop the loop, free the model, and stop the camera tracks -
    // runs before every re-run of this effect (Retry) and on unmount
    // (which includes leaving the app view - see App.jsx).
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleTabVisibilityChange);
      // Forces the alarm off on every unmount, Retry, AND React StrictMode's
      // synthetic double-invoke of this effect in dev - stop() is a safe
      // no-op if nothing is ringing, so this never fails even when the
      // alarm was never started this generation. The wake-up loop has its
      // own pending setTimeouts/speechSynthesis state independent of the
      // alarm controller itself, so it needs its own explicit stop here too
      // - otherwise it would keep speaking/beeping after the camera/alarm
      // is gone.
      alarmControllerRef.current?.stop();
      wakeUpLoopRef.current?.stop();
      window.speechSynthesis?.cancel();
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
      if (faceLandmarker) {
        faceLandmarker.close();
        faceLandmarker = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      // Releases the <video> element's reference to the now-stopped stream
      if (videoElement) videoElement.srcObject = null;
    };
    // Deliberately keyed only on cameraAttempt so callback identity changes
    // never tear down and restart the live camera stream or detection loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraAttempt]);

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
      alarmControllerRef.current = createAlarmController(audioContextRef.current, masterGainRef.current);
    }
    if (!voiceAnnouncerRef.current) {
      // Mutes the siren (if it happens to be ringing) while a voice message
      // speaks over it, and restores it once the message ends - the voice
      // and the siren take turns, never overlapping, both always at full
      // volume. voice.js itself knows nothing about Web Audio, it just
      // calls these.
      voiceAnnouncerRef.current = createVoiceAnnouncer({
        driverMode: isDriverModeRef.current,
        onSpeakStart: () => {
          if (alarmControllerRef.current?.isRinging()) alarmControllerRef.current.mute();
        },
        onSpeakEnd: () => {
          if (alarmControllerRef.current?.isRinging()) alarmControllerRef.current.unmute();
        },
      });
    }
    if (!wakeUpLoopRef.current) {
      wakeUpLoopRef.current = createWakeUpLoop({
        speak: ({ onEnd }) => voiceAnnouncerRef.current?.announceWakeUpOnce(performance.now(), { onEnd }),
        playBeeps: (onDone) => playWakeUpBeeps(audioContextRef.current, masterGainRef.current, onDone),
        mute: () => alarmControllerRef.current?.mute(),
        unmute: () => alarmControllerRef.current?.unmute(),
      });
    }
    if (audioContextRef.current.state === "suspended") {
      audioContextRef.current.resume();
    }
  }

  // The only two places anything should touch alarmControllerRef's
  // start/stop - keeping the alarmRinging state mirror (read by the toast's
  // Silence button) from ever drifting out of sync with the controller's
  // real isRinging().
  function startAlarm() {
    if (!alarmControllerRef.current || alarmControllerRef.current.isRinging()) return;
    // A looping alarm while the page is in real fullscreen is exactly the
    // tech-support-scam signature Edge's scareware blocker looks for - drop
    // out of fullscreen (a no-op if not currently in it) the instant the
    // alarm starts, same spirit as never auto-REQUESTING fullscreen above.
    exitFullscreen();
    // ~30% louder in Driver mode only (capped at MASTER_VOLUME_MAX via
    // setMasterVolume's own ceiling, so this can't clip) - restored to the
    // plain alertVolume the moment the ring actually stops, below.
    // isDriverModeRef/alertVolumeRef (not the isDriverMode/alertVolume
    // state directly) because this is called from inside detectFrame's
    // rAF loop, which closes over a stale render otherwise.
    if (masterGainRef.current) {
      const boostedFraction = isDriverModeRef.current
        ? Math.min(1, alertVolumeRef.current * 1.3)
        : alertVolumeRef.current;
      setMasterVolume(masterGainRef.current, boostedFraction);
    }
    alarmControllerRef.current.start({
      onMaxDurationReached: () => {
        // The 2-minute cap ended the ring on its own - without this, the
        // very next frame would see "not ringing, still High fatigue" and
        // immediately start it right back up. Also bounds the Wake-up/beep
        // loop, not just the siren, since it may still be running.
        wakeUpLoopRef.current?.stop();
        window.speechSynthesis?.cancel();
        alarmSilencedRef.current = true;
        setAlarmRinging(false);
      },
    });
    setAlarmRinging(true);
    // Voice, once per NEW ring start (this function already no-ops while
    // already ringing, above) - not every frame, the way the siren itself
    // keeps going. A microsleep starts the repeating "Wake up! -> beep
    // beep -> ..." loop (see utils/wakeUpLoop.js) instead of a single
    // announcement; it keeps running on its own until the eyes reopen or
    // Silence is pressed (see the microsleep-recovery transition below and
    // handleSilence/stopAlarm). When voice alerts are off, this whole
    // block is skipped and the siren above rings on its own, unchanged.
    if (soundEnabledRef.current && voiceAlertsEnabledRef.current) {
      if (microsleepActiveRef.current) {
        wakeUpLoopRef.current?.start();
      } else {
        voiceAnnouncerRef.current?.announceHigh(performance.now());
      }
    }
  }
  function stopAlarm() {
    if (!alarmControllerRef.current?.isRinging()) return;
    wakeUpLoopRef.current?.stop();
    window.speechSynthesis?.cancel();
    alarmControllerRef.current.stop();
    setAlarmRinging(false);
    // Undo startAlarm's own Driver-mode boost above, so the next ordinary
    // sound (a Mild chime, Test sound, ...) plays back at the plain
    // user-set volume again, not the boosted one.
    if (masterGainRef.current) {
      setMasterVolume(masterGainRef.current, alertVolumeRef.current);
    }
  }

  // Turning on the camera is already a user gesture (a click), so this is
  // also where audio gets unlocked - one click instead of two separate
  // "Turn on camera" / "Enable alerts" buttons.
  function handleTurnOnCamera() {
    unlockAudio();
    // Browsers block speech synthesis before a user gesture - this click
    // is the first guaranteed one, same reasoning unlockAudio() itself
    // already follows for the AudioContext.
    voiceAnnouncerRef.current?.prime();
    // A fresh camera start must never inherit a previous session's score/
    // state/alarm - see resetDetectionState's own comment.
    resetDetectionState();
    setCameraAttempt((n) => n + 1);
  }

  // Retry after denied/error: just another attempt - the effect's own
  // cleanup (from the previous failed attempt) runs first automatically.
  function handleRetryCamera() {
    setCameraAttempt((n) => n + 1);
  }

  // Stops all tracks, stops detection (via the camera effect's cleanup,
  // triggered by resetting cameraAttempt to 0), ends and saves the current
  // session if one had actually started, and returns to idle - including
  // resetting calibration, so turning the camera back on always asks to
  // recalibrate instead of silently reusing stale thresholds.
  // Stops and saves the in-progress session without touching the camera -
  // its own function so the Live view's control bar can offer "Stop
  // session" as a separate action from "Turn off camera" (same save
  // behavior either way; handleTurnOffCamera below still calls this too,
  // so turning the camera off always safely closes out a session first).
  // `endAtMs` lets a caller backdate when the session actually ended (the
  // auto-end-after-no-face check above passes the last-face-present
  // moment, not the instant the timeout fired) - every other call site
  // omits it and gets the normal "right now" behavior.
  function handleStopSession(endAtMs) {
    // Stopping the session doesn't turn off the camera/detection loop, so
    // without this the alarm would just restart on the very next frame if
    // fatigue is still High - silence it for the rest of this episode, same
    // as the explicit Silence button.
    stopAlarm();
    alarmSilencedRef.current = true;

    if (!sessionActiveRef.current) return;
    const nowMs = endAtMs ?? Date.now();
    // Flush any still-open distraction/away episode so it's captured in
    // the final snapshot, instead of silently dropped because it never
    // got an end timestamp.
    if (distractionResultRef.current.status !== "focused") {
      sessionRecorderRef.current.endDistractionEpisode(nowMs);
    }
    sessionRecorderRef.current.stop(nowMs);
    const finalSnapshot = sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current);
    persistSessionIfWorthKeeping(finalSnapshot, nowMs);
    setSessionActive(false);
    // Freeze the displayed summary at the exact numbers just saved - the
    // once-a-second refresh above stops the instant sessionActive flips, so
    // without this the Duration/donut could be left showing whatever they
    // last read up to ~1s before this precise stop moment.
    setCurrentSummary(finalSnapshot.summary);
  }

  // Sign out: stop and save any running session FIRST (same path as the
  // Stop-session button - safe to call unconditionally, it's a no-op if
  // nothing's active), then clear identity, then return to the landing
  // page via the usual onExit (App.jsx's goToLanding).
  function handleSignOut() {
    handleStopSession();
    signOut();
    onExit();
  }

  // Resets every piece of per-session detection/scoring/alert state back to
  // its uncalibrated defaults - calibration status, EAR threshold/baselines,
  // every detector/tracker, the fatigue score/state, the forecaster, the
  // eye-break scheduler, the distraction detector, any ringing alarm, and
  // all the live readouts. Called from camera turn-off, camera turn-on, AND
  // calibration start, so neither a fresh camera session nor a mid-session
  // recalibration can ever inherit a previous session's score/state/alarm -
  // see monitoring.js's own comment on why nothing may compute/display any
  // of this again until a NEW calibration actually finishes (detectFrame's
  // own calibration-done branch rebuilds the calibration-dependent pieces a
  // second time at that point, which is harmless, just redundant).
  function resetDetectionState() {
    calibrationStatusRef.current = "idle";
    setCalibrationStatus("idle");
    earThresholdRef.current = EAR_THRESHOLD;
    manualPitchBaselineRef.current = null;
    manualYawBaselineRef.current = null;
    blinkDetectorRef.current = createBlinkDetector();
    blinkQualityRef.current = createBlinkQualityTracker();
    yawnDetectorRef.current = createYawnDetector();
    headNodDetectorRef.current = createHeadNodDetector();
    perclosTrackerRef.current = createPerclosTracker();
    microsleepTrackerRef.current = createMicrosleepTracker();
    fatigueScoreRef.current = 0;
    fatigueStateRef.current = "Alert";
    ringingForMicrosleepRef.current = false;
    wasHighFatigueRef.current = false;
    // Silences any alarm still ringing from the session this is resetting
    // out of - critical for the calibration-start call site, where
    // recalibrating mid-session must not leave a High-fatigue alarm ringing
    // through the whole countdown.
    stopAlarm();
    alarmSilencedRef.current = false;
    // Full reset to uncalibrated defaults, same lifecycle as fatigueScoreRef
    // right above - and clears any still-pending early warnings/cooldown,
    // since the session they'd resolve against is gone.
    forecasterRef.current = createFatigueForecaster();
    pendingForecastWarningsRef.current = [];
    lastEarlyWarningAtMsRef.current = -Infinity;
    prevMinutesToHighRef.current = null;
    setForecastText("Gathering data…");
    setLiveForecast(null);
    setForecastWarning(null);
    eyesOpenSinceRef.current = null;

    // Full reset, same lifecycle as the other detectors above - the next
    // real construction happens once calibration finishes again (see
    // detectFrame's calibration-done branch).
    eyeBreakSchedulerRef.current = createEyeBreakScheduler({
      intervalMs: eyeBreakIntervalMinutes * 60_000,
    });
    eyeBreakPromptVisibleRef.current = false;
    setEyeBreakPromptState(null);
    setEyeBreakVerifiedSeconds(0);
    setNextEyeBreakText("—");

    // Full reset to uncalibrated defaults, mirroring manualPitchBaselineRef/
    // headNodDetectorRef above - attentionStatusRef is reset too so the
    // change-guard in detectFrame doesn't swallow the very next frame's
    // (correct) "focused" state as a no-op.
    distractionDetectorRef.current = createDistractionDetector();
    distractionResultRef.current = {
      status: "focused",
      justEnteredDistracted: false,
      justEnteredAway: false,
      justExited: false,
    };
    attentionStatusRef.current = "focused";
    setAttentionStatus("focused");
    clearAttentionRecoveryTimer();
    setAttentionBanner(null, false);
    clearFatigueRecoveryTimer();
    setMicrosleepPhase(null);
    setLiveDistractionEpisodes([]);

    // Reset the live readouts too, so going idle then live again (or
    // recalibrating mid-session) doesn't briefly flash stale numbers left
    // over from the previous camera session/calibration.
    setEar(0);
    setMar(0);
    setPitch(0);
    setYaw(0);
    setBlinksPerMinute(0);
    setFaceDetected(false);
    setPerclos(0);
    setMicrosleepActive(false);
    setFatigueScore(0);
    setFatigueState("Alert");
  }

  function handleTurnOffCamera() {
    handleStopSession();

    setCameraAttempt(0);
    setCameraState("idle");
    setCameraErrorMessage(null);
    setIsPermissionDenied(false);

    resetDetectionState();
  }

  function handleStartCalibration() {
    unlockAudio();
    // Reset FIRST, before touching calibrationSessionRef/status below - a
    // mid-session recalibration must immediately drop any stale score/
    // state/alarm from the PREVIOUS calibration, not carry it through the
    // new countdown (see resetDetectionState's own comment).
    resetDetectionState();
    calibrationSessionRef.current = createCalibrationSession();
    calibrationStatusRef.current = "running";
    setCalibrationStatus("running");
  }

  function handleEnableNotifications() {
    if (typeof Notification === "undefined") return;
    Notification.requestPermission().then(setNotificationPermission);
  }

  function handleSnooze() {
    const nowMs = performance.now();
    alertCooldownTrackerRef.current.snooze(nowMs);
    // "Snooze" means "leave me alone" across the board - also silences
    // distraction/away toasts+chimes for the same window, not just fatigue.
    distractionCooldownTrackerRef.current.snooze(nowMs);
    // Quiets it immediately - the snooze window itself (checked via
    // isSnoozed in decideAlarmAction) already prevents it restarting for
    // the next 5 minutes, so alarmSilencedRef doesn't need to be touched
    // here too.
    stopAlarm();
  }

  // The toast's visible "Silence" button - stops the alarm right away and
  // suppresses it for the rest of THIS episode (re-arms automatically once
  // fatigueState drops below High - see decideAlarmAction).
  function handleSilence() {
    stopAlarm();
    alarmSilencedRef.current = true;
  }

  // DistractionToast's own Dismiss button - clears the display state
  // (including any active ALERT_RECOVERY_HOLD_MS linger); the episode itself
  // (session recording) keeps tracking independently.
  function handleDismissAttentionAlert() {
    clearAttentionRecoveryTimer();
    setAttentionBanner(null, false);
  }

  // Dismisses the active fatigue/microsleep toast (including any active or
  // recovered post-microsleep hold timer) without affecting detection.
  function handleDismissFatigueAlert() {
    clearFatigueRecoveryTimer();
    setMicrosleepPhase(null);
  }

  // ForecastToast's own Dismiss button - just clears the display state; the
  // pending hit/miss tracking (pendingForecastWarningsRef) keeps resolving
  // independently of whether the toast is currently visible, same
  // relationship handleDismissAttentionAlert has with its own episode above.
  function handleDismissForecastWarning() {
    setForecastWarning(null);
  }

  // Plays a short preview so the user can judge the volume slider. Also
  // unlocks audio, so this button works even if audio somehow isn't
  // unlocked yet - a button click is a user gesture too.
  function handleTestSound() {
    unlockAudio();
    playTestSound(audioContextRef.current, masterGainRef.current, alarmControllerRef.current);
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

  // Flips the EFFECTIVE voice-alerts value (see voiceAlertsEnabled's own
  // comment below) and, from that point on, pins it as an explicit choice
  // that no longer follows isDriverMode in either view.
  function handleToggleVoiceAlerts() {
    setVoiceAlertsUserChoice((prev) => {
      const prevEffective = prev === null ? isDriverMode : prev;
      const next = !prevEffective;
      writeStoredBooleanSafe(VOICE_ALERTS_ENABLED_STORAGE_KEY, next);
      return next;
    });
  }

  function handleToggleEyeBreakReminders() {
    setEyeBreakRemindersEnabled((prev) => {
      const next = !prev;
      writeStoredBooleanSafe(EYE_BREAK_ENABLED_STORAGE_KEY, next);
      return next;
    });
  }

  // Changing the interval rebuilds the scheduler with the new interval
  // (restarting the current count from 0) rather than rescaling it in
  // place - same "settings change rebuilds the detector" approach as
  // calibration/handleRestartSession above.
  function handleEyeBreakIntervalChange(event) {
    const next = Number(event.target.value);
    setEyeBreakIntervalMinutes(next);
    writeStoredNumberSafe(EYE_BREAK_INTERVAL_MINUTES_STORAGE_KEY, next);
    eyeBreakSchedulerRef.current = createEyeBreakScheduler({ intervalMs: next * 60_000 });
    eyeBreakPromptVisibleRef.current = false;
    setEyeBreakPromptState(null);
    setEyeBreakVerifiedSeconds(0);
  }

  // 0 means "Off" - see the auto-end check in detectFrame's no-face branch.
  function handleAutoEndSessionMinutesChange(event) {
    const next = Number(event.target.value);
    setAutoEndSessionMinutes(next);
    writeStoredNumberSafe(AUTO_END_MINUTES_STORAGE_KEY, next);
  }

  // The Driver mode toolbar button's handler - shows the one-time safety
  // notice first if it hasn't been acknowledged yet, otherwise enters
  // straight away.
  function handleEnterDriverMode() {
    setDriverSetupModalOpen(true);
  }

  function handleStartDriverFromModal(details) {
    if (details?.driverName) setDriverName(details.driverName);
    if (details?.tripType) setTripType(details.tripType);
    writeStoredBooleanSafe(DRIVER_MODE_ACKNOWLEDGED_STORAGE_KEY, true);
    setDriverSetupModalOpen(false);
    setIsDriverMode(true);
    if (cameraAttempt === 0) {
      handleTurnOnCamera();
    }
  }

  function handleAcknowledgeDriverMode() {
    writeStoredBooleanSafe(DRIVER_MODE_ACKNOWLEDGED_STORAGE_KEY, true);
    setDriverModeAckOpen(false);
    setIsDriverMode(true);
    // Only ever set by the fresh #drive-entry mount effect above - the
    // sidebar/control-bar path never touches this ref, so this stays a
    // no-op there, same as before.
    if (pendingDriverAutoStartRef.current) {
      pendingDriverAutoStartRef.current = false;
      handleTurnOnCamera();
    }
  }

  function handleCancelDriverModeAck() {
    setDriverModeAckOpen(false);
    // Declining the safety notice on a fresh #drive visit leaves nothing
    // to fall back to (no dashboard session was ever running) - return
    // all the way home instead of stranding the user on Driver mode's
    // dark backdrop with no way forward. The sidebar/control-bar path
    // never sets this ref, so it keeps today's "just closes the modal"
    // behavior unchanged.
    if (pendingDriverAutoStartRef.current) {
      pendingDriverAutoStartRef.current = false;
      setIsDriverMode(false);
      onExit();
    }
  }

  // DriverMode.jsx's own Exit button/Esc/swipe-down/long-press, plus the
  // fullscreenchange listener above, all funnel through this one setter -
  // the <video>/<canvas> are never touched, so the normal view reappears
  // exactly as it was, with no camera restart or recalibration.
  function handleExitDriverMode() {
    setIsDriverMode(false);
  }

  // Shows/hides the Performance debug panel. Not saved to localStorage
  // (unlike the toggles above) - it's a one-off debug view, so it's fine
  // for it to reset back to hidden on the next page load.
  function handleToggleShowPerformancePanel() {
    setShowPerformancePanel((prev) => !prev);
  }

  // Resets the in-progress session's stats/chart back to empty without
  // touching the camera or calibration - for resetting mid-monitoring.
  function handleRestartSession() {
    // A fresh session starts with a clean slate for the alarm too.
    alarmSilencedRef.current = false;
    // Also reset the live detectors/counters - without this, the HUD chip's
    // blink/yawn/nod counts (and their underlying detector state) kept
    // counting straight through the restart, while Analytics' own counts
    // (reset by beginSessionRecording below) went back to 0 - the two
    // readouts would permanently disagree for the rest of the session.
    // Rebuilt with the SAME calibrated threshold/baseline (this is a
    // restart, not a recalibration - compare handleTurnOffCamera, which
    // resets all the way back to the uncalibrated defaults instead).
    blinkDetectorRef.current = createBlinkDetector({ threshold: earThresholdRef.current });
    blinkQualityRef.current = createBlinkQualityTracker();
    yawnDetectorRef.current = createYawnDetector();
    headNodDetectorRef.current = createHeadNodDetector({ initialBaseline: manualPitchBaselineRef.current });
    setBlinksPerMinute(0);
    setAvgBlinkDurationMs(null);
    setHasEnoughBlinkData(false);

    // Resets the detector/counters, same as above, but keeps the
    // calibrated baseline (manualYawBaselineRef is untouched) - this is a
    // restart, not a recalibration, same distinction as headNodDetectorRef
    // above.
    distractionDetectorRef.current = createDistractionDetector();
    distractionResultRef.current = {
      status: "focused",
      justEnteredDistracted: false,
      justEnteredAway: false,
      justExited: false,
    };
    attentionStatusRef.current = "focused";
    setAttentionStatus("focused");
    clearAttentionRecoveryTimer();
    setAttentionBanner(null, false);
    clearFatigueRecoveryTimer();
    setMicrosleepPhase(null);

    // Same restart-not-recalibration treatment as distractionDetectorRef
    // above - keeps the calibrated interval setting, just restarts the
    // count from 0.
    eyeBreakSchedulerRef.current = createEyeBreakScheduler({
      intervalMs: eyeBreakIntervalMinutesRef.current * 60_000,
    });
    eyeBreakPromptVisibleRef.current = false;
    setEyeBreakPromptState(null);
    setEyeBreakVerifiedSeconds(0);

    beginSessionRecording(Date.now());
  }

  // The actual value the Voice alerts switch shows/acts on - see
  // voiceAlertsUserChoice's own comment above for the tri-state logic.
  const voiceAlertsEnabled = voiceAlertsUserChoice === null ? isDriverMode : voiceAlertsUserChoice;
  // useEffect (not a plain assignment) because this needs to run on every
  // render where the computed value actually changed, same as every other
  // ref-mirroring effect in this file - see voiceAlertsEnabledRef's own
  // comment for why detectFrame needs the ref, not this variable directly.
  useEffect(() => {
    voiceAlertsEnabledRef.current = voiceAlertsEnabled;
  }, [voiceAlertsEnabled]);

  const scorePercent = Math.round(fatigueScore);
  // Which color the fatigue text/bar/ring should be, expressed as a CSS
  // class (see .fatigue-state-* in App.css) instead of an inline style -
  // the colors themselves live in App.css and must be kept in sync with
  // STATE_COLORS_LIGHT/DARK (used by the charts), noted there.
  const fatigueStateClass =
    fatigueState === "High fatigue"
      ? "fatigue-state-high"
      : fatigueState === "Mild fatigue"
      ? "fatigue-state-mild"
      : "fatigue-state-alert";
  // Duration is active MONITORING time (seconds actually spent in a fatigue
  // state), not wall-clock time - refreshed live by the once-a-second effect
  // above (and frozen at the exact saved numbers by handleStopSession).
  // This is what makes it always equal the donut's own three segments, and
  // keeps hidden-tab time from counting as time "in" a fatigue state.
  // History keeps showing wall-clock duration for a finished session - see
  // getSessionDurationSeconds in HistoryTab.jsx.
  const activeDurationSeconds =
    currentSummary.secondsAlert + currentSummary.secondsMild + currentSummary.secondsHigh;

  // PDF session report for the CURRENT (possibly still-running) session.
  // Reads the FULL snapshot (every sample/event so far, not the trailing
  // liveChartSamples window AnalyticsPanel renders from) so the report
  // covers the whole session - only `activeDurationSeconds` above, already
  // computed, is passed through as-is so the PDF's header always matches
  // this view's own Duration card exactly. Read-only: nothing here mutates
  // sessionRecorderRef or any detection/scoring/alert state.
  const { downloadReport: downloadLiveReport, isGenerating: isGeneratingLiveReport } = useReportDownload();
  function handleDownloadLiveReport() {
    const snapshot = sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current);
    downloadLiveReport(
      {
        ...snapshot,
        driverName: driverNameRef.current || undefined,
        tripType: tripTypeRef.current || undefined,
      },
      activeDurationSeconds
    );
  }

  // CSV export for the current (possibly still-running) session - the
  // Session analytics page's own export button, alongside the PDF one
  // above. Reuses buildSessionCsv/downloadTextFile exactly as
  // HistoryTab.jsx does for a past session - no new export logic.
  function handleExportLiveCsv() {
    const snapshot = sessionRecorderRef.current.getSnapshot(currentSessionIdRef.current);
    const csv = buildSessionCsv(snapshot);
    const dateStamp = new Date(snapshot.startTime ?? Date.now()).toISOString().slice(0, 19).replace(/[:T]/g, "-");
    downloadTextFile(`webvision-session-${dateStamp}.csv`, csv);
  }

  // --- Alert toast bookkeeping ---
  // Tracks the last active fatigue/microsleep state so active/recovery holds
  // (or exit animation) never lose which alert fired when live fatigueState
  // returns to "Alert".
  const [lastAlertContent, setLastAlertContent] = useState(() => ({
    state: fatigueState,
    microsleep: microsleepActive,
  }));
  const fatiguePresentation = resolveFatigueBannerPresentation({
    calibrationStatus,
    fatigueState,
    lastAlertContent,
    microsleepHoldPhase,
  });
  const alertBannerOpen = fatiguePresentation.open;
  if (
    isMonitoringActive(calibrationStatus) &&
    Boolean(fatigueState) &&
    fatigueState !== "Alert" &&
    microsleepHoldPhase === null &&
    (fatigueState !== lastAlertContent.state || microsleepActive !== lastAlertContent.microsleep)
  ) {
    setLastAlertContent({ state: fatigueState, microsleep: microsleepActive });
  }

  // Bundled into one object instead of ~13 individual props - SettingsDrawer
  // now opens from the Live view's control bar (see ControlBar.jsx), not
  // the header, so this has to pass through CameraStage on its way there.
  const settingsProps = {
    soundEnabled,
    onToggleSound: handleToggleSound,
    notificationsEnabled,
    onToggleNotifications: handleToggleNotifications,
    notificationPermission,
    onEnableNotifications: handleEnableNotifications,
    alertVolume,
    onVolumeChange: handleVolumeChange,
    onTestSound: handleTestSound,
    voiceAlertsEnabled,
    onToggleVoiceAlerts: handleToggleVoiceAlerts,
    eyeBreakRemindersEnabled,
    onToggleEyeBreakReminders: handleToggleEyeBreakReminders,
    eyeBreakIntervalMinutes,
    onEyeBreakIntervalChange: handleEyeBreakIntervalChange,
    autoEndSessionMinutes,
    onAutoEndSessionMinutesChange: handleAutoEndSessionMinutesChange,
    showPerformancePanel,
    onToggleShowPerformancePanel: handleToggleShowPerformancePanel,
    onRecalibrate: handleStartCalibration,
    canRecalibrate: cameraState === "live" && calibrationStatus === "done",
    onClearHistory: handleClearHistory,
  };

  // --- Debug-override display values (see window.__driverModeDebug above) ---
  // Every one of these falls straight through to the real value whenever
  // debugOverride is null (always, outside of a ?debug=1 screenshot run) -
  // only CameraStage's own PROPS are substituted here, never fatigueState/
  // attentionAlertType/lastAlertContent themselves, so session recording,
  // alert cooldowns, and every other piece of real logic keep reading the
  // genuine values regardless.
  const effectiveFatigueState = debugOverride?.fatigueState ?? fatigueState;
  const effectiveFatigueStateClass = debugOverride?.fatigueState
    ? debugOverride.fatigueState === "High fatigue"
      ? "fatigue-state-high"
      : debugOverride.fatigueState === "Mild fatigue"
      ? "fatigue-state-mild"
      : "fatigue-state-alert"
    : fatigueStateClass;
  const effectiveScorePercent = debugOverride?.fatigueState
    ? debugOverride.fatigueState === "High fatigue"
      ? 85
      : debugOverride.fatigueState === "Mild fatigue"
      ? 45
      : 10
    : scorePercent;
  const effectiveForecastText = debugOverride?.forecastText ?? forecastText;
  const effectiveForecastWarning =
    debugOverride && "forecastWarning" in debugOverride ? debugOverride.forecastWarning : forecastWarning;
  const effectiveAttentionAlertType =
    debugOverride && "attentionAlertType" in debugOverride ? debugOverride.attentionAlertType : attentionAlertType;
  const effectiveAttentionRecovered =
    debugOverride && "attentionAlertType" in debugOverride
      ? Boolean(debugOverride.attentionRecovered)
      : attentionRecovered;
  // When ?debug=1 overrides calibrationStatus without overriding fatigueState,
  // still evaluate resolveFatigueBannerPresentation so triggerMicrosleepTransition
  // exercises the real two-stage microsleep hold timers. Production leaves
  // debugOverride === null, so real fatiguePresentation passes straight through.
  const debugFatiguePresentation =
    debugOverride && !("fatigueState" in debugOverride) && "calibrationStatus" in debugOverride
      ? resolveFatigueBannerPresentation({
          calibrationStatus: debugOverride.calibrationStatus,
          fatigueState,
          lastAlertContent:
            fatigueState !== "Alert" ? { state: fatigueState, microsleep: microsleepActive } : lastAlertContent,
          microsleepHoldPhase,
        })
      : null;
  const effectiveAlertBannerOpen =
    debugOverride && "fatigueState" in debugOverride
      ? debugOverride.fatigueState !== "Alert" || Boolean(debugOverride.fatigueRecovered)
      : debugFatiguePresentation
      ? debugFatiguePresentation.open
      : alertBannerOpen;
  const effectiveLastAlertContent =
    debugOverride && "fatigueState" in debugOverride
      ? {
          state: debugOverride.fatigueRecovered ? "High fatigue" : debugOverride.fatigueState,
          microsleep: Boolean(debugOverride.microsleep || debugOverride.fatigueRecovered),
        }
      : debugFatiguePresentation
      ? debugFatiguePresentation.content
      : fatiguePresentation.content;
  const effectiveAlertRecovered =
    debugOverride && "fatigueState" in debugOverride
      ? Boolean(debugOverride.fatigueRecovered)
      : debugFatiguePresentation
      ? debugFatiguePresentation.recovered
      : fatiguePresentation.recovered;
  const effectiveEyeBreakPromptState =
    debugOverride && "eyeBreakState" in debugOverride ? debugOverride.eyeBreakState : eyeBreakPromptState;
  const effectiveEyeBreakVerifiedSeconds =
    debugOverride && "eyeBreakState" in debugOverride ? debugOverride.eyeBreakVerifiedSeconds : eyeBreakVerifiedSeconds;
  const effectiveNextEyeBreakText =
    debugOverride?.eyeBreakNextText ?? nextEyeBreakText;
  // Driver mode's status strip shows exactly one continuous attention
  // word (Focused/Distracted/Away) - when a debug override is forcing
  // attentionAlertType (screenshot runs), mirror it here too (or "focused"
  // during recovered confirmation) so the tile agrees with the HUD state.
  const effectiveAttentionStatus =
    debugOverride && "attentionAlertType" in debugOverride
      ? debugOverride.attentionRecovered
        ? "focused"
        : debugOverride.attentionAlertType ?? "focused"
      : attentionStatus;
  const effectiveCalibrationStatus = debugOverride?.calibrationStatus ?? calibrationStatus;
  const effectiveCalibrationSecondsLeft = debugOverride?.calibrationStatus
    ? debugOverride.calibrationSecondsLeft
    : calibrationSecondsLeft;
  const effectiveSessionStartTime =
    debugOverride?.sessionStartTime ??
    sessionStartTime ??
    (effectiveCalibrationStatus === "done" ? Date.now() - 60000 : null);
  const effectiveLiveEvents = debugOverride?.liveEvents ?? liveEvents;

  return (
    <AppShell
      activePage={activePage}
      onNavigate={setActivePage}
      onOpenSettings={() => setSettingsOpen(true)}
      onOpenDriverMode={handleEnterDriverMode}
      onOpenProfile={() => setActivePage("profile")}
      onSignOut={handleSignOut}
      onCreateAccount={onOpenAuth}
      onLogoClick={onExit}
      isDriverMode={isDriverMode}
      currentUser={currentUser}
      isGuest={isGuest}
    >
      {/* DriverModeAck is its own portal (see that file) - rendered here
          since it can be triggered from the camera toolbar, which can
          exist well before this point in the tree, but it isn't tied to
          CameraStage's own DOM shape at all. */}
      <DriverModeAck
        open={driverModeAckOpen}
        onAcknowledge={handleAcknowledgeDriverMode}
        onDismiss={handleCancelDriverModeAck}
      />
      {/* Settings is now a single controlled drawer, portaled straight to
          document.body (SettingsDrawer.jsx) and rendered once here rather
          than from inside the toolbar - see that file's own comment for
          why this is what makes the old Settings-behind-Analytics bug
          structurally impossible now. */}
      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} {...settingsProps} />
      {/* app-driver-mode's min-height is what makes driver-mode.css's own
          position:fixed overlay/corner-preview rules behave like a true
          full-viewport fixed position despite .page-enter's containing-
          block quirk - see driver-mode.css's own comment for the full
          explanation. */}
      <div className={isDriverMode ? "app app-driver-mode" : "app"}>
        {storageError && <p className="storage-error">{storageError}</p>}

        {/* The Live panel holds the camera/detection UI - it stays mounted
            even while Analytics/History are showing, so the camera and
            detection loop are never interrupted by switching pages. Also
            kept visible while Driver mode is active regardless of which
            tab the user launched Driver mode from. */}
        <div className={activePage === "live" || isDriverMode ? "tab-panel" : "tab-panel tab-panel-hidden"}>
          <div className={!(cameraState === "live" || cameraState === "no-face") ? "live-page-grid live-page-grid-idle" : "live-page-grid"}>
            <LiveLeftColumn
              sessionStartTime={effectiveSessionStartTime}
              sessionActive={sessionActive || effectiveCalibrationStatus === "done"}
              liveChartSamples={liveChartSamples}
              liveEvents={effectiveLiveEvents}
              liveDistractionEpisodes={liveDistractionEpisodes}
              fatigueState={effectiveFatigueState}
              fatigueStateClass={effectiveFatigueStateClass}
              nextEyeBreakText={effectiveNextEyeBreakText}
              eyeBreakProgressPercent={eyeBreakProgressPercent}
            />
            <div className="live-page-center">
              <CameraStage
                cameraState={cameraState}
                cameraErrorMessage={cameraErrorMessage}
                isPermissionDenied={isPermissionDenied}
                onTurnOnCamera={handleTurnOnCamera}
                onRetryCamera={handleRetryCamera}
                onTurnOffCamera={handleTurnOffCamera}
                videoRef={videoRef}
                canvasRef={canvasRef}
                videoFrameRef={videoFrameRef}
                videoWrapperRef={videoWrapperRef}
                onLoadedMetadata={() => {
                  syncVideoAspect();
                  syncCanvasSize();
                }}
                monitoringPaused={monitoringPaused}
                faceDetected={faceDetected}
                fatigueState={effectiveFatigueState}
                fatigueStateClass={effectiveFatigueStateClass}
                scorePercent={effectiveScorePercent}
                sessionStartTime={effectiveSessionStartTime}
                attentionStatus={effectiveAttentionStatus}
                attentionAlertType={effectiveAttentionAlertType}
                attentionRecovered={effectiveAttentionRecovered}
                onDismissAttentionAlert={handleDismissAttentionAlert}
                forecastText={effectiveForecastText}
                forecastWarning={effectiveForecastWarning}
                onDismissForecastWarning={handleDismissForecastWarning}
                eyeBreakPromptState={effectiveEyeBreakPromptState}
                eyeBreakVerifiedSeconds={effectiveEyeBreakVerifiedSeconds}
                onSkipEyeBreak={handleSkipEyeBreak}
                calibrationStatus={effectiveCalibrationStatus}
                calibrationSecondsLeft={effectiveCalibrationSecondsLeft}
                onStartCalibration={handleStartCalibration}
                onRestartSession={handleRestartSession}
                sessionDiscardedNotice={sessionDiscardedNotice}
                alertBannerOpen={effectiveAlertBannerOpen}
                lastAlertContent={effectiveLastAlertContent}
                alertRecovered={effectiveAlertRecovered}
                onDismissAlert={handleDismissFatigueAlert}
                currentBreakTip={currentBreakTip}
                driverHighTip={driverHighTip}
                onSnooze={handleSnooze}
                snoozeSecondsLeft={snoozeSecondsLeft}
                onSilence={handleSilence}
                alarmRinging={alarmRinging}
                sessionActive={sessionActive}
                onStopSession={handleStopSession}
                isDriverMode={isDriverMode}
                isDriveRouteEntry={isDriveRouteEntry}
                onEnterDriverMode={handleEnterDriverMode}
                onExitDriverMode={handleExitDriverMode}
                driverFirstName={driverName ? driverName.split(" ")[0] : (currentUser?.fullName?.split(" ")[0] || "Driver")}
                driverName={driverName || currentUser?.fullName || "Driver"}
                tripType={tripType}
                onExitApp={onExit}
                currentSummary={currentSummary}
                activeDurationSeconds={activeDurationSeconds}
                onDownloadReport={handleDownloadLiveReport}
                isGeneratingReport={isGeneratingLiveReport}
                onPanelMoveEnd={syncCanvasSize}
              />

              {/* Performance debug panel - hidden unless the checkbox in
                  SettingsDrawer (or ?debug=1 in the URL) turns it on. */}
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
            </div>

            {/* A true sibling grid column (not nested under CameraStage
                any more) so the outer live-page-grid can give all 3
                columns one shared top line - see live-page.css. Hidden
                in Driver mode, matching the old .live-sidebar's own
                driver-mode.css rule (now moved here since this component
                is no longer inside CameraStage's own tree). */}
            {!isDriverMode && (
              <LiveScoreColumn
                cameraState={cameraState}
                calibrationStatus={effectiveCalibrationStatus}
                fatigueState={effectiveFatigueState}
                fatigueStateClass={effectiveFatigueStateClass}
                scorePercent={effectiveScorePercent}
                forecastText={effectiveForecastText}
                forecastDetail={liveForecast}
                faceDetected={faceDetected}
                perclos={perclos}
                ear={ear}
                mar={mar}
                pitch={pitch}
                yaw={yaw}
                blinksPerMinute={blinksPerMinute}
                avgBlinkDurationMs={avgBlinkDurationMs}
                hasEnoughBlinkData={hasEnoughBlinkData}
                yawnsInWindow={yawnsInWindowCount}
                attentionStatus={effectiveAttentionStatus}
              />
            )}
          </div>
        </div>

        {/* Session analytics - its own page now (not a dock under Live).
            Sampling into liveChartSamples/currentSummary keeps running
            regardless of whether this page is the one showing (see
            AnalyticsPanel.jsx's own comment) - switching pages never
            pauses or restarts anything. */}
        <div className={activePage === "analytics" && !isDriverMode ? "tab-panel" : "tab-panel tab-panel-hidden"}>
          <div className="app-page">
            <div className="panel-header app-page-header">
              <div className="app-page-header-text">
                <div className="app-page-header-title-row">
                  <ChartIcon className="panel-header-icon" />
                  <h2 className="panel-header-title">Session analytics</h2>
                  <span className={activeDurationSeconds > 0 ? "session-live-badge active" : "session-live-badge"}>
                    <span className="session-live-dot" aria-hidden="true" />
                    {activeDurationSeconds > 0 ? "Active Session" : "Ready / Idle"}
                  </span>
                </div>
                <p className="app-page-subtitle">
                  Real-time biometric telemetry, attentiveness tracking, and fatigue scoring for the current session.
                </p>
              </div>
              <div className="panel-header-actions">
                <button type="button" className="btn btn-secondary" onClick={handleExportLiveCsv}>
                  <DownloadIcon />
                  Export CSV
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleDownloadLiveReport}
                  disabled={isGeneratingLiveReport}
                >
                  {isGeneratingLiveReport ? <span className="btn-spinner" aria-hidden="true" /> : <DownloadIcon />}
                  {isGeneratingLiveReport ? "Generating…" : "Download report (PDF)"}
                </button>
              </div>
            </div>
            <AnalyticsPanel
              durationSeconds={activeDurationSeconds}
              totalBlinks={currentSummary.totalBlinks}
              totalYawns={currentSummary.totalYawns}
              totalNods={currentSummary.totalNods}
              totalMicrosleeps={currentSummary.totalMicrosleeps}
              totalAlerts={currentSummary.totalAlerts}
              totalDistractions={currentSummary.totalDistractions}
              secondsDistracted={currentSummary.secondsDistracted}
              avgBlinkRate={currentSummary.avgBlinkRate}
              avgBlinkDurationMs={currentSummary.avgBlinkDurationMs}
              slowBlinks={currentSummary.slowBlinks}
              earlyWarnings={currentSummary.earlyWarnings}
              forecastHits={currentSummary.forecastHits}
              forecastMisses={currentSummary.forecastMisses}
              eyeBreaksPrompted={currentSummary.eyeBreaksPrompted}
              eyeBreaksTaken={currentSummary.eyeBreaksTaken}
              eyeBreaksSkipped={currentSummary.eyeBreaksSkipped}
              secondsFocused={currentSummary.secondsFocused}
              distractionEpisodes={liveDistractionEpisodes}
              liveChartSamples={liveChartSamples}
              sessionStartTime={sessionStartTime}
              secondsAlert={currentSummary.secondsAlert}
              secondsMild={currentSummary.secondsMild}
              secondsHigh={currentSummary.secondsHigh}
              liveForecast={liveForecast}
            />
          </div>
        </div>

        <div className={activePage === "history" && !isDriverMode ? "tab-panel" : "tab-panel tab-panel-hidden"}>
          <div className="app-page history-page">
            <HistoryTab
              refreshKey={historyRefreshKey}
              ownerId={currentUserId ?? "guest"}
              onGoToLive={() => setActivePage("live")}
            />
          </div>
        </div>

        {activePage === "profile" && !isDriverMode && currentUser && (
          <div className="tab-panel">
            <div className="app-page">
              <ProfilePage onAccountDeleted={handleSignOut} />
            </div>
          </div>
        )}
      </div>
      <DriverSetupModal
        open={driverSetupModalOpen}
        initialDriverName={driverName || currentUser?.fullName || ""}
        initialTripType={tripType}
        isMidSession={sessionActive || cameraAttempt > 0}
        onStart={handleStartDriverFromModal}
        onCancel={() => setDriverSetupModalOpen(false)}
      />
    </AppShell>
  );
}
