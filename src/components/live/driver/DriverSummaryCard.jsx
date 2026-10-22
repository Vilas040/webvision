import { createPortal } from "react-dom";
import { formatDuration } from "../../../utils/format.js";
import { DownloadIcon } from "../../icons/Icons.jsx";

// The drive-summary card shown after "End"/"End session" (see
// DriverExitConfirm.jsx) - duration/alerts/microsleeps/distractions are
// exactly the same currentSummary/activeDurationSeconds AppView.jsx
// already computes and shows on the Session analytics page; Download PDF
// reuses the existing useReportDownload/handleDownloadLiveReport wiring
// as-is. Same hand-rolled portal pattern as DriverModeAck.jsx/
// DriverExitConfirm.jsx - no shared Modal primitive exists to use instead.
//
// `variant` picks the trailing button per how Driver mode was entered
// (see DriverExitConfirm's own comment): "home" (fresh #drive visit) goes
// all the way back to the landing page; "dashboard" (sidebar/control-bar
// entry) returns to the now-stopped-session dashboard instead.
export default function DriverSummaryCard({
  variant,
  durationSeconds,
  totalAlerts,
  totalMicrosleeps,
  totalDistractions,
  onDownloadReport,
  isGeneratingReport,
  onBackHome,
  onBackToDashboard,
  driverName,
}) {
  return createPortal(
    <>
      <div className="driver-exit-confirm-backdrop" aria-hidden="true" />
      <div className="driver-summary-card driver-hud" role="dialog" aria-label="Drive summary">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)" }}>
          <h2 className="driver-summary-title" style={{ margin: 0 }}>
            {driverName ? `Drive summary · ${driverName}` : "Drive summary"}
          </h2>
          <span className="driver-profile-pill-tag">PROTOTYPE</span>
        </div>
        <dl className="driver-summary-stats">
          <div className="driver-summary-stat">
            <dt>Duration</dt>
            <dd className="tabular-nums">{formatDuration(durationSeconds)}</dd>
          </div>
          <div className="driver-summary-stat">
            <dt>Alerts</dt>
            <dd className="tabular-nums">{totalAlerts}</dd>
          </div>
          <div className="driver-summary-stat">
            <dt>Microsleeps</dt>
            <dd className="tabular-nums">{totalMicrosleeps}</dd>
          </div>
          <div className="driver-summary-stat">
            <dt>Distractions</dt>
            <dd className="tabular-nums">{totalDistractions}</dd>
          </div>
        </dl>
        <div className="driver-summary-actions">
          <button type="button" className="btn btn-secondary" onClick={onDownloadReport} disabled={isGeneratingReport}>
            {isGeneratingReport ? <span className="btn-spinner" aria-hidden="true" /> : <DownloadIcon />}
            {isGeneratingReport ? "Generating…" : "Download PDF"}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={variant === "home" ? onBackHome : onBackToDashboard}
          >
            {variant === "home" ? "Back home" : "Back to dashboard"}
          </button>
        </div>
      </div>
    </>,
    document.body
  );
}
