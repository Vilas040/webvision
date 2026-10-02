// A small decorative sparkline for the "Real-time detection" feature card -
// a stylized eye-openness signal (mostly flat, with one sharp dip standing
// in for a blink), continuously scrolling. Purely decorative (aria-hidden,
// like FaceMeshHero's own visual) - it illustrates what the app measures,
// it isn't a real readout.

// One "lap" of the waveform, in the SVG's own coordinate space (0-80 wide,
// 0-32 tall) - a plain array of [x, y] points rather than a hand-typed path
// string, so the second (shifted) copy below can be generated from the
// same data instead of re-typing it. Mostly flat near the top ("open"),
// dipping sharply down near the middle for the blink, with a little
// jitter elsewhere so it doesn't read as a dead flat line.
const LAP_WIDTH = 80;
const LAP_POINTS = [
  [0, 10],
  [10, 9],
  [20, 11],
  [28, 10],
  [33, 25],
  [38, 10],
  [46, 9],
  [58, 11],
  [68, 10],
  [80, 10],
];

// Builds an SVG path's `d` attribute from a list of points, optionally
// shifting every x by `offsetX` - used below to draw the second lap
// without re-typing LAP_POINTS a second time.
function lapPath(offsetX) {
  return LAP_POINTS.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x + offsetX},${y}`).join(" ");
}

export default function EyeSparkline() {
  return (
    <div className="eye-sparkline" aria-hidden="true">
      <svg viewBox={`0 0 ${LAP_WIDTH} 32`} className="eye-sparkline-svg" preserveAspectRatio="none">
        {/* Two copies of the same lap, back to back - the viewBox only
            ever shows the first 80 units, so the second only becomes
            visible as the group scrolls - then the loop is invisible,
            same seamless-loop technique Marquee.jsx already uses for its
            own strip, just applied to an SVG <g> instead of a CSS flex
            row. */}
        <g className="eye-sparkline-track">
          <path d={lapPath(0)} />
          <path d={lapPath(LAP_WIDTH)} />
        </g>
      </svg>
      {/* Plain positioned HTML labels, not SVG <text> - same choice
          FaceMeshHero.jsx's HUD chips already made, so these reliably
          pick up the page's own font (see .eye-sparkline-label in
          landing-features.css) with no separate SVG-text font-inheritance
          question to worry about. */}
      <span className="eye-sparkline-label eye-sparkline-label-ear">EAR</span>
      <span className="eye-sparkline-label eye-sparkline-label-blink">blink</span>
    </div>
  );
}
