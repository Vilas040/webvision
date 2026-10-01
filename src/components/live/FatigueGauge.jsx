// A generic circular "ring" gauge, reused in three places in the Live
// view: the main fatigue score (CameraStage.jsx), the calibration
// countdown (also CameraStage.jsx), and an indeterminate loading spinner
// while the detection model is loading - one ring component instead of
// three separate ones.
//
// The ring itself is one SVG <circle> whose visible arc is controlled by
// stroke-dasharray/stroke-dashoffset (a standard SVG trick: dasharray set
// to the circle's full circumference turns it into one dash the length of
// the whole circle, then dashoffset slides that dash around, revealing
// only part of it). The per-frame offset is set through a CSS custom
// property (--dash-offset) rather than a literal inline style - the same
// "dynamic value via a custom property" pattern already used for the
// fatigue bar's --fill-percent elsewhere in this app - with the actual
// `stroke-dashoffset: var(--dash-offset)` plus a `transition` living in
// live-gauge.css, so the ring animates smoothly whenever `value` changes
// without any JS tweening.
const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export default function FatigueGauge({
  value = 0, // 0-100
  label, // small caption, e.g. the fatigue state name or "Calibrating"
  valueText, // the big text in the center, e.g. "42" or "7s"
  stateClass = "gauge-neutral",
  size = "lg", // "lg" (main score) | "md" (calibration countdown)
  indeterminate = false, // true while the model is loading - no real value yet
}) {
  const clamped = Math.max(0, Math.min(100, value));
  // How far around the ring to "erase" - 0 offset means the full circle
  // is drawn (100%), a full circumference of offset means nothing is
  // drawn (0%).
  const dashOffset = CIRCUMFERENCE * (1 - clamped / 100);

  return (
    <div
      className={`fatigue-gauge fatigue-gauge-${size} ${stateClass}${
        indeterminate ? " fatigue-gauge-indeterminate" : ""
      }`}
    >
      <svg viewBox="0 0 120 120" className="fatigue-gauge-svg" aria-hidden="true">
        {/* The dim full-circle track, always visible, showing "the rest"
            of the ring behind the colored progress arc. */}
        <circle className="fatigue-gauge-track" cx="60" cy="60" r={RADIUS} />
        <circle
          className="fatigue-gauge-fill"
          cx="60"
          cy="60"
          r={RADIUS}
          strokeDasharray={CIRCUMFERENCE}
          style={
            indeterminate
              ? // A fixed partial arc (about a quarter of the ring) that
                // spins via CSS (see .fatigue-gauge-indeterminate in
                // live-gauge.css) instead of being value-driven - the
                // classic "loading spinner" look, reusing this same ring.
                { "--dash-offset": CIRCUMFERENCE * 0.75 }
              : { "--dash-offset": dashOffset }
          }
        />
      </svg>
      {!indeterminate && (
        <div className="fatigue-gauge-center">
          <span className="fatigue-gauge-value tabular-nums">{valueText}</span>
          {label && <span className="fatigue-gauge-label">{label}</span>}
        </div>
      )}
    </div>
  );
}
