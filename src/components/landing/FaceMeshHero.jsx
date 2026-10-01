import { motion, useReducedMotion } from "motion/react";

// --- Building the mesh points ------------------------------------------
// Rather than hand-typing dozens of x/y coordinates, the outer "face
// outline" ring is computed with simple trigonometry (the same technique
// used for the logo's ring of dots in ../Logo.jsx): walk around a circle
// in even steps, and cos/sin give each point's position. This is just an
// ellipse (a squashed circle) sized and placed to read as a head shape
// inside the 0-360 x 0-420 viewBox below.
const CENTER_X = 180;
const CENTER_Y = 210;
const RADIUS_X = 110;
const RADIUS_Y = 145;
const OUTER_POINT_COUNT = 16;

const OUTER_POINTS = Array.from({ length: OUTER_POINT_COUNT }, (_, i) => {
  const angle = (i / OUTER_POINT_COUNT) * Math.PI * 2 - Math.PI / 2; // start at the top
  return [
    CENTER_X + Math.cos(angle) * RADIUS_X,
    CENTER_Y + Math.sin(angle) * RADIUS_Y,
  ];
});

// A handful of hand-placed "landmark" points for the eyes/nose/mouth
// area - echoing the kind of points MediaPipe's real face mesh tracks
// (and that this app's own detection loop uses - see utils/fatigue.js).
const LEFT_EYE = [138, 185];
const RIGHT_EYE = [222, 185];
const NOSE = [180, 230];
const MOUTH_LEFT = [155, 275];
const MOUTH_RIGHT = [205, 275];

// Lines connecting the points above into a triangulated "mesh" look:
// the outer ring connected point-to-point (the face outline), every
// other outer point fanned in to the center (interior structure), and
// the eye/nose/mouth points linked to each other and to their nearest
// outer points (facial detail).
function buildMeshLines() {
  const lines = [];
  // The outer ring itself.
  for (let i = 0; i < OUTER_POINT_COUNT; i++) {
    lines.push([OUTER_POINTS[i], OUTER_POINTS[(i + 1) % OUTER_POINT_COUNT]]);
  }
  // Fan lines from every other outer point to the center - gives the
  // inside of the face some structure instead of being empty.
  for (let i = 0; i < OUTER_POINT_COUNT; i += 2) {
    lines.push([OUTER_POINTS[i], [CENTER_X, CENTER_Y]]);
  }
  // Eyes/nose/mouth detail.
  lines.push([LEFT_EYE, NOSE]);
  lines.push([RIGHT_EYE, NOSE]);
  lines.push([NOSE, MOUTH_LEFT]);
  lines.push([NOSE, MOUTH_RIGHT]);
  lines.push([MOUTH_LEFT, MOUTH_RIGHT]);
  lines.push([LEFT_EYE, OUTER_POINTS[13]]);
  lines.push([RIGHT_EYE, OUTER_POINTS[3]]);
  return lines;
}
const MESH_LINES = buildMeshLines();

// All the dots drawn on top of the lines - the outer ring plus the
// landmark points.
const ALL_DOTS = [...OUTER_POINTS, LEFT_EYE, RIGHT_EYE, NOSE, MOUTH_LEFT, MOUTH_RIGHT];

// The hero's animated visual: an original low-poly face-mesh wireframe
// (dots + connecting lines, like the app's own landmark overlay), with
// blinking eyes and a scanning line sweeping over it. Purely decorative -
// aria-hidden, since it carries no information beyond illustrating what
// the app does.
export default function FaceMeshHero({ className }) {
  // Framer Motion's own reduced-motion check - the ENTRANCE animation
  // below is Motion-driven (not plain CSS), so it needs this specifically
  // (see the plan's note on why the global CSS reduced-motion rule alone
  // doesn't reliably catch Motion-driven animation).
  const prefersReducedMotion = useReducedMotion();

  return (
    <motion.div
      className={`face-mesh-hero${className ? ` ${className}` : ""}`}
      aria-hidden="true"
      initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.9, ease: "easeOut" }}
    >
      <svg viewBox="0 0 360 420" className="face-mesh-svg">
        <defs>
          <linearGradient id="face-mesh-gradient" x1="0" y1="0" x2="360" y2="420" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#a855f7" />
            <stop offset="0.5" stopColor="#3b82f6" />
            <stop offset="1" stopColor="#22d3ee" />
          </linearGradient>
        </defs>

        {/* The mesh lines - thin, semi-transparent, all sharing the one
            gradient stroke defined above. */}
        <g stroke="url(#face-mesh-gradient)" strokeWidth="0.75" opacity="0.55">
          {MESH_LINES.map(([[x1, y1], [x2, y2]], i) => (
            <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
          ))}
        </g>

        {/* The landmark dots on top of the lines. */}
        <g fill="url(#face-mesh-gradient)">
          {ALL_DOTS.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="2.2" />
          ))}
        </g>

        {/* The two eyes - almond outline + pupil, same shape language as
            the logo (see ../Logo.jsx). This whole group blinks - see
            .face-mesh-eyes in landing-hero.css, a scaleY animation on a
            loop, transform only. */}
        <g className="face-mesh-eyes" stroke="url(#face-mesh-gradient)" strokeWidth="1.4" fill="none">
          <path d={`M${LEFT_EYE[0] - 14} ${LEFT_EYE[1]} Q${LEFT_EYE[0]} ${LEFT_EYE[1] - 9} ${LEFT_EYE[0] + 14} ${LEFT_EYE[1]} Q${LEFT_EYE[0]} ${LEFT_EYE[1] + 9} ${LEFT_EYE[0] - 14} ${LEFT_EYE[1]} Z`} />
          <circle cx={LEFT_EYE[0]} cy={LEFT_EYE[1]} r="3.5" fill="url(#face-mesh-gradient)" stroke="none" />
          <path d={`M${RIGHT_EYE[0] - 14} ${RIGHT_EYE[1]} Q${RIGHT_EYE[0]} ${RIGHT_EYE[1] - 9} ${RIGHT_EYE[0] + 14} ${RIGHT_EYE[1]} Q${RIGHT_EYE[0]} ${RIGHT_EYE[1] + 9} ${RIGHT_EYE[0] - 14} ${RIGHT_EYE[1]} Z`} />
          <circle cx={RIGHT_EYE[0]} cy={RIGHT_EYE[1]} r="3.5" fill="url(#face-mesh-gradient)" stroke="none" />
        </g>

        {/* The scanning line - a thin bright band that sweeps top-to-
            bottom over the whole mesh on a loop, same "full-height
            element + percentage translateY" technique as the
            calibration scan line in styles/camera-stage.css. */}
        <foreignObject x="0" y="0" width="360" height="420">
          <div className="face-mesh-scan-line" />
        </foreignObject>
      </svg>
    </motion.div>
  );
}
