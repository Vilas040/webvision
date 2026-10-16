// One compact metric tile in LiveScoreColumn.jsx's always-visible 2-column
// grid - label above, big value below, no accordion/expand behaviour (the
// old per-card MetricGroup accordion this replaced lived in the now-deleted
// MetricGroup.jsx). Purely presentational: every value here is computed
// elsewhere (AppView's detectFrame loop) and just handed down as a prop.
export default function MetricTile({ label, value, fullWidth = false, raw = false }) {
  return (
    <div className={fullWidth ? "metric-tile metric-tile-full" : "metric-tile"}>
      <span className="metric-tile-label">
        {label}
        {raw && <span className="metric-tile-raw-badge">raw</span>}
      </span>
      <span className="metric-tile-value tabular-nums">{value}</span>
    </div>
  );
}
