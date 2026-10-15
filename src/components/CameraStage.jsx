import { useEffect, useState } from "react";
import { motion, AnimatePresence, LayoutGroup, useReducedMotion } from "motion/react";
import { CALIBRATION_DURATION_MS } from "../utils/fatigueScore.js";
import { useDelayedUnmount } from "../utils/useDelayedUnmount.js";
import { formatElapsedClock } from "../utils/format.js";
import "../styles/camera-stage.css";
import "../styles/live-layout.css";
import "../styles/live-gauge.css";
import "../styles/live-metrics.css";
import "../styles/live-alert.css";
// Styles EyeHero's markup (brackets/HUD chips) - see the idle camera-
// overlay branch below for why this is reused here instead of a separate
// idle-only placeholder.
import "../styles/landing-hero.css";
import "../styles/driver-mode.css";
import "../styles/driver-hud.css";
import FatigueGauge from "./live/FatigueGauge.jsx";
import MetricGroup from "./live/MetricGroup.jsx";
import AlertToast from "./live/AlertToast.jsx";
import DistractionToast from "./live/DistractionToast.jsx";
import ForecastToast from "./live/ForecastToast.jsx";
import EyeBreakToast from "./live/EyeBreakToast.jsx";
import Stepper from "./live/Stepper.jsx";
import PixelEye from "./landing/PixelEye.jsx";
import ControlBar from "./live/ControlBar.jsx";
import DriverMode from "./live/DriverMode.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import { CameraIcon, CameraOffIcon, TargetIcon, RefreshIcon, EyeIcon, MouthIcon, HeadIcon, ChartIcon } from "./icons/Icons.jsx";

// How long the calibration prompt keeps rendering (with a "leaving" class)
// after calibration finishes, before actually unmounting - long enough for
// its fade/scale-out CSS animation to finish playing. Kept here (not a
// shared constant) since it only needs to match ONE CSS animation's own
// duration, defined right next to it in camera-stage.css.
const CALIBRATION_PROMPT_EXIT_MS = 250;

// The video area and everything tied to "is the camera on right now" -
// the idle/requesting/loading/live/denied/error states, the fatigue
// gauge + metric cards + control bar sidebar, the alert toast, and the
// calibration prompt. Purely presentational: AppView owns all the actual
// state/refs/detection logic and hands it down as props; this component
// only decides what to SHOW for a given cameraState.
export default function CameraStage({
  // --- Camera lifecycle ---
  cameraState, // "idle" | "requesting" | "loading-model" | "live" | "no-face" | "denied" | "error"
  cameraErrorMessage,
  isPermissionDenied,
  onTurnOnCamera,
  onRetryCamera,
  onTurnOffCamera,
  videoRef,
  canvasRef,
  monitoringPaused,

  // --- Live readouts (only meaningful while cameraState === "live") ---
  faceDetected,
  fatigueState,
  fatigueStateClass,
  scorePercent,
  perclos,
  ear,
  mar,
  pitch,
  yaw,
  blinksPerMinute,
  blinkRate,
  avgBlinkDurationMs,
  hasEnoughBlinkData,
  lastBlinkAt,
  sessionStartTime,
  earThreshold,
  pitchBaseline,
  isYawning,

  // --- Calibration + session controls ---
  calibrationStatus,
  calibrationSecondsLeft,
  onStartCalibration,
  onRestartSession,
  sessionDiscardedNotice,

  // --- Alert toast ---
  alertBannerOpen,
  lastAlertContent,
  currentBreakTip,
  onSnooze,
  snoozeSecondsLeft,
  onSilence,
  alarmRinging,

  // --- Attention / distraction ---
  attentionStatus,
  yawBaseline,
  attentionAlertType,
  onDismissAttentionAlert,

  // --- Fatigue forecast ---
  forecastText,
  forecastDetail, // { trend, slopePerMin, r2, minutesToHigh } | null
  forecastWarning,
  onDismissForecastWarning,

  // --- Eye break reminders ---
  eyeBreakPromptState, // "breakDue" | "verifying" | "done" | null
  eyeBreakVerifiedSeconds,
  onSkipEyeBreak,
  nextEyeBreakText,

  // --- Session controls (control bar) ---
  sessionActive,
  onStopSession,

  // --- Driver mode ---
  isDriverMode,
  isDriveRouteEntry,
  onEnterDriverMode,
  onExitDriverMode,
  onExitApp,
  currentSummary,
  activeDurationSeconds,
  onDownloadReport,
  isGeneratingReport,
  driverFirstName,

  // --- Panel move (center <-> two-column) ---
  // Called once the camera panel's layout-move animation (see
  // .live-video-column's `layout="position"` below) finishes, so the
  // canvas gets one extra re-measure right when the move settles instead
  // of only ever on the next detection frame (which already happens up to
  // ~30-60 times a second regardless - this is a belt-and-suspenders
  // nicety, not something correctness depends on).
  onPanelMoveEnd,
}) {
  // Each metric card owns its own expand/collapse state independently -
  // see MetricGroup.jsx's own comment on why this replaced one shared
  // "Show details" toggle.
  const [eyesExpanded, setEyesExpanded] = useState(false);
  const [mouthExpanded, setMouthExpanded] = useState(false);
  const [headExpanded, setHeadExpanded] = useState(false);
  const [attentionExpanded, setAttentionExpanded] = useState(false);
  const [forecastExpanded, setForecastExpanded] = useState(false);
  // Driver HUD's own camera-preview/landmark-overlay visibility - purely
  // local, presentational UI state (opacity only - see the classes applied
  // to .video-frame/.canvas-overlay below). detectFrame's per-frame
  // landmark drawing into the canvas pixel buffer (AppView.jsx) is
  // completely unaffected either way; this only controls what's PAINTED.
  const [cameraPreviewHidden, setCameraPreviewHidden] = useState(false);
  const [landmarksVisible, setLandmarksVisible] = useState(true);
  // Off by default specifically in Driver mode, re-armed every time
  // Driver mode is (re-)entered - isDriverMode can flip without this
  // component remounting, so a plain useState initializer wouldn't catch
  // a second entry after the user had turned landmarks back on. The
  // "adjust state during rendering" idiom (React's own documented escape
  // hatch for resetting state when a prop changes - see lastAlertContent
  // in AppView.jsx for the same pattern) instead of an effect, so this
  // takes effect the same render Driver mode turns on, with no extra
  // commit in between.
  const [prevIsDriverMode, setPrevIsDriverMode] = useState(isDriverMode);
  if (isDriverMode !== prevIsDriverMode) {
    setPrevIsDriverMode(isDriverMode);
    if (isDriverMode) setLandmarksVisible(false);
  }

  // Screenshot/test-only: lets scripts/screenshot-driver-hud.mjs force
  // these two purely-local toggles the same way AppView.jsx's own
  // ?debug=1 hook forces everything else, without lifting this UI-only
  // state up into AppView (which has no other reason to know about it).
  // Merges onto whatever's already on window.__driverModeDebug (see that
  // effect's own comment on why order between components isn't
  // guaranteed) rather than replacing it outright.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("debug") !== "1") return undefined;
    window.__driverModeDebug = {
      ...window.__driverModeDebug,
      setCameraPreviewHidden: (hidden) => setCameraPreviewHidden(hidden),
      setLandmarksVisible: (visible) => setLandmarksVisible(visible),
    };
    return () => {
      if (!window.__driverModeDebug) return;
      delete window.__driverModeDebug.setCameraPreviewHidden;
      delete window.__driverModeDebug.setLandmarksVisible;
    };
  }, []);
  // Elapsed-since-session-start timestamp of the most recent blink ("when",
  // clock-style - same convention as every other elapsed marker in this
  // app, e.g. chart x-axes) - deliberately not a live-ticking "X ago" text,
  // which would need to read the current time during render (an impure
  // call React's rules disallow, since it'd make an identical render
  // produce different output from one call to the next).
  const lastBlinkElapsed =
    lastBlinkAt != null && sessionStartTime != null ? formatElapsedClock(lastBlinkAt - sessionStartTime) : "—";

  // Every Framer Motion animation below (never the plain CSS
  // transitions/animations elsewhere in this file, which already go
  // through index.css's blanket prefers-reduced-motion rule) checks this
  // first - same pattern ThemeToggle.jsx/EyeHero.jsx already use.
  const shouldReduceMotion = useReducedMotion();
  // The camera panel's center -> two-column glide, and back.
  const panelTransition = { duration: shouldReduceMotion ? 0 : 0.6, ease: "easeOut" };
  // The idle/loading/error overlay crossfade, and the footer's mount/exit
  // fade (camera turned on/off).
  const fadeTransition = { duration: shouldReduceMotion ? 0 : 0.3, ease: "easeOut" };
  // The metrics column's entrance: gauge, then the card group, staggered
  // a little apart, each sliding in from the right as it fades in.
  const sidebarVariants = {
    hidden: {},
    show: { transition: { staggerChildren: shouldReduceMotion ? 0 : 0.08, delayChildren: shouldReduceMotion ? 0 : 0.1 } },
  };
  const sidebarItemVariants = shouldReduceMotion
    ? { hidden: { opacity: 0 }, show: { opacity: 1, transition: { duration: 0 } } }
    : { hidden: { opacity: 0, x: 24 }, show: { opacity: 1, x: 0, transition: { duration: 0.45, ease: "easeOut" } } };

  // The video's "status ring" color - neutral until a face is actually
  // being read, then it follows the current fatigue state.
  const ringClass = !faceDetected ? "video-ring-neutral" : fatigueStateClass;
  const calibrationDone = calibrationStatus === "done";
  // "no-face" is still fundamentally the live view (camera + model are both
  // up, detection keeps running underneath) - it just also needs the
  // Stepper/sidebar, so it's grouped with "live" for layout purposes. Kept
  // separate from the cameraState checks below that decide what overlay to
  // show on top of the video.
  const isLive = cameraState === "live" || cameraState === "no-face";
  // The pulsing glow ring only runs while a High/Microsleep alert is
  // actually being shown - not merely whenever fatigueState is High - so
  // it's tied to the alert itself, matching "a pulsing glow ring around
  // the video" in the High-alert spec.
  const highAlertActive = alertBannerOpen && lastAlertContent.state === "High fatigue";
  // Whether the eye-break toast currently occupies the shared overlay
  // slot - used both to render EyeBreakToast itself and to gate
  // Distraction/Forecast out of the same slot while it's up (see the
  // toast priority chain below: fatigue > eye break > distraction >
  // forecast).
  const eyeBreakPromptActive =
    eyeBreakPromptState === "breakDue" || eyeBreakPromptState === "verifying" || eyeBreakPromptState === "done";

  // Built once and reused by both the "solo" (non-live) and the full
  // two-column layouts below, so the video/canvas markup never has to be
  // duplicated between them.
  const videoColumn = (
    <motion.div
      className="live-video-column"
      // Framer Motion's layout="position" FLIPs this element whenever ITS
      // OWN measured rect changes between renders. Driver mode's CSS
      // (driver-mode-active) pulls .video-frame - this column's only
      // sizeable child - out of flow via position:fixed, which collapses
      // this column down to near-zero height while active; without
      // disabling layout tracking for that whole span, EXITING driver
      // mode make Framer Motion see "near-zero -> full size" as a layout
      // change and play a ~600ms FLIP animation back, visibly overlapping
      // whatever's below (the Live/History tabs) while it settles. Only
      // ever false while isDriverMode is true, so normal mode's own
      // center<->two-column glide (the reason layout="position" exists
      // here at all) is completely unaffected.
      layout={isDriverMode ? false : "position"}
      transition={panelTransition}
      onLayoutAnimationComplete={onPanelMoveEnd}
    >
      <div
        className={
          "video-frame" +
          (highAlertActive ? " video-frame-alert-pulse" : "") +
          (isDriverMode && cameraPreviewHidden ? " video-frame-preview-hidden" : "")
        }
      >
        <div className={`video-wrapper ${ringClass}`}>
          <video ref={videoRef} autoPlay playsInline muted className="video-el" />
          {/* The canvas is drawn on top of the video, mirrored the same
              way, so the green dots line up with the face in the video.
              Landmarks are off by default in Driver mode (see the effect
              above) - opacity only, detectFrame keeps drawing into the
              pixel buffer every frame regardless. */}
          <canvas ref={canvasRef} className={landmarksVisible ? "canvas-overlay" : "canvas-overlay canvas-overlay-hidden"} />

          {/* A stable sibling here (not inside any cameraState branch
              below) is what keeps it showing in EVERY state - idle,
              requesting, loading, live, denied, error, no-face - rather
              than needing to be repeated in each one. theme-toggle-on-
              video pins it to dark glass regardless of the page theme, so
              it (like everything else overlaid on the video) stays
              readable against the feed either way. Hidden in Driver mode -
              there's no reason to change theme mid-drive, and it'd be an
              oddly-placed tiny button on the shrunk corner preview. */}
          {!isDriverMode && <ThemeToggle className="theme-toggle-on-video video-theme-toggle" />}

          {/* The idle/requesting/loading-model/denied/error/no-face
              overlays are mutually exclusive (exactly one cameraState is
              ever true at once) - AnimatePresence crossfades whichever
              was showing into whichever's next, instead of one vanishing
              and the next popping in on the very next render. */}
          <AnimatePresence>
            {/* The same pixel-art eye as the landing hero (see
                PixelEye.jsx), small and calm - just the slow blink and a
                rare gentle glitch (no mood loop, no bursts; see the "idle"
                variant branch inside PixelEye.jsx), reusing the hero's own
                corner-bracket/glow styling (eye-hero-camera,
                camera-stage.css). Staying inside this cameraState ===
                "idle" branch is what unmounts it the instant the camera
                turns on. */}
            {cameraState === "idle" && (
              <motion.div
                key="idle"
                className="camera-overlay camera-overlay-idle"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={fadeTransition}
              >
                <div className="camera-idle-face">
                  <div className="eye-hero-camera">
                    <PixelEye variant="idle" />
                    <span className="eye-bracket eye-bracket-tl" />
                    <span className="eye-bracket eye-bracket-tr" />
                    <span className="eye-bracket eye-bracket-bl" />
                    <span className="eye-bracket eye-bracket-br" />
                  </div>
                </div>
                <button type="button" className="btn btn-primary camera-turn-on-btn" onClick={onTurnOnCamera}>
                  <CameraIcon />
                  Turn on camera
                </button>
                <p className="camera-privacy-note">Your video never leaves this device.</p>
              </motion.div>
            )}

            {cameraState === "requesting" && (
              <motion.div
                key="requesting"
                className="camera-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={fadeTransition}
              >
                <FatigueGauge indeterminate size="md" />
                <p>Starting camera…</p>
              </motion.div>
            )}

            {cameraState === "loading-model" && (
              <motion.div
                key="loading-model"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={fadeTransition}
              >
                <div className="video-skeleton" aria-hidden="true" />
                <div className="camera-overlay">
                  <FatigueGauge indeterminate size="md" />
                  <p>Loading face model…</p>
                </div>
              </motion.div>
            )}

            {(cameraState === "denied" || cameraState === "error") && (
              <motion.div
                key="error"
                className="camera-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={fadeTransition}
              >
                <p className="camera-error-message">{cameraErrorMessage}</p>
                {isPermissionDenied && (
                  <ol className="camera-error-steps">
                    <li>Click the camera/lock icon in your browser's address bar</li>
                    <li>Set Camera to "Allow" for this site</li>
                    <li>Click Retry below</li>
                  </ol>
                )}
                <button type="button" className="btn btn-primary" onClick={onRetryCamera}>
                  <RefreshIcon />
                  Retry
                </button>
              </motion.div>
            )}

            {/* Shown once no face has been found for a few seconds straight -
                detection keeps running underneath (see noFaceSinceRef in
                AppView), so this clears itself the moment a face is found
                again. Retry is still offered for the case where the camera
                itself is the problem (covered lens, wrong camera picked). */}
            {cameraState === "no-face" && (
              <motion.div
                key="no-face"
                className="camera-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={fadeTransition}
              >
                <p className="camera-error-message">
                  Can't see your face. Move into the light and make sure your face is in frame.
                </p>
                <button type="button" className="btn btn-primary" onClick={onRetryCamera}>
                  <RefreshIcon />
                  Retry
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* A thin bright line sweeping top-to-bottom while calibration is
              actively running - purely decorative, a visual cue that
              something is being measured right now. */}
          {cameraState === "live" && calibrationStatus === "running" && (
            <div className="calibration-scan-line" aria-hidden="true" />
          )}

          {cameraState === "live" && !faceDetected && !isDriverMode && (
            <div className="face-not-detected-badge">No face detected</div>
          )}

          {/* Mobile-only compact copy of the fatigue gauge, overlaid in a
              corner of the video itself - the full-size one further down
              (.gauge-wrapper, in the sidebar) is for desktop. Both are
              always rendered; CSS (live-gauge.css) shows exactly one per
              breakpoint, same "render twice, hide one" technique used
              throughout this redesign so the video/canvas tree itself
              never has to change shape. Uses props this component already
              receives - no new plumbing. */}
          {isLive && !isDriverMode && (
            <div className="video-gauge-overlay">
              <FatigueGauge
                value={scorePercent}
                valueText={scorePercent}
                label={fatigueState}
                stateClass={fatigueStateClass}
                size="md"
              />
            </div>
          )}

          {/* The only alert UI on the whole page - see AlertToast.jsx for
              why it owns its own enter/leave/auto-dismiss timing locally.
              Hidden in Driver mode - DriverMode.jsx shows its own big
              state word/score instead; these toasts would be cramped on
              the shrunk corner preview. */}
          {isLive && !isDriverMode && (
            <AlertToast
              alertBannerOpen={alertBannerOpen}
              lastAlertContent={lastAlertContent}
              currentBreakTip={currentBreakTip}
              onSnooze={onSnooze}
              snoozeSecondsLeft={snoozeSecondsLeft}
              onSilence={onSilence}
              alarmRinging={alarmRinging}
            />
          )}

          {/* Eye-break prompt - next priority after a fatigue toast (which
              always wins and hides this), and ABOVE distraction/forecast:
              while a break is due/in progress, AppView already suppresses
              distraction detection's own toasts/chimes/voice entirely, and
              this gating keeps the visual slot exclusive to match. */}
          {isLive && !isDriverMode && !alertBannerOpen && (
            <EyeBreakToast state={eyeBreakPromptState} verifiedSeconds={eyeBreakVerifiedSeconds} onSkip={onSkipEyeBreak} />
          )}

          {/* Distraction/away toast - only while no fatigue toast AND no
              eye-break toast already occupies this overlay slot, so none
              of these ever visually overlap. */}
          {isLive && !isDriverMode && !alertBannerOpen && !eyeBreakPromptActive && (
            <DistractionToast alertType={attentionAlertType} onDismiss={onDismissAttentionAlert} />
          )}

          {/* Forecast early-warning toast - lowest priority of all: only
              shows once no fatigue, eye-break, AND no distraction toast
              already occupies this same overlay slot. */}
          {isLive && !isDriverMode && !alertBannerOpen && !eyeBreakPromptActive && !attentionAlertType && (
            <ForecastToast warning={forecastWarning} onDismiss={onDismissForecastWarning} />
          )}
        </div>
      </div>

      {/* Available any time there's no other way to turn the camera off:
          before it's live (requesting/denied/error - so a stuck "Requesting
          permission..." or a denied/error screen can always be backed out
          of). Once live (including "no-face" - the calibration prompt
          below still applies there), the live-footer calibration prompt's
          own small ghost "Turn off camera" button covers it instead -
          !isLive here avoids showing both at once. Once calibration is
          done, the control bar's own "Turn off camera" takes over. */}
      {cameraState !== "idle" && !calibrationDone && !isLive && (
        <div className="camera-stage-toolbar">
          <button type="button" className="btn btn-secondary" onClick={onTurnOffCamera}>
            <CameraOffIcon />
            Turn off camera
          </button>
        </div>
      )}

      {/* Shown whenever the tab is hidden or the phone screen locks -
          detection is fully paused then, so this explains why the numbers
          have stopped moving instead of looking like the app has frozen. */}
      {monitoringPaused && !isDriverMode && (
        <p className="paused-banner">Monitoring paused - it will resume automatically once this tab is visible again.</p>
      )}

      {sessionDiscardedNotice && !isDriverMode && <p className="session-discarded-notice">{sessionDiscardedNotice}</p>}
    </motion.div>
  );

  // The calibration prompt keeps rendering for a short moment after
  // calibrationDone flips true, so it gets a chance to play its "leaving"
  // exit animation instead of just vanishing - see useDelayedUnmount's own
  // comment. The ControlBar fades/slides in at the same time calibrationDone
  // flips, so the two visually cross-fade.
  const showCalibrationPrompt = useDelayedUnmount(!calibrationDone, CALIBRATION_PROMPT_EXIT_MS);

  // One footer row below the WHOLE camera+sidebar row (a sibling of
  // videoColumn/.live-sidebar in the return below, not nested inside the
  // sidebar) - this is what lets the control bar match the camera box's
  // own width/left edge while the wider pre-calibration prompt spans the
  // full row instead (see .live-footer-prompt/.live-footer-controlbar in
  // live-layout.css).
  const liveFooter = (
    <motion.div
      key="footer"
      className={calibrationDone ? "live-footer live-footer-controlbar" : "live-footer live-footer-prompt"}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={fadeTransition}
    >
      {showCalibrationPrompt && (
        // A clear, hard-to-miss prompt - calibration is the obvious next
        // step once the camera is live, not one button lost among several.
        <div className={calibrationDone ? "calibration-prompt calibration-prompt-leaving" : "calibration-prompt"}>
          <h2 className="calibration-prompt-title">Calibrate to start monitoring</h2>
          <p className="calibration-prompt-body">
            A quick ~10 second calibration learns your normal blink and head position. Your
            session starts automatically once it's done.
          </p>
          {calibrationStatus === "running" ? (
            <div className="calibration-countdown">
              <FatigueGauge
                value={
                  ((CALIBRATION_DURATION_MS / 1000 - calibrationSecondsLeft) / (CALIBRATION_DURATION_MS / 1000)) * 100
                }
                valueText={`${calibrationSecondsLeft}s`}
                stateClass="gauge-neutral"
                size="md"
              />
            </div>
          ) : (
            <button type="button" className="btn btn-primary calibration-start-btn" onClick={onStartCalibration}>
              <TargetIcon />
              Start Calibration
            </button>
          )}
          {/* Small and low-emphasis on purpose - Start Calibration is the
              one action meant to stand out here. Covers the same "back out
              before calibrating" need the old always-visible toolbar button
              used to, for this specific state (see its own tightened
              condition in videoColumn above). */}
          <button type="button" className="btn btn-ghost calibration-turnoff-btn" onClick={onTurnOffCamera}>
            Turn off camera
          </button>
        </div>
      )}
      {calibrationDone && (
        <ControlBar
          onRecalibrate={onStartCalibration}
          sessionActive={sessionActive}
          onStopSession={onStopSession}
          onStartNewSession={onRestartSession}
          onTurnOffCamera={onTurnOffCamera}
          onEnterDriverMode={onEnterDriverMode}
        />
      )}
    </motion.div>
  );

  // IMPORTANT: this always returns the SAME tree shape (a Fragment holding
  // an optional Stepper and one .live-layout div with videoColumn as its
  // first child) regardless of cameraState - only content INSIDE that
  // shape is conditional. Before the camera is live there's no sidebar
  // content yet (no gauge/metrics/controls to show), so that part is
  // simply omitted - but the div itself, and videoColumn's position as its
  // first child, never change. Switching to a different root element (e.g.
  // returning a bare div in one case and a Fragment+div in another) would
  // make React tear down and remount the whole subtree whenever cameraState
  // changes, which destroys the <video>/<canvas> DOM nodes - including
  // right when the camera stream has just been attached to them. That was
  // a real regression here once (the stream stayed on, but the freshly
  // remounted <video> never got its srcObject set again and detection
  // could never see a ready frame), so don't reintroduce it.
  const rootClassName = [
    "live-layout",
    !isLive && "live-layout-solo",
    isDriverMode && "driver-mode-active",
    // Only shrinks the camera into the HUD's corner preview once
    // calibration is actually done - see driver-hud.css's own comment.
    // Until then (permission/loading/calibration), the camera stays
    // full-size under Driver mode's dark backdrop.
    isDriverMode && calibrationStatus === "done" && "driver-mode-calibrated",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <LayoutGroup>
      {isLive && <Stepper cameraState={cameraState} calibrationStatus={calibrationStatus} />}
      <div className={rootClassName}>
        {videoColumn}

        {/* A sibling of videoColumn, never a wrapper around it - see
            driver-mode.css's own comment for why the <video>/<canvas>
            themselves never move, and this overlay plus a CSS class on
            .video-frame (added via driver-mode-active above) handle the
            full-screen look and the corner preview instead. */}
        {isDriverMode && (
          <DriverMode
            fatigueState={fatigueState}
            fatigueStateClass={fatigueStateClass}
            scorePercent={scorePercent}
            forecastText={forecastText}
            attentionStatus={attentionStatus}
            alertBannerOpen={alertBannerOpen}
            lastAlertContent={lastAlertContent}
            highAlertActive={highAlertActive}
            currentBreakTip={currentBreakTip}
            calibrationStatus={calibrationStatus}
            calibrationSecondsLeft={calibrationSecondsLeft}
            onStartCalibration={onStartCalibration}
            isDriveRouteEntry={isDriveRouteEntry}
            currentSummary={currentSummary}
            sessionStartTime={sessionStartTime}
            sessionActive={sessionActive}
            activeDurationSeconds={activeDurationSeconds}
            onDownloadReport={onDownloadReport}
            isGeneratingReport={isGeneratingReport}
            onStopSession={onStopSession}
            onExit={onExitDriverMode}
            onExitApp={onExitApp}
            cameraPreviewHidden={cameraPreviewHidden}
            onToggleCameraPreview={() => setCameraPreviewHidden((prev) => !prev)}
            driverFirstName={driverFirstName}
          />
        )}

        {/* AnimatePresence plays the sidebar's exit (fade+slide back out)
            when isLive flips false (camera turned off) instead of it just
            disappearing on the spot - the mirror image of its entrance
            below. */}
        <AnimatePresence>
          {isLive && (
            // display: contents on mobile - see live-layout.css - so these
            // children flow directly into the same single column right
            // after the video, giving "video, then gauge, then groups"
            // with no extra mobile-specific markup. display:contents also
            // means THIS element's own opacity/transform can't paint
            // anything there - the fade/slide instead plays on its two
            // real children (.gauge-wrapper/.metrics-group-list) below,
            // via the variants/stagger propagated from here, so mobile
            // still animates even though this particular box is invisible
            // to layout. The footer (calibration prompt / control bar) is
            // now a SIBLING of this sidebar, not nested inside it - see
            // live-layout.css for why (equal-height grid row + the footer
            // needing to match the camera box's width, not the sidebar's).
            <motion.div
              key="sidebar"
              className="live-sidebar"
              variants={sidebarVariants}
              initial="hidden"
              animate="show"
              exit="hidden"
            >
              {/* Taken out of the stagger-animated motion.div tree as a plain
                  wrapper - see .live-sidebar-inner in live-layout.css: at
                  desktop widths it's absolutely positioned so this content
                  can never inflate the grid row (and push the toolbar down)
                  when a metric card expands. Variant propagation to the two
                  motion.div children below goes through React context, not
                  DOM adjacency, so this plain div doesn't affect their
                  stagger animation. */}
              <div className="live-sidebar-inner">
                <motion.div className="gauge-wrapper" variants={sidebarItemVariants}>
                  <FatigueGauge
                    value={scorePercent}
                    valueText={scorePercent}
                    label={fatigueState}
                    stateClass={fatigueStateClass}
                    size="md"
                  />
                </motion.div>

                <motion.div className="metrics-group-list" variants={sidebarItemVariants}>
                  {/* Live/instant values only from here down - session
                      totals (Total blinks, Slow blinks, Yawns, Nods,
                      Distractions) were removed from this column: they now
                      live exclusively on the Session analytics page
                      (SummaryCards.jsx), so the same number is never shown
                      in two places at once. */}
                  <MetricGroup
                    icon={EyeIcon}
                    title="Eyes"
                    primaryRows={[
                      { label: "PERCLOS", value: `${perclos.toFixed(1)}%` },
                      { label: "Blinks/min", value: blinksPerMinute },
                    ]}
                    secondaryRows={[
                      { label: "EAR", value: ear.toFixed(3) },
                      { label: "Eye-closed threshold", value: earThreshold.toFixed(3) },
                      { label: "Blink rate", value: hasEnoughBlinkData ? `${blinkRate}/min` : "—" },
                      { label: "Avg blink", value: hasEnoughBlinkData ? `${avgBlinkDurationMs}ms` : "—" },
                      { label: "Last blink", value: lastBlinkElapsed },
                    ]}
                    expanded={eyesExpanded}
                    onToggleExpanded={() => setEyesExpanded((prev) => !prev)}
                  />
                  <MetricGroup
                    icon={MouthIcon}
                    title="Mouth"
                    primaryRows={[{ label: "MAR", value: mar.toFixed(3) }]}
                    secondaryRows={[{ label: "Yawn state", value: isYawning ? "Yawning" : "Normal" }]}
                    expanded={mouthExpanded}
                    onToggleExpanded={() => setMouthExpanded((prev) => !prev)}
                  />
                  <MetricGroup
                    icon={HeadIcon}
                    title="Head"
                    primaryRows={[
                      { label: "Pitch", value: `${pitch.toFixed(1)}°` },
                      { label: "Yaw", value: `${yaw.toFixed(1)}°` },
                    ]}
                    secondaryRows={[
                      { label: "Pitch baseline", value: pitchBaseline !== null ? `${pitchBaseline.toFixed(1)}°` : "Not calibrated" },
                      { label: "Yaw baseline", value: yawBaseline !== null ? `${yawBaseline.toFixed(1)}°` : "Not calibrated" },
                    ]}
                    expanded={headExpanded}
                    onToggleExpanded={() => setHeadExpanded((prev) => !prev)}
                  />
                  <MetricGroup
                    icon={TargetIcon}
                    title="Attention"
                    primaryRows={[
                      {
                        label: "Status",
                        value: attentionStatus === "distracted" ? "Distracted" : attentionStatus === "away" ? "Away" : "Focused",
                      },
                    ]}
                    secondaryRows={[{ label: "Next eye break", value: nextEyeBreakText }]}
                    expanded={attentionExpanded}
                    onToggleExpanded={() => setAttentionExpanded((prev) => !prev)}
                    className="metric-group-attention"
                  />
                  <MetricGroup
                    icon={ChartIcon}
                    title="Forecast"
                    primaryRows={[{ label: "Trend", value: forecastText }]}
                    secondaryRows={[
                      { label: "Slope", value: forecastDetail ? `${forecastDetail.slopePerMin.toFixed(1)}/min` : "—" },
                      { label: "R²", value: forecastDetail ? forecastDetail.r2.toFixed(2) : "—" },
                      {
                        label: "To High",
                        // Once already in High fatigue, "time to reach
                        // High" is moot - "—" instead of a stale number.
                        // Below 1 minute, say so plainly rather than
                        // rounding down to a misleading "~0 min".
                        value:
                          fatigueState === "High fatigue" || forecastDetail?.minutesToHigh == null
                            ? "—"
                            : forecastDetail.minutesToHigh < 1
                            ? "High fatigue imminent"
                            : `~${Math.round(forecastDetail.minutesToHigh)} min`,
                      },
                    ]}
                    expanded={forecastExpanded}
                    onToggleExpanded={() => setForecastExpanded((prev) => !prev)}
                    className="metric-group-forecast"
                  />
                </motion.div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* The footer's own mount/exit fade (camera on/off) - see
            liveFooter's definition above for why it's built as a
            motion.div rather than wrapped in an extra one here (an extra
            wrapper would break the CSS grid's auto-placement, which
            targets .live-footer-prompt/.live-footer-controlbar directly
            as a grid child). */}
        <AnimatePresence>{isLive && liveFooter}</AnimatePresence>
      </div>
    </LayoutGroup>
  );
}
