import StatsChips from "./StatsChips.jsx";
import { CameraIcon, CameraOffIcon, TargetIcon, MoonIcon, RefreshIcon } from "./icons/Icons.jsx";

// The video area and everything tied to "is the camera on right now" -
// the idle/requesting/loading/live/denied/error states, the stats-chip
// overlay, the fatigue bar, the alert banner, and the calibration prompt.
// Purely presentational: AppView owns all the actual state/refs/detection
// logic and hands it down as props; this component only decides what to
// SHOW for a given cameraState.
export default function CameraStage({
  // --- Camera lifecycle ---
  cameraState, // "idle" | "requesting" | "loading-model" | "live" | "denied" | "error"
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
  microsleepActive,
  ear,
  mar,
  pitch,
  blinkCount,
  yawnCount,
  nodCount,

  // --- Calibration + session controls ---
  calibrationStatus,
  calibrationSecondsLeft,
  onStartCalibration,
  onRestartSession,
  sessionDiscardedNotice,

  // --- Alert banner (see useDelayedUnmount in AppView for why these
  // three come pre-computed instead of just `fatigueState`) ---
  shouldRenderAlertBanner,
  alertBannerOpen,
  lastAlertContent,
  currentBreakTip,
  onSnooze,
  snoozeSecondsLeft,
}) {
  // The video's "status ring" color - neutral until a face is actually
  // being read (see the matching comment that used to live in App.jsx),
  // then it follows the current fatigue state.
  const ringClass = !faceDetected ? "video-ring-neutral" : fatigueStateClass;
  const calibrationDone = calibrationStatus === "done";

  return (
    <div className="camera-stage">
      <div className={`video-wrapper ${ringClass}`}>
        <video ref={videoRef} autoPlay playsInline muted className="video-el" />
        {/* The canvas is drawn on top of the video, mirrored the same
            way, so the green dots line up with the face in the video. */}
        <canvas ref={canvasRef} className="canvas-overlay" />

        {cameraState === "idle" && (
          <div className="camera-overlay">
            <CameraIcon className="camera-idle-icon" />
            <button type="button" className="btn btn-primary camera-turn-on-btn" onClick={onTurnOnCamera}>
              <CameraIcon />
              Turn on camera
            </button>
            <p className="camera-privacy-note">Your video never leaves this device.</p>
          </div>
        )}

        {cameraState === "requesting" && (
          <div className="camera-overlay">
            <span className="btn-spinner camera-overlay-spinner" aria-hidden="true" />
            <p>Requesting camera permission...</p>
          </div>
        )}

        {cameraState === "loading-model" && (
          <>
            <div className="video-skeleton" aria-hidden="true" />
            <div className="camera-overlay">
              <span className="btn-spinner camera-overlay-spinner" aria-hidden="true" />
              <p>Loading detection model...</p>
            </div>
          </>
        )}

        {(cameraState === "denied" || cameraState === "error") && (
          <div className="camera-overlay">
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
          </div>
        )}

        {/* A thin bright line sweeping top-to-bottom while calibration is
            actively running - purely decorative, a visual cue that
            something is being measured right now. */}
        {cameraState === "live" && calibrationStatus === "running" && (
          <div className="calibration-scan-line" aria-hidden="true" />
        )}

        {cameraState === "live" && (
          <StatsChips
            faceDetected={faceDetected}
            fatigueState={fatigueState}
            scorePercent={scorePercent}
            perclos={perclos}
            ear={ear}
            mar={mar}
            pitch={pitch}
            blinkCount={blinkCount}
            yawnCount={yawnCount}
            nodCount={nodCount}
          />
        )}
      </div>

      {/* Available in every non-idle state, not just "live" - so a stuck
          "Requesting permission..." or a denied/error screen can always
          be backed out of, not just a working camera. */}
      {cameraState !== "idle" && (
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
      {monitoringPaused && (
        <p className="paused-banner">Monitoring paused - it will resume automatically once this tab is visible again.</p>
      )}

      {cameraState === "live" && (
        <>
          {/* The fatigue bar stays visible at all times once live (even
              before calibration finishes) - it must never require
              scrolling to see. */}
          <div className="fatigue-bar-track">
            <div
              className={`fatigue-bar-fill ${fatigueStateClass}`}
              style={{ "--fill-percent": `${scorePercent}%` }}
            />
          </div>
          {microsleepActive && <p className="microsleep-tag">Microsleep detected</p>}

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

          {!calibrationDone ? (
            // A clear, hard-to-miss prompt - calibration is the obvious
            // next step once the camera is live, not one button lost
            // among several.
            <div className="calibration-prompt">
              <h2 className="calibration-prompt-title">Calibrate to start monitoring</h2>
              <p className="calibration-prompt-body">
                A quick ~10 second calibration learns your normal blink and head position. Your
                session starts automatically once it's done.
              </p>
              <button
                type="button"
                className={calibrationStatus === "running" ? "btn btn-primary btn-loading" : "btn btn-primary"}
                onClick={onStartCalibration}
                disabled={calibrationStatus === "running"}
              >
                {calibrationStatus === "running" ? (
                  <span className="btn-spinner" aria-hidden="true" />
                ) : (
                  <TargetIcon />
                )}
                {calibrationStatus === "running" ? `Calibrating... ${calibrationSecondsLeft}s` : "Start Calibration"}
              </button>
            </div>
          ) : (
            <div className="calibration-row">
              <button type="button" className="btn btn-secondary" onClick={onStartCalibration}>
                <TargetIcon />
                Recalibrate
              </button>
              <button type="button" className="btn btn-secondary" onClick={onRestartSession}>
                <RefreshIcon />
                Restart session
              </button>
              <button type="button" className="btn btn-secondary" onClick={onSnooze} disabled={snoozeSecondsLeft > 0}>
                <MoonIcon />
                {snoozeSecondsLeft > 0 ? `Snoozed (${snoozeSecondsLeft}s)` : "Snooze 5 minutes"}
              </button>
            </div>
          )}

          {sessionDiscardedNotice && <p className="session-discarded-notice">{sessionDiscardedNotice}</p>}
        </>
      )}
    </div>
  );
}
