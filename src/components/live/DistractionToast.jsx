import { useEffect, useRef, useState } from "react";
import { useDelayedUnmount } from "../../utils/useDelayedUnmount.js";
import { EyeIcon } from "../icons/Icons.jsx";

// Reuses AlertToast's CSS pill chrome. Stays open the entire time the user is
// actively distracted or away (unless manually dismissed), then switches in-place
// into a calm post-recovery confirmation ("You were distracted" / "You were away")
// held by AppView for ALERT_RECOVERY_HOLD_MS after eyes return.
export default function DistractionToast({ alertType, recovered = false, onDismiss }) {
  const [dismissed, setDismissed] = useState(false);
  const seenAlertRef = useRef(null);
  const prevRecoveredRef = useRef(recovered);

  // Cache last displayed values so the 250ms fly-out animation preserves the
  // "You were distracted" recovered look until unmounted.
  const [displayState, setDisplayState] = useState(() => ({ type: alertType, recovered }));
  if (alertType !== null && (alertType !== displayState.type || recovered !== displayState.recovered)) {
    setDisplayState({ type: alertType, recovered });
  }

  useEffect(() => {
    if (!alertType) {
      seenAlertRef.current = null;
      prevRecoveredRef.current = false;
      return;
    }

    const wasRecovered = prevRecoveredRef.current;
    prevRecoveredRef.current = recovered;
    const isRelapse = wasRecovered && !recovered;

    if (seenAlertRef.current === alertType && !isRelapse) return;
    seenAlertRef.current = alertType;
    setDismissed(false);
  }, [alertType, recovered]);

  const reallyOpen = alertType !== null && !dismissed;
  const shouldRender = useDelayedUnmount(reallyOpen, 350);
  if (!shouldRender) return null;

  const isAway = displayState.type === "away";
  const isRecovered = Boolean(displayState.recovered);

  const title = isRecovered
    ? isAway
      ? "You were away"
      : "You were distracted"
    : isAway
    ? "Away from screen"
    : "Distracted";

  const message = isRecovered
    ? isAway
      ? "Welcome back — face detected."
      : "Eyes back on the screen."
    : isAway
    ? "Return to frame to continue."
    : "Look back at the screen.";

  return (
    <div
      className={
        "alert-toast " +
        (isRecovered ? "alert-toast-recovered" : "alert-toast-mild") +
        " " +
        (reallyOpen ? "alert-toast-enter" : "alert-toast-leaving")
      }
      role="status"
    >
      <div className="alert-toast-icon-wrap">
        <EyeIcon className="alert-toast-icon" />
      </div>
      <div className="alert-toast-body">
        <p className="alert-toast-title">{title}</p>
        <p className="alert-toast-message">{message}</p>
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
