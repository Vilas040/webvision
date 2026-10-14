// Author-time correctness check for utils/eyeBreak.js: synthetic timelines
// driving createEyeBreakScheduler's pure update() with hand-stepped
// timestamps, checking the interval trigger, distraction/away pausing, the
// natural-break reset, break verification (pause-not-reset), the
// ignore->snooze timeout, skip, and that Driver mode's "just don't call
// update()" integration leaves state untouched. Plain Node, no browser -
// same "hand-rolled assert" convention as scripts/verify-voice.mjs. Never
// imported by the app. Run with:
//   node scripts/verify-eyebreak.mjs

import {
  createEyeBreakScheduler,
  EYE_BREAK_INTERVAL_MS,
  EYE_BREAK_LENGTH_MS,
  NATURAL_BREAK_AWAY_MS,
  EYE_BREAK_IGNORE_TIMEOUT_MS,
  EYE_BREAK_SNOOZE_MS,
} from "../src/utils/eyeBreak.js";

let failures = 0;
function assert(label, condition, detail) {
  if (condition) {
    console.log(`PASS - ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${label}${detail ? ` (${detail})` : ""}`);
  }
}

const STEP_MS = 1000;

// A scheduler's very first-ever update() call always has a zero delta (its
// internal clock has nothing to measure from yet - same reasoning as
// session.js's recordFrame treating its first frame's delta as a no-op).
// Call this once, immediately after construction, before any stepN() below
// expects every subsequent step to contribute a full STEP_MS of delta.
function primeClock(scheduler, nowMs, frame) {
  scheduler.update({ nowMs, ...frame });
}

// Steps a scheduler forward `steps` times, STEP_MS apart, starting at
// `nowMs`, calling update() with the same frame values every step. Returns
// { nowMs, lastResult } so the caller can keep chaining from where this left
// off.
function stepN(scheduler, nowMs, steps, frame) {
  let lastResult;
  let t = nowMs;
  for (let i = 0; i < steps; i += 1) {
    t += STEP_MS;
    lastResult = scheduler.update({ nowMs: t, ...frame });
  }
  return { nowMs: t, lastResult };
}

// --- 1. 20 minutes focused triggers a break -----------------------------
{
  const scheduler = createEyeBreakScheduler();
  const totalSteps = EYE_BREAK_INTERVAL_MS / STEP_MS;
  primeClock(scheduler, 0, { faceDetected: true, attentionStatus: "focused" });
  const { lastResult } = stepN(scheduler, 0, totalSteps, {
    faceDetected: true,
    attentionStatus: "focused",
  });
  assert(
    "20 minutes of continuous focused time reaches breakDue",
    scheduler.getState() === "breakDue",
    `state=${scheduler.getState()}`
  );
  assert("justBecamePromptDue fires on the triggering frame", lastResult.justBecamePromptDue === true);
  assert("focusedMs lands exactly on the interval", scheduler.getFocusedMs() === EYE_BREAK_INTERVAL_MS);
}

// --- 2. A distraction pause extends the timer ---------------------------
{
  const scheduler = createEyeBreakScheduler();
  const halfSteps = EYE_BREAK_INTERVAL_MS / 2 / STEP_MS;
  const distractedSteps = 120; // 2 minutes, counted separately below

  primeClock(scheduler, 0, { faceDetected: true, attentionStatus: "focused" });
  let { nowMs } = stepN(scheduler, 0, halfSteps, { faceDetected: true, attentionStatus: "focused" });
  assert("halfway through, still counting (not yet due)", scheduler.getState() === "counting");

  ({ nowMs } = stepN(scheduler, nowMs, distractedSteps, { faceDetected: true, attentionStatus: "distracted" }));
  assert(
    "focused time does not advance while distracted",
    scheduler.getFocusedMs() === EYE_BREAK_INTERVAL_MS / 2,
    `focusedMs=${scheduler.getFocusedMs()}`
  );

  const { lastResult } = stepN(scheduler, nowMs, halfSteps, { faceDetected: true, attentionStatus: "focused" });
  assert(
    "break still becomes due after the remaining focused time, extended by the distracted stretch",
    scheduler.getState() === "breakDue" && lastResult.justBecamePromptDue === true
  );
}

// --- 3. A 25-second absence counts as a natural break and resets -------
{
  const scheduler = createEyeBreakScheduler();
  const tenMinSteps = 10 * 60 * 1000 / STEP_MS;
  primeClock(scheduler, 0, { faceDetected: true, attentionStatus: "focused" });
  let { nowMs } = stepN(scheduler, 0, tenMinSteps, { faceDetected: true, attentionStatus: "focused" });
  assert("10 minutes focused banked before the absence", scheduler.getFocusedMs() === 10 * 60 * 1000);

  const awaySteps = 25; // 25 seconds, > NATURAL_BREAK_AWAY_MS (20s)
  let naturalBreakFiredAt = null;
  for (let i = 0; i < awaySteps; i += 1) {
    nowMs += STEP_MS;
    const result = scheduler.update({ nowMs, faceDetected: false, attentionStatus: "away" });
    if (result.justNaturalBreak && naturalBreakFiredAt === null) naturalBreakFiredAt = i + 1;
  }
  assert(
    "justNaturalBreak fires around the 20s mark",
    naturalBreakFiredAt === NATURAL_BREAK_AWAY_MS / STEP_MS,
    `firedAt=${naturalBreakFiredAt}s`
  );
  assert("focused time resets to 0 after a natural break", scheduler.getFocusedMs() === 0);
  assert("state stays counting (break never becomes due)", scheduler.getState() === "counting");
}

// --- 4. Break verification: 20s looking away gives done -----------------
{
  const scheduler = createEyeBreakScheduler();
  const totalSteps = EYE_BREAK_INTERVAL_MS / STEP_MS;
  primeClock(scheduler, 0, { faceDetected: true, attentionStatus: "focused" });
  let { nowMs } = stepN(scheduler, 0, totalSteps, { faceDetected: true, attentionStatus: "focused" });
  assert("scheduler reached breakDue before verification", scheduler.getState() === "breakDue");

  const verifySteps = EYE_BREAK_LENGTH_MS / STEP_MS;
  let completedAtStep = null;
  let sawVerifying = false;
  for (let i = 0; i < verifySteps; i += 1) {
    nowMs += STEP_MS;
    const result = scheduler.update({ nowMs, faceDetected: true, attentionStatus: "focused", yawOffsetDeg: 20, pitchDropDeg: 0 });
    if (result.state === "verifying") sawVerifying = true;
    if (result.justCompleted && completedAtStep === null) completedAtStep = i + 1;
  }
  assert("state passes through verifying on the way to done", sawVerifying);
  assert(
    "justCompleted fires once, exactly at 20s of verified looking-away",
    completedAtStep === verifySteps,
    `completedAtStep=${completedAtStep}`
  );
  assert("final state is done", scheduler.getState() === "done");
}

// --- 5. Looking back early pauses progress, does not reset it ----------
{
  const scheduler = createEyeBreakScheduler();
  const totalSteps = EYE_BREAK_INTERVAL_MS / STEP_MS;
  primeClock(scheduler, 0, { faceDetected: true, attentionStatus: "focused" });
  let { nowMs } = stepN(scheduler, 0, totalSteps, { faceDetected: true, attentionStatus: "focused" });

  // Look away for 10s.
  ({ nowMs } = stepN(scheduler, nowMs, 10, { faceDetected: true, attentionStatus: "focused", yawOffsetDeg: 20 }));
  assert("10s verified so far", scheduler.getVerifiedAwayMs() === 10_000);
  assert("state is verifying, not done yet", scheduler.getState() === "verifying");

  // Look back at the screen for 30s - progress must hold steady, not reset.
  let minVerified = scheduler.getVerifiedAwayMs();
  for (let i = 0; i < 30; i += 1) {
    nowMs += STEP_MS;
    scheduler.update({ nowMs, faceDetected: true, attentionStatus: "focused", yawOffsetDeg: 0, pitchDropDeg: 0 });
    minVerified = Math.min(minVerified, scheduler.getVerifiedAwayMs());
  }
  assert(
    "verified progress never drops while looking back at the screen",
    scheduler.getVerifiedAwayMs() === 10_000 && minVerified === 10_000,
    `verifiedAwayMs=${scheduler.getVerifiedAwayMs()}, min=${minVerified}`
  );
  assert("state did not reset back to breakDue/counting", scheduler.getState() === "verifying");

  // Resume looking away for 10 more seconds - should complete at a
  // cumulative 20s verified (10 + 10), not 30s.
  const { lastResult } = stepN(scheduler, nowMs, 10, { faceDetected: true, attentionStatus: "focused", yawOffsetDeg: 20 });
  assert(
    "completes at cumulative 20s verified, not 30s elapsed",
    scheduler.getState() === "done" && lastResult.justCompleted === true
  );
}

// --- 6. Ignored for 60s gives a snooze -----------------------------------
{
  const scheduler = createEyeBreakScheduler();
  const totalSteps = EYE_BREAK_INTERVAL_MS / STEP_MS;
  primeClock(scheduler, 0, { faceDetected: true, attentionStatus: "focused" });
  let { nowMs } = stepN(scheduler, 0, totalSteps, { faceDetected: true, attentionStatus: "focused" });
  assert("reached breakDue before the ignore window", scheduler.getState() === "breakDue");

  const ignoreSteps = EYE_BREAK_IGNORE_TIMEOUT_MS / STEP_MS + 1; // one step past 60s
  let snoozedAtStep = null;
  for (let i = 0; i < ignoreSteps; i += 1) {
    nowMs += STEP_MS;
    const result = scheduler.update({ nowMs, faceDetected: true, attentionStatus: "focused", yawOffsetDeg: 0, pitchDropDeg: 0 });
    if (result.justIgnoredSnoozed && snoozedAtStep === null) snoozedAtStep = i + 1;
  }
  assert("never looking away at all for 60s triggers a snooze", scheduler.getState() === "snoozed" && snoozedAtStep !== null);

  nowMs += EYE_BREAK_SNOOZE_MS;
  const result = scheduler.update({ nowMs, faceDetected: true, attentionStatus: "focused" });
  assert("after the 5-minute snooze, the prompt becomes due again", result.state === "breakDue");
}

// --- 7. Skip resets the timer --------------------------------------------
{
  const scheduler = createEyeBreakScheduler();
  const totalSteps = EYE_BREAK_INTERVAL_MS / STEP_MS;
  primeClock(scheduler, 0, { faceDetected: true, attentionStatus: "focused" });
  stepN(scheduler, 0, totalSteps, { faceDetected: true, attentionStatus: "focused" });
  assert("reached breakDue before skip", scheduler.getState() === "breakDue");

  scheduler.skip();
  assert("skip resets state back to counting", scheduler.getState() === "counting");
  assert("skip resets focused time to 0", scheduler.getFocusedMs() === 0);
}

// --- 8. Driver mode pauses it (caller simply stops calling update()) ----
{
  const scheduler = createEyeBreakScheduler();
  const someSteps = 5 * 60 * 1000 / STEP_MS; // 5 minutes focused
  primeClock(scheduler, 0, { faceDetected: true, attentionStatus: "focused" });
  stepN(scheduler, 0, someSteps, { faceDetected: true, attentionStatus: "focused" });
  const stateBefore = scheduler.getState();
  const focusedBefore = scheduler.getFocusedMs();

  // Simulate entering Driver mode for a long stretch: the real integration
  // (AppView.jsx) simply never calls update() while isDriverModeRef.current
  // is true - there is no "driver mode" flag inside this module itself.
  // Nothing happens here on purpose.

  assert(
    "state is unchanged across a gap with no update() calls (Driver mode)",
    scheduler.getState() === stateBefore && scheduler.getFocusedMs() === focusedBefore
  );
}

console.log(failures === 0 ? "\nAll eye-break checks passed." : `\n${failures} eye-break check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
