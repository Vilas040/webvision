import { createPortal } from "react-dom";

// The one-time safety notice shown the first time Driver mode is opened
// (see AppView.jsx's driverModeAckOpen/DRIVER_MODE_ACKNOWLEDGED_STORAGE_KEY).
// Portaled straight to document.body for the same reason AppShell.jsx's
// sidebar/tab-bar are - this can be triggered from deep inside the
// camera's control bar, which sits inside App.jsx's .page-enter transition
// wrapper (a containing block for fixed-position descendants for the
// page's entire lifetime, see that file's own comment), so a plain
// position:fixed div here would anchor to .app's box instead of the real
// viewport without the portal. Its own backdrop button (driver-mode.css)
// is a dedicated class, not a reuse of Settings' - so a future change to
// Settings' own stacking never risks landing a backdrop on top of this
// dialog. Visually clones the calibration prompt's own card chrome
// (camera-stage.css/driver-mode.css) rather than inventing a new modal look.
export default function DriverModeAck({ open, onAcknowledge, onDismiss }) {
  if (!open) return null;

  return createPortal(
    <>
      <button
        type="button"
        className="driver-mode-ack-backdrop"
        aria-label="Close"
        tabIndex={-1}
        onClick={onDismiss}
      />
      <div className="driver-mode-ack driver-hud" role="dialog" aria-label="Driver mode notice">
        <p className="driver-mode-ack-text">
          Driver mode is an assistive demo, not a safety device. Mount your phone before driving
          and never interact with it while moving.
        </p>
        <button type="button" className="btn btn-primary" onClick={onAcknowledge}>
          I understand
        </button>
      </div>
    </>,
    document.body
  );
}
