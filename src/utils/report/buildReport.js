// PDF session report: pure data shaping. No DOM, no jsPDF, no Chart.js here
// at all - that's what lets this be unit-tested from a plain Node script
// (see scripts/verify-report.mjs) without a browser. Same convention as
// session.js/fatigueScore.js/forecast.js: stateful trackers and pure
// functions kept free of rendering concerns.
//
// `buildReport(session, options)` takes the RAW session object (same shape
// createSessionRecorder().getSnapshot() returns, live or saved) and returns
// one plain ReportData object that renderPdf.js/renderCharts.js draw from.

import { FATIGUE_MILD_MAX } from "../fatigueScore.js";
import { computeScoreStats, formatDuration, computeForecastAccuracy } from "../format.js";
import {
  VERDICT_HIGH_SHARE,
  VERDICT_HIGH_PEAK,
  VERDICT_MILD_SHARE,
  VERDICT_MILD_PEAK,
  VERDICT_MICROSLEEP_FORCES_MILD,
  TIMELINE_MAX_EVENTS,
  EVENT_IMPORTANCE,
  REC_SLOW_BLINK_SHARE,
  REC_MANY_DISTRACTIONS,
  REC_EYE_BREAK_SKIP_SHARE,
  RECOMMENDATIONS_MAX,
} from "./reportConstants.js";

// Sentinel for "this session predates the field entirely" - renderPdf.js is
// the only place that turns this into a display string ("—"/"Not
// recorded"), so this file never needs to know which wording a given table
// cell wants.
export const MISSING = "MISSING";

// ---------------------------------------------------------------------------
// Missing-field detection
// ---------------------------------------------------------------------------

// True iff `summary` exists and this key was ever actually set - the only
// reliable way to tell "this session predates the feature" (undefined) apart
// from "this session has the feature, and nothing of that kind happened"
// (0/false/""). The `?? 0` fallbacks already used elsewhere in the app (e.g.
// HistoryTab.jsx, buildSessionCsv) exist for on-screen/CSV display and
// deliberately collapse that distinction - this report needs to keep it.
export function hasField(summary, key) {
  return !!summary && summary[key] !== undefined;
}

function fieldOrMissing(summary, key) {
  return hasField(summary, key) ? summary[key] : MISSING;
}

// ---------------------------------------------------------------------------
// Derived numbers
// ---------------------------------------------------------------------------

// Average PERCLOS across every sample in the whole session - same spirit as
// format.js's computeScoreStats averaging `.score`. `.perclos` has existed
// on every sample since the very first session ever recorded, so this is
// only ever null for a session with zero samples (shouldn't reach here in
// practice - isSessionWorthSaving already requires >=1 sample - but handled
// anyway since this file must never throw on a hand-built test fixture).
export function computeAveragePerclos(samples) {
  if (!samples || samples.length === 0) return null;
  const sum = samples.reduce((total, s) => total + (s.perclos ?? 0), 0);
  return sum / samples.length;
}

// "alert" events (session.js) don't record which fatigue state triggered
// them (see AppView.jsx's recordSessionEvent("alert", ...) call - no extra
// payload). Detection/alert logic must not change, so this infers severity
// after the fact instead: find the nearest sample AT OR BEFORE the event
// (falling back to the first sample if the alert fired before any sample
// tick existed) and classify by that sample's score, using the same 60-point
// cutoff getFatigueState() already uses. This is a read-only approximation,
// accurate to within one SAMPLE_INTERVAL_MS (5s) - alerts only ever fire
// while the state is already Mild or High (never Alert), so the result is
// always "Mild" or "High", never "Alert".
export function classifyAlertSeverity(alertEvent, samples) {
  if (!samples || samples.length === 0) return "Mild";
  let candidate = samples[0];
  for (const sample of samples) {
    if (sample.t <= alertEvent.t) candidate = sample;
    else break;
  }
  return candidate.score >= FATIGUE_MILD_MAX ? "High" : "Mild";
}

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

// Whole-session verdict. Checked most-severe-first; the first rule that
// matches wins (no point letting a lower-severity rule also fire if a higher
// one already did). `reasons` is a short, optional one-line explanation for
// display under the verdict heading - informational only, never consulted by
// the verdict logic itself.
export function computeVerdict({ peakScore, totalMicrosleeps, secondsMild, secondsHigh, durationSeconds }) {
  const peak = peakScore ?? 0;
  const microsleeps = totalMicrosleeps ?? 0;
  const mild = secondsMild ?? 0;
  const high = secondsHigh ?? 0;
  const highShare = durationSeconds > 0 ? high / durationSeconds : 0;
  const mildPlusHighShare = durationSeconds > 0 ? (mild + high) / durationSeconds : 0;

  if (highShare >= VERDICT_HIGH_SHARE) {
    return {
      verdict: "High fatigue detected",
      reasons: [`High fatigue for ${Math.round(highShare * 100)}% of the active session`],
    };
  }
  if (peak >= VERDICT_HIGH_PEAK) {
    return { verdict: "High fatigue detected", reasons: [`Peak fatigue score reached ${Math.round(peak)}`] };
  }
  if (microsleeps >= VERDICT_MICROSLEEP_FORCES_MILD) {
    return {
      verdict: "Signs of fatigue",
      reasons: [`${microsleeps} microsleep${microsleeps === 1 ? "" : "s"} detected`],
    };
  }
  if (mildPlusHighShare >= VERDICT_MILD_SHARE) {
    return {
      verdict: "Signs of fatigue",
      reasons: [`Mild or high fatigue for ${Math.round(mildPlusHighShare * 100)}% of the active session`],
    };
  }
  if (peak >= VERDICT_MILD_PEAK) {
    return { verdict: "Signs of fatigue", reasons: [`Peak fatigue score reached ${Math.round(peak)}`] };
  }
  return { verdict: "Mostly alert", reasons: [] };
}

// ---------------------------------------------------------------------------
// Recommendations
// ---------------------------------------------------------------------------

// Up to RECOMMENDATIONS_MAX short, rule-based tips, most actionable/urgent
// first. Each rule independently guards on the fields it needs being
// present (`!= null`) - an old session missing e.g. slowBlinks/totalBlinks
// simply can't trigger that one rule, which is the right behavior: a
// recommendation about data that was never recorded would be misleading,
// not just incomplete. If nothing fires, a single positive message is shown
// instead of padding the list with invented advice.
export function buildRecommendations({
  totalMicrosleeps,
  slowBlinks,
  totalBlinks,
  totalDistractions,
  eyeBreaksSkipped,
  eyeBreaksPrompted,
  verdict,
}) {
  const rules = [];

  if ((totalMicrosleeps ?? 0) > 0) {
    rules.push("You had microsleeps during this session. Stop and rest before continuing any task that needs attention.");
  }
  if (slowBlinks != null && totalBlinks != null && totalBlinks > 0 && slowBlinks / totalBlinks >= REC_SLOW_BLINK_SHARE) {
    rules.push("A large share of your blinks were slow, an early fatigue signal - consider a short break.");
  }
  if ((totalDistractions ?? 0) >= REC_MANY_DISTRACTIONS) {
    rules.push("You were distracted or looked away frequently - try reducing nearby interruptions.");
  }
  if (
    eyeBreaksSkipped != null &&
    eyeBreaksPrompted != null &&
    eyeBreaksPrompted > 0 &&
    eyeBreaksSkipped / eyeBreaksPrompted >= REC_EYE_BREAK_SKIP_SHARE
  ) {
    rules.push("You skipped most of your prompted eye breaks - taking them helps reduce eye strain over long sessions.");
  }
  if (verdict === "High fatigue detected") {
    rules.push("Your fatigue score was high for part of this session - consider stopping for a longer rest.");
  }

  if (rules.length === 0) {
    return ["Great session - keep taking regular breaks."];
  }
  return rules.slice(0, RECOMMENDATIONS_MAX);
}

// ---------------------------------------------------------------------------
// Event timeline
// ---------------------------------------------------------------------------

// One unified, chronological list of the session's notable moments, built
// from events + distractionEpisodes. When there are more candidates than
// TIMELINE_MAX_EVENTS, the KEPT set is chosen by importance (most important
// first, see EVENT_IMPORTANCE) - but always re-sorted back into chronological
// order for display, so a truncated timeline still reads top-to-bottom as a
// time-ordered log, just a sparser one.
export function buildTimeline(session) {
  const startTime = session.startTime ?? 0;
  const samples = session.samples ?? [];
  const events = session.events ?? [];
  const distractionEpisodes = session.distractionEpisodes ?? [];

  const candidates = [];

  for (const e of events) {
    if (e.type === "microsleep") {
      candidates.push({ tMs: e.t, label: "Microsleep detected", importance: EVENT_IMPORTANCE.microsleep });
    } else if (e.type === "alert") {
      const severity = classifyAlertSeverity(e, samples);
      candidates.push({
        tMs: e.t,
        label: `${severity} fatigue alert`,
        importance: severity === "High" ? EVENT_IMPORTANCE.alertHigh : EVENT_IMPORTANCE.alertMild,
      });
    } else if (e.type === "forecastWarning") {
      const minutes = Math.round(e.predictedMinutes ?? 0);
      // A rounded-to-0 minutes value means the real prediction was under a
      // minute - "~0 min" would misleadingly read as "no time left" rather
      // than "almost there".
      const minutesLabel = minutes > 0 ? `in ~${minutes} min` : "imminent";
      const outcomeLabel = e.outcome === "hit" ? "hit" : e.outcome === "miss" ? "miss" : "pending";
      const importance =
        e.outcome === "miss"
          ? EVENT_IMPORTANCE.forecastWarningMiss
          : e.outcome === "hit"
          ? EVENT_IMPORTANCE.forecastWarningHit
          : EVENT_IMPORTANCE.forecastWarningPending;
      candidates.push({
        tMs: e.t,
        label: `Early warning - predicted High ${minutesLabel} (${outcomeLabel})`,
        importance,
      });
    } else if (e.type === "eyeBreakDone") {
      candidates.push({ tMs: e.t, label: "Eye break taken", importance: EVENT_IMPORTANCE.eyeBreakDone });
    } else if (e.type === "eyeBreakSkipped") {
      candidates.push({ tMs: e.t, label: "Eye break skipped", importance: EVENT_IMPORTANCE.eyeBreakSkipped });
    }
  }

  for (const ep of distractionEpisodes) {
    // A duration ("how long") - the same 45s/4m 30s/1h 04m format used
    // everywhere else, including this timeline's own `elapsed` column
    // below (one duration format across the whole app, not a separate
    // clock-style "mm:ss" just for this table).
    const durationLabel = formatDuration((ep.end - ep.start) / 1000);
    candidates.push({
      tMs: ep.start,
      label: `${ep.type === "away" ? "Looked away" : "Distracted"} (${durationLabel})`,
      importance: EVENT_IMPORTANCE.distraction,
    });
  }

  const omittedCount = Math.max(0, candidates.length - TIMELINE_MAX_EVENTS);
  const kept =
    omittedCount === 0
      ? candidates
      : [...candidates].sort((a, b) => b.importance - a.importance || a.tMs - b.tMs).slice(0, TIMELINE_MAX_EVENTS);

  const sorted = [...kept].sort((a, b) => a.tMs - b.tMs);
  const result = sorted.map(({ tMs, label }) => ({
    elapsed: formatDuration((tMs - startTime) / 1000),
    label,
  }));

  return { events: result, omittedCount };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

// `options.durationSeconds` is REQUIRED and is never recomputed here - the
// caller must pass whatever value that view's own Duration card is already
// showing (Live: secondsAlert+secondsMild+secondsHigh; History: wall-clock
// endTime-startTime), so the PDF's header always matches the screen exactly.
export function buildReport(session, options = {}) {
  const { durationSeconds, generatedAt = Date.now() } = options;
  const samples = session.samples ?? [];
  const summary = session.summary ?? {};

  // Average/peak score come from the FULL session's samples, the same way
  // HistoryTab.jsx already derives them for display (computeScoreStats),
  // rather than trusting summary.avgScore/peakScore or any windowed subset.
  const { avg: avgScore, peak: peakScore } = computeScoreStats(samples);
  const avgPerclos = computeAveragePerclos(samples);

  const totalMicrosleeps = summary.totalMicrosleeps ?? 0;
  const totalYawns = summary.totalYawns ?? 0;
  const totalNods = summary.totalNods ?? 0;
  const secondsAlert = summary.secondsAlert ?? 0;
  const secondsMild = summary.secondsMild ?? 0;
  const secondsHigh = summary.secondsHigh ?? 0;

  const { verdict, reasons } = computeVerdict({
    peakScore,
    totalMicrosleeps,
    secondsMild,
    secondsHigh,
    durationSeconds,
  });

  const totalBlinks = fieldOrMissing(summary, "totalBlinks");
  const avgBlinkRate = fieldOrMissing(summary, "avgBlinkRate");
  const avgBlinkDurationMs = fieldOrMissing(summary, "avgBlinkDurationMs");
  const slowBlinks = fieldOrMissing(summary, "slowBlinks");
  const totalDistractions = fieldOrMissing(summary, "totalDistractions");
  const secondsDistracted = fieldOrMissing(summary, "secondsDistracted");
  const earlyWarnings = fieldOrMissing(summary, "earlyWarnings");
  const eyeBreaksPrompted = fieldOrMissing(summary, "eyeBreaksPrompted");
  const eyeBreaksTaken = fieldOrMissing(summary, "eyeBreaksTaken");
  const secondsFocused = fieldOrMissing(summary, "secondsFocused");

  // computeForecastAccuracy already returns "—" for a NEW session that just
  // hasn't resolved any warnings yet (hits+misses both 0) - that's the
  // correct, different case from an OLD session that never had these fields
  // at all, which must show "Not recorded" instead. Only the latter uses the
  // MISSING sentinel; the former is left for computeForecastAccuracy itself.
  const forecastAccuracy =
    hasField(summary, "forecastHits") || hasField(summary, "forecastMisses")
      ? computeForecastAccuracy(summary.forecastHits, summary.forecastMisses)
      : MISSING;

  const recommendations = buildRecommendations({
    totalMicrosleeps,
    slowBlinks: hasField(summary, "slowBlinks") ? summary.slowBlinks : null,
    totalBlinks: hasField(summary, "totalBlinks") ? summary.totalBlinks : null,
    totalDistractions: hasField(summary, "totalDistractions") ? summary.totalDistractions : null,
    eyeBreaksSkipped: hasField(summary, "eyeBreaksSkipped") ? summary.eyeBreaksSkipped : null,
    eyeBreaksPrompted: hasField(summary, "eyeBreaksPrompted") ? summary.eyeBreaksPrompted : null,
    verdict,
  });

  const timeline = buildTimeline(session);

  // avgBlinkMs has only ever been recorded as a real (>0) number once blink
  // quality tracking existed - old sessions' samples either lack the field
  // entirely or carry it as undefined, so the blink-duration chart should be
  // skipped rather than drawn as a flat line of zeros.
  const hasBlinkDurationData = samples.some((s) => typeof s.avgBlinkMs === "number" && s.avgBlinkMs > 0);

  return {
    meta: {
      generatedAt,
      startTime: session.startTime,
      endTime: session.endTime,
      durationSeconds,
      driverName: session.driverName || options.driverName || null,
      tripType: session.tripType || options.tripType || null,
    },
    verdict: { verdict, reasons },
    keyNumbers: { avgScore, peakScore, avgPerclos, totalMicrosleeps, totalYawns, totalNods },
    metricsTables: {
      eyes: { totalBlinks, avgBlinkRate, avgBlinkDurationMs, slowBlinks },
      mouthHead: { totalYawns, totalNods },
      attention: { totalDistractions, secondsDistracted },
      eyeHealth: { eyeBreaksTaken, eyeBreaksPrompted, secondsFocused },
      forecast: { earlyWarnings, forecastAccuracy },
    },
    timeline,
    recommendations,
    chartData: {
      samples,
      startTime: session.startTime,
      distractionEpisodes: session.distractionEpisodes ?? [],
      secondsAlert,
      secondsMild,
      secondsHigh,
      hasBlinkDurationData,
    },
  };
}
