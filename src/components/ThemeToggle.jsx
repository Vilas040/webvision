import { useRef } from "react";
import { useReducedMotion } from "motion/react";
import { useResolvedTheme, applyTheme } from "../utils/theme.js";
import { LightbulbIcon } from "./icons/Icons.jsx";
import "../styles/theme-toggle.css";

// The ONE light/dark control in the app - a 44px round "glass" bulb
// button, fully self-contained (reads/writes the single shared theme via
// theme.js's hook + applyTheme(), no props needed from any parent) so it
// can be dropped in multiple places - the landing nav, the camera panel -
// with no prop plumbing and exactly one implementation to keep in sync.
// This replaces the old "Dark theme" checkbox that used to live in
// SettingsDrawer.jsx.
export default function ThemeToggle({ className }) {
  const theme = useResolvedTheme();
  const isLight = theme === "light";
  const buttonRef = useRef(null);
  // Same hook FeatureGrid.jsx/FaceMeshHero.jsx already use elsewhere in
  // this app, read once here (not re-checked per click) and closed over
  // by handleClick below.
  const prefersReducedMotion = useReducedMotion();

  function handleClick() {
    const next = isLight ? "dark" : "light";
    const supportsViewTransition = typeof document.startViewTransition === "function";

    // No animation at all under reduced motion - checked here in JS
    // rather than relying on the blanket CSS override in index.css to
    // reach the view-transition pseudo-elements, which live outside the
    // normal document tree a plain `*` selector matches and aren't
    // guaranteed to be caught by it in every browser.
    if (prefersReducedMotion || !supportsViewTransition) {
      applyTheme(next);
      return;
    }

    // Circular reveal centered on THIS button - radius reaches the
    // farthest corner so the circle always fully covers the screen by the
    // time it finishes. See the matching `theme-reveal` @keyframes in
    // index.css for how these three custom properties actually drive it.
    const rect = buttonRef.current.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty("--theme-toggle-x", `${x}px`);
    rootStyle.setProperty("--theme-toggle-y", `${y}px`);
    rootStyle.setProperty("--theme-toggle-radius", `${radius}px`);

    document.startViewTransition(() => applyTheme(next));
  }

  // aria-pressed reflects whether the bulb is currently "on" (light mode
  // active) - aria-label/title instead describe the ACTION a click will
  // take (per the exact wording asked for), not the current state, so a
  // screen reader user hears what's about to happen, not what already is.
  const actionLabel = isLight ? "Switch to dark mode" : "Switch to light mode";

  return (
    <button
      ref={buttonRef}
      type="button"
      className={`theme-toggle-btn${isLight ? " theme-toggle-lit" : ""}${className ? ` ${className}` : ""}`}
      onClick={handleClick}
      aria-pressed={isLight}
      aria-label={actionLabel}
      title={actionLabel}
    >
      <LightbulbIcon />
    </button>
  );
}
