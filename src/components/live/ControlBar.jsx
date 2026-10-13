import ControlButton from "./ControlButton.jsx";
import SettingsDrawer from "../SettingsDrawer.jsx";
import { TargetIcon, StopIcon, PlayIcon, CameraOffIcon, ChartIcon, SteeringWheelIcon } from "../icons/Icons.jsx";

// The one control bar used everywhere once calibration is done - rendered
// inline below the camera box on desktop (see .live-footer-controlbar in
// CameraStage.jsx/live-layout.css) and reused as-is inside MobileActionBar's
// sticky bottom bar on mobile (see MobileActionBar.jsx), rather than two
// diverging implementations. Every button goes through ControlButton (see
// that file) for its custom tooltip + touch label, except Settings, which
// keeps its own popover-opening markup in SettingsDrawer.jsx.
export default function ControlBar({
  onRecalibrate,
  sessionActive,
  onStopSession,
  onStartNewSession,
  onTurnOffCamera,
  settingsProps,
  isAnalyticsOpen,
  onToggleAnalytics,
  onEnterDriverMode,
}) {
  return (
    <div className="control-bar">
      {/* Three groups, separated by thin dividers, instead of 5 icons
          spread edge-to-edge across the whole camera-box width - see
          .control-bar/.control-bar-group/.control-bar-divider in
          live-layout.css for the compact glass-pill treatment this
          grouping is for. */}
      <div className="control-bar-group">
        <ControlButton
          icon={TargetIcon}
          label="Recalibrate"
          description="Re-learn your normal eyes and head position"
          onClick={onRecalibrate}
        />

        <ControlButton
          icon={sessionActive ? StopIcon : PlayIcon}
          label={sessionActive ? "Stop session" : "Start new session"}
          description={sessionActive ? "Stop recording this session" : "Start a new recording session"}
          onClick={sessionActive ? onStopSession : onStartNewSession}
        />
      </div>

      <span className="control-bar-divider" aria-hidden="true" />

      <div className="control-bar-group">
        <ControlButton
          icon={CameraOffIcon}
          label="Turn off camera"
          description="Turn off the camera and end monitoring"
          onClick={onTurnOffCamera}
          danger
        />
      </div>

      <span className="control-bar-divider" aria-hidden="true" />

      <div className="control-bar-group">
        {/* Settings opens a popover rather than firing one action, so it
            keeps its own button markup - but gets the same tooltip/touch-
            label treatment (see SettingsDrawer.jsx's own gear button). */}
        <SettingsDrawer {...settingsProps} />

        <ControlButton
          icon={ChartIcon}
          label="Analytics"
          description="View live charts and session summary"
          onClick={onToggleAnalytics}
          active={isAnalyticsOpen}
        />
      </div>

      <span className="control-bar-divider" aria-hidden="true" />

      <div className="control-bar-group">
        <ControlButton
          icon={SteeringWheelIcon}
          label="Driver mode"
          description="Full-screen view for glancing at while driving"
          onClick={onEnterDriverMode}
        />
      </div>
    </div>
  );
}
