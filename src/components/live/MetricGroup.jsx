// One metric card (Eyes / Mouth / Head) - a title + icon, a few "primary"
// rows always shown, and a few "secondary" rows only shown once the
// shared Details toggle (owned by CameraStage.jsx, not this component) is
// on. Purely presentational: every number here is computed elsewhere
// (AppView's detectFrame loop) and just handed down as props, same as
// StatsChips.jsx.
export default function MetricGroup({ icon: Icon, title, primaryRows, secondaryRows, showDetails }) {
  return (
    <div className="card metric-group">
      <div className="metric-group-header">
        <Icon className="metric-group-icon" />
        <h3 className="metric-group-title">{title}</h3>
      </div>
      <div className="metric-group-rows">
        {primaryRows.map((row) => (
          <div className="metric-row" key={row.label}>
            <span className="metric-row-label">{row.label}</span>
            <span className="metric-row-value tabular-nums">{row.value}</span>
          </div>
        ))}
        {/* Secondary rows stay in the DOM either way (simpler than
            mounting/unmounting them) - only a CSS class controls whether
            they're visible, which is also what lets them transition in
            smoothly instead of just popping in. */}
        {secondaryRows.map((row) => (
          <div
            className={showDetails ? "metric-row metric-row-secondary" : "metric-row metric-row-secondary metric-row-hidden"}
            key={row.label}
          >
            <span className="metric-row-label">{row.label}</span>
            <span className="metric-row-value tabular-nums">{row.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
