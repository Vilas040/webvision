import { createPortal } from "react-dom";

// "End drive?" confirmation - every Driver mode exit trigger (Exit
// button, Esc, swipe-down, long-press) opens this instead of exiting
// straight away. Portaled to document.body and hand-rolled (backdrop
// button + role="dialog" card) the same way DriverModeAck.jsx already is
// - there's no shared Modal primitive in this codebase to use instead.
// `driver-hud` forces the always-dark palette on this card too (see
// driver-mode.css's own comment on that class) - a portal doesn't inherit
// it from .driver-mode-overlay, since it isn't a DOM descendant of it.
//
// Two different layouts depending on HOW Driver mode was entered (see
// isDriveRouteEntry's own comment in AppView.jsx): a fresh #drive visit
// from the home page only offers Keep driving / End (per the spec,
// literally); entering from the sidebar/control-bar on an already-running
// dashboard session also offers a middle "Back to dashboard" option that
// leaves the session running, untouched, with no summary shown.
export default function DriverExitConfirm({ isDriveRouteEntry, onKeepDriving, onBackToDashboard, onEnd }) {
  return createPortal(
    <>
      <button
        type="button"
        className="driver-exit-confirm-backdrop"
        aria-label="Close"
        tabIndex={-1}
        onClick={onKeepDriving}
      />
      <div
        className="driver-exit-confirm driver-hud"
        role="dialog"
        aria-label={isDriveRouteEntry ? "End drive?" : "Exit Driver mode?"}
      >
        <h2 className="driver-exit-confirm-title">{isDriveRouteEntry ? "End drive?" : "Exit Driver mode?"}</h2>
        <div className="driver-exit-confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={onKeepDriving}>
            Keep driving
          </button>
          {!isDriveRouteEntry && (
            <button type="button" className="btn btn-secondary" onClick={onBackToDashboard}>
              Back to dashboard
            </button>
          )}
          <button type="button" className="btn btn-primary driver-exit-confirm-end" onClick={onEnd}>
            {isDriveRouteEntry ? "End" : "End session"}
          </button>
        </div>
      </div>
    </>,
    document.body
  );
}
