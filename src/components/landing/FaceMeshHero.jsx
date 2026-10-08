import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useMotionValue, useSpring } from "motion/react";
import { isTouchDevice } from "../../utils/device.js";
import HeadStillImage from "./HeadStillImage.jsx";

// Computed ONCE at module load (doesn't change during a session) - same
// pattern the old mesh renderer used.
const IS_TOUCH = typeof window !== "undefined" && isTouchDevice();

// --- Motion constants ----------------------------------------------------
const YAW_AMPLITUDE = (30 * Math.PI) / 180; // slow +-30 deg yaw, full 3D shape visible
const PITCH_AMPLITUDE = (2.5 * Math.PI) / 180; // very slight pitch wobble
const PITCH_PERIOD_RATIO = 0.55; // wobbles at a different rate than yaw, never a mirrored echo
const PITCH_PHASE = 1.1;
const ROTATION_PERIOD_S = 13; // one full yaw cycle every ~13s (12-14s spec range)
const FRAME_INTERVAL_MS = 1000 / 30; // 30fps cap
const SCAN_PERIOD_S = 6; // top-to-bottom sweep repeat rate
const PARALLAX_YAW_MAX = (6 * Math.PI) / 180; // small desktop-only mouse parallax, added on top of the idle yaw/pitch
const PARALLAX_PITCH_MAX = (4 * Math.PI) / 180;

// --- HUD chips -------------------------------------------------------------
// Example starting values - "gently change" over time just to hint that
// something is being measured, not a readout of anything real.
const HUD_CHIPS = [
  { key: "ear", label: "EAR", value: 0.31, decimals: 2, corner: "tl" },
  { key: "perclos", label: "PERCLOS", value: 4, suffix: "%", decimals: 0, corner: "tr" },
  { key: "mar", label: "MAR", value: 0.02, decimals: 2, corner: "bl" },
];
const HUD_STATE_CHIP = { key: "state", label: "State", value: "Alert", corner: "br" };
const HUD_UPDATE_INTERVAL_MS = 2500;

function nudgeHudValues(prev) {
  return prev.map((chip) => {
    const delta = (Math.random() - 0.5) * (chip.key === "perclos" ? 3 : 0.03);
    const min = 0;
    const max = chip.key === "perclos" ? 18 : chip.key === "ear" ? 0.4 : 0.08;
    return { ...chip, value: Math.min(max, Math.max(min, chip.value + delta)) };
  });
}

function hasWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

function currentThemeIsLight() {
  const explicit = document.documentElement.dataset.theme;
  return explicit ? explicit === "light" : !window.matchMedia("(prefers-color-scheme: dark)").matches;
}

// The hero's animated visual: a real 3D head (see headScene.js - a glowing
// point cloud + low-poly wireframe + translucent fresnel surface, built
// from a CC BY licensed head scan, see public/models/) slowly yawing in
// three.js on a <canvas>, framed by pulsing viewfinder corner brackets, with
// a scan band and a few floating HUD chips. Purely decorative - aria-hidden,
// since it carries no information beyond illustrating what the app does.
//
// three.js itself is never imported at the top of this file - see the
// dynamic import() in the scene-effect below, which is what keeps it out of
// the main app bundle as its own lazy chunk, loaded only when this specific
// component actually mounts in its "live" (non-fallback) mode.
export default function FaceMeshHero({ className, paused = false }) {
  const wrapperRef = useRef(null);
  const canvasRef = useRef(null);
  const prefersReducedMotion = useReducedMotion();

  // WebGL support is checked once (it can't change mid-session) - combined
  // with reduced motion, this decides whether three.js ever loads at all.
  // Reduced motion -> "render one static frame at a 3/4 angle"; no WebGL ->
  // "show a static pre-rendered image" - both map to the exact same
  // pre-rendered still (see HeadStillImage.jsx), so neither case pays for
  // the three.js chunk.
  const [webglSupported] = useState(() => typeof window !== "undefined" && hasWebGL());
  const useStaticFallback = prefersReducedMotion || !webglSupported;

  const [isOffscreen, setIsOffscreen] = useState(false);
  const [hudChips, setHudChips] = useState(HUD_CHIPS);

  // --- HUD values drift slowly, not a per-frame animation - just an
  // occasional text swap, skipped entirely under reduced motion. ---
  useEffect(() => {
    if (prefersReducedMotion) return undefined;
    const intervalId = setInterval(() => {
      setHudChips((prev) => nudgeHudValues(prev));
    }, HUD_UPDATE_INTERVAL_MS);
    return () => clearInterval(intervalId);
  }, [prefersReducedMotion]);

  // --- Pause every animation while the hero scrolls out of view ----------
  const isOffscreenRef = useRef(isOffscreen);
  useEffect(() => {
    isOffscreenRef.current = isOffscreen;
  }, [isOffscreen]);
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => setIsOffscreen(!entry.isIntersecting), { threshold: 0.01 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // `paused` (driven by the app-open state at the call site) read via a ref
  // inside the render loop below, same reason isOffscreen is - so toggling
  // it just pauses/resumes rendering instead of tearing down and reloading
  // the whole three.js scene (and re-fetching the model) every time.
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // --- Desktop-only mouse parallax -----------------------------------------
  // Same guard as the old implementation: skipped entirely on touch
  // devices, imprecise pointers, reduced motion, or the static fallback.
  // Fed into the 3D scene itself as a small extra yaw/pitch offset (read via
  // .get() in the render loop below) rather than a CSS transform on the
  // wrapper - tilting the wrapper on top of a canvas that already has its
  // OWN real 3D rotation would double up into a skewed, fake-looking result.
  const parallaxYaw = useMotionValue(0);
  const parallaxPitch = useMotionValue(0);
  const springYaw = useSpring(parallaxYaw, { stiffness: 120, damping: 20, mass: 0.6 });
  const springPitch = useSpring(parallaxPitch, { stiffness: 120, damping: 20, mass: 0.6 });

  useEffect(() => {
    if (prefersReducedMotion || useStaticFallback) return undefined;
    if (isTouchDevice()) return undefined;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return undefined;

    function handlePointerMove(event) {
      const el = wrapperRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const offsetX = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const offsetY = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
      parallaxYaw.set(Math.max(-1, Math.min(1, offsetX)) * PARALLAX_YAW_MAX);
      parallaxPitch.set(Math.max(-1, Math.min(1, offsetY)) * PARALLAX_PITCH_MAX);
    }

    window.addEventListener("pointermove", handlePointerMove);
    return () => window.removeEventListener("pointermove", handlePointerMove);
  }, [prefersReducedMotion, useStaticFallback, parallaxYaw, parallaxPitch]);

  // --- The three.js scene --------------------------------------------------
  // Mounts exactly once per fallback-mode (not re-run on every paused/
  // isOffscreen change - those are read live via refs inside the loop
  // instead, see above) and tears down fully on unmount: cancels the rAF
  // loop, disconnects the resize observer, and disposes the scene's
  // geometries/materials/renderer.
  useEffect(() => {
    if (useStaticFallback) return undefined;
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return undefined;

    let cancelled = false;
    let scene = null;
    let rafId = null;
    let resizeObserver = null;

    import("./headScene.js")
      .then(({ createHeadScene }) => createHeadScene(canvas, { quality: IS_TOUCH ? "touch" : "desktop" }))
      .then((createdScene) => {
        if (cancelled) {
          createdScene.dispose();
          return;
        }
        scene = createdScene;

        function resize() {
          const rect = wrapper.getBoundingClientRect();
          const width = Math.max(1, rect.width);
          const height = Math.max(1, rect.height || rect.width);
          scene.resize(width, height, Math.min(window.devicePixelRatio || 1, 2));
        }
        resize();
        resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
        resizeObserver?.observe(wrapper);

        let startTime = null;
        let lastDrawTime = 0;
        let lastIsLight = null;
        const tick = (timestamp) => {
          // Reschedule FIRST so a guard below never stops the loop for good.
          rafId = requestAnimationFrame(tick);
          if (pausedRef.current || isOffscreenRef.current || document.hidden) return;
          if (startTime === null) startTime = timestamp;
          if (timestamp - lastDrawTime < FRAME_INTERVAL_MS) return; // 30fps cap
          lastDrawTime = timestamp;
          const elapsedS = (timestamp - startTime) / 1000;

          const isLight = currentThemeIsLight();
          if (isLight !== lastIsLight) {
            scene.setTheme(isLight);
            lastIsLight = isLight;
          }

          const yaw = YAW_AMPLITUDE * Math.sin((2 * Math.PI * elapsedS) / ROTATION_PERIOD_S) + springYaw.get();
          const pitch =
            PITCH_AMPLITUDE * Math.sin((2 * Math.PI * elapsedS) / (ROTATION_PERIOD_S * PITCH_PERIOD_RATIO) + PITCH_PHASE) +
            springPitch.get();
          const scanT = (elapsedS % SCAN_PERIOD_S) / SCAN_PERIOD_S;
          scene.update(elapsedS, { yaw, pitch, scanT });
        };
        rafId = requestAnimationFrame(tick);
      })
      .catch(() => {
        // Loading the model/chunk failed (offline, blocked request, etc.) -
        // fail quiet, the static image fallback below never engages
        // automatically here since useStaticFallback is fixed at mount, but
        // there's simply nothing drawn on the canvas rather than a crash.
      });

    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      scene?.dispose();
    };
  }, [useStaticFallback, springYaw, springPitch]);

  return (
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
      >
        {useStaticFallback ? (
          <HeadStillImage className="face-mesh-canvas" />
        ) : (
          <canvas ref={canvasRef} className="face-mesh-canvas" />
        )}

        {/* Viewfinder corner brackets - fixed, data-independent marks. */}
        <span className="face-bracket face-bracket-tl" />
        <span className="face-bracket face-bracket-tr" />
        <span className="face-bracket face-bracket-bl" />
        <span className="face-bracket face-bracket-br" />

        {/* HUD chips - plain positioned HTML (not SVG foreignObject) so
            Geist Mono/tabular numbers render normally. Hidden below the
            breakpoint where the face itself shrinks down. */}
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
