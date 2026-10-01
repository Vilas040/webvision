import { useState } from "react";
import { CALIBRATION_DURATION_MS } from "../utils/fatigueScore.js";
import "../styles/camera-stage.css";
import "../styles/live-layout.css";
import "../styles/live-gauge.css";
import "../styles/live-metrics.css";
import "../styles/live-alert.css";
import FatigueGauge from "./live/FatigueGauge.jsx";
import MetricGroup from "./live/MetricGroup.jsx";
import AlertToast from "./live/AlertToast.jsx";
import Stepper from "./live/Stepper.jsx";
import FaceMeshIdle from "./live/FaceMeshIdle.jsx";
import ControlBar from "./live/ControlBar.jsx";
import { CameraIcon, CameraOffIcon, TargetIcon, RefreshIcon, EyeIcon, MouthIcon, HeadIcon, ChevronDownIcon } from "./icons/Icons.jsx";

// The video area and everything tied to "is the camera on right now" -
// the idle/requesting/loading/live/denied/error states, the fatigue
// gauge + metric cards + control bar sidebar, the alert toast, and the
// calibration prompt. Purely presentational: AppView owns all the actual
// state/refs/detection logic and hands it down as props; this component
// only decides what to SHOW for a given cameraState.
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
  ear,
  mar,
  pitch,
  blinkCount,
  blinksPerMinute,
  yawnCount,
  nodCount,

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

  // --- Session + settings (control bar) ---
  sessionActive,
  onStopSession,
  settingsProps,
}) {
  // Shared by all three metric cards - a single toggle, not one per card,
  // per "Hide the less important values behind A Details toggle" (singular).
  const [showDetails, setShowDetails] = useState(false);

  // The video's "status ring" color - neutral until a face is actually
  // being read, then it follows the current fatigue state.
  const ringClass = !faceDetected ? "video-ring-neutral" : fatigueStateClass;
  const calibrationDone = calibrationStatus === "done";
  // The pulsing glow ring only runs while a High/Microsleep alert is
  // actually being shown - not merely whenever fatigueState is High - so
  // it's tied to the alert itself, matching "a pulsing glow ring around
  // the video" in the High-alert spec.
  const highAlertActive = alertBannerOpen && lastAlertContent.state === "High fatigue";

  // Built once and reused by both the "solo" (non-live) and the full
  // two-column layouts below, so the video/canvas markup never has to be
  // duplicated between them.
  const videoColumn = (
    <div className="live-video-column">
      <div className={highAlertActive ? "video-frame video-frame-alert-pulse" : "video-frame"}>
        <div className={`video-wrapper ${ringClass}`}>
          <video ref={videoRef} autoPlay playsInline muted className="video-el" />
          {/* The canvas is drawn on top of the video, mirrored the same
              way, so the green dots line up with the face in the video. */}
          <canvas ref={canvasRef} className="canvas-overlay" />

          {cameraState === "idle" && (
            <div className="camera-overlay">
              <FaceMeshIdle />
              <button type="button" className="btn btn-primary camera-turn-on-btn" onClick={onTurnOnCamera}>
                <CameraIcon />
                Turn on camera
              </button>
              <p className="camera-privacy-note">Your video never leaves this device.</p>
            </div>
          )}

          {cameraState === "requesting" && (
            <div className="camera-overlay">
              <FatigueGauge indeterminate size="md" />
              <p>Requesting camera permission...</p>
            </div>
          )}

          {cameraState === "loading-model" && (
            <>
              <div className="video-skeleton" aria-hidden="true" />
              <div className="camera-overlay">
                <FatigueGauge indeterminate size="md" />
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

          {cameraState === "live" && !faceDetected && (
            <div className="face-not-detected-badge">No face detected</div>
          )}

          {/* The only alert UI on the whole page - see AlertToast.jsx for
              why it owns its own enter/leave/auto-dismiss timing locally. */}
          {cameraState === "live" && (
            <AlertToast
              alertBannerOpen={alertBannerOpen}
              lastAlertContent={lastAlertContent}
              currentBreakTip={currentBreakTip}
              onSnooze={onSnooze}
              snoozeSecondsLeft={snoozeSecondsLeft}
            />
          )}
        </div>
      </div>

      {/* Available before the camera is live (requesting/denied/error), so
          a stuck "Requesting permission..." or a denied/error screen can
          always be backed out of. Once live, "Turn off camera" moves into
          the control bar instead. */}
      {cameraState !== "idle" && cameraState !== "live" && (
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

      {sessionDiscardedNotice && <p className="session-discarded-notice">{sessionDiscardedNotice}</p>}
    </div>
  );

  // The calibration prompt (before calibration is done) or the control bar
  // (once it is) - whichever is current always sits LAST in the sidebar,
  // after the gauge and metric cards. Keeping it out of videoColumn is
  // what keeps "video, then gauge, then groups" true on mobile even while
  // calibrating - the prompt would otherwise push the gauge below the fold.
  const sidebarFooter = calibrationDone ? (
    <ControlBar
      onRecalibrate={onStartCalibration}
      sessionActive={sessionActive}
      onStopSession={onStopSession}
      onStartNewSession={onRestartSession}
      onTurnOffCamera={onTurnOffCamera}
      settingsProps={settingsProps}
    />
  ) : (
    // A clear, hard-to-miss prompt - calibration is the obvious next step
    // once the camera is live, not one button lost among several.
    <div className="calibration-prompt">
      <h2 className="calibration-prompt-title">Calibrate to start monitoring</h2>
      <p className="calibration-prompt-body">
        A quick ~10 second calibration learns your normal blink and head position. Your session
        starts automatically once it's done.
      </p>
      {calibrationStatus === "running" ? (
        <div className="calibration-countdown">
          <FatigueGauge
            value={((CALIBRATION_DURATION_MS / 1000 - calibrationSecondsLeft) / (CALIBRATION_DURATION_MS / 1000)) * 100}
            valueText={`${calibrationSecondsLeft}s`}
            stateClass="gauge-neutral"
            size="md"
          />
        </div>
      ) : (
        <button type="button" className="btn btn-primary" onClick={onStartCalibration}>
          <TargetIcon />
          Start Calibration
        </button>
      )}
    </div>
  );

  // Before the camera is live, there's no sidebar content yet (no gauge/
  // metrics/controls to show) - just the video column, centered, and no
  // stepper-driven two-column grid.
  if (cameraState !== "live") {
    return (
      <div className="live-layout live-layout-solo">
        {videoColumn}
      </div>
    );
  }

  return (
    <>
      <Stepper cameraState={cameraState} calibrationStatus={calibrationStatus} />
      <div className="live-layout">
        {videoColumn}

        {/* display: contents on mobile - see live-layout.css - so these
            three children flow directly into the same single column right
            after the video, giving "video, then gauge, then groups" with
            no extra mobile-specific markup. */}
        <div className="live-sidebar">
          <div className="gauge-wrapper">
            <FatigueGauge
              value={scorePercent}
              valueText={scorePercent}
              label={fatigueState}
              stateClass={fatigueStateClass}
              size="lg"
            />
          </div>

          <div className="metrics-group-list">
            <MetricGroup
              icon={EyeIcon}
              title="Eyes"
              primaryRows={[
                { label: "PERCLOS", value: `${perclos.toFixed(1)}%` },
                { label: "Blinks/min", value: blinksPerMinute },
              ]}
              secondaryRows={[
                { label: "EAR", value: ear.toFixed(3) },
                { label: "Blinks", value: blinkCount },
              ]}
              showDetails={showDetails}
            />
            <MetricGroup
              icon={MouthIcon}
              title="Mouth"
              primaryRows={[{ label: "Yawns", value: yawnCount }]}
              secondaryRows={[{ label: "MAR", value: mar.toFixed(3) }]}
              showDetails={showDetails}
            />
            <MetricGroup
              icon={HeadIcon}
              title="Head"
              primaryRows={[{ label: "Nods", value: nodCount }]}
              secondaryRows={[{ label: "Pitch", value: `${pitch.toFixed(1)}°` }]}
              showDetails={showDetails}
            />
            <button
              type="button"
              className={showDetails ? "details-toggle details-toggle-open" : "details-toggle"}
              onClick={() => setShowDetails((prev) => !prev)}
              aria-expanded={showDetails}
            >
              {showDetails ? "Hide details" : "Show details"}
              <ChevronDownIcon />
            </button>
          </div>

          {sidebarFooter}
        </div>
      </div>
    </>
  );
}
