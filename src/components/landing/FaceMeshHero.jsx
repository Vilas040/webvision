import { useEffect, useId, useRef, useState } from "react";
import { motion, useReducedMotion, useMotionValue, useSpring } from "motion/react";
import { isTouchDevice } from "../../utils/device.js";
import faceMeshData from "../../assets/face-mesh-data.json";

// The actual head geometry (points/edges/eyes/lips/particles/...) is NOT
// computed here - it's precomputed once, offline, by
// scripts/generate-face-mesh.mjs (real face topology from MediaPipe's
// canonical face model, extended with a hand-authored cranium/hairline/
// ear/neck) and committed as this JSON file. Importing it is just reading
// data - there's no geometry math in the browser bundle at all.
const {
  points,
  pointSize,
  edges,
  headEdges,
  headNodeIndices,
  heroNodes,
  highlightPolylines,
  lipsOutline,
  leftEye,
  rightEye,
  headSilhouette,
  particles,
  viewWidth,
  viewHeight,
} = faceMeshData;

// --- One-time, module-level derived geometry -------------------------------
// All of this is computed ONCE from the static import above (not per
// render, not per FaceMeshHero instance - the camera idle panel reuses
// this same component/module) and stays plain data/strings until render.

const headNodeSet = new Set(headNodeIndices);
const heroNodeSet = new Set(heroNodes);
// The eye loop is only ~9x36 viewBox units - 16 individually pulsing node
// dots packed that tight don't read as separate points, they visually
// merge with the dedicated almond stroke into a cluttered "bowtie" blob.
// The almond path (+ iris dot) already fully represents the eye, so its
// own outline vertices are skipped in the generic mesh-node loop below
// (unlike every other feature - nose/lips/eyebrows are large enough for
// their node dots to still read cleanly alongside their own strokes).
const eyeOutlineSet = new Set([...leftEye.outline, ...rightEye.outline]);

// Flattens an edge list into ONE path `d` string ("M x y L x y M x y L x y
// ...") - each edge is its own M/L pair, so they don't visually connect to
// each other, but the whole group is still a SINGLE <path> element. This
// is the "edges merged into a few <path> elements" performance rule: a
// few hundred <line>s becomes one DOM node per group.
function edgesToPath(edgeList) {
  return edgeList.map(([a, b]) => `M${points[a][0].toFixed(2)} ${points[a][1].toFixed(2)} L${points[b][0].toFixed(2)} ${points[b][1].toFixed(2)}`).join(" ");
}
function chainToPath(indices, closed) {
  const d = indices.map((i, n) => `${n === 0 ? "M" : "L"}${points[i][0].toFixed(2)} ${points[i][1].toFixed(2)}`).join(" ");
  return closed ? `${d} Z` : d;
}

const MESH_EDGES_PATH = edgesToPath(edges);
const HEAD_EDGES_PATH = edgesToPath(headEdges);
const HIGHLIGHT_PATHS = highlightPolylines.map((chain) => chainToPath(chain, false));
const LIPS_PATH = chainToPath(lipsOutline, true);
const LEFT_EYE_PATH = chainToPath(leftEye.outline, true);
const RIGHT_EYE_PATH = chainToPath(rightEye.outline, true);
const HEAD_SILHOUETTE_POINTS = headSilhouette.map((i) => points[i].join(",")).join(" ");

const silhouetteXs = headSilhouette.map((i) => points[i][0]);
const silhouetteYs = headSilhouette.map((i) => points[i][1]);
const MIN_X = Math.min(...silhouetteXs);
const MAX_X = Math.max(...silhouetteXs);
const MIN_Y = Math.min(...silhouetteYs);
const MAX_Y = Math.max(...silhouetteYs);

// How long one scan pass takes (top to bottom, or bottom to top on the
// return swing - see .face-scan-band's `alternate` direction in
// landing-hero.css). Kept as a JS constant so the per-node "brighten as
// the line passes" delay below (computed from each point's own Y
// position) can be expressed as a fraction of the SAME duration the CSS
// animation uses - the two numbers must agree, which is why the CSS
// comment next to .face-scan-band points back to this constant.
const SCAN_DURATION_S = 3.6;
function pulseDelay(y) {
  const t = (y - MIN_Y) / (MAX_Y - MIN_Y);
  return `${(t * SCAN_DURATION_S).toFixed(2)}s`;
}

// --- Viewfinder corner brackets --------------------------------------------
// Four L-shaped brackets framing the head's bounding box (plus a margin),
// echoing a camera/face-scanner viewfinder - built from the SAME
// data-derived bounding box as everything else here, not independently
// hand-placed numbers that could drift out of sync with the mesh.
const BRACKET_MARGIN = 20;
const BRACKET_ARM = 26;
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

// The hero's animated visual: a head built from MediaPipe's real face
// topology (see scripts/generate-face-mesh.mjs) extended with a cranium/
// hairline/ears/neck, framed by pulsing viewfinder corner brackets, swept
// by a scan line clipped to the head's own silhouette, with almond
// blinking eyes, thin-outline lips, ambient particles, a few floating HUD
// chips, and a subtle desktop-only cursor-parallax tilt. Purely
// decorative - aria-hidden, since it carries no information beyond
// illustrating what the app does.
export default function FaceMeshHero({ className }) {
  const uid = useId();
  const gradientId = `face-mesh-gradient-${uid}`;
  const clipId = `face-mesh-clip-${uid}`;
  const wrapperRef = useRef(null);
  const prefersReducedMotion = useReducedMotion();
  const [isOffscreen, setIsOffscreen] = useState(false);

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

  // --- Pause every animation while the hero scrolls out of view ----------
  // IntersectionObserver fires on actual visibility changes, not per
  // frame, so this stays a one-time (well, occasional) event rather than
  // a scroll-driven loop. .is-offscreen (landing-hero.css) forces
  // animation-play-state: paused on every animated piece below.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => setIsOffscreen(!entry.isIntersecting), { threshold: 0.01 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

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
    <div
      ref={wrapperRef}
      className={`face-mesh-hero${isOffscreen ? " is-offscreen" : ""}${className ? ` ${className}` : ""}`}
      aria-hidden="true"
    >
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
          {/* Traces the SAME head-silhouette points used to build the
              cranium/jaw outline in the generator script - clipping the
              scan band to this is what makes it geometrically impossible
              for the scan to render outside the HEAD shape (cranium, not
              just the face oval). */}
          <clipPath id={clipId}>
            <polygon points={HEAD_SILHOUETTE_POINTS} />
          </clipPath>
        </defs>

        {/* The head-structure group - cranium/hairline/ears/neck - a
            single merged <path> for the edges, plus its own sparser,
            calmer (no pulse) node group. Rendered FIRST so the denser
            face mesh draws on top of it. */}
        <g className="head-structure">
          <path d={HEAD_EDGES_PATH} stroke={`url(#${gradientId})`} fill="none" />
          <g className="head-nodes" fill={`url(#${gradientId})`}>
            {headNodeIndices.map((i) => (
              <circle key={i} cx={points[i][0]} cy={points[i][1]} r={pointSize[i]} />
            ))}
          </g>
        </g>

        {/* The triangulated face mesh - one merged <path> for every edge
            (no per-edge animation - this is the "edges merged into a few
            path elements" performance rule), then nodes on top. Each node
            gets a --pulse-delay custom property (the same "dynamic value
            through a CSS custom property" pattern used throughout this
            app, e.g. the fatigue gauge's --dash-offset) computed from its
            own Y position, so .mesh-node-pulse's shared keyframe brightens
            each one at the moment the scan line actually reaches it - no
            per-frame JS needed for this. */}
        <path className="mesh-edges" d={MESH_EDGES_PATH} stroke={`url(#${gradientId})`} fill="none" />
        <g className="mesh-nodes" fill={`url(#${gradientId})`}>
          {points.map(([x, y], i) => {
            if (headNodeSet.has(i) || eyeOutlineSet.has(i)) return null;
            return (
              <circle
                key={i}
                cx={x}
                cy={y}
                r={pointSize[i]}
                className={heroNodeSet.has(i) ? "mesh-node-pulse mesh-node-hero" : "mesh-node-pulse"}
                style={{ "--pulse-delay": pulseDelay(y) }}
              />
            );
          })}
        </g>

        {/* Highlighted polylines (cheek + nose bridge) - brighter,
            separate strokes echoing the reference's "a couple of
            highlighted polylines" detail. */}
        <g className="mesh-highlight">
          {HIGHLIGHT_PATHS.map((d, i) => (
            <path key={i} d={d} stroke={`url(#${gradientId})`} fill="none" />
          ))}
        </g>

        {/* Lips - a thin OUTLINE only, never a filled shape (the old
            filled-teal-lips-on-the-forehead bug is structurally
            impossible now: this path is built from the real LIPS loop,
            positioned with the rest of the mouth, and fill is always
            "none"). */}
        <path className="face-lips" d={LIPS_PATH} fill="none" stroke={`url(#${gradientId})`} />

        {/* The two almond eyes (built from MediaPipe's real eye-contour
            landmarks, not a plain ellipse), each with a bright iris dot -
            one shared group so the blink keyframe (scaleY) scales both
            around their shared vertical center in one motion. */}
        <g className="face-eyes">
          <path d={LEFT_EYE_PATH} fill="none" stroke={`url(#${gradientId})`} strokeWidth="1.4" />
          <path d={RIGHT_EYE_PATH} fill="none" stroke={`url(#${gradientId})`} strokeWidth="1.4" />
          <circle cx={leftEye.center[0]} cy={leftEye.center[1]} r="3.2" fill={`url(#${gradientId})`} className="face-iris" />
          <circle cx={rightEye.center[0]} cy={rightEye.center[1]} r="3.2" fill={`url(#${gradientId})`} className="face-iris" />
        </g>

        {/* Ambient particles - a static, precomputed ring just outside the
            head silhouette (see generate-face-mesh.mjs), replacing the old
            random-looking dots above the head with an intentional,
            deterministic drift/flicker. */}
        <g className="face-particles">
          {particles.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r="1.3" style={{ "--particle-delay": `${p.delay}s`, "--particle-duration": `${p.duration}s` }} />
          ))}
        </g>

        {/* The scan line - clipped to the head silhouette (see clipId
            above), animated via a fixed-pixel transform range (this
            SVG's coordinate space is fixed/non-responsive internally; it
            scales as a whole via `viewBox`, so raw px values stay correct
            at every rendered size - a percentage-based transform only
            works on a box sized to its own content, which this isn't).
            --scan-range is derived from the real silhouette bounding box
            (MAX_Y - MIN_Y), not a hand-guessed number, so it always
            travels exactly the head's own height. */}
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
