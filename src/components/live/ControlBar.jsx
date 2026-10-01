import SettingsDrawer from "../SettingsDrawer.jsx";
import { TargetIcon, StopIcon, PlayIcon, CameraOffIcon } from "../icons/Icons.jsx";

// The compact icon-button row shown once calibration is done - grouping
// Recalibrate, the session start/stop toggle, Turn off camera, and
// Settings (moved here from the app header) into one place, per the
// "group ... into one clear control bar" request. Every button is
// icon-only with an aria-label/title (see .icon-btn in live-layout.css)
// instead of icon+text, to stay compact - `settingsProps` is just the
// same bundle of props SettingsDrawer.jsx already takes, passed through
// as one object instead of repeating ~13 individual props here.
export default function ControlBar({
  onRecalibrate,
  sessionActive,
  onStopSession,
  onStartNewSession,
  onTurnOffCamera,
  settingsProps,
}) {
  return (
    <div className="control-bar">
      <button
        type="button"
        className="icon-btn"
        onClick={onRecalibrate}
        title="Recalibrate"
        aria-label="Recalibrate"
      >
        <TargetIcon />
      </button>

      {/* control-bar-item-relocated: hidden on mobile (live-layout.css) -
          the sticky MobileActionBar's main button already covers this
          exact sessionActive ? stop : start toggle there (see
          MobileActionBar.jsx, which mirrors this same conditional).
          Recalibrate and Turn off camera below are NOT relocated, so they
          keep showing here on mobile too - nothing else gives access to
          either of those. */}
      <button
        type="button"
        className="icon-btn control-bar-item-relocated"
        onClick={sessionActive ? onStopSession : onStartNewSession}
        title={sessionActive ? "Stop session" : "Start new session"}
        aria-label={sessionActive ? "Stop session" : "Start new session"}
      >
        {sessionActive ? <StopIcon /> : <PlayIcon />}
      </button>

      <button
        type="button"
        className="icon-btn icon-btn-danger"
        onClick={onTurnOffCamera}
        title="Turn off camera"
        aria-label="Turn off camera"
      >
        <CameraOffIcon />
      </button>

      {/* Also relocated on mobile - MobileActionBar renders its own
          independent SettingsDrawer instance there (safe to have two;
          it owns its own open/closed state). */}
      <div className="control-bar-item-relocated">
        <SettingsDrawer {...settingsProps} />
      </div>
    </div>
  );
}
