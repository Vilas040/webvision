import { useEffect, useRef, useState } from "react";
import { useDelayedUnmount } from "../../utils/useDelayedUnmount.js";
import { ChartIcon } from "../icons/Icons.jsx";

// Same soft-toast duration as Mild fatigue's own auto-dismiss (see
// MILD_AUTO_DISMISS_MS in AlertToast.jsx) - this is purely a "how long
// should the toast stay visible" choice, same reasoning as there.
const AUTO_DISMISS_MS = 6000;

// A separate, simpler sibling of AlertToast.jsx/DistractionToast.jsx (not a
// modification of either). Reuses the exact same `alert-toast`/
// `alert-toast-mild` CSS classes (zero new CSS) - this is the one-time
// early-warning nudge from utils/forecast.js's trend projection, so it gets
// the same "soft" Mild treatment as DistractionToast, not an urgent one.
// `warning` is `{ minutes } | null` (null = nothing to show). AppView.jsx
// is responsible for not setting a new warning while a fatigue OR
// distraction toast already occupies the overlay slot (see this
// component's render site in CameraStage.jsx), and for only ever setting it
// once per early-warning firing (the 5-minute cooldown + "already warned"
// edge-detection both live in AppView.jsx, not here).
export default function ForecastToast({ warning, onDismiss }) {
  const [dismissed, setDismissed] = useState(false);
  const seenWarningRef = useRef(null);

  useEffect(() => {
    if (!warning) {
      seenWarningRef.current = null;
      return undefined;
    }
    if (seenWarningRef.current === warning) return undefined;
    seenWarningRef.current = warning;
    setDismissed(false);

    const timeoutId = setTimeout(() => setDismissed(true), AUTO_DISMISS_MS);
    return () => clearTimeout(timeoutId);
  }, [warning]);

  const reallyOpen = warning !== null && !dismissed;
  const shouldRender = useDelayedUnmount(reallyOpen, 350);
  if (!shouldRender) return null;

  return (
    <div
      className={"alert-toast alert-toast-mild " + (reallyOpen ? "alert-toast-enter" : "alert-toast-leaving")}
      role="status"
    >
      <div className="alert-toast-icon-wrap">
        <ChartIcon className="alert-toast-icon" />
      </div>
      <div className="alert-toast-body">
        <p className="alert-toast-title">Fatigue rising</p>
        <p className="alert-toast-message">
          {/* A rounded-to-0 minutes value means the real prediction was
              under a minute - "~0 min" would misleadingly read as "no time
              left" rather than "almost there". */}
          High fatigue likely{" "}
          {warning && warning.minutes > 0 ? `in ~${warning.minutes} min` : "imminent"}. Consider a short break.
        </p>
      </div>
      <div className="alert-toast-actions">
        <button
          type="button"
          className="alert-toast-dismiss"
          onClick={() => {
            setDismissed(true);
            onDismiss?.();
          }}
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
