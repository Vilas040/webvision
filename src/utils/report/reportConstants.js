// Named constants for the PDF session report - tune the report's rules here,
// nowhere else. Same convention as fatigueScore.js/forecast.js: every number
// gets a one-line comment explaining what it controls and why that value.

// ---------------------------------------------------------------------------
// Overall verdict
// ---------------------------------------------------------------------------
// These are deliberately separate from FATIGUE_ALERT_MAX/FATIGUE_MILD_MAX
// (fatigueScore.js) - those are instantaneous score bands for one moment,
// these are whole-session SHARE-OF-TIME and peak-score cutoffs, a different
// kind of number entirely.

// >= this share of active time spent in "High fatigue" -> "High fatigue
// detected", regardless of peak score.
export const VERDICT_HIGH_SHARE = 0.15;
// OR a peak score at least this high at any point -> "High fatigue detected".
export const VERDICT_HIGH_PEAK = 70;
// >= this share of active time spent in "Mild fatigue" + "High fatigue" ->
// "Signs of fatigue" (unless the High-fatigue rule above already fired).
export const VERDICT_MILD_SHARE = 0.25;
// OR a peak score at least this high -> "Signs of fatigue".
export const VERDICT_MILD_PEAK = 45;
// Any microsleep at all is unambiguous enough to force at least "Signs of
// fatigue", even if the time-share/peak-score numbers alone wouldn't trip it
// (a single 2s microsleep in an otherwise short session can easily stay
// under both share thresholds).
export const VERDICT_MICROSLEEP_FORCES_MILD = 1;

// ---------------------------------------------------------------------------
// Event timeline
// ---------------------------------------------------------------------------

// How many timeline rows to keep when there are more candidates than this -
// see buildTimeline()'s own comment for the selection/truncation algorithm.
export const TIMELINE_MAX_EVENTS = 30;

// Importance ranking used only for deciding WHICH events survive truncation
// (higher = kept first) - the displayed order is always chronological. Order
// mirrors how unambiguous/safety-relevant each event type already is
// elsewhere in the app (a microsleep forces "High fatigue" outright in
// getFatigueState(); a missed forecast warning means the forecast itself
// failed, more notable than one that correctly hit).
export const EVENT_IMPORTANCE = {
  microsleep: 100,
  alertHigh: 90,
  distraction: 70,
  alertMild: 60,
  forecastWarningMiss: 50,
  forecastWarningPending: 45,
  forecastWarningHit: 40,
  eyeBreakSkipped: 30,
  eyeBreakDone: 20,
};

// ---------------------------------------------------------------------------
// Recommendations
// ---------------------------------------------------------------------------

// slowBlinks / totalBlinks at or above this share triggers the "a lot of
// your blinks were slow" tip.
export const REC_SLOW_BLINK_SHARE = 0.3;
// totalDistractions at or above this count triggers the "frequent
// distractions" tip.
export const REC_MANY_DISTRACTIONS = 5;
// eyeBreaksSkipped / eyeBreaksPrompted at or above this share triggers the
// "you skipped most of your eye breaks" tip.
export const REC_EYE_BREAK_SKIP_SHARE = 0.5;
// Most recommendations ever shown, even if every rule fires. When none of
// the problem-rules fire at all, a single "good session" message is shown
// instead of padding the list up to this number with invented advice.
export const RECOMMENDATIONS_MAX = 5;
