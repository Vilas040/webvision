// 20-20-20 eye-strain break reminder: counts up continuous "focused" screen
// time and, once it reaches an interval, asks the user to verifiably look
// away for 20 seconds. Pure logic only, no DOM dependencies - same
// factory-function-holding-private-state pattern as createDistractionDetector
// in attention.js. Does not touch fatigue/forecast/blink/distraction logic -
// it only reads their already-computed outputs (attentionStatus,
// faceDetected, baseline-relative yaw/pitch) as inputs.
//
// This module holds NO notion of Driver mode or calibration-readiness -
// callers simply don't call update() while in Driver mode or before
// calibration finishes, the same way the whole detection loop already stops
// calling every detector while the tab is hidden (see AppView.jsx's
// document.hidden check). Keeping that decision at the call site is what
// lets this stay a plain, DOM-free, synchronously-testable module.

import { MAX_FRAME_DELTA_MS } from "./session.js";

// How long of CONTINUOUS focused screen time (face present AND attention
// status "focused") must accumulate before a break becomes due.
export const EYE_BREAK_INTERVAL_MS = 20 * 60 * 1000; // 20 minutes

// How long the user must verifiably look away to complete a break - the
// second "20" in "20-20-20".
export const EYE_BREAK_LENGTH_MS = 20 * 1000; // 20 seconds

// A continuous away-stretch (no face detected) at least this long, BEFORE a
// break is even due, counts as a "natural break" the user already took on
// their own - the focused-time timer silently resets, no prompt shown.
export const NATURAL_BREAK_AWAY_MS = 20 * 1000; // 20 seconds

// If a break prompt is shown and the user never looks away at all for this
// long, hide it and try again later instead of nagging forever. Only
// applies before any verified progress exists - once the user has looked
// away at least once, this timeout no longer fires (see update() below).
export const EYE_BREAK_IGNORE_TIMEOUT_MS = 60 * 1000; // 60 seconds

// How long an ignored prompt stays hidden before it's shown again.
export const EYE_BREAK_SNOOZE_MS = 5 * 60 * 1000; // 5 minutes

// How long the "done" state is held (so the UI can show a brief
// confirmation) before quietly resuming the count toward the next break.
export const EYE_BREAK_DONE_DISPLAY_MS = 3 * 1000; // 3 seconds

// Verification thresholds: looking away from the calibrated baseline by
// more than this many degrees (yaw OR pitch, either direction - unlike
// attention.js's downward-only pitch check, looking up or to either side
// equally counts as "looking at something far away"), or no face detected
// at all, counts as actually looking away. Deliberately more lenient than
// attention.js's distraction thresholds (15° vs 25°/20°) and with no
// sustain timer - this is a deliberate action being verified, not drift
// being caught.
export const LOOK_AWAY_YAW_DEG = 15;
export const LOOK_AWAY_PITCH_DEG = 15;

// Stateful factory tracking the eye-break cycle over time. `update()` should
// be called once per detection frame, same contract as
// createDistractionDetector.update():
//   - nowMs: a monotonic timestamp (performance.now()-style).
//   - faceDetected: whether a face was found this frame.
//   - attentionStatus: "focused" | "distracted" | "away", as computed by
//     createDistractionDetector - this module never computes its own.
//   - yawOffsetDeg / pitchDropDeg: the same already baseline-relative angles
//     passed to createDistractionDetector (ignored unless a break is
//     currently being verified).
//
// States: "counting" (accumulating focused time) -> "breakDue" (interval
// reached, nothing verified yet) -> "verifying" (at least one verified
// moment of looking away) -> "done" (20s verified, briefly shown) -> back to
// "counting". "snoozed" is a side branch off breakDue/verifying, reached by
// being ignored for EYE_BREAK_IGNORE_TIMEOUT_MS, returning to "breakDue"
// after EYE_BREAK_SNOOZE_MS (not "counting" - the interval was already
// earned).
//
// Returns { state, justBecamePromptDue, justCompleted, justIgnoredSnoozed,
// justNaturalBreak } - edge-detected flags, same convention as
// createDistractionDetector's justEntered*/justExited.
export function createEyeBreakScheduler({
  intervalMs = EYE_BREAK_INTERVAL_MS,
  breakLengthMs = EYE_BREAK_LENGTH_MS,
  naturalBreakAwayMs = NATURAL_BREAK_AWAY_MS,
  ignoreTimeoutMs = EYE_BREAK_IGNORE_TIMEOUT_MS,
  snoozeMs = EYE_BREAK_SNOOZE_MS,
  doneDisplayMs = EYE_BREAK_DONE_DISPLAY_MS,
  lookAwayYawDeg = LOOK_AWAY_YAW_DEG,
  lookAwayPitchDeg = LOOK_AWAY_PITCH_DEG,
} = {}) {
  let state = "counting"; // "counting" | "breakDue" | "verifying" | "done" | "snoozed"
  let focusedMs = 0;
  let awayStreakMs = 0;
  let verifiedAwayMs = 0;
  let promptShownAtMs = null;
  let doneAtMs = null;
  let snoozedUntilMs = null;
  let lastUpdateAtMs = null; // for computing the frame-to-frame delta below

  function resetToFreshCount() {
    state = "counting";
    focusedMs = 0;
    awayStreakMs = 0;
    verifiedAwayMs = 0;
    promptShownAtMs = null;
    doneAtMs = null;
    snoozedUntilMs = null;
  }

  return {
    update({ nowMs, faceDetected, attentionStatus, yawOffsetDeg = 0, pitchDropDeg = 0 }) {
      // Capped the same way session.js caps its own per-frame deltas - a
      // backgrounded tab resuming after minutes away must not count as
      // minutes of instantaneous focused time or verified looking-away.
      const delta = lastUpdateAtMs === null ? 0 : Math.min(nowMs - lastUpdateAtMs, MAX_FRAME_DELTA_MS);
      lastUpdateAtMs = nowMs;

      const result = {
        state,
        justBecamePromptDue: false,
        justCompleted: false,
        justIgnoredSnoozed: false,
        justNaturalBreak: false,
      };

      if (state === "counting") {
        if (!faceDetected || attentionStatus === "away") {
          awayStreakMs += delta;
          if (awayStreakMs >= naturalBreakAwayMs) {
            // Natural break: the user already looked away long enough on
            // their own - reset silently, no prompt/voice/chime/event.
            focusedMs = 0;
            awayStreakMs = 0;
            result.justNaturalBreak = true;
          }
        } else {
          awayStreakMs = 0; // any focused/distracted frame clears the away streak
          if (attentionStatus === "focused") {
            focusedMs += delta;
            if (focusedMs >= intervalMs) {
              state = "breakDue";
              promptShownAtMs = nowMs;
              verifiedAwayMs = 0;
              result.justBecamePromptDue = true;
            }
          }
          // attentionStatus === "distracted": paused, nothing accumulates.
        }
      } else if (state === "breakDue" || state === "verifying") {
        const lookingAway =
          !faceDetected ||
          Math.abs(yawOffsetDeg) > lookAwayYawDeg ||
          Math.abs(pitchDropDeg) > lookAwayPitchDeg;

        if (lookingAway) {
          verifiedAwayMs += delta;
          state = "verifying";
          if (verifiedAwayMs >= breakLengthMs) {
            state = "done";
            doneAtMs = nowMs;
            result.justCompleted = true;
          }
        } else if (verifiedAwayMs === 0 && nowMs - promptShownAtMs >= ignoreTimeoutMs) {
          // Only fires before any verified progress exists - once the user
          // has looked away at least once, progress just pauses here
          // instead (see the `lookingAway` branch above), it never resets
          // and this timeout no longer applies.
          state = "snoozed";
          snoozedUntilMs = nowMs + snoozeMs;
          result.justIgnoredSnoozed = true;
        }
        // else: looking at the screen with some progress already banked -
        // progress pauses exactly where it is, nothing else changes.
      } else if (state === "done") {
        if (nowMs - doneAtMs >= doneDisplayMs) {
          state = "counting";
          focusedMs = 0;
          awayStreakMs = 0;
          doneAtMs = null;
        }
      } else if (state === "snoozed") {
        if (nowMs >= snoozedUntilMs) {
          state = "breakDue";
          promptShownAtMs = nowMs;
          verifiedAwayMs = 0;
          snoozedUntilMs = null;
        }
      }

      result.state = state;
      return result;
    },

    // User pressed "Skip": resets the timer and counts as a skip (the
    // caller records the eyeBreakSkipped event - this just resets state).
    skip() {
      resetToFreshCount();
    },

    // Full reinitialize, for wherever the other detectors are reset.
    reset() {
      resetToFreshCount();
      lastUpdateAtMs = null;
    },

    getState() {
      return state;
    },
    getFocusedMs() {
      return focusedMs;
    },
    getVerifiedAwayMs() {
      return verifiedAwayMs;
    },
    getMsUntilDue() {
      return Math.max(0, intervalMs - focusedMs);
    },
  };
}

// Pure helper turning scheduler state into the short display string shown
// in the Attention MetricGroup's "Next eye break" row. Kept here (rather
// than inline in AppView.jsx) so it can be unit-tested the same way as the
// scheduler itself.
export function computeNextEyeBreakText(scheduler, { enabled, calibrated, driverMode }) {
  if (driverMode) return "Off (Driver mode)";
  if (!enabled) return "Off";
  if (!calibrated) return "—";

  switch (scheduler.getState()) {
    case "breakDue":
    case "verifying":
      return "Due now";
    case "done":
      return "Done ✓";
    case "snoozed":
      return "Snoozed";
    default: {
      const minutesLeft = Math.ceil(scheduler.getMsUntilDue() / 60_000);
      return minutesLeft <= 0 ? "Due now" : `in ${minutesLeft} min`;
    }
  }
}
