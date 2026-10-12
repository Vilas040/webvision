// Blink-quality metrics built on top of each blink's duration (measured in
// fatigue.js's createBlinkDetector). Pure logic only - no DOM/React here - same
// convention as fatigue.js/fatigueScore.js/session.js, so it's easy to test on its own.

// Blink duration tends to grow as drowsiness increases, so timing the closed phase
// gives an earlier signal than PERCLOS/microsleeps alone. Measured durations run a
// little short of a real blink, since only the portion where EAR is below the
// calibrated threshold is timed - not the eyelid's full movement before/after crossing
// it. A blink at or above this duration is a "slow blink".
export const SLOW_BLINK_MS = 400;

// Rolling window for "blinks per minute" / "average blink duration" - a 60s window
// already doubles as a per-minute rate, same trick as createBlinkDetector's own
// getBlinksPerMinute.
const BLINK_RATE_WINDOW_MS = 60_000;

// Fewer than this many blinks isn't enough to show a meaningful rate/average yet -
// callers should render "-" until this is reached.
const MIN_BLINKS_FOR_STATS = 3;

// Stateful tracker. Call `recordBlink(durationMs, timestampMs)` once per completed
// blink (fatigue.js's createBlinkDetector already excludes long closures/microsleeps
// before a blink is ever reported, so every call here is a real blink). Call
// `getSnapshot(nowMs)` to read the current rolling stats.
export function createBlinkQualityTracker() {
  let recent = []; // { t, durationMs } within the trailing 60s window
  let totalBlinks = 0; // session-cumulative, never windowed
  let slowBlinks = 0; // session-cumulative, never windowed

  return {
    recordBlink(durationMs, timestampMs) {
      if (durationMs == null) return;
      recent.push({ t: timestampMs, durationMs });
      totalBlinks += 1;
      if (durationMs >= SLOW_BLINK_MS) slowBlinks += 1;
    },

    // Prunes the rolling window as a side effect, then returns:
    //   blinkRate - blinks in the trailing 60s (null until MIN_BLINKS_FOR_STATS reached)
    //   avgBlinkDurationMs - average duration in the trailing 60s (null until then)
    //   slowBlinks - session-cumulative count of slow blinks
    //   hasEnoughData - whether at least MIN_BLINKS_FOR_STATS blinks have occurred yet
    getSnapshot(nowMs) {
      recent = recent.filter((b) => nowMs - b.t <= BLINK_RATE_WINDOW_MS);
      const hasEnoughData = totalBlinks >= MIN_BLINKS_FOR_STATS;

      return {
        blinkRate: hasEnoughData ? recent.length : null,
        avgBlinkDurationMs: hasEnoughData
          ? recent.length > 0
            ? recent.reduce((sum, b) => sum + b.durationMs, 0) / recent.length
            : 0
          : null,
        slowBlinks,
        hasEnoughData,
      };
    },
  };
}
