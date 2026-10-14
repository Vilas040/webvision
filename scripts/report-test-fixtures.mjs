// Shared fake-session builders for the PDF report checks
// (scripts/verify-report.mjs and scripts/generate-report-samples.mjs) - kept
// in one file so the two scripts can never drift apart on what
// "full-featured"/"old-format" means. Plain ESM, no imports beyond Node
// built-ins - same spirit as scripts/screenshot-forecast.mjs's
// buildFakeSession(), just shared across two scripts instead of living in
// one.

const BASE_START = 1_700_000_000_000; // fixed epoch ms, for reproducible output
const SAMPLE_INTERVAL_MS = 5_000;
const SAMPLE_COUNT = 121; // 121 samples * 5s = 600s = 10 minutes

// A ~10-minute session with every newer field present: blink quality,
// distraction tracking, forecast, eye breaks. Deliberately built to trip
// EVERY recommendation rule at once (microsleeps, high slow-blink share,
// many distractions, mostly-skipped eye breaks) plus the "High fatigue
// detected" verdict, and to have more than 30 timeline-worthy events so
// truncation/importance-ordering has something real to check.
export function buildFullFeaturedSession() {
  const startTime = BASE_START;
  const samples = [];
  for (let i = 0; i < SAMPLE_COUNT; i += 1) {
    samples.push({
      t: startTime + i * SAMPLE_INTERVAL_MS,
      score: 5 + i * 0.75, // ramps 5 -> ~95, so peak is well into "High"
      perclos: 2 + i * 0.5, // ramps 2 -> ~62
      ear: 0.28,
      bpm: 14,
      avgBlinkMs: 200 + (i % 5) * 20,
      faceDetected: true,
    });
  }
  const endTime = startTime + (SAMPLE_COUNT - 1) * SAMPLE_INTERVAL_MS;

  const events = [];

  // 2 microsleeps.
  events.push({ t: startTime + 90_000, type: "microsleep" });
  events.push({ t: startTime + 300_000, type: "microsleep" });

  // 10 "Mild" alerts, timed 1s after early/low-score samples (score well
  // under FATIGUE_MILD_MAX=60), and 10 "High" alerts timed 1s after
  // late/high-score samples (score well over 60) - classifyAlertSeverity
  // should recover exactly this split from the samples alone.
  for (let k = 0; k < 10; k += 1) {
    const sampleIndex = 2 + k * 2; // indices 2..20, score ~6.5..20
    events.push({ t: samples[sampleIndex].t + 1_000, type: "alert" });
  }
  for (let k = 0; k < 10; k += 1) {
    const sampleIndex = 100 + k * 2; // indices 100..118, score ~80..93.5
    events.push({ t: samples[sampleIndex].t + 1_000, type: "alert" });
  }

  // 3 forecast warnings: one hit, one miss, one still pending (no outcome).
  events.push({ t: startTime + 120_000, type: "forecastWarning", predictedMinutes: 4, outcome: "hit" });
  events.push({ t: startTime + 200_000, type: "forecastWarning", predictedMinutes: 5, outcome: "miss" });
  events.push({ t: startTime + 400_000, type: "forecastWarning", predictedMinutes: 3 });

  // 4 eye-break prompts resolved as 1 taken, 3 skipped (prompts themselves
  // are intentionally excluded from the timeline - see buildTimeline's own
  // comment - only the resolutions are timeline-worthy).
  events.push({ t: startTime + 50_000, type: "eyeBreakPrompt" });
  events.push({ t: startTime + 55_000, type: "eyeBreakDone" });
  events.push({ t: startTime + 150_000, type: "eyeBreakPrompt" });
  events.push({ t: startTime + 155_000, type: "eyeBreakSkipped" });
  events.push({ t: startTime + 250_000, type: "eyeBreakPrompt" });
  events.push({ t: startTime + 255_000, type: "eyeBreakSkipped" });
  events.push({ t: startTime + 350_000, type: "eyeBreakPrompt" });
  events.push({ t: startTime + 355_000, type: "eyeBreakSkipped" });

  // A few yawns/nods/blinks too, for realism - buildReport.js reads these
  // counts from `summary`, not by scanning `events`, so they don't need to
  // be timeline-accurate.
  events.push({ t: startTime + 60_000, type: "yawn" });
  events.push({ t: startTime + 180_000, type: "yawn" });

  // 6 distraction episodes (>= REC_MANY_DISTRACTIONS) spread through the
  // session, each a couple of minutes apart.
  const distractionEpisodes = [];
  for (let k = 0; k < 6; k += 1) {
    const start = startTime + 30_000 + k * 80_000;
    distractionEpisodes.push({ start, end: start + 8_000 + k * 1_000, type: k % 2 === 0 ? "distracted" : "away" });
  }
  const secondsDistracted = distractionEpisodes.reduce((sum, e) => sum + (e.end - e.start), 0) / 1000;

  return {
    id: "full-featured-test-session",
    startTime,
    endTime,
    samples,
    events,
    distractionEpisodes,
    summary: {
      avgScore: 50, // never actually read by buildReport.js (recomputed from samples) - present for realism only
      peakScore: 95,
      totalBlinks: 40,
      totalYawns: 4,
      totalNods: 3,
      totalMicrosleeps: 2,
      totalAlerts: 20,
      secondsAlert: 120,
      secondsMild: 180,
      secondsHigh: 300,
      totalDistractions: distractionEpisodes.length,
      secondsDistracted,
      avgBlinkDurationMs: 260,
      slowBlinks: 15, // 15/40 = 37.5% >= REC_SLOW_BLINK_SHARE
      avgBlinkRate: 11,
      earlyWarnings: 3,
      forecastHits: 1,
      forecastMisses: 1,
      eyeBreaksPrompted: 4,
      eyeBreaksTaken: 1,
      eyeBreaksSkipped: 3, // 3/4 = 75% >= REC_EYE_BREAK_SKIP_SHARE
      secondsFocused: 400,
    },
  };
}

// The exact duration the caller would pass as `options.durationSeconds` for
// buildFullFeaturedSession() - secondsAlert+secondsMild+secondsHigh, same as
// the Live Analytics panel's own Duration-card value.
export function fullFeaturedSessionDurationSeconds() {
  return 120 + 180 + 300;
}

// A ~5-minute session saved before blink-quality, distraction, forecast, or
// eye-break tracking existed - only the always-present fields are set.
// Includes exactly one microsleep (so the verdict/recommendation logic has
// one real, unambiguous signal to react to) but otherwise flat, low scores,
// so nothing else trips the verdict/recommendation thresholds - isolating
// the microsleep rule's effect from everything the missing fields should
// correctly stay silent about.
export function buildOldFormatSession() {
  const startTime = BASE_START + 1_000_000_000; // arbitrary different start than the other fixture
  const sampleCount = 61; // 61 * 5s = 300s = 5 minutes
  const samples = [];
  for (let i = 0; i < sampleCount; i += 1) {
    samples.push({
      t: startTime + i * SAMPLE_INTERVAL_MS,
      score: 15 + Math.sin(i / 3) * 3, // flat-ish, well under every verdict peak threshold
      perclos: 8 + Math.sin(i / 4) * 2,
      ear: 0.3,
      bpm: 15,
      faceDetected: true,
      // no avgBlinkMs - this field didn't exist yet.
    });
  }
  const endTime = startTime + (sampleCount - 1) * SAMPLE_INTERVAL_MS;

  const events = [
    { t: startTime + 100_000, type: "microsleep" },
    { t: startTime + 50_000, type: "yawn" },
    { t: startTime + 150_000, type: "nod" },
    // One alert, from before "alert" events carried any extra data either -
    // still handled the same way (severity inferred from the nearest sample).
    { t: startTime + 120_000, type: "alert" },
  ];

  return {
    id: "old-format-test-session",
    startTime,
    endTime,
    samples,
    events,
    // distractionEpisodes intentionally omitted entirely - old sessions
    // never had this array at all, not even as [].
    summary: {
      totalYawns: 1,
      totalNods: 1,
      totalMicrosleeps: 1,
      totalAlerts: 1,
      secondsAlert: 250,
      secondsMild: 50,
      secondsHigh: 0,
      // totalBlinks, avgBlinkRate, avgBlinkDurationMs, slowBlinks,
      // totalDistractions, secondsDistracted, earlyWarnings, forecastHits,
      // forecastMisses, eyeBreaksPrompted, eyeBreaksTaken, eyeBreaksSkipped,
      // secondsFocused: all deliberately absent.
    },
  };
}

export function oldFormatSessionDurationSeconds() {
  return 250 + 50 + 0;
}
