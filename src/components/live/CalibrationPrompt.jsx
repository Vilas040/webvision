import { useId } from "react";
import { useTooltip } from "./useTooltip.js";
import FatigueGauge from "./FatigueGauge.jsx";
import { TargetIcon } from "../icons/Icons.jsx";
import { CALIBRATION_DURATION_MS } from "../../utils/fatigueScore.js";

// Clean floating calibration prompt: renders a primary action button with an
// accessible hover/focus tooltip explaining what calibration does, replacing
// the previously bulky card container. Transforms into the countdown gauge
// while running, and includes a low-emphasis turn-off button.
export default function CalibrationPrompt({
  calibrationDone,
  calibrationStatus,
  calibrationSecondsLeft,
  onStartCalibration,
  onTurnOffCamera,
}) {
  const { open, bind } = useTooltip();
  const tooltipId = useId();

  return (
    <div className={calibrationDone ? "calibration-prompt calibration-prompt-leaving" : "calibration-prompt"}>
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
        <div className="calibration-btn-wrap">
          <button
            type="button"
            className="btn btn-primary calibration-start-btn"
            onClick={onStartCalibration}
            aria-describedby={open ? tooltipId : undefined}
            {...bind}
          >
            <TargetIcon />
            <span>Start Calibration</span>
          </button>

          {open && (
            <div role="tooltip" id={tooltipId} className="calibration-tooltip">
              <strong>Calibrate to start monitoring</strong>
              <span>A quick ~10s scan to learn your normal blink rate and head posture.</span>
            </div>
          )}
        </div>
      )}

      <button type="button" className="btn btn-ghost calibration-turnoff-btn" onClick={onTurnOffCamera}>
        Turn off camera
      </button>
    </div>
  );
}
