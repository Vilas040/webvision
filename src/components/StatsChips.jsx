// Compact "chip" readouts shown over the video on desktop, and in a strip
// directly under the video on phones (see .stats-overlay in
// camera-stage.css for how the SAME markup below is repositioned between
// those two layouts with only CSS - no separate desktop/phone JSX).
// Purely presentational: every number here is computed elsewhere (inside
// AppView's detectFrame loop) and just handed down as props.
export default function StatsChips({
  faceDetected,
  fatigueState,
  scorePercent,
  perclos,
  ear,
  mar,
  pitch,
  blinkCount,
  yawnCount,
  nodCount,
}) {
  if (!faceDetected) {
    return (
      <div className="stats-overlay">
        <span className="stat-chip stat-chip-warning">No face detected</span>
      </div>
    );
  }

  // Colors the fatigue chip to match the current state, the same three
  // states used everywhere else (App.css's .fatigue-state-*) - computed
  // here (not passed as a prop) since this is the only place that needs a
  // CHIP-flavored (background+text) version instead of the text-only one.
  const fatigueChipClass =
    fatigueState === "High fatigue"
      ? "stat-chip-high"
      : fatigueState === "Mild fatigue"
      ? "stat-chip-mild"
      : "stat-chip-alert";

  return (
    <div className="stats-overlay">
      <span className={`stat-chip ${fatigueChipClass}`}>
        {fatigueState} &middot; {scorePercent}
      </span>
      <span className="stat-chip">PERCLOS {perclos.toFixed(1)}%</span>
      <span className="stat-chip">EAR {ear.toFixed(3)}</span>
      <span className="stat-chip">MAR {mar.toFixed(3)}</span>
      <span className="stat-chip">Pitch {pitch.toFixed(1)}&deg;</span>
      <span className="stat-chip">Blinks {blinkCount}</span>
      <span className="stat-chip">Yawns {yawnCount}</span>
      <span className="stat-chip">Nods {nodCount}</span>
    </div>
  );
}
