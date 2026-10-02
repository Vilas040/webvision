import { useEffect, useId, useRef, useState } from "react";
import { motion, useReducedMotion, useMotionValue, useSpring } from "motion/react";
import { isTouchDevice } from "../../utils/device.js";
import faceMeshData from "../../assets/face-mesh-data.json";

// The actual mesh geometry (points/edges/eye centers) is NOT computed
// here - it's precomputed once, offline, by scripts/generate-face-mesh.mjs
// (Delaunay triangulation + a point-in-polygon filter to drop triangles
// outside the face outline) and committed as this JSON file. Importing
// it is just reading data - there's no triangulation math in the browser
// bundle at all.
const { points, outline, edges, leftEye, rightEye, eyeRadiusX, eyeRadiusY, viewWidth, viewHeight } = faceMeshData;

const outlinePoints = outline.map((i) => points[i]);
const xs = outlinePoints.map(([x]) => x);
const ys = outlinePoints.map(([, y]) => y);
const MIN_X = Math.min(...xs);
const MAX_X = Math.max(...xs);
const MIN_Y = Math.min(...ys);
const MAX_Y = Math.max(...ys);

// How long one scan pass takes (top to bottom, or bottom to top on the
// return swing - see .face-scan-band's `alternate` direction in
// landing-hero.css). Kept as a JS constant so the per-node/edge "brighten
// as the line passes" delay below (computed from each point's own Y
// position) can be expressed as a fraction of the SAME duration the CSS
// animation uses - the two numbers must agree, which is why the CSS
// comment next to .face-scan-band points back to this constant.
const SCAN_DURATION_S = 3.6;
function pulseDelay(y) {
  const t = (y - MIN_Y) / (MAX_Y - MIN_Y);
  return `${(t * SCAN_DURATION_S).toFixed(2)}s`;
}

// --- Viewfinder corner brackets --------------------------------------------
// Four L-shaped brackets framing the face's bounding box (plus a margin),
// echoing a camera/face-scanner viewfinder - built from the SAME
// data-derived bounding box as everything else here, not independently
// hand-placed numbers that could drift out of sync with the mesh.
const BRACKET_MARGIN = 22;
const BRACKET_ARM = 28;
const B_LEFT = MIN_X - BRACKET_MARGIN;
const B_RIGHT = MAX_X + BRACKET_MARGIN;
const B_TOP = MIN_Y - BRACKET_MARGIN;
const B_BOTTOM = MAX_Y + BRACKET_MARGIN;
const BRACKET_PATHS = [
  `M${B_LEFT} ${B_TOP + BRACKET_ARM} L${B_LEFT} ${B_TOP} L${B_LEFT + BRACKET_ARM} ${B_TOP}`, // top-left
  `M${B_RIGHT - BRACKET_ARM} ${B_TOP} L${B_RIGHT} ${B_TOP} L${B_RIGHT} ${B_TOP + BRACKET_ARM}`, // top-right
  `M${B_LEFT} ${B_BOTTOM - BRACKET_ARM} L${B_LEFT} ${B_BOTTOM} L${B_LEFT + BRACKET_ARM} ${B_BOTTOM}`, // bottom-left
  `M${B_RIGHT - BRACKET_ARM} ${B_BOTTOM} L${B_RIGHT} ${B_BOTTOM} L${B_RIGHT} ${B_BOTTOM - BRACKET_ARM}`, // bottom-right
];

// --- HUD chips --------------------------------------------------------
// Example starting values - "gently change" over time (see the interval
// in the component below) just to hint that something is being measured,
// not to simulate the app's real detection math.
const HUD_CHIPS = [
  { key: "ear", label: "EAR", value: 0.31, decimals: 2, corner: "tl" },
  { key: "perclos", label: "PERCLOS", value: 4, suffix: "%", decimals: 0, corner: "tr" },
  { key: "mar", label: "MAR", value: 0.02, decimals: 2, corner: "bl" },
];
const HUD_STATE_CHIP = { key: "state", label: "State", value: "Alert", corner: "br" };
const HUD_UPDATE_INTERVAL_MS = 2500;

// Nudges each numeric HUD value by a small random delta, clamped to a
// plausible range per metric - this is cosmetic flavor (see the
// component comment above), not a readout of anything real.
function nudgeHudValues(prev) {
  return prev.map((chip) => {
    const delta = (Math.random() - 0.5) * (chip.key === "perclos" ? 3 : 0.03);
    const min = chip.key === "perclos" ? 0 : 0;
    const max = chip.key === "perclos" ? 18 : chip.key === "ear" ? 0.4 : 0.08;
    return { ...chip, value: Math.min(max, Math.max(min, chip.value + delta)) };
  });
}

// The hero's animated visual: an original low-poly face-mesh (precomputed
// Delaunay triangulation, see the import above), framed by pulsing
// viewfinder corner brackets, swept by a scan line clipped to the face's
// own shape, with blinking glowing eyes, a few floating HUD chips, and a
// subtle desktop-only cursor-parallax tilt. Purely decorative - aria-
// hidden, since it carries no information beyond illustrating what the
// app does.
export default function FaceMeshHero({ className }) {
  const uid = useId();
  const gradientId = `face-mesh-gradient-${uid}`;
  const clipId = `face-mesh-clip-${uid}`;
  const wrapperRef = useRef(null);
  const prefersReducedMotion = useReducedMotion();

  const [hudChips, setHudChips] = useState(HUD_CHIPS);

  // --- HUD values drift slowly, not a per-frame animation - just an
  // occasional text swap, cheap, and skipped entirely under reduced
  // motion (fixed example values shown instead). ---
  useEffect(() => {
    if (prefersReducedMotion) return undefined;
    const intervalId = setInterval(() => {
      setHudChips((prev) => nudgeHudValues(prev));
    }, HUD_UPDATE_INTERVAL_MS);
    return () => clearInterval(intervalId);
  }, [prefersReducedMotion]);

  // --- Desktop-only mouse parallax tilt ---------------------------------
  // Same guard as useMagneticHover.js/the Logo's cursor-follow pupil:
  // skipped entirely on touch devices, imprecise pointers, or reduced
  // motion - never attaches a listener in those cases. Tracks `window`
  // (not just hovering the small face itself) so the tilt reacts across
  // the whole hero area, eased toward its target via a spring so it
  // feels smooth rather than snapping frame to frame.
  const tiltX = useMotionValue(0);
  const tiltY = useMotionValue(0);
  const springTiltX = useSpring(tiltX, { stiffness: 120, damping: 20, mass: 0.6 });
  const springTiltY = useSpring(tiltY, { stiffness: 120, damping: 20, mass: 0.6 });

  useEffect(() => {
    if (prefersReducedMotion) return undefined;
    if (isTouchDevice()) return undefined;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return undefined;

    function handlePointerMove(event) {
      const el = wrapperRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const offsetX = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const offsetY = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
      // A few degrees max (clamped via the offset already being roughly
      // -1..1 near the element, then scaled down) - rotateY follows
      // horizontal cursor position, rotateX follows vertical (inverted,
      // so moving the cursor up tilts the top of the face toward it).
      tiltY.set(Math.max(-1, Math.min(1, offsetX)) * 6);
      tiltX.set(Math.max(-1, Math.min(1, offsetY)) * -6);
    }

    window.addEventListener("pointermove", handlePointerMove);
    return () => window.removeEventListener("pointermove", handlePointerMove);
  }, [prefersReducedMotion, tiltX, tiltY]);

  return (
    // Two nested layers on purpose: the OUTER div holds `perspective`
    // (needed for the inner rotateX/rotateY tilt to actually look 3D
    // instead of a flat skew - perspective has to live on a ROTATED
    // element's parent, never on the element doing the rotating) and is
    // what `ref` measures for the parallax math below; the INNER
    // motion.div is what actually animates (both the one-time entrance
    // and the continuous tilt).
    <div ref={wrapperRef} className={`face-mesh-hero${className ? ` ${className}` : ""}`} aria-hidden="true">
      <motion.div
        className="face-mesh-tilt"
        initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.9, ease: "easeOut" }}
        style={{ rotateX: springTiltX, rotateY: springTiltY }}
      >
      <svg viewBox={`0 0 ${viewWidth} ${viewHeight}`} className="face-mesh-svg">
        <defs>
          {/* stopColor via inline style (not the plain attribute) so these
              read the theme's --mesh-grad-1/2/3 / --mesh-scan-bright
              variables (index.css) - lets the mesh go "deeper blue and
              violet, reduced glow" in light mode. This component is also
              reused, scaled down, as the camera's idle placeholder, which
              pins those same variables back to fixed dark values in its own
              scope (see .face-mesh-hero-camera in camera-stage.css) so it
              stays dark/vivid there regardless of the page theme. */}
          <linearGradient id={gradientId} x1="0" y1="0" x2={viewWidth} y2={viewHeight} gradientUnits="userSpaceOnUse">
            <stop offset="0" style={{ stopColor: "var(--mesh-grad-1)" }} />
            <stop offset="0.55" style={{ stopColor: "var(--mesh-grad-2)" }} />
            <stop offset="1" style={{ stopColor: "var(--mesh-grad-3)" }} />
          </linearGradient>
          {/* The scan band's own soft vertical gradient - bright in the
              middle, fading to transparent at both edges, so it reads as
              a glowing line rather than a hard-edged bar. */}
          <linearGradient id={`${clipId}-scan`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--mesh-grad-3)" }} stopOpacity="0" />
            <stop offset="0.5" style={{ stopColor: "var(--mesh-scan-bright)" }} stopOpacity="0.95" />
            <stop offset="1" style={{ stopColor: "var(--mesh-grad-3)" }} stopOpacity="0" />
          </linearGradient>
          {/* Traces the SAME outline points used to filter triangles in
              the generator script - clipping the scan band to this is
              what makes it geometrically impossible for the scan to
              render outside the face shape (the bug in the previous
              version, which used an unclipped full-canvas overlay). */}
          <clipPath id={clipId}>
            <polygon points={outlinePoints.map(([x, y]) => `${x},${y}`).join(" ")} />
          </clipPath>
        </defs>

        {/* The triangulated mesh - thin edges, then nodes on top. Each
            gets a --pulse-delay custom property (the same "dynamic value
            through a CSS custom property" pattern used throughout this
            app, e.g. the fatigue gauge's --dash-offset) computed from its
            own Y position, so .mesh-edge-pulse/.mesh-node-pulse's shared
            keyframe brightens each one at the moment the scan line
            actually reaches it - no per-frame JS needed for this. */}
        <g className="mesh-edges" stroke={`url(#${gradientId})`}>
          {edges.map(([a, b], i) => {
            const [x1, y1] = points[a];
            const [x2, y2] = points[b];
            const midY = (y1 + y2) / 2;
            return (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                className="mesh-edge-pulse"
                style={{ "--pulse-delay": pulseDelay(midY) }}
              />
            );
          })}
        </g>
        <g className="mesh-nodes" fill={`url(#${gradientId})`}>
          {points.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="2" className="mesh-node-pulse" style={{ "--pulse-delay": pulseDelay(y) }} />
          ))}
        </g>

        {/* The two glowing, blinking eyes - a separate decorative overlay
            (not part of the triangulated mesh itself) drawn at the exact
            centers the generator used to place the eye-outline mesh
            points around, so they sit right on top of the mesh's own eye
            region instead of needing a second independent guess at where
            the eyes are. */}
        <g className="face-eyes">
          {[leftEye, rightEye].map(([cx, cy], i) => (
            <g key={i}>
              <ellipse cx={cx} cy={cy} rx={eyeRadiusX} ry={eyeRadiusY} fill="none" stroke={`url(#${gradientId})`} strokeWidth="1.4" />
              <circle cx={cx} cy={cy} r="3.6" fill={`url(#${gradientId})`} />
            </g>
          ))}
        </g>

        {/* The scan line - clipped to the face outline (see clipId
            above), animated via a fixed-pixel transform range (this
            SVG's coordinate space is fixed/non-responsive internally; it
            scales as a whole via `viewBox`, so raw px values stay correct
            at every rendered size - a percentage-based transform only
            works on a box sized to its own content, which this isn't).
            --scan-range is derived from the real outline bounding box
            (MAX_Y - MIN_Y), not a hand-guessed number, so it always
            travels exactly the face's own height. */}
        <rect
          className="face-scan-band"
          x={MIN_X - 30}
          width={MAX_X - MIN_X + 60}
          y={MIN_Y - 18}
          height={36}
          fill={`url(#${clipId}-scan)`}
          clipPath={`url(#${clipId})`}
          style={{ "--scan-range": `${MAX_Y - MIN_Y + 20}px` }}
        />

        {/* Viewfinder corner brackets - a slow, gentle, synchronized
            opacity breathing loop (see .face-brackets in landing-hero.css)
            so it reads as an active scanner, not a static decoration. */}
        <g className="face-brackets" stroke={`url(#${gradientId})`} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none">
          {BRACKET_PATHS.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
      </svg>

      {/* HUD chips - plain positioned HTML (not SVG foreignObject) so
          Geist Mono/tabular numbers render normally. Hidden below the
          breakpoint where the face itself shrinks down (see
          .face-hud-chip in landing-hero.css) - at that size there's no
          room for them without feeling cluttered. */}
      {[...hudChips, HUD_STATE_CHIP].map((chip) => (
        <span key={chip.key} className={`face-hud-chip face-hud-chip-${chip.corner}`}>
          {chip.label} {typeof chip.value === "number" ? chip.value.toFixed(chip.decimals) : chip.value}
          {chip.suffix ?? ""}
        </span>
      ))}
      </motion.div>
    </div>
  );
}
