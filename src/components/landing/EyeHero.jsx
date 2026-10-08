import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useMotionValue, useSpring } from "motion/react";
import { isTouchDevice } from "../../utils/device.js";
import PixelEye from "./PixelEye.jsx";

const PARALLAX_YAW_MAX = 6; // degrees - small desktop-only mouse parallax, on top of the CSS sway
const PARALLAX_PITCH_MAX = 4;

// --- HUD chips -------------------------------------------------------------
// Example starting values - "gently change" over time just to hint that
// something is being measured, not a readout of anything real.
const HUD_CHIPS = [
  { key: "ear", label: "EAR", value: 0.31, decimals: 2, corner: "tl" },
  { key: "perclos", label: "PERCLOS", value: 4, suffix: "%", decimals: 0, corner: "tr" },
  { key: "mar", label: "MAR", value: 0.02, decimals: 2, corner: "bl" },
];
const HUD_UPDATE_INTERVAL_MS = 2500;
// The State chip's label/color follows PixelEye's own mood loop (see
// onMoodChange below) - reusing the REAL fatigue-state tokens
// (--color-alert/-mild/-high, src/index.css) rather than inventing a
// separate decorative palette for this mock readout.
const MOOD_STATE_CHIP = {
  alert: { label: "Alert", className: "eye-hud-chip-state-alert" },
  mild: { label: "Mild fatigue", className: "eye-hud-chip-state-mild" },
  high: { label: "High", className: "eye-hud-chip-state-high" },
};

function nudgeHudValues(prev) {
  return prev.map((chip) => {
    const delta = (Math.random() - 0.5) * (chip.key === "perclos" ? 3 : 0.03);
    const min = 0;
    const max = chip.key === "perclos" ? 18 : chip.key === "ear" ? 0.4 : 0.08;
    return { ...chip, value: Math.min(max, Math.max(min, chip.value + delta)) };
  });
}

// The hero's animated visual: a pixel-art eye that blinks and glitches (see
// PixelEye.jsx) sitting on a soft aurora glow, framed by the existing
// pulsing viewfinder corner brackets and a few floating HUD chips. Purely
// decorative - aria-hidden, since it carries no information beyond
// illustrating what the app does.
//
// Everything here besides PixelEye's own internal blink/glitch/mood
// scheduling is a CSS transform/opacity animation (sway, brackets) or a
// plain React interval (HUD value drift) - the only per-frame JS is NONE:
// there is no requestAnimationFrame loop. The only JS-driven motion outside
// PixelEye is the desktop mouse-parallax tilt below, which is event-driven
// (one listener), not a per-frame loop.
export default function EyeHero({ className, paused = false }) {
  const wrapperRef = useRef(null);
  const prefersReducedMotion = useReducedMotion();

  const [isOffscreen, setIsOffscreen] = useState(false);
  const [isHidden, setIsHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const [hudChips, setHudChips] = useState(HUD_CHIPS);
  const [mood, setMood] = useState("alert");
  const handleMoodChange = useCallback((nextMood) => setMood(nextMood), []);

  // --- HUD values drift slowly, not a per-frame animation - just an
  // occasional text swap, skipped entirely under reduced motion. ---
  useEffect(() => {
    if (prefersReducedMotion) return undefined;
    const intervalId = setInterval(() => {
      setHudChips((prev) => nudgeHudValues(prev));
    }, HUD_UPDATE_INTERVAL_MS);
    return () => clearInterval(intervalId);
  }, [prefersReducedMotion]);

  // --- Pause every CSS animation (and, via the `paused` prop PixelEye
  // reads directly, its own internal blink/glitch/mood timer chain) while
  // offscreen, while the tab is hidden, or while the app view is open (the
  // `paused` prop) - combined into one .is-paused class rather than three
  // separate checks scattered through the CSS. ---
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => setIsOffscreen(!entry.isIntersecting), { threshold: 0.01 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    function handleVisibilityChange() {
      setIsHidden(document.hidden);
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);
  const isPaused = paused || isOffscreen || isHidden;

  // --- Desktop-only mouse parallax -----------------------------------------
  // Skipped entirely on touch devices, imprecise pointers, or reduced
  // motion. Composes with the CSS sway keyframe below (landing-hero.css's
  // `rotate: y ...deg` on .eye-hero-sway) rather than fighting it - Motion
  // writes a separate `transform: rotateX()/rotateY()` here, and the
  // browser's individual `rotate`/`transform` properties combine visually.
  const parallaxYaw = useMotionValue(0);
  const parallaxPitch = useMotionValue(0);
  const springYaw = useSpring(parallaxYaw, { stiffness: 120, damping: 20, mass: 0.6 });
  const springPitch = useSpring(parallaxPitch, { stiffness: 120, damping: 20, mass: 0.6 });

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
      parallaxYaw.set(Math.max(-1, Math.min(1, offsetX)) * PARALLAX_YAW_MAX);
      parallaxPitch.set(Math.max(-1, Math.min(1, offsetY)) * -PARALLAX_PITCH_MAX);
    }

    window.addEventListener("pointermove", handlePointerMove);
    return () => window.removeEventListener("pointermove", handlePointerMove);
  }, [prefersReducedMotion, parallaxYaw, parallaxPitch]);

  const stateChip = MOOD_STATE_CHIP[mood];

  return (
    <div
      ref={wrapperRef}
      className={`eye-hero${isPaused ? " is-paused" : ""}${className ? ` ${className}` : ""}`}
      aria-hidden="true"
    >
      <motion.div
        className="eye-hero-tilt"
        initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.9, ease: "easeOut" }}
      >
        <motion.div
          className={prefersReducedMotion ? "eye-hero-sway-host" : "eye-hero-sway-host eye-hero-sway"}
          style={{ rotateX: springPitch, rotateY: springYaw }}
        >
          <PixelEye variant="hero" paused={isPaused} onMoodChange={handleMoodChange} />
        </motion.div>

        {/* Viewfinder corner brackets - fixed, data-independent marks. */}
        <span className="eye-bracket eye-bracket-tl" />
        <span className="eye-bracket eye-bracket-tr" />
        <span className="eye-bracket eye-bracket-bl" />
        <span className="eye-bracket eye-bracket-br" />

        {/* HUD chips - plain positioned HTML (not SVG foreignObject) so
            Geist Mono/tabular numbers render normally. Hidden below the
            breakpoint where the eye itself shrinks down. */}
        {hudChips.map((chip) => (
          <span key={chip.key} className={`eye-hud-chip eye-hud-chip-${chip.corner}`}>
            {chip.label} {chip.value.toFixed(chip.decimals)}
            {chip.suffix ?? ""}
          </span>
        ))}
        <span className={`eye-hud-chip eye-hud-chip-br ${stateChip.className}`}>State {stateChip.label}</span>
      </motion.div>
    </div>
  );
}
