import { useDelayedUnmount } from "../../utils/useDelayedUnmount.js";
import { SunIcon } from "../icons/Icons.jsx";
import FatigueGauge from "./FatigueGauge.jsx";
import { EYE_BREAK_LENGTH_MS } from "../../utils/eyeBreak.js";

const BREAK_LENGTH_SECONDS = EYE_BREAK_LENGTH_MS / 1000;

// A separate, simpler sibling of AlertToast.jsx/DistractionToast.jsx/
// ForecastToast.jsx (not a modification of any of them). Reuses the exact
// same `alert-toast`/`alert-toast-mild` CSS classes (zero new CSS) - the
// same "soft" Mild treatment as Distraction/Forecast, since this is a
// gentle nudge, not an urgent alarm. `state` is one of the scheduler's own
// state strings - "breakDue" | "verifying" | "done" | null/anything else
// (nothing to show). AppView.jsx is responsible for not showing this while
// a fatigue toast already occupies the overlay slot (see this component's
// render site in CameraStage.jsx).
export default function EyeBreakToast({ state, verifiedSeconds, onSkip }) {
  const reallyOpen = state === "breakDue" || state === "verifying" || state === "done";
  const shouldRender = useDelayedUnmount(reallyOpen, 350);
  if (!shouldRender) return null;

  const isDone = state === "done";
  const progressPercent = Math.min(100, (verifiedSeconds / BREAK_LENGTH_SECONDS) * 100);
  const secondsLeft = Math.max(0, BREAK_LENGTH_SECONDS - verifiedSeconds);

  return (
    <div
      className={"alert-toast alert-toast-mild " + (reallyOpen ? "alert-toast-enter" : "alert-toast-leaving")}
      role="status"
    >
      <div className="alert-toast-icon-wrap">
        <SunIcon className="alert-toast-icon" />
      </div>
      <div className="alert-toast-body">
        {isDone ? (
          <p className="alert-toast-title">Eye break done ✓</p>
        ) : (
          <>
            <p className="alert-toast-title">Eye break: look at something far away for 20 seconds</p>
            <FatigueGauge value={progressPercent} valueText={`${secondsLeft}s`} stateClass="gauge-neutral" size="md" />
          </>
        )}
      </div>
      {!isDone && (
        <div className="alert-toast-actions">
          <button type="button" className="alert-toast-dismiss" onClick={onSkip}>
            Skip
          </button>
        </div>
      )}
    </div>
  );
}
