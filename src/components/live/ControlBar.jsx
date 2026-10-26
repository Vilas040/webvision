import ControlButton from "./ControlButton.jsx";
import { TargetIcon, StopIcon, PlayIcon, CameraOffIcon, SteeringWheelIcon } from "../icons/Icons.jsx";

// The one control bar used everywhere once calibration is done - rendered
// inline below the camera box, on every breakpoint (see
// .live-footer-controlbar in CameraStage.jsx/live-layout.css; there's no
// separate sticky mobile copy any more). Every button goes through
// ControlButton (see that file) for its custom tooltip + touch label.
// Settings and Analytics used to live here too (a gear popover + a toggle
// button) - both moved to the sidebar/bottom-tab-bar navigation
// (AppShell.jsx), which is now the only way to reach either, so this bar
// only holds session/camera actions.
export default function ControlBar({
  onRecalibrate,
  sessionActive,
  onStopSession,
  onStartNewSession,
  onTurnOffCamera,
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
        <ControlButton
          icon={SteeringWheelIcon}
          label="Driver mode (Beta)"
          description="Experimental full-screen HUD for glanceable monitoring"
          onClick={onEnterDriverMode}
        />
      </div>
    </div>
  );
}
