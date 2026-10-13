import { useEffect, useRef } from "react";
import { useReducedMotion } from "motion/react";

// A swipe-down (fast enough, far enough) or a long-press anywhere on the
// overlay both exit, for a phone where finding the small Exit button
// one-handed while driving isn't realistic. Both are touch-only - desktop
// just gets the Exit button and Esc (see the keydown effect below).
const SWIPE_EXIT_DISTANCE_PX = 80;
const SWIPE_EXIT_MAX_MS = 600;
const LONG_PRESS_EXIT_MS = 600;

const STATE_WORD = {
  "High fatigue": "HIGH FATIGUE",
  "Mild fatigue": "MILD FATIGUE",
  Alert: "ALERT",
};

// The full-screen Driver mode view itself - see CameraStage.jsx for where
// this is mounted (a sibling of the video column, never a wrapper around
// it - the real <video>/<canvas> stay exactly where they are; only CSS
// (driver-mode.css's `.driver-mode-active .video-frame` rule) shrinks and
// repositions them into a corner) and AppView.jsx for isDriverMode's own
// lifecycle (fullscreen/orientation/wake-lock, Esc-independent exit via
// fullscreenchange, etc).
export default function DriverMode({
  fatigueState,
  fatigueStateClass,
  attentionAlertType,
  scorePercent,
  forecastText,
  highAlertActive,
  onExit,
}) {
  const shouldReduceMotion = useReducedMotion();
  const touchStartRef = useRef(null);
  const longPressTimeoutRef = useRef(null);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape") onExit();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onExit]);

  // Clears a pending long-press timer if this unmounts mid-press (e.g. the
  // swipe-down path already fired onExit on the same gesture).
  useEffect(() => () => clearTimeout(longPressTimeoutRef.current), []);

  function handleTouchStart(event) {
    const touch = event.touches[0];
    touchStartRef.current = { y: touch.clientY, atMs: Date.now() };
    longPressTimeoutRef.current = setTimeout(onExit, LONG_PRESS_EXIT_MS);
  }
  function handleTouchMove() {
    // Any movement cancels the long-press - only a still, held touch
    // should count as one, not the start of a swipe or a scroll attempt.
    clearTimeout(longPressTimeoutRef.current);
  }
  function handleTouchEnd(event) {
    clearTimeout(longPressTimeoutRef.current);
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.atMs;
    if (dy > SWIPE_EXIT_DISTANCE_PX && dt < SWIPE_EXIT_MAX_MS) onExit();
  }

  // Fatigue outranks distraction/away, same priority order the rest of the
  // app already uses for its own toast overlay slot (AlertToast wins over
  // DistractionToast - see CameraStage.jsx).
  const stateWord =
    fatigueState !== "Alert"
      ? STATE_WORD[fatigueState]
      : attentionAlertType === "distracted"
      ? "DISTRACTED"
      : attentionAlertType === "away"
      ? "AWAY"
      : STATE_WORD.Alert;

  const pulseActive = highAlertActive && !shouldReduceMotion;

  return (
    <div
      className={`driver-mode-overlay ${fatigueStateClass}${pulseActive ? " driver-mode-pulse" : ""}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <div className="driver-mode-content">
        <p className="driver-mode-state-word">{stateWord}</p>
        <p className="driver-mode-score tabular-nums">{scorePercent}</p>
        <p className="driver-mode-forecast">{forecastText}</p>
      </div>
      <button type="button" className="btn btn-primary driver-mode-exit-btn" onClick={onExit}>
        Exit
      </button>
    </div>
  );
}
