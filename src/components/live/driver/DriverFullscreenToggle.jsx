import { ExpandIcon, ShrinkIcon } from "../../icons/Icons.jsx";

// Driver mode's OPTIONAL real-fullscreen button - never requested
// automatically (see AppView.jsx's isDriverMode effect's own comment on
// why: Edge's scareware blocker flags pages that go fullscreen via script
// AND play an alarm). A click here is a genuine user gesture, so it's the
// only place requestFullscreen() is ever called. Positioned opposite the
// camera-preview toggle (bottom-left vs. bottom-right) in driver-hud.css.
export default function DriverFullscreenToggle({ isFullscreen, onToggle }) {
  return (
    <button
      type="button"
      className="driver-fullscreen-toggle"
      onClick={onToggle}
      aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
    >
      {isFullscreen ? <ShrinkIcon /> : <ExpandIcon />}
    </button>
  );
}
