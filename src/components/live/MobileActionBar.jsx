import { createPortal } from "react-dom";
import SettingsDrawer from "../SettingsDrawer.jsx";
import { CameraIcon, ClockIcon, ChartIcon } from "../icons/Icons.jsx";
import "../../styles/mobile-action-bar.css";

// Figures out the one main button's label/handler/disabled state from the
// same camera/calibration/session state CameraStage.jsx already renders
// around - this is a presentational re-derivation of state that already
// exists, not a second source of truth for it. Kept as a plain function
// (not inline in the JSX below) so the step logic reads as one list
// instead of a nested ternary chain.
function getMainAction({
  cameraState,
  calibrationStatus,
  calibrationSecondsLeft,
  sessionActive,
  onTurnOnCamera,
  onRetryCamera,
  onStartCalibration,
  onStopSession,
  onRestartSession,
}) {
  if (cameraState === "idle") {
    return { label: "Turn on camera", onClick: onTurnOnCamera };
  }
  if (cameraState === "requesting") {
    return { label: "Requesting camera…", disabled: true };
  }
  if (cameraState === "loading-model") {
    return { label: "Loading model…", disabled: true };
  }
  if (cameraState === "denied" || cameraState === "error" || cameraState === "no-face") {
    return { label: "Retry", onClick: onRetryCamera };
  }
  // cameraState is "live" from here on.
  if (calibrationStatus === "running") {
    return { label: `Calibrating… ${calibrationSecondsLeft}s`, disabled: true };
  }
  if (calibrationStatus !== "done") {
    return { label: "Start calibration", onClick: onStartCalibration };
  }
  // Mirrors ControlBar.jsx's own sessionActive ? stop : start toggle -
  // same two handlers, just surfaced here too since ControlBar's copy of
  // this button is hidden on mobile (see .control-bar-item-relocated).
  return sessionActive
    ? { label: "Stop session", onClick: onStopSession }
    : { label: "Start session", onClick: onRestartSession };
}

// The sticky bottom chrome for the Live view on mobile (<900px - CSS in
// mobile-action-bar.css hides this entirely at >=900px). Rendered once,
// outside both tab panels, so it persists across the Live/History switch
// it itself controls. Three groups: the Live/History switch (replacing
// the top .tabs bar there - see dashboard.css), the one main action
// button that follows the current step, and Settings/Analytics. Every
// prop here is something AppView.jsx already has lying around for its own
// use - no new state was added anywhere else to support this.
export default function MobileActionBar({
  activeTab,
  onChangeTab,
  cameraState,
  calibrationStatus,
  calibrationSecondsLeft,
  onTurnOnCamera,
  onRetryCamera,
  onStartCalibration,
  sessionActive,
  onStopSession,
  onRestartSession,
  settingsProps,
  onOpenAnalytics,
}) {
  const mainAction = getMainAction({
    cameraState,
    calibrationStatus,
    calibrationSecondsLeft,
    sessionActive,
    onTurnOnCamera,
    onRetryCamera,
    onStartCalibration,
    onStopSession,
    onRestartSession,
  });

  // Portaled straight to document.body rather than rendered in place -
  // this is position:fixed, meant to stick to the real viewport, but
  // AppView.jsx sits inside App.jsx's .page-enter transition wrapper,
  // which (per the detailed comment on .page-enter in transition.css) is
  // a containing block for fixed-position descendants for the page's
  // entire lifetime, not just during its own 500ms entrance animation.
  // Without the portal this bar would anchor to .app's own box instead of
  // the viewport - fine when .app happens to be tall enough to fill the
  // screen, visibly wrong (floating mid-page, or clipped) whenever it isn't.
  return createPortal(
    <div className="mobile-action-bar">
      <div className="mobile-action-bar-tabs">
        <button
          type="button"
          className={activeTab === "live" ? "mobile-action-bar-tab mobile-action-bar-tab-active" : "mobile-action-bar-tab"}
          onClick={() => onChangeTab("live")}
          aria-label="Live"
          aria-pressed={activeTab === "live"}
        >
          <CameraIcon />
        </button>
        <button
          type="button"
          className={activeTab === "history" ? "mobile-action-bar-tab mobile-action-bar-tab-active" : "mobile-action-bar-tab"}
          onClick={() => onChangeTab("history")}
          aria-label="History"
          aria-pressed={activeTab === "history"}
        >
          <ClockIcon />
        </button>
      </div>

      <button
        type="button"
        className="btn btn-primary mobile-action-bar-main"
        onClick={mainAction.onClick}
        disabled={mainAction.disabled || !mainAction.onClick}
      >
        {mainAction.disabled && <span className="btn-spinner" aria-hidden="true" />}
        {mainAction.label}
      </button>

      <div className="mobile-action-bar-utils">
        <button type="button" className="icon-btn" onClick={onOpenAnalytics} aria-label="Open analytics">
          <ChartIcon />
        </button>
        <SettingsDrawer {...settingsProps} />
      </div>
    </div>,
    document.body
  );
}
