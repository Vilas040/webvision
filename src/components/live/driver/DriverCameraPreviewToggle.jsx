import { EyeIcon, EyeOffIcon } from "../../icons/Icons.jsx";

// Small show/hide toggle for the HUD's corner camera preview (see
// CameraStage.jsx's cameraPreviewHidden state - opacity only, the real
// <video>/<canvas> and detectFrame's own per-frame work are completely
// unaffected either way). Positioned over the corner preview box itself
// in driver-hud.css.
export default function DriverCameraPreviewToggle({ hidden, onToggle }) {
  return (
    <button
      type="button"
      className="driver-camera-toggle"
      onClick={onToggle}
      aria-label={hidden ? "Show camera preview" : "Hide camera preview"}
    >
      {hidden ? <EyeOffIcon /> : <EyeIcon />}
    </button>
  );
}
