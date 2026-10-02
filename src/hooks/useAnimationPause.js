import { useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";

// Shared "should this ambient animation be frozen right now" check - true
// whenever the tab is hidden (no point animating something nobody can see)
// or the user has asked their OS to reduce motion. Used by Logo.jsx so
// every instance of the logo (nav headers, footer, anywhere else it's
// dropped in) follows the exact same rule with no per-caller opt-out.
export function useAnimationPause() {
  const prefersReducedMotion = useReducedMotion();
  const [tabHidden, setTabHidden] = useState(() => document.hidden);

  useEffect(() => {
    function handleVisibilityChange() {
      setTabHidden(document.hidden);
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  return tabHidden || prefersReducedMotion;
}
