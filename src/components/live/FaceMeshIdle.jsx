// A soft, simplified face-mesh illustration for the camera's idle state -
// the same visual language as the landing page's hero face-mesh (dots +
// connecting lines, a blinking eye pair), but deliberately lighter: fewer
// points, lower opacity, and NO Framer Motion import - just one plain CSS
// opacity fade-in on mount, per this view's "keep it lightweight" /
// "landing-page effects stay unmounted" requirement. The two components
// aren't shared on purpose - they have different weight budgets.
//
// The outer ring is computed with simple trigonometry (same technique as
// the logo's dot ring and the landing hero's mesh) rather than typed out
// by hand.
const CENTER = 60;
const RADIUS = 46;
const POINT_COUNT = 10;

const OUTER_POINTS = Array.from({ length: POINT_COUNT }, (_, i) => {
  const angle = (i / POINT_COUNT) * Math.PI * 2 - Math.PI / 2;
  return [CENTER + Math.cos(angle) * RADIUS, CENTER + Math.sin(angle) * RADIUS * 1.2];
});

const LEFT_EYE = [46, 54];
const RIGHT_EYE = [74, 54];

function buildLines() {
  const lines = [];
  for (let i = 0; i < POINT_COUNT; i++) {
    lines.push([OUTER_POINTS[i], OUTER_POINTS[(i + 1) % POINT_COUNT]]);
  }
  // A few inner lines for some structure, without the full fan/detail
  // the landing hero's version has - this one is meant to read as
  // "soft", not detailed.
  lines.push([OUTER_POINTS[0], [CENTER, CENTER]]);
  lines.push([OUTER_POINTS[5], [CENTER, CENTER]]);
  lines.push([LEFT_EYE, RIGHT_EYE]);
  return lines;
}
const LINES = buildLines();

export default function FaceMeshIdle() {
  return (
    <div className="face-mesh-idle" aria-hidden="true">
      <svg viewBox="0 0 120 120" className="face-mesh-idle-svg">
        <defs>
          <linearGradient id="face-mesh-idle-gradient" x1="0" y1="0" x2="120" y2="120" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#a855f7" />
            <stop offset="1" stopColor="#3b82f6" />
          </linearGradient>
        </defs>
        <g stroke="url(#face-mesh-idle-gradient)" strokeWidth="0.9" opacity="0.5" fill="none">
          {LINES.map(([[x1, y1], [x2, y2]], i) => (
            <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
          ))}
        </g>
        <g fill="url(#face-mesh-idle-gradient)">
          {OUTER_POINTS.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="1.6" />
          ))}
        </g>
        {/* The blinking eyes - a loop, same scaleY technique as the
            landing hero's (see landing-hero.css's .face-mesh-eyes), just
            a plain CSS animation here too. */}
        <g className="face-mesh-idle-eyes" fill="url(#face-mesh-idle-gradient)">
          <circle cx={LEFT_EYE[0]} cy={LEFT_EYE[1]} r="2.6" />
          <circle cx={RIGHT_EYE[0]} cy={RIGHT_EYE[1]} r="2.6" />
        </g>
      </svg>
    </div>
  );
}
