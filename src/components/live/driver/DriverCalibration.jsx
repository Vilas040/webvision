import FatigueGauge from "../FatigueGauge.jsx";
import { CALIBRATION_DURATION_MS } from "../../../utils/fatigueScore.js";
import { TargetIcon } from "../../icons/Icons.jsx";

// Driver-styled calibration screen - shown inside the HUD's dark overlay
// (behind the still full-size camera preview, see CameraStage.jsx's
// driver-mode-calibrated gating) until calibrationStatus flips "done".
// Presentational only: calibrationStatus/calibrationSecondsLeft/
// onStartCalibration are the exact same state machine CameraStage.jsx's
// own (normal-mode) calibration prompt already drives - nothing here
// talks to AppView.jsx directly or duplicates any calibration logic.
export default function DriverCalibration({ calibrationStatus, calibrationSecondsLeft, onStartCalibration }) {
  return (
    <div className="driver-calibration">
      <h2 className="driver-calibration-title">Calibrate to start your drive</h2>
      <p className="driver-calibration-body">
        A quick ~10 second calibration learns your normal blink and head position.
      </p>
      {calibrationStatus === "running" ? (
        <FatigueGauge
          value={((CALIBRATION_DURATION_MS / 1000 - calibrationSecondsLeft) / (CALIBRATION_DURATION_MS / 1000)) * 100}
          valueText={`${calibrationSecondsLeft}s`}
          stateClass="gauge-neutral"
          size="md"
        />
      ) : (
        <button type="button" className="btn btn-primary driver-calibration-start-btn" onClick={onStartCalibration}>
          <TargetIcon />
          Start Calibration
        </button>
      )}
    </div>
  );
}
