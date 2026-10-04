import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useMotionValue, useSpring } from "motion/react";
import { isTouchDevice } from "../../utils/device.js";
import faceMeshData from "../../assets/face-mesh-data.json";

// The point positions (x, y, z) and tessellation edge indices below are NOT
// computed here - they're precomputed once, offline, by
// scripts/generate-face-mesh.mjs from MediaPipe's real canonical face model
// vertices + FaceLandmarker.FACE_LANDMARKS_TESSELATION connectivity
// (Copyright 2020 The MediaPipe Authors, Apache License 2.0 - see that
// script's own header for full provenance) and committed as this JSON
// file. Nothing else is drawn: there is no eye/lip/nose/neck/outline shape
// anywhere in this file - only these points and these edges, rendered as a
// slowly rotating point cloud on a <canvas>.
const { points: MESH_POINTS, edges: MESH_EDGES, touchIndices: TOUCH_INDICES, radius: MESH_RADIUS } = faceMeshData;

// --- One-time, module-level derived geometry -------------------------------
// Computed ONCE (not per render, not per FaceMeshHero instance - the camera
// idle panel reuses this same module) since isTouchDevice() doesn't change
// during a session.
const IS_TOUCH = typeof window !== "undefined" && isTouchDevice();
const TOUCH_SET = new Set(TOUCH_INDICES);
const ALL_INDICES = MESH_POINTS.map((_, i) => i);
const ACTIVE_INDICES = IS_TOUCH ? TOUCH_INDICES : ALL_INDICES;
const ACTIVE_EDGES = IS_TOUCH ? MESH_EDGES.filter(([a, b]) => TOUCH_SET.has(a) && TOUCH_SET.has(b)) : MESH_EDGES;

// --- Rotation/projection constants -----------------------------------------
const YAW_AMPLITUDE = (20 * Math.PI) / 180; // ~+-20deg, per the spec
const PITCH_AMPLITUDE = (4 * Math.PI) / 180; // "slight pitch wobble"
const PITCH_PERIOD_RATIO = 0.55; // wobbles at a different rate than the yaw cycle, so it never looks like a mirrored echo
const PITCH_PHASE = 1.1;
const REDUCED_MOTION_YAW = (8 * Math.PI) / 180; // single static frame, slight angle
const REDUCED_MOTION_PITCH = (2 * Math.PI) / 180;
const FOCAL_LENGTH = MESH_RADIUS * 2.6; // gentle perspective, not fisheye
const VIEW_SCALE_DIVISOR = MESH_RADIUS * 2.6; // maps normalized model units to the canvas's own CSS pixel size
const FRAME_INTERVAL_MS = 1000 / 30; // 30fps cap
const SCAN_PERIOD_S = 5; // "every few seconds"
const EDGE_OPACITY = 0.12; // within the 0.08-0.15 hairline spec

// --- Ambient particles -------------------------------------------------
// Decorative only - not derived from any face landmark, just a sparse,
// deterministic ring of drifting dots around the mesh. A tiny seeded
// "random" generator (not Math.random()) keeps placement/phase stable
// across reloads instead of reshuffling every mount.
function pseudoRandom(seed) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
const PARTICLE_COUNT = 12; // sparser than the old 26
const PARTICLES = Array.from({ length: PARTICLE_COUNT }, (_, i) => ({
  angle: (i / PARTICLE_COUNT) * Math.PI * 2 + pseudoRandom(i + 100) * 0.4,
  ringRadius: MESH_RADIUS * (1.2 + pseudoRandom(i + 200) * 0.3),
  driftSpeed: 0.05 + pseudoRandom(i + 300) * 0.04,
  twinklePhase: pseudoRandom(i + 400) * Math.PI * 2,
  twinkleSpeed: 0.5 + pseudoRandom(i + 500) * 0.4,
}));

// Converts a "#rrggbb"/"#rgb" CSS custom property value into an rgba()
// string at the given alpha - canvas needs a concrete color per draw call,
// it can't reference a CSS variable directly the way the old SVG could.
function hexToRgba(hex, alpha) {
  const clean = (hex || "").trim().replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value)) return `rgba(136, 136, 136, ${alpha})`;
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Reads the mesh's own theme tokens straight from the CSS custom
// properties (index.css: dark = cyan-blue, light = soft violet at lower
// opacity) - re-read on every draw (cheap) so a live theme toggle is
// picked up automatically, no separate observer needed.
function readThemeColors() {
  const style = getComputedStyle(document.documentElement);
  const explicitTheme = document.documentElement.dataset.theme;
  const isLight = explicitTheme ? explicitTheme === "light" : !window.matchMedia("(prefers-color-scheme: dark)").matches;
  return {
    edge: style.getPropertyValue("--mesh-grad-2").trim() || "#3b82f6",
    point: style.getPropertyValue("--mesh-scan-bright").trim() || "#8be9ff",
    glow: style.getPropertyValue("--mesh-grad-3").trim() || "#4fb6e8",
    // The landing page already layers its own frosted CSS glow behind the
    // hero in light mode (.hero-visual::before, landing-hero.css) - this
    // canvas-drawn glow stacks on top of that one there, so it needs to
    // stay much fainter in light mode than in dark mode (where this is
    // the ONLY glow behind the mesh) to still read as "subtle".
    glowAlpha: isLight ? 0.04 : 0.12,
  };
}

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

// The hero's animated visual: a real MediaPipe face-mesh point cloud (see
// scripts/generate-face-mesh.mjs) slowly rotating in 3D on a <canvas>,
// framed by pulsing viewfinder corner brackets, swept by a soft scan band,
// with ambient particles, a few floating HUD chips, and a subtle
// desktop-only cursor-parallax tilt on the whole element. Purely
// decorative - aria-hidden, since it carries no information beyond
// illustrating what the app does.
export default function FaceMeshHero({ className, paused = false, scanBand = true, rotationPeriod = 11 }) {
  const wrapperRef = useRef(null);
  const canvasRef = useRef(null);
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
  // a scroll-driven loop. Read directly by the render loop below (not
  // just a CSS class toggle) since the mesh itself is canvas-drawn now.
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
  // feels smooth rather than snapping frame to frame. This is a cursor
  // INTERACTION, independent of (and layered on top of) the canvas's own
  // continuous 3D rotation below - not a "drawn face feature".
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
      tiltY.set(Math.max(-1, Math.min(1, offsetX)) * 6);
      tiltX.set(Math.max(-1, Math.min(1, offsetY)) * -6);
    }

    window.addEventListener("pointermove", handlePointerMove);
    return () => window.removeEventListener("pointermove", handlePointerMove);
  }, [prefersReducedMotion, tiltX, tiltY]);

  // --- The canvas render loop ---------------------------------------------
  // Owns its own ResizeObserver (so the backing store always matches the
  // CSS box, scaled for devicePixelRatio) and requestAnimationFrame loop.
  // Re-runs (tearing down and restarting) whenever anything that changes
  // HOW it draws changes - paused/isOffscreen/prefersReducedMotion each
  // flip rarely, so recreating the observer/loop on those transitions is
  // cheap, not a hot path.
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return undefined;
    const ctx = canvas.getContext("2d");
    const size = { width: 0, height: 0 };
    let cachedGradient = null;
    let cachedGradientKey = "";

    function resize() {
      const rect = wrapper.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      size.width = Math.max(1, rect.width);
      size.height = Math.max(1, rect.height || rect.width);
      canvas.width = Math.round(size.width * dpr);
      canvas.height = Math.round(size.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cachedGradient = null; // size changed - rebuild the glow gradient lazily below
      // Setting canvas.width/height (just above) always clears the bitmap,
      // even when the new size matches the old one - ResizeObserver always
      // fires once more asynchronously right after observe() is called
      // below, which would otherwise wipe out the single static frame drawn
      // under reduced motion with nothing left to redraw it. The animated
      // loop doesn't need this (its next tick redraws within ~33ms
      // regardless), so this only matters for the static case.
      if (prefersReducedMotion) {
        draw(REDUCED_MOTION_YAW, REDUCED_MOTION_PITCH, 0);
      }
    }
    resize();
    const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(wrapper);

    function draw(yaw, pitch, elapsedS) {
      const { width, height } = size;
      if (!width || !height) return;
      const colors = readThemeColors();
      const cx = width / 2;
      const cy = height / 2;
      const viewScale = Math.min(width, height) / VIEW_SCALE_DIVISOR;

      ctx.clearRect(0, 0, width, height);

      // Soft glow behind the face - a cached radial gradient (rebuilt only
      // when the size or color actually changes, never per-frame).
      const gradKey = `${width.toFixed(0)}x${height.toFixed(0)}:${colors.glow}`;
      if (!cachedGradient || cachedGradientKey !== gradKey) {
        const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(width, height) * 0.45);
        glow.addColorStop(0, hexToRgba(colors.glow, colors.glowAlpha));
        glow.addColorStop(0.6, hexToRgba(colors.glow, colors.glowAlpha * 0.35));
        glow.addColorStop(1, hexToRgba(colors.glow, 0));
        cachedGradient = glow;
        cachedGradientKey = gradKey;
      }
      ctx.fillStyle = cachedGradient;
      ctx.fillRect(0, 0, width, height);

      // Rotate (yaw around Y, then pitch around X) and perspective-project
      // every active point in one pass, tracking the rotated Z range as we
      // go so depth shading below can normalize against THIS frame's
      // actual near/far spread rather than a guessed constant.
      const cosYaw = Math.cos(yaw);
      const sinYaw = Math.sin(yaw);
      const cosPitch = Math.cos(pitch);
      const sinPitch = Math.sin(pitch);
      const screenX = new Float64Array(MESH_POINTS.length);
      const screenY = new Float64Array(MESH_POINTS.length);
      const rotatedZ = new Float64Array(MESH_POINTS.length);
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const i of ACTIVE_INDICES) {
        const [x, y, z] = MESH_POINTS[i];
        const x1 = x * cosYaw + z * sinYaw;
        const z1 = z * cosYaw - x * sinYaw;
        const y2 = y * cosPitch - z1 * sinPitch;
        const z2 = y * sinPitch + z1 * cosPitch;
        const persp = FOCAL_LENGTH / (FOCAL_LENGTH + z2);
        screenX[i] = cx + x1 * persp * viewScale;
        screenY[i] = cy + y2 * persp * viewScale;
        rotatedZ[i] = z2;
        if (z2 < minZ) minZ = z2;
        if (z2 > maxZ) maxZ = z2;
      }
      const zRange = Math.max(1, maxZ - minZ);

      // The scan band's current screen-space Y - a repeating top-to-bottom
      // sweep (not alternating back up), brightening whatever points it's
      // currently passing over.
      let bandY = null;
      let bandHalfHeight = 0;
      if (scanBand) {
        bandHalfHeight = Math.min(width, height) * 0.1;
        const bandT = (elapsedS % SCAN_PERIOD_S) / SCAN_PERIOD_S;
        bandY = -bandHalfHeight + bandT * (height + bandHalfHeight * 2);
      }

      // Edges - one merged path, hairline width, low opacity.
      ctx.beginPath();
      for (const [a, b] of ACTIVE_EDGES) {
        ctx.moveTo(screenX[a], screenY[a]);
        ctx.lineTo(screenX[b], screenY[b]);
      }
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = hexToRgba(colors.edge, EDGE_OPACITY);
      ctx.stroke();

      // Points - nearer (smaller rotated Z, bigger perspective scale)
      // reads brighter and slightly larger than farther points.
      ctx.fillStyle = colors.point;
      for (const i of ACTIVE_INDICES) {
        const depthT = (maxZ - rotatedZ[i]) / zRange;
        let alpha = 0.5 + depthT * 0.45;
        let pointSize = 1 + depthT * 0.5;
        if (bandY !== null) {
          const dist = Math.abs(screenY[i] - bandY);
          const boost = Math.max(0, 1 - dist / bandHalfHeight);
          alpha = Math.min(1, alpha + boost * 0.4);
          pointSize += boost * 0.5;
        }
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(screenX[i], screenY[i], pointSize, 0, Math.PI * 2);
        ctx.fill();
      }

      // Ambient particles - sparse, slow, independent of the face's own
      // rotation (2D drift around the mesh's projected footprint only).
      ctx.fillStyle = colors.point;
      for (const particle of PARTICLES) {
        const angle = particle.angle + elapsedS * particle.driftSpeed;
        const px = cx + Math.cos(angle) * particle.ringRadius * viewScale;
        const py = cy + Math.sin(angle) * particle.ringRadius * viewScale * 0.9;
        const twinkle = 0.5 + 0.5 * Math.sin(elapsedS * particle.twinkleSpeed + particle.twinklePhase);
        ctx.globalAlpha = 0.1 + twinkle * 0.16;
        ctx.beginPath();
        ctx.arc(px, py, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Under reduced motion, resize() above already drew the single static
    // frame (and redraws it if the element is ever resized) - no rAF loop
    // is scheduled at all.
    let rafId = null;
    if (!prefersReducedMotion) {
      let startTime = null;
      let lastDrawTime = 0;
      const tick = (timestamp) => {
        // Reschedule FIRST, so any guard below never accidentally stops
        // the loop for good (same shape as AppView.jsx's detectFrame).
        rafId = requestAnimationFrame(tick);
        if (paused || isOffscreen || document.hidden) return;
        if (startTime === null) startTime = timestamp;
        if (timestamp - lastDrawTime < FRAME_INTERVAL_MS) return; // 30fps cap
        lastDrawTime = timestamp;
        const elapsedS = (timestamp - startTime) / 1000;
        const yaw = YAW_AMPLITUDE * Math.sin((2 * Math.PI * elapsedS) / rotationPeriod);
        const pitch = PITCH_AMPLITUDE * Math.sin((2 * Math.PI * elapsedS) / (rotationPeriod * PITCH_PERIOD_RATIO) + PITCH_PHASE);
        draw(yaw, pitch, elapsedS);
      };
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
    };
  }, [paused, isOffscreen, prefersReducedMotion, scanBand, rotationPeriod]);

  return (
    // Two nested layers on purpose: the OUTER div holds `perspective`
    // (needed for the inner rotateX/rotateY tilt to actually look 3D
    // instead of a flat skew - perspective has to live on a ROTATED
    // element's PARENT, never on the element doing the rotating) and is
    // what `ref` measures for the parallax math above; the INNER
    // motion.div is what actually animates (both the one-time entrance
    // and the continuous cursor tilt).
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
        <canvas ref={canvasRef} className="face-mesh-canvas" />

        {/* Viewfinder corner brackets - fixed, data-independent marks (no
            more face silhouette to derive a bounding box from now that
            the mesh is a plain rotating point cloud). */}
        <span className="face-bracket face-bracket-tl" />
        <span className="face-bracket face-bracket-tr" />
        <span className="face-bracket face-bracket-bl" />
        <span className="face-bracket face-bracket-br" />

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
