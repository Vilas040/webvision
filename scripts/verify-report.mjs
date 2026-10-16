// Author-time correctness check for src/utils/report/buildReport.js: pure
// Node, no browser - same "hand-rolled assert" convention as
// scripts/verify-forecast.mjs. Checks the verdict, recommendations,
// timeline ordering/truncation, and missing-field ("—"/"Not recorded")
// handling against a full-featured fixture and an old-format one (see
// scripts/report-test-fixtures.mjs). Never imported by the app. Run with:
//   node scripts/verify-report.mjs
import {
  buildReport,
  MISSING,
  classifyAlertSeverity,
  computeAveragePerclos,
} from "../src/utils/report/buildReport.js";
import {
  buildFullFeaturedSession,
  fullFeaturedSessionDurationSeconds,
  buildOldFormatSession,
  oldFormatSessionDurationSeconds,
} from "./report-test-fixtures.mjs";

let failures = 0;

function assert(label, condition, detail) {
  if (condition) {
    console.log(`PASS - ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${label}${detail !== undefined ? ` (${detail})` : ""}`);
  }
}

// Turns a buildTimeline() elapsed string (formatDuration's own "1h 04m" /
// "4m 30s" / "12s" style) back into total seconds, so the test can check
// chronological ordering without duplicating formatDuration's own logic.
function elapsedToSeconds(elapsed) {
  const hoursMatch = elapsed.match(/(\d+)h/);
  const minutesMatch = elapsed.match(/(\d+)m/);
  const secondsMatch = elapsed.match(/(\d+)s/);
  const hours = hoursMatch ? Number(hoursMatch[1]) : 0;
  const minutes = minutesMatch ? Number(minutesMatch[1]) : 0;
  const seconds = secondsMatch ? Number(secondsMatch[1]) : 0;
  return hours * 3600 + minutes * 60 + seconds;
}

// ---------------------------------------------------------------------------
// Full-featured session
// ---------------------------------------------------------------------------
{
  const session = buildFullFeaturedSession();
  const durationSeconds = fullFeaturedSessionDurationSeconds();
  const report = buildReport(session, { durationSeconds });

  assert(
    "full session: verdict is 'High fatigue detected'",
    report.verdict.verdict === "High fatigue detected",
    report.verdict.verdict
  );

  assert(
    "full session: recommendations capped at 5",
    report.recommendations.length === 5,
    report.recommendations.length
  );
  assert(
    "full session: microsleep recommendation present",
    report.recommendations.some((r) => r.includes("microsleeps")),
    JSON.stringify(report.recommendations)
  );
  assert(
    "full session: slow-blink recommendation present",
    report.recommendations.some((r) => r.includes("slow")),
    JSON.stringify(report.recommendations)
  );
  assert(
    "full session: many-distractions recommendation present",
    report.recommendations.some((r) => r.includes("distracted") || r.includes("interruptions")),
    JSON.stringify(report.recommendations)
  );
  assert(
    "full session: skipped-eye-breaks recommendation present",
    report.recommendations.some((r) => r.includes("eye breaks")),
    JSON.stringify(report.recommendations)
  );
  assert(
    "full session: recommendations do NOT include the 'great session' fallback",
    !report.recommendations.some((r) => r.includes("Great session")),
    JSON.stringify(report.recommendations)
  );

  // Timeline: 35 candidates total (2 microsleep + 20 alert + 6 distraction +
  // 3 forecastWarning + 4 eye-break resolutions) - see
  // report-test-fixtures.mjs's own comment for the exact importance-tier
  // math behind which 5 get dropped.
  assert("full session: timeline kept exactly 30 events", report.timeline.events.length === 30, report.timeline.events.length);
  assert("full session: timeline reports 5 omitted", report.timeline.omittedCount === 5, report.timeline.omittedCount);

  const labels = report.timeline.events.map((e) => e.label);
  assert(
    "full session: timeline keeps both High and Mild alerts",
    labels.some((l) => l === "High fatigue alert") && labels.some((l) => l === "Mild fatigue alert"),
    JSON.stringify(labels.filter((l) => l.includes("alert")))
  );
  assert(
    "full session: timeline keeps the forecast 'miss' and 'pending' warnings",
    labels.some((l) => l.includes("(miss)")) && labels.some((l) => l.includes("(pending)")),
    JSON.stringify(labels.filter((l) => l.includes("warning")))
  );
  assert(
    "full session: lowest-importance tier (eye-break resolutions, forecast hit) was dropped by truncation",
    !labels.some((l) => l.startsWith("Eye break")) && !labels.some((l) => l.includes("(hit)")),
    JSON.stringify(labels.filter((l) => l.startsWith("Eye break") || l.includes("(hit)")))
  );

  let previousSeconds = -1;
  let isSorted = true;
  for (const e of report.timeline.events) {
    const seconds = elapsedToSeconds(e.elapsed);
    if (seconds < previousSeconds) isSorted = false;
    previousSeconds = seconds;
  }
  assert("full session: kept timeline events are in chronological order", isSorted);

  // classifyAlertSeverity spot-checks, directly against known sample scores.
  assert(
    "classifyAlertSeverity: alert just after a low-score sample is 'Mild'",
    classifyAlertSeverity({ t: session.samples[2].t + 1_000 }, session.samples) === "Mild"
  );
  assert(
    "classifyAlertSeverity: alert just after a high-score sample is 'High'",
    classifyAlertSeverity({ t: session.samples[100].t + 1_000 }, session.samples) === "High"
  );

  // No field in the full-featured fixture should ever read as MISSING.
  const flatValues = [
    ...Object.values(report.metricsTables.eyes),
    ...Object.values(report.metricsTables.mouthHead),
    ...Object.values(report.metricsTables.attention),
    ...Object.values(report.metricsTables.eyeHealth),
    ...Object.values(report.metricsTables.forecast),
  ];
  assert(
    "full session: no metrics-table field reads as MISSING",
    !flatValues.includes(MISSING),
    JSON.stringify(report.metricsTables)
  );

  assert(
    "computeAveragePerclos matches a direct average of the fixture's samples",
    Math.abs(
      computeAveragePerclos(session.samples) - session.samples.reduce((s, x) => s + x.perclos, 0) / session.samples.length
    ) < 1e-9
  );

  assert("full session: hasBlinkDurationData is true", report.chartData.hasBlinkDurationData === true);
}

// ---------------------------------------------------------------------------
// Old-format session (missing blink-quality/distraction/forecast/eye-break fields)
// ---------------------------------------------------------------------------
{
  const session = buildOldFormatSession();
  const durationSeconds = oldFormatSessionDurationSeconds();
  const report = buildReport(session, { durationSeconds });

  assert(
    "old session: never throws and returns a valid verdict enum",
    ["Mostly alert", "Signs of fatigue", "High fatigue detected"].includes(report.verdict.verdict),
    report.verdict.verdict
  );
  assert(
    "old session: single microsleep forces at least 'Signs of fatigue'",
    report.verdict.verdict === "Signs of fatigue",
    report.verdict.verdict
  );

  assert(
    "old session: exactly the microsleep recommendation fires, nothing else",
    report.recommendations.length === 1 && report.recommendations[0].includes("microsleeps"),
    JSON.stringify(report.recommendations)
  );

  const eyes = report.metricsTables.eyes;
  assert(
    "old session: Eyes table fields all read as MISSING",
    eyes.totalBlinks === MISSING && eyes.avgBlinkRate === MISSING && eyes.avgBlinkDurationMs === MISSING && eyes.slowBlinks === MISSING,
    JSON.stringify(eyes)
  );
  const attention = report.metricsTables.attention;
  assert(
    "old session: Attention table fields all read as MISSING",
    attention.totalDistractions === MISSING && attention.secondsDistracted === MISSING,
    JSON.stringify(attention)
  );
  const eyeHealth = report.metricsTables.eyeHealth;
  assert(
    "old session: Eye health table fields all read as MISSING",
    eyeHealth.eyeBreaksTaken === MISSING && eyeHealth.eyeBreaksPrompted === MISSING && eyeHealth.secondsFocused === MISSING,
    JSON.stringify(eyeHealth)
  );
  const forecast = report.metricsTables.forecast;
  assert(
    "old session: Forecast table fields all read as MISSING",
    forecast.earlyWarnings === MISSING && forecast.forecastAccuracy === MISSING,
    JSON.stringify(forecast)
  );

  // Mouth/head fields are "original" (always present) - must NOT read as MISSING.
  assert(
    "old session: Mouth/head table fields are real numbers, not MISSING",
    report.metricsTables.mouthHead.totalYawns === 1 && report.metricsTables.mouthHead.totalNods === 1
  );

  assert(
    "old session: avgPerclos is a real number (every sample has always had .perclos)",
    typeof report.keyNumbers.avgPerclos === "number" && !Number.isNaN(report.keyNumbers.avgPerclos)
  );

  assert("old session: hasBlinkDurationData is false (no avgBlinkMs anywhere)", report.chartData.hasBlinkDurationData === false);

  // Only microsleep/alert events are timeline-worthy types (yawn/nod are
  // not - see buildTimeline's own filtering) - the fixture's 1 microsleep +
  // 1 alert should be the only two rows.
  assert(
    "old session: timeline keeps exactly the 1 microsleep + 1 alert, nothing else, nothing dropped",
    report.timeline.events.length === 2 && report.timeline.omittedCount === 0,
    JSON.stringify(report.timeline)
  );
  assert(
    "old session: distractionEpisodes missing entirely is handled as none",
    !report.timeline.events.some((e) => e.label.includes("Distracted") || e.label.includes("Looked away"))
  );
}

console.log(failures === 0 ? "\nAll report checks passed." : `\n${failures} report check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
