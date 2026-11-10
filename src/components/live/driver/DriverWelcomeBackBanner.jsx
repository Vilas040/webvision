import { useEffect, useRef, useState } from "react";
import { useDelayedUnmount } from "../../../utils/useDelayedUnmount.js";

// How long the banner stays up once shown - same "auto-dismiss after a
// few seconds" idea as AlertToast.jsx's own MILD_AUTO_DISMISS_MS, just
// shorter (this is a brief confirmation, not something needing a response).
const WELCOME_BACK_VISIBLE_MS = 4000;
const WELCOME_BACK_EXIT_MS = 350;

// A brief "Welcome back" banner on recovery (fatigue returning to Alert
// after Mild/High) - purely presentational, its own local transition
// watch. This is independent of utils/voice.js's own spoken "Welcome
// back" line (same wording, different trigger/cooldown entirely) - this
// component never touches that file or its cooldown logic.
export default function DriverWelcomeBackBanner({
  fatigueState,
  firstName,
  suppressed = false,
  suppressOnRecovery = false,
}) {
  const [visible, setVisible] = useState(false);
  const prevStateRef = useRef(fatigueState);

  useEffect(() => {
    const prevState = prevStateRef.current;
    prevStateRef.current = fatigueState;
    if (!prevState || prevState === "Alert" || fatigueState !== "Alert") return undefined;
    if (suppressOnRecovery) return undefined;

    setVisible(true);
    const timeoutId = setTimeout(() => setVisible(false), WELCOME_BACK_VISIBLE_MS);
    return () => clearTimeout(timeoutId);
  }, [fatigueState, suppressOnRecovery]);

  const shouldRender = useDelayedUnmount(visible, WELCOME_BACK_EXIT_MS);
  if (!shouldRender || suppressed) return null;

  return (
    <div className={`driver-welcome-back${visible ? " driver-welcome-back-enter" : " driver-welcome-back-leaving"}`} role="status">
      {firstName ? `Welcome back, ${firstName}` : "Welcome back"}
    </div>
  );
}
