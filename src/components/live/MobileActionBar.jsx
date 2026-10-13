import { createPortal } from "react-dom";
import SettingsDrawer from "../SettingsDrawer.jsx";
import ControlBar from "./ControlBar.jsx";
import { CameraIcon, ClockIcon, ChartIcon } from "../icons/Icons.jsx";
import "../../styles/mobile-action-bar.css";

// Figures out the one main button's label/handler/disabled state from the
// same camera/session state CameraStage.jsx already renders around - this
// is a presentational re-derivation of state that already exists, not a
// second source of truth for it. Calibration itself ("Start calibration"/
// "Calibrating... Ns") is NOT handled here any more - the in-flow
// calibration prompt in CameraStage.jsx's live-footer now covers that
// uniformly on every breakpoint, so this only ever needs to cover getting
// the camera on in the first place, or the session toggle once it's
// already running (post-calibration actions move to ControlBar below).
function getMainAction({ cameraState, sessionActive, onTurnOnCamera, onRetryCamera, onStopSession, onRestartSession }) {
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
  // cameraState is "live" and not yet calibrated from here on - the
  // calibration prompt itself is shown in-flow above this bar, so there's
  // nothing for the main button to do but mirror the session toggle for
  // the (rare) case calibration is already done but this still renders for
  // one tick - kept simple and safe rather than returning nothing.
  return sessionActive
    ? { label: "Stop session", onClick: onStopSession }
    : { label: "Start session", onClick: onRestartSession };
}

// The sticky bottom chrome for the Live view on mobile (<900px - CSS in
// mobile-action-bar.css hides this entirely at >=900px). Rendered once,
// outside both tab panels, so it persists across the Live/History switch it
// itself controls. Two looks, swapped by `calibrationDone` (confirmed with
// the user - a single sticky bar, not two stacked ones): before
// calibration, Live/History tabs + the dynamic main action button +
// Settings/Analytics; once calibrated, the SAME ControlBar used on desktop
// (Recalibrate/Stop session/Turn off camera/Settings/Analytics) - the tab
// switcher isn't reachable from here during that state, but reappears once
// the camera is turned off (monitoring never depended on which tab was
// active). Every prop here is something AppView.jsx already has lying
// around for its own use - no new state was added anywhere else to support
// this.
export default function MobileActionBar({
  activeTab,
  onChangeTab,
  cameraState,
  calibrationStatus,
  onTurnOnCamera,
  onRetryCamera,
  onRecalibrate,
  sessionActive,
  onStopSession,
  onRestartSession,
  onTurnOffCamera,
  settingsProps,
  isAnalyticsOpen,
  onToggleAnalytics,
  onEnterDriverMode,
}) {
  const calibrationDone = calibrationStatus === "done";

  // Portaled straight to document.body rather than rendered in place -
  // this is position:fixed, meant to stick to the real viewport, but
  // AppView.jsx sits inside App.jsx's .page-enter transition wrapper,
  // which (per the detailed comment on .page-enter in transition.css) is
  // a containing block for fixed-position descendants for the page's
  // entire lifetime, not just during its own 500ms entrance animation.
  // Without the portal this bar would anchor to .app's own box instead of
  // the viewport - fine when .app happens to be tall enough to fill the
  // screen, visibly wrong (floating mid-page, or clipped) whenever it isn't.
  if (calibrationDone) {
    return createPortal(
      <div className="mobile-action-bar">
        <ControlBar
          onRecalibrate={onRecalibrate}
          sessionActive={sessionActive}
          onStopSession={onStopSession}
          onStartNewSession={onRestartSession}
          onTurnOffCamera={onTurnOffCamera}
          settingsProps={settingsProps}
          isAnalyticsOpen={isAnalyticsOpen}
          onToggleAnalytics={onToggleAnalytics}
          onEnterDriverMode={onEnterDriverMode}
        />
      </div>,
      document.body
    );
  }

  const mainAction = getMainAction({ cameraState, sessionActive, onTurnOnCamera, onRetryCamera, onStopSession, onRestartSession });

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
        <button
          type="button"
          className={isAnalyticsOpen ? "icon-btn icon-btn-active" : "icon-btn"}
          onClick={onToggleAnalytics}
          aria-label="Analytics"
          aria-pressed={isAnalyticsOpen}
        >
          <ChartIcon />
        </button>
        <SettingsDrawer {...settingsProps} />
      </div>
    </div>,
    document.body
  );
}
