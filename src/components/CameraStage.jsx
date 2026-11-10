import { useEffect, useState } from "react";
import { motion, AnimatePresence, LayoutGroup, useReducedMotion } from "motion/react";
import { useDelayedUnmount } from "../utils/useDelayedUnmount.js";
import "../styles/camera-stage.css";
import "../styles/live-layout.css";
import "../styles/live-gauge.css";
import "../styles/live-alert.css";
// Styles EyeHero's markup (brackets/HUD chips) - see the idle camera-
// overlay branch below for why this is reused here instead of a separate
// idle-only placeholder.
import "../styles/landing-hero.css";
import "../styles/driver-mode.css";
import "../styles/driver-hud.css";
import FatigueGauge from "./live/FatigueGauge.jsx";
import AlertToast from "./live/AlertToast.jsx";
import DistractionToast from "./live/DistractionToast.jsx";
import ForecastToast from "./live/ForecastToast.jsx";
import EyeBreakToast from "./live/EyeBreakToast.jsx";
import Stepper from "./live/Stepper.jsx";
import PixelEye from "./landing/PixelEye.jsx";
import ControlBar from "./live/ControlBar.jsx";
import DriverMode from "./live/DriverMode.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import { CameraIcon, CameraOffIcon, RefreshIcon, EyeIcon, ShieldIcon, AlertTriangleIcon, ChartIcon } from "./icons/Icons.jsx";
import CalibrationPrompt from "./live/CalibrationPrompt.jsx";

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
  videoFrameRef,
  videoWrapperRef,
  onLoadedMetadata,
  monitoringPaused,

  // --- Live readouts (only meaningful while cameraState === "live") ---
  faceDetected,
  fatigueState,
  fatigueStateClass,
  scorePercent,
  // Still needed here for Driver mode's own HUD timer (see the
  // <DriverMode> call below) even though the desktop metrics sidebar
  // that used to also read it has moved to LiveScoreColumn.jsx.
  sessionStartTime,

  // --- Calibration + session controls ---
  calibrationStatus,
  calibrationSecondsLeft,
  onStartCalibration,
  onRestartSession,
  sessionDiscardedNotice,

  // --- Alert toast ---
  alertBannerOpen,
  lastAlertContent,
  alertRecovered = false,
  onDismissAlert,
  // No longer shown by AlertToast itself (it now shows desk-specific fixed
  // messages - see AlertToast.jsx) - passed through to Driver mode's HUD.
  currentBreakTip,
  driverHighTip,
  onSnooze,
  snoozeSecondsLeft,
  onSilence,
  alarmRinging,

  // --- Attention / distraction ---
  // Still needed here for Driver mode's own status word (see <DriverMode>
  // below) - the Attention metric TILE that used to also read this now
  // lives in LiveScoreColumn.jsx instead.
  attentionStatus,
  attentionAlertType,
  attentionRecovered = false,
  onDismissAttentionAlert,

  // --- Fatigue forecast ---
  // Still needed here for Driver mode's own forecast line (see
  // <DriverMode> below) - the full forecast detail (slope/R²/to-high) now
  // lives in LiveScoreColumn.jsx's score card instead.
  forecastText,
  forecastWarning,
  onDismissForecastWarning,

  // --- Eye break reminders ---
  eyeBreakPromptState, // "breakDue" | "verifying" | "done" | null
  eyeBreakVerifiedSeconds,
  onSkipEyeBreak,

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
  driverName,
  tripType,

  // --- Panel move (center <-> two-column) ---
  // Called once the camera panel's layout-move animation (see
  // .live-video-column's `layout="position"` below) finishes, so the
  // canvas gets one extra re-measure right when the move settles instead
  // of only ever on the next detection frame (which already happens up to
  // ~30-60 times a second regardless - this is a belt-and-suspenders
  // nicety, not something correctness depends on).
  onPanelMoveEnd,
}) {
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
    if (isDriverMode) {
      setLandmarksVisible(false);
      setCameraPreviewHidden(false);
    } else {
      setLandmarksVisible(true);
      setCameraPreviewHidden(false);
    }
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
  const isStarting = cameraState === "requesting" || cameraState === "loading-model";
  const hasError = (cameraState === "denied" || cameraState === "error") && Boolean(cameraErrorMessage);
  // The pulsing glow ring only runs while an active High/Microsleep alert is
  // firing (stops once transitioned to the calm post-recovery notice).
  const highAlertActive = alertBannerOpen && lastAlertContent.state === "High fatigue" && !alertRecovered;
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
      {/* The only alert UI on the whole page - see AlertToast.jsx for why
          it owns its own enter/leave/auto-dismiss timing locally. A
          full-width banner ABOVE the camera frame (not an overlay inside
          it), so its text has real room instead of fighting the video's
          own corner buttons for space. Hidden in Driver mode -
          DriverMode.jsx shows its own big state word/score instead. */}
      <div
        ref={videoFrameRef}
        className={
          "video-frame" +
          (highAlertActive ? " video-frame-alert-pulse" : "") +
          (isDriverMode && cameraPreviewHidden ? " video-frame-preview-hidden" : "")
        }
      >
        {/* Hidden (not unmounted - see the comment on this component's
            return below for why <video>/<canvas> must never unmount) while
            not live: .video-wrapper's overflow:hidden + aspect-ratio-driven
            box is sized for the camera feed, not a comfortably-padded
            two-column empty state, which is why the pre-live state renders as
            its own sibling below instead - see .idle-two-col-layout. */}
        <div
          ref={videoWrapperRef}
          className={`video-wrapper ${ringClass}${!isLive ? " video-wrapper-idle-hidden" : ""}${
            alertBannerOpen || eyeBreakPromptActive || Boolean(attentionAlertType) || Boolean(forecastWarning)
              ? " has-alert-toast"
              : ""
          }`}
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            disablePictureInPicture
            className="video-el"
            onLoadedMetadata={onLoadedMetadata}
          />
          {/* The canvas is drawn on top of the video, mirrored the same
              way, so the green dots line up with the face in the video.
              Landmarks are off by default in Driver mode (see the effect
              above) - opacity only, detectFrame keeps drawing into the
              pixel buffer every frame regardless. */}
          <canvas ref={canvasRef} className={landmarksVisible ? "canvas-overlay" : "canvas-overlay canvas-overlay-hidden"} />

          {/* Dynamic HUD Island Alert: floats inside top-center of video frame, zero camera movement */}
          {isLive && !isDriverMode && (
            <AlertToast
              alertBannerOpen={alertBannerOpen}
              lastAlertContent={lastAlertContent}
              recovered={alertRecovered}
              onDismiss={onDismissAlert}
              onSnooze={onSnooze}
              snoozeSecondsLeft={snoozeSecondsLeft}
              onSilence={onSilence}
              alarmRinging={alarmRinging}
            />
          )}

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
                  <p className="camera-loading-title">Loading face detection model…</p>
                  <p className="camera-loading-sub">Downloading AI vision model for tracking</p>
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

          {cameraState === "live" && !faceDetected && !isDriverMode && !eyeBreakPromptActive && (
            <div
              className={`face-not-detected-badge${
                alertBannerOpen || Boolean(attentionAlertType) || Boolean(forecastWarning)
                  ? " face-not-detected-badge-shifted"
                  : ""
              }`}
            >
              No face detected
            </div>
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
            <DistractionToast
              alertType={attentionAlertType}
              recovered={attentionRecovered}
              onDismiss={onDismissAttentionAlert}
            />
          )}

          {/* Forecast early-warning toast - lowest priority of all: only
              shows once no fatigue, eye-break, AND no distraction toast
              already occupies this same overlay slot. */}
          {isLive && !isDriverMode && !alertBannerOpen && !eyeBreakPromptActive && !attentionAlertType && (
            <ForecastToast warning={forecastWarning} onDismiss={onDismissForecastWarning} />
          )}
        </div>

        {/* A sibling of .video-wrapper (not nested inside it) - .video-
            frame has no size/overflow constraint of its own (see its own
            comment above), unlike .video-wrapper's overflow:hidden,
            aspect-ratio-driven box, which is too cramped for a properly
            padded welcome card with a stepper at the bottom. The same pixel
            -art eye as the landing hero (see PixelEye.jsx), small and calm
            - just the slow blink and a rare gentle glitch (no mood loop, no
            bursts; see the "idle" variant branch inside PixelEye.jsx),
            reusing the hero's own corner-bracket/glow styling (eye-hero-
            camera, camera-stage.css). */}
        <AnimatePresence>
          {!isLive && (
            <motion.div
              key="idle-state"
              className="idle-empty-state"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={fadeTransition}
            >
              <div className="idle-two-col-layout">
                {/* Left Column: Video Placeholder Frame */}
                <div className="card idle-placeholder-frame">
                  <div className="idle-placeholder-top">
                    <span className="idle-camera-badge">
                      <span className="idle-camera-badge-dot" />
                      Camera Standby
                    </span>
                  </div>

                  <div className="camera-idle-face">
                    <div className="eye-hero-camera">
                      <span className="eye-scanner-ring" aria-hidden="true" />
                      <PixelEye variant="idle" />
                      <span className="eye-bracket eye-bracket-tl" />
                      <span className="eye-bracket eye-bracket-tr" />
                      <span className="eye-bracket eye-bracket-bl" />
                      <span className="eye-bracket eye-bracket-br" />
                    </div>
                  </div>

                  <div className="idle-welcome-header">
                    <h2 className="idle-welcome-title">Start monitoring session</h2>
                    <p className="idle-welcome-desc">
                      Enable your camera to begin real-time fatigue and focus tracking.
                    </p>
                  </div>

                  {hasError ? (
                    <div className="idle-error-card" role="alert">
                      <div className="idle-error-header">
                        <AlertTriangleIcon className="idle-error-icon" />
                        <span className="idle-error-title">Camera access issue</span>
                      </div>
                      <p className="idle-error-message">
                        {cameraErrorMessage || "An error occurred while connecting to the camera."}
                      </p>
                      {isPermissionDenied && (
                        <ol className="idle-error-steps">
                          <li>Click the camera or lock icon in your browser's address bar</li>
                          <li>Set Camera to &ldquo;Allow&rdquo; for this site</li>
                          <li>Click Retry below</li>
                        </ol>
                      )}
                      <div className="idle-error-actions">
                        <button type="button" className="btn btn-primary btn-retry" onClick={onRetryCamera}>
                          <RefreshIcon />
                          Retry
                        </button>
                        <button type="button" className="btn btn-secondary btn-cancel" onClick={onTurnOffCamera}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="idle-action-wrapper">
                      <button
                        type="button"
                        className={`btn btn-primary camera-turn-on-btn${isStarting ? " is-loading" : ""}`}
                        onClick={onTurnOnCamera}
                        disabled={isStarting}
                      >
                        {isStarting ? (
                          <>
                            <span className="btn-spinner" aria-hidden="true" />
                            <span>Starting camera…</span>
                          </>
                        ) : (
                          <>
                            <CameraIcon />
                            <span>Turn on camera</span>
                          </>
                        )}
                      </button>
                      {isStarting && (
                        <button
                          type="button"
                          className="btn-cancel-starting"
                          onClick={onTurnOffCamera}
                          aria-label="Cancel starting camera"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  )}

                  <p className="camera-privacy-note">
                    <ShieldIcon />
                    <span>Processed 100% locally on-device · Zero video stored or uploaded</span>
                  </p>
                </div>

                {/* Right Column: Greyed-out Metrics Panel */}
                <div className="card idle-metrics-panel" aria-label="Live metrics preview (inactive)">
                  <div className="idle-metrics-header">
                    <div className="idle-metrics-title-row">
                      <span className="idle-metrics-title">
                        <ChartIcon /> Live metrics preview
                      </span>
                      <span className="idle-metrics-status-badge">Standby</span>
                    </div>
                    <p className="idle-metrics-desc">Real-time telemetry activates when camera is active</p>
                  </div>

                  {/* Fatigue Score Preview Gauge */}
                  <div className="idle-score-gauge-box">
                    <div className="idle-gauge-ring">
                      <span className="idle-score-value">--</span>
                      <span className="idle-score-label">Fatigue score</span>
                    </div>
                    <p className="idle-score-caption">0–100 scale · Safe &lt; 30, Warning 30–69, High 70+</p>
                  </div>

                  {/* 4 Metric Tiles: Blink rate, Eye closure, Yawns, Focus */}
                  <div className="idle-metric-grid">
                    <div className="idle-metric-tile">
                      <span className="idle-metric-name">Blink rate</span>
                      <span className="idle-metric-value">--</span>
                      <span className="idle-metric-unit">blinks / min</span>
                    </div>
                    <div className="idle-metric-tile">
                      <span className="idle-metric-name">Eye closure</span>
                      <span className="idle-metric-value">--</span>
                      <span className="idle-metric-unit">% PERCLOS</span>
                    </div>
                    <div className="idle-metric-tile">
                      <span className="idle-metric-name">Yawns</span>
                      <span className="idle-metric-value">--</span>
                      <span className="idle-metric-unit">detected count</span>
                    </div>
                    <div className="idle-metric-tile">
                      <span className="idle-metric-name">Focus</span>
                      <span className="idle-metric-value">--</span>
                      <span className="idle-metric-unit">% attention</span>
                    </div>
                  </div>

                  <div className="idle-metrics-footer-note">
                    <span className="idle-dot-pulse" aria-hidden="true" />
                    <span>Metrics activate automatically once monitoring begins</span>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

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

  // A sibling of videoColumn in the return below, sharing its width for
  // free (see live-layout.css's own comment on why this file no longer
  // needs a cross-column width-matching trick).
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
        <CalibrationPrompt
          calibrationDone={calibrationDone}
          calibrationStatus={calibrationStatus}
          calibrationSecondsLeft={calibrationSecondsLeft}
          onStartCalibration={onStartCalibration}
          onTurnOffCamera={onTurnOffCamera}
        />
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
  // an optional Stepper/chip and one .live-layout div with videoColumn as
  // its first child) regardless of cameraState - only content INSIDE that
  // shape is conditional. Before the camera is live there's no footer
  // content yet (no calibration prompt/controls to show), so that part is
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
      {/* The full 3-step stepper only shows during setup; once monitoring
          has actually started, it collapses to a small single-line chip
          so the camera can move up into the freed space. */}
      {isLive && !calibrationDone && !isDriverMode && (
        <Stepper cameraState={cameraState} calibrationStatus={calibrationStatus} />
      )}
      {isLive && calibrationDone && !isDriverMode && (
        <p className="monitoring-chip">
          <EyeIcon />
          Monitoring
        </p>
      )}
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
            alertRecovered={alertRecovered}
            highAlertActive={highAlertActive}
            currentBreakTip={currentBreakTip}
            driverHighTip={driverHighTip}
            attentionAlertType={attentionAlertType}
            attentionRecovered={attentionRecovered}
            forecastWarning={forecastWarning}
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
            driverName={driverName}
            tripType={tripType}
          />
        )}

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
