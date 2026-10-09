import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useMotionValue, useSpring } from "motion/react";
import { isTouchDevice } from "../../utils/device.js";
import PixelEye from "./PixelEye.jsx";

const PARALLAX_YAW_MAX = 6; // degrees - small desktop-only mouse parallax, on top of the CSS sway
const PARALLAX_PITCH_MAX = 4;
const GAZE_MAX_X = 12; // cells - must match PixelEye.jsx's own GAZE_MAX_X/-Y clamp
const GAZE_MAX_Y = 6;
const POINTER_INSIDE_THRESHOLD = 1.3; // >1 so the hit area roughly covers the corner brackets/HUD chips, which sit just outside .eye-hero (see their -4%/-10% offsets in landing-hero.css)
const POINTER_THROTTLE_MS = 50;
const POINTER_LEAVE_HOLD_MS = 600;

// --- HUD chips -------------------------------------------------------------
// Example starting values - "gently change" over time just to hint that
// something is being measured, not a readout of anything real. EAR is
// handled separately below (it mirrors the eye's own real lid state via
// onLidChange, not a random drift).
const HUD_CHIPS = [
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
// Mirrors PixelEye.jsx's own lidLevel ('open'/'half'/'closed') onto the
// EAR chip's displayed value, so the HUD actually reads the eye's real
// state instead of drifting independently of it.
const EAR_BY_LID = { open: 0.32, half: 0.18, closed: 0.05 };

function nudgeHudValues(prev) {
  return prev.map((chip) => {
    const delta = (Math.random() - 0.5) * (chip.key === "perclos" ? 3 : 0.03);
    const min = 0;
    const max = chip.key === "perclos" ? 18 : 0.08;
    return { ...chip, value: Math.min(max, Math.max(min, chip.value + delta)) };
  });
}

// The hero's animated visual: a pixel-art eye that blinks, glances, tracks
// the pointer, and glitches (see PixelEye.jsx) sitting on a soft aurora
// glow, framed by the existing pulsing viewfinder corner brackets and a
// few floating HUD chips. Purely decorative - aria-hidden, since it
// carries no information beyond illustrating what the app does.
//
// Everything here besides PixelEye's own internal blink/glance/glitch/mood
// scheduling is a CSS transform/opacity animation (sway, brackets) or a
// plain React interval (HUD value drift) - the only per-frame JS is NONE:
// there is no requestAnimationFrame loop. The only JS-driven motion outside
// PixelEye is the desktop mouse-parallax tilt below (Motion's spring, pre-
// existing) plus the throttled pointer-tracking handler that drives the
// iris via PixelEye's own imperative ref - both event-driven, not a
// per-frame loop.
export default function EyeHero({ className, paused = false }) {
  const wrapperRef = useRef(null);
  const pixelEyeRef = useRef(null);
  const prefersReducedMotion = useReducedMotion();

  const [isOffscreen, setIsOffscreen] = useState(false);
  const [isHidden, setIsHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const [hudChips, setHudChips] = useState(HUD_CHIPS);
  const [mood, setMood] = useState("alert");
  const [lidLevel, setLidLevel] = useState("open");
  const [actionTag, setActionTag] = useState(null);
  const [displayTag, setDisplayTag] = useState(null);
  const handleMoodChange = useCallback((nextMood) => setMood(nextMood), []);
  const handleLidChange = useCallback((nextLevel) => setLidLevel(nextLevel), []);
  const handleAction = useCallback((nextTag) => setActionTag(nextTag), []);

  // --- HUD values drift slowly, not a per-frame animation - just an
  // occasional text swap, skipped entirely under reduced motion. ---
  useEffect(() => {
    if (prefersReducedMotion) return undefined;
    const intervalId = setInterval(() => {
      setHudChips((prev) => nudgeHudValues(prev));
    }, HUD_UPDATE_INTERVAL_MS);
    return () => clearInterval(intervalId);
  }, [prefersReducedMotion]);

  // --- The action tag's text persists through its own fade-OUT (only its
  // opacity changes, per the glitch/HUD "opacity only" rule) instead of
  // vanishing the instant actionTag clears to null - React's own
  // "adjust state during render" pattern (not an effect: this runs
  // synchronously as part of the render that just received a new
  // actionTag, so there's no extra re-render to wait on). displayTag is
  // simply never cleared back to null - with no text swap-in to animate,
  // the last known label can just sit there at opacity: 0. ---
  if (actionTag && actionTag !== displayTag) {
    setDisplayTag(actionTag);
  }

  // --- Pause every CSS animation (and, via the `paused` prop PixelEye
  // reads directly, its own internal blink/glance/glitch/mood timer
  // chain) while offscreen, while the tab is hidden, or while the app view
  // is open (the `paused` prop) - combined into one .is-paused class
  // rather than three separate checks scattered through the CSS. ---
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

  // --- Desktop-only mouse parallax + pointer-tracking gaze ----------------
  // Skipped entirely on touch devices, imprecise pointers, or reduced
  // motion. Composes with the CSS sway keyframe below (landing-hero.css's
  // `rotate: y ...deg` on .eye-hero-sway) rather than fighting it - Motion
  // writes a separate `transform: rotateX()/rotateY()` here, and the
  // browser's individual `rotate`/`transform` properties combine visually.
  //
  // One shared window pointermove listener drives BOTH the existing 3D
  // parallax tilt (continuous, via Motion's spring) AND the iris
  // pointer-tracking (throttled to ~50ms, written directly through
  // PixelEye's imperative ref - never React state - so a fast mouse move
  // never triggers a re-render here). "Inside" is approximated from the
  // same rect-relative offset already computed for the tilt, inflated
  // past 1.0 so it roughly covers the corner brackets/HUD chips sitting
  // just outside .eye-hero's own box.
  const parallaxYaw = useMotionValue(0);
  const parallaxPitch = useMotionValue(0);
  const springYaw = useSpring(parallaxYaw, { stiffness: 120, damping: 20, mass: 0.6 });
  const springPitch = useSpring(parallaxPitch, { stiffness: 120, damping: 20, mass: 0.6 });

  useEffect(() => {
    if (prefersReducedMotion) return undefined;
    if (isTouchDevice()) return undefined;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return undefined;

    let lastGazeUpdate = 0;
    let wasInside = false;
    let leaveTimeoutId = null;
    // The last whole-cell gaze offset actually sent to PixelEye - a
    // throttled tick that rounds to the SAME cell as last time would
    // otherwise still write the --gaze-x/-y CSS vars (and re-trigger the
    // transform) for no visible change, which is what reads as blur/jitter
    // while the mouse is held roughly still over the eye.
    let lastGazeCellX = 0;
    let lastGazeCellY = 0;

    function roundClampCell(value, max) {
      return Math.max(-max, Math.min(max, Math.round(value)));
    }

    function handlePointerMove(event) {
      const el = wrapperRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const offsetX = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const offsetY = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
      const clampedOffsetX = Math.max(-1, Math.min(1, offsetX));
      const clampedOffsetY = Math.max(-1, Math.min(1, offsetY));
      parallaxYaw.set(clampedOffsetX * PARALLAX_YAW_MAX);
      parallaxPitch.set(clampedOffsetY * -PARALLAX_PITCH_MAX);

      const inside = Math.abs(offsetX) <= POINTER_INSIDE_THRESHOLD && Math.abs(offsetY) <= POINTER_INSIDE_THRESHOLD;
      if (inside) {
        if (leaveTimeoutId) {
          clearTimeout(leaveTimeoutId);
          leaveTimeoutId = null;
        }
        if (!wasInside) {
          wasInside = true;
          pixelEyeRef.current?.setPointerActive(true);
        }
        const now = performance.now();
        if (now - lastGazeUpdate >= POINTER_THROTTLE_MS) {
          lastGazeUpdate = now;
          const nextCellX = roundClampCell(clampedOffsetX * GAZE_MAX_X, GAZE_MAX_X);
          const nextCellY = roundClampCell(clampedOffsetY * GAZE_MAX_Y, GAZE_MAX_Y);
          if (nextCellX !== lastGazeCellX || nextCellY !== lastGazeCellY) {
            lastGazeCellX = nextCellX;
            lastGazeCellY = nextCellY;
            pixelEyeRef.current?.setGazeOffset(nextCellX, nextCellY);
          }
        }
      } else if (wasInside && !leaveTimeoutId) {
        wasInside = false;
        leaveTimeoutId = setTimeout(() => {
          leaveTimeoutId = null;
          lastGazeCellX = 0;
          lastGazeCellY = 0;
          pixelEyeRef.current?.setGazeOffset(0, 0);
          pixelEyeRef.current?.setPointerActive(false);
        }, POINTER_LEAVE_HOLD_MS);
      }
    }

    window.addEventListener("pointermove", handlePointerMove);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      if (leaveTimeoutId) clearTimeout(leaveTimeoutId);
    };
  }, [prefersReducedMotion, parallaxYaw, parallaxPitch]);

  const stateChip = MOOD_STATE_CHIP[mood];
  const earValue = EAR_BY_LID[lidLevel] ?? EAR_BY_LID.open;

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
          <PixelEye
            ref={pixelEyeRef}
            variant="hero"
            paused={isPaused}
            onMoodChange={handleMoodChange}
            onLidChange={handleLidChange}
            onAction={handleAction}
          />
        </motion.div>

        {/* Viewfinder corner brackets - fixed, data-independent marks. */}
        <span className="eye-bracket eye-bracket-tl" />
        <span className="eye-bracket eye-bracket-tr" />
        <span className="eye-bracket eye-bracket-bl" />
        <span className="eye-bracket eye-bracket-br" />

        {/* HUD chips - plain positioned HTML (not SVG foreignObject) so
            Geist Mono/tabular numbers render normally. Hidden below the
            breakpoint where the eye itself shrinks down. */}
        <span className="eye-hud-chip eye-hud-chip-tl">EAR {earValue.toFixed(2)}</span>
        {hudChips.map((chip) => (
          <span key={chip.key} className={`eye-hud-chip eye-hud-chip-${chip.corner}`}>
            {chip.label} {chip.value.toFixed(chip.decimals)}
            {chip.suffix ?? ""}
          </span>
        ))}
        <span className={`eye-hud-chip eye-hud-chip-br ${stateChip.className}`}>State {stateChip.label}</span>

        {/* A short-lived label echoing what the eye is doing right now -
            see PixelEye.jsx's onAction/onLidChange. Opacity-only fade,
            never a layout shift (always mounted). */}
        <span className={`eye-action-tag${actionTag ? " is-visible" : ""}`}>{displayTag}</span>
      </motion.div>
    </div>
  );
}
