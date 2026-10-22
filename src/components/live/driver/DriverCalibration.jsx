import FatigueGauge from "../FatigueGauge.jsx";
import { CALIBRATION_DURATION_MS } from "../../../utils/fatigueScore.js";
import { TargetIcon } from "../../icons/Icons.jsx";

// Driver-styled calibration screen - positioned to accompany the prominent
// centered camera preview so the driver can see their face in real-time,
// check head posture, and clearly understand calibration progress.
export default function DriverCalibration({ calibrationStatus, calibrationSecondsLeft, onStartCalibration }) {
  const isRunning = calibrationStatus === "running";

  return (
    <div className="driver-calibration">
      <div className="driver-calibration-card">
        <div className="driver-calibration-tag">
          <span className="driver-calibration-dot" />
          <span>FACE ALIGNMENT & CALIBRATION</span>
        </div>

        <h2 className="driver-calibration-title">
          {isRunning ? "Calibrating Posture..." : "Align Your Face to Start"}
        </h2>
        <p className="driver-calibration-body">
          {isRunning
            ? "Keep looking straight ahead at the road in your natural driving posture."
            : "Check your face in the live camera feed above, then tap Start Calibration."}
        </p>

        {isRunning ? (
          <div className="driver-calibration-countdown">
            <FatigueGauge
              value={((CALIBRATION_DURATION_MS / 1000 - calibrationSecondsLeft) / (CALIBRATION_DURATION_MS / 1000)) * 100}
              valueText={`${calibrationSecondsLeft}s`}
              stateClass="gauge-neutral"
              size="md"
            />
            <span className="driver-calibration-time-note">Hold steady · 10s baseline</span>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-primary driver-calibration-start-btn"
            onClick={onStartCalibration}
          >
            <TargetIcon />
            Start Calibration (10s)
          </button>
        )}
      </div>
    </div>
  );
}

