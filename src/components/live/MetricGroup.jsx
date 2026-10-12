import { ChevronDownIcon } from "../icons/Icons.jsx";

// One metric card (Eyes / Mouth / Head) - a title + icon, a few "primary"
// rows always shown, and a few "secondary" rows only shown once THIS
// card's own chevron is open. Each card owns its own expanded state
// (passed down as `expanded`/`onToggleExpanded` by CameraStage.jsx) rather
// than sharing one global toggle, so opening Eyes doesn't affect Mouth or
// Head. Purely presentational: every number here is computed elsewhere
// (AppView's detectFrame loop) and just handed down as props, same as
// StatsChips.jsx.
export default function MetricGroup({ icon: Icon, title, primaryRows, secondaryRows, expanded, onToggleExpanded, className = "" }) {
  return (
    <div className={className ? `card metric-group ${className}` : "card metric-group"}>
      <div className="metric-group-header">
        <Icon className="metric-group-icon" />
        <h3 className="metric-group-title">{title}</h3>
        {/* Per-card expand - see .metric-expand-btn in live-metrics.css for
            the 180°-rotate-on-open chevron animation (transform only). */}
        <button
          type="button"
          className={expanded ? "metric-expand-btn metric-expand-btn-open" : "metric-expand-btn"}
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          aria-label={`${expanded ? "Hide" : "Show"} ${title} details`}
        >
          <ChevronDownIcon />
        </button>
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
            className={expanded ? "metric-row metric-row-secondary" : "metric-row metric-row-secondary metric-row-hidden"}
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
