import { FATIGUE_ALERT_MAX, FATIGUE_MILD_MAX } from "../../utils/fatigueScore.js";

// A small inline-SVG trend line of the fatigue score - no chart library,
// no new dependency, just a polyline. `samples` is expected to already be
// the trailing 5-minute window (AppView's `liveChartSamples` state is
// exactly that - see sessionRecorderRef.current.getLiveWindow() - so this
// component does no time-filtering of its own, just scales whatever
// samples it's given onto a small viewBox).
const WIDTH = 240;
const HEIGHT = 64;

// Where the Alert/Mild/High state bands actually switch (same constants
// getFatigueState() itself uses) - drawn as faint reference lines so the
// line's own position against them reads at a glance, instead of being
// arbitrary round numbers.
function scoreToY(score) {
  return HEIGHT - (Math.max(0, Math.min(100, score)) / 100) * HEIGHT;
}

export default function MiniSparkline({ samples, stateClass = "gauge-neutral" }) {
  if (!samples || samples.length < 2) {
    return (
      <div className="mini-sparkline mini-sparkline-empty">
        <span>Gathering data…</span>
      </div>
    );
  }

  const first = samples[0].t;
  const last = samples[samples.length - 1].t;
  const span = Math.max(1, last - first);

  const points = samples
    .map((s) => {
      const x = ((s.t - first) / span) * WIDTH;
      // Score is 0-100 - invert for SVG's y-down coordinate system so a
      // higher score (more fatigue) draws higher on the line.
      const y = scoreToY(s.score);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const alertY = scoreToY(FATIGUE_ALERT_MAX);
  const mildY = scoreToY(FATIGUE_MILD_MAX);

  return (
    <div className={`mini-sparkline ${stateClass}`}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="mini-sparkline-svg" aria-hidden="true">
        <line x1="0" y1={alertY} x2={WIDTH} y2={alertY} className="mini-sparkline-threshold" />
        <line x1="0" y1={mildY} x2={WIDTH} y2={mildY} className="mini-sparkline-threshold" />
        <polyline points={points} className="mini-sparkline-line" />
      </svg>
    </div>
  );
}
