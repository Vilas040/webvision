// Calibration, PERCLOS, microsleep detection, and the combined 0-100 fatigue
// score. Pure logic only - no DOM/React dependencies - same style as fatigue.js.
//
// All the numbers that control behavior live here as named constants, each
// with a comment, so they're easy to find and retune in one place.

// ---------------------------------------------------------------------------
// Calibration
// ---------------------------------------------------------------------------

// How long "Start Calibration" runs for, collecting EAR/MAR/pitch samples
// while the user holds a neutral face looking at the camera.
export const CALIBRATION_DURATION_MS = 10_000;

// After calibration, the eye-closed threshold becomes this fraction of the
// user's own baseline (open-eye) EAR. 0.7 means "count the eye as closed once
// EAR drops to 70% of what it normally is for this person".
export const CALIBRATION_EAR_THRESHOLD_RATIO = 0.7;

// ---------------------------------------------------------------------------
// PERCLOS (PERcentage of eye CLOSure)
// ---------------------------------------------------------------------------

// PERCLOS is computed over a rolling window of this many milliseconds: the
// percent of recent frames where the eyes were below the closed threshold.
export const PERCLOS_WINDOW_MS = 60_000;

// ---------------------------------------------------------------------------
// Microsleep
// ---------------------------------------------------------------------------

// If the eyes stay continuously closed for at least this long, it's flagged
// as a microsleep (as opposed to a normal blink, which is much shorter).
export const MICROSLEEP_MIN_DURATION_MS = 2_000;

// ---------------------------------------------------------------------------
// Pause conditions - avoid false "eyes closed" readings
// ---------------------------------------------------------------------------

// While the head is pitched more than this many degrees away from the
// baseline (e.g. looking down), or while a yawn is in progress, EAR readings
// aren't trustworthy for blink/PERCLOS purposes - so those frames are
// skipped instead of being counted as eye closure.
export const HEAD_PITCH_PAUSE_DEG = 25;

// ---------------------------------------------------------------------------
// Fatigue score
// ---------------------------------------------------------------------------

// Yawns and nods count toward the score only if they happened within this
// trailing window.
export const FATIGUE_EVENT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

// Max points each component can contribute. These three add up to 100.
export const PERCLOS_MAX_POINTS = 50;
export const YAWN_MAX_POINTS = 25;
export const NOD_MAX_POINTS = 25;

// Number of yawns/nods (within the window above) needed to award the full
// points for that component. More events than this doesn't add extra points.
export const YAWN_SATURATION_COUNT = 3;
export const NOD_SATURATION_COUNT = 3;

// Exponential moving average smoothing factor for the displayed score, so it
// doesn't jump around frame to frame. Closer to 1 = reacts faster to change;
// closer to 0 = smoother but slower to react.
export const FATIGUE_SCORE_EMA_ALPHA = 0.15;

// Score bands for the three fatigue states.
export const FATIGUE_ALERT_MAX = 30; // score below this -> "Alert"
export const FATIGUE_MILD_MAX = 60; // score below this (and >= alert max) -> "Mild fatigue"
// score >= FATIGUE_MILD_MAX -> "High fatigue"

// ---------------------------------------------------------------------------
// Calibration session
// ---------------------------------------------------------------------------

// Stateful calibration collector. Call
// `update(ear, mar, pitch, yaw, timestampMs)` once per frame while
// calibrating. Once `durationMs` has elapsed, `isDone` comes back true and
// `getResults()` can be read for the averaged baselines.
export function createCalibrationSession({ durationMs = CALIBRATION_DURATION_MS } = {}) {
  let startTime = null;
  const earSamples = [];
  const marSamples = [];
  const pitchSamples = [];
  const yawSamples = [];

  const average = (samples) => samples.reduce((sum, v) => sum + v, 0) / samples.length;

  return {
    // Returns { remainingMs, isDone } so the UI can show a countdown.
    update(ear, mar, pitch, yaw, timestampMs) {
      if (startTime === null) {
        startTime = timestampMs;
      }
      earSamples.push(ear);
      marSamples.push(mar);
      pitchSamples.push(pitch);
      yawSamples.push(yaw);

      const elapsedMs = timestampMs - startTime;
      const remainingMs = Math.max(0, durationMs - elapsedMs);
      return { remainingMs, isDone: elapsedMs >= durationMs };
    },

    // Only meaningful once isDone is true (needs at least one sample).
    getResults() {
      return {
        baselineEAR: average(earSamples),
        baselineMAR: average(marSamples),
        baselinePitch: average(pitchSamples),
        baselineYaw: average(yawSamples),
      };
    },
  };
}

// ---------------------------------------------------------------------------
// PERCLOS tracker
// ---------------------------------------------------------------------------

// Stateful rolling PERCLOS tracker. Call `update(isClosed, timestampMs)` once
// per frame for frames that should count (skip calling it on paused frames -
// see HEAD_PITCH_PAUSE_DEG above - so they're excluded entirely, not counted
// as open or closed).
export function createPerclosTracker({ windowMs = PERCLOS_WINDOW_MS } = {}) {
  const samples = []; // { timestampMs, isClosed }

  function prune(nowMs) {
    while (samples.length > 0 && nowMs - samples[0].timestampMs > windowMs) {
      samples.shift();
    }
  }

  return {
    update(isClosed, timestampMs) {
      samples.push({ timestampMs, isClosed });
      prune(timestampMs);
    },

    // Percentage (0-100) of in-window samples where the eyes were closed.
    getPerclos() {
      if (samples.length === 0) return 0;
      const closedCount = samples.filter((s) => s.isClosed).length;
      return (closedCount / samples.length) * 100;
    },
  };
}

// ---------------------------------------------------------------------------
// Microsleep tracker
// ---------------------------------------------------------------------------

// Stateful microsleep tracker. Call `update(isClosed, timestampMs)` once per
// frame (skip on paused frames, same as the PERCLOS tracker). Returns whether
// the eyes have been continuously closed for at least `minDurationMs`.
export function createMicrosleepTracker({ minDurationMs = MICROSLEEP_MIN_DURATION_MS } = {}) {
  let closedSince = null;

  return {
    update(isClosed, timestampMs) {
      if (!isClosed) {
        closedSince = null;
        return false;
      }
      if (closedSince === null) {
        closedSince = timestampMs;
      }
      return timestampMs - closedSince >= minDurationMs;
    },
  };
}

// ---------------------------------------------------------------------------
// Fatigue score
// ---------------------------------------------------------------------------

// Clamp a value between 0 and 1.
function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

// Combines PERCLOS, recent yawns, and recent nods into one 0-100 raw score.
// PERCLOS contributes proportionally (it's already a 0-100 percentage).
// Yawns/nods contribute proportionally up to their saturation count, then cap
// out at the max points for that component.
export function computeRawFatigueScore({ perclos, yawnsInWindow, nodsInWindow }) {
  const perclosPoints = clamp01(perclos / 100) * PERCLOS_MAX_POINTS;
  const yawnPoints = clamp01(yawnsInWindow / YAWN_SATURATION_COUNT) * YAWN_MAX_POINTS;
  const nodPoints = clamp01(nodsInWindow / NOD_SATURATION_COUNT) * NOD_MAX_POINTS;
  return perclosPoints + yawnPoints + nodPoints;
}

// Exponential moving average: blends the new raw score with the previous
// smoothed score so the displayed number doesn't jump around every frame.
export function applyEma(previousScore, newRawScore, alpha = FATIGUE_SCORE_EMA_ALPHA) {
  return alpha * newRawScore + (1 - alpha) * previousScore;
}

// Maps a smoothed score to a human-readable fatigue state. A microsleep
// forces "High fatigue" regardless of the numeric score.
export function getFatigueState(score, microsleepActive) {
  if (microsleepActive) return "High fatigue";
  if (score < FATIGUE_ALERT_MAX) return "Alert";
  if (score < FATIGUE_MILD_MAX) return "Mild fatigue";
  return "High fatigue";
}
