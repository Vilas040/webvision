import { useEffect, useRef, useState } from "react";
import { useDelayedUnmount } from "../../utils/useDelayedUnmount.js";
import { EyeIcon } from "../icons/Icons.jsx";

// Same soft-toast duration as Mild fatigue's own auto-dismiss (see
// MILD_AUTO_DISMISS_MS in AlertToast.jsx) - this is purely a "how long
// should the toast stay visible" choice, same reasoning as there.
const AUTO_DISMISS_MS = 6000;

// A separate, simpler sibling of AlertToast.jsx (not a modification of it -
// that component is tightly coupled to fatigue-specific title/Silence-
// button logic and stays byte-identical). Reuses AlertToast's exact
// `alert-toast`/`alert-toast-mild` CSS classes (zero new CSS) - the "soft"
// Mild treatment, since this is a gentle nudge, not an urgent alarm.
// `alertType` is "distracted" | "away" | null (null = nothing to show).
// AppView.jsx is responsible for not setting a new alertType while a
// fatigue toast already occupies the overlay slot (see !alertBannerOpen at
// this component's render site in CameraStage.jsx), and for clearing it
// back to null once the attention status exits back to "focused" - that's
// what makes two consecutive episodes of the SAME type still restart this
// toast's own enter animation/auto-dismiss timer below (a straight
// "distracted" -> "distracted" re-set wouldn't be a new effect dependency
// value, but "distracted" -> null -> "distracted" is).
export default function DistractionToast({ alertType, onDismiss }) {
  const [dismissed, setDismissed] = useState(false);
  const seenAlertRef = useRef(null);

  useEffect(() => {
    if (!alertType) {
      seenAlertRef.current = null;
      return undefined;
    }
    if (seenAlertRef.current === alertType) return undefined;
    seenAlertRef.current = alertType;
    setDismissed(false);

    const timeoutId = setTimeout(() => setDismissed(true), AUTO_DISMISS_MS);
    return () => clearTimeout(timeoutId);
  }, [alertType]);

  const reallyOpen = alertType !== null && !dismissed;
  const shouldRender = useDelayedUnmount(reallyOpen, 350);
  if (!shouldRender) return null;

  const title = alertType === "away" ? "Are you still there?" : "Eyes on screen?";

  return (
    <div
      className={"alert-toast alert-toast-mild " + (reallyOpen ? "alert-toast-enter" : "alert-toast-leaving")}
      role="status"
    >
      <div className="alert-toast-icon-wrap">
        <EyeIcon className="alert-toast-icon" />
      </div>
      <div className="alert-toast-body">
        <p className="alert-toast-title">{title}</p>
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
