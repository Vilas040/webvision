// Author-time correctness check for utils/forecast.js: feeds synthetic
// smoothed-fatigue-score series into createFatigueForecaster() at a
// simulated 1Hz and checks the forecast it produces against expectations.
// Plain Node, no browser - same "hand-rolled assert" convention as
// scripts/preview-blink-quality.mjs. Never imported by the app. Run with:
//   node scripts/verify-forecast.mjs
import { createFatigueForecaster } from "../src/utils/forecast.js";
import { FATIGUE_MILD_MAX } from "../src/utils/fatigueScore.js";

let failures = 0;

function assert(label, condition, detail) {
  if (condition) {
    console.log(`PASS - ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${label}${detail ? ` (${detail})` : ""}`);
  }
}

// Feeds `scoreAt(elapsedSeconds)` into a fresh forecaster once per
// simulated second, for `durationSeconds` total, and returns the final
// result plus the forecaster itself (for isReady()).
function run(scoreAt, durationSeconds, startMs = 0) {
  const forecaster = createFatigueForecaster();
  let latest = null;
  for (let s = 0; s <= durationSeconds; s += 1) {
    const nowMs = startMs + s * 1000;
    latest = forecaster.update(scoreAt(s), nowMs);
  }
  return { forecaster, latest, endMs: startMs + durationSeconds * 1000 };
}

// 1. Steady rise 10 -> 50 over 4 minutes (240s): a clean ~10 pts/min trend.
{
  const { latest, forecaster, endMs } = run((s) => 10 + (40 * s) / 240, 240);
  assert("steady rise is classified 'rising'", latest.trend === "rising", `trend=${latest.trend}`);
  assert("steady rise forecaster is ready", forecaster.isReady(endMs));
  assert(
    "steady rise minutesToHigh is in the right ballpark",
    latest.minutesToHigh !== null && latest.minutesToHigh > 0 && latest.minutesToHigh < 10,
    `minutesToHigh=${latest.minutesToHigh}`
  );
}

// 2. Flat ~15 with small noise: should never read as rising.
{
  const { latest } = run((s) => 15 + Math.sin(s * 1.3) * 1.5, 240);
  assert("flat+noise is classified 'stable'", latest.trend === "stable", `trend=${latest.trend}`);
  assert("flat+noise has no minutesToHigh", latest.minutesToHigh === null);
  assert("flat+noise has no minutesToMild", latest.minutesToMild === null);
}

// 3. Steadily falling 50 -> 10 over 4 minutes.
{
  const { latest } = run((s) => 50 - (40 * s) / 240, 240);
  assert("steady fall is classified 'falling'", latest.trend === "falling", `trend=${latest.trend}`);
  assert("falling has no minutesToHigh", latest.minutesToHigh === null);
}

// 4. A single short spike then back to flat - should NOT be read as a real
// rising trend (low R^2 for the window as a whole), proving the R^2 gate works.
{
  const { latest } = run((s) => {
    if (s >= 118 && s <= 122) return 45; // ~5s spike in the middle of the window
    return 15;
  }, 240);
  assert("single spike does not forecast", latest.trend !== "rising", `trend=${latest.trend}`);
  assert("single spike has no minutesToHigh", latest.minutesToHigh === null);
}

// 5. Already at/above the High threshold while still climbing - must never
// forecast minutesToHigh once already there.
{
  const { latest } = run((s) => FATIGUE_MILD_MAX + 5 + s / 10, 240);
  assert(
    "already-High score has no minutesToHigh even while climbing",
    latest.minutesToHigh === null,
    `minutesToHigh=${latest.minutesToHigh}`
  );
}

// 6. Hit/miss window math (re-implements the tiny check AppView.jsx does
// around a resolved pending warning, against a fabricated timeline).
{
  const predictedMinutes = 4;
  const windowMs = Math.max(3, predictedMinutes * 2) * 60_000; // 8 minutes
  const firedAtMs = 0;

  const reachedHighAtMs = 5 * 60_000; // within the window -> hit
  const isHit = reachedHighAtMs - firedAtMs <= windowMs;
  assert("reaching High within the window counts as a hit", isHit);

  const neverReachedAtMs = 9 * 60_000; // past the window -> miss
  const isMiss = neverReachedAtMs - firedAtMs > windowMs;
  assert("exceeding the window without High counts as a miss", isMiss);
}

console.log(failures === 0 ? "\nAll forecast checks passed." : `\n${failures} forecast check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
