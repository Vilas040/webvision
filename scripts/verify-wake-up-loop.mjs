// Author-time correctness check for utils/wakeUpLoop.js: fakes
// setTimeout/clearTimeout with a manual clock (no real waiting) and
// injects spy speak/playBeeps/mute/unmute functions. Plain Node, no
// browser - same "hand-rolled assert" convention as
// scripts/verify-voice.mjs. Never imported by the app. Run with:
//   node scripts/verify-wake-up-loop.mjs

import { createWakeUpLoop, WAKE_UP_ONEND_FALLBACK_MS } from "../src/utils/wakeUpLoop.js";

let failures = 0;
function assert(label, condition, detail) {
  if (condition) {
    console.log(`PASS - ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${label}${detail ? ` (${detail})` : ""}`);
  }
}

// A manual clock: setTimeout/clearTimeout are overridden so timers only
// fire when the test explicitly advances the clock, not on a real wall-
// clock delay - makes the fallback/cadence tests instant and deterministic.
function installFakeTimers() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const realSetTimeout = global.setTimeout;
  const realClearTimeout = global.clearTimeout;

  global.setTimeout = (fn, delay) => {
    const id = nextId++;
    timers.set(id, { dueAt: now + delay, fn });
    return id;
  };
  global.clearTimeout = (id) => {
    timers.delete(id);
  };

  return {
    advance(ms) {
      now += ms;
      // Firing a timer can schedule another one due at/before `now` (e.g.
      // the loop's own chaining) - keep sweeping until nothing more is due.
      let firedSomething = true;
      while (firedSomething) {
        firedSomething = false;
        const due = [...timers.entries()]
          .filter(([, t]) => t.dueAt <= now)
          .sort((a, b) => a[1].dueAt - b[1].dueAt)[0];
        if (due) {
          const [id, t] = due;
          timers.delete(id);
          firedSomething = true;
          t.fn();
        }
      }
    },
    uninstall() {
      global.setTimeout = realSetTimeout;
      global.clearTimeout = realClearTimeout;
    },
  };
}

function createSpies() {
  const calls = { speak: [], playBeeps: [], mute: 0, unmute: 0 };
  return {
    calls,
    speak: ({ onEnd }) => calls.speak.push(onEnd),
    playBeeps: (onDone) => calls.playBeeps.push(onDone),
    mute: () => {
      calls.mute += 1;
    },
    unmute: () => {
      calls.unmute += 1;
    },
  };
}

// --- 1. start() mutes the siren and speaks immediately -------------------
{
  const timers = installFakeTimers();
  const spies = createSpies();
  const loop = createWakeUpLoop(spies);
  loop.start();
  assert("start() mutes the siren", spies.calls.mute === 1, `mute=${spies.calls.mute}`);
  assert("start() speaks \"Wake up!\" immediately", spies.calls.speak.length === 1);
  assert("start() is idempotent - calling again does not re-mute/re-speak", (loop.start(), spies.calls.mute === 1 && spies.calls.speak.length === 1));
  timers.uninstall();
}

// --- 2. onEnd -> two beeps -> (after onDone) the next "Wake up!" --------
{
  const timers = installFakeTimers();
  const spies = createSpies();
  const loop = createWakeUpLoop(spies);
  loop.start();
  const firstOnEnd = spies.calls.speak[0];
  firstOnEnd();
  assert("onEnd triggers the beeps", spies.calls.playBeeps.length === 1);
  const firstOnDone = spies.calls.playBeeps[0];
  firstOnDone();
  assert("speak is not called again before the post-beep pause elapses", spies.calls.speak.length === 1);
  timers.advance(1000);
  assert("after the post-beep pause, \"Wake up!\" speaks again", spies.calls.speak.length === 2);
  timers.uninstall();
}

// --- 3. onend never fires -> the fallback timeout advances instead ------
{
  const timers = installFakeTimers();
  const spies = createSpies();
  const loop = createWakeUpLoop(spies);
  loop.start();
  timers.advance(WAKE_UP_ONEND_FALLBACK_MS);
  assert(
    "the onend fallback timeout triggers the beeps on its own",
    spies.calls.playBeeps.length === 1,
    `playBeeps=${spies.calls.playBeeps.length}`
  );
  timers.uninstall();
}

// --- 4. A late onend (after the fallback already advanced) is ignored ---
{
  const timers = installFakeTimers();
  const spies = createSpies();
  const loop = createWakeUpLoop(spies);
  loop.start();
  const lateOnEnd = spies.calls.speak[0];
  timers.advance(WAKE_UP_ONEND_FALLBACK_MS); // fallback already fired the beeps once
  lateOnEnd(); // the real onend shows up late - must be a no-op
  assert(
    "a late onend after the fallback already fired does not double-fire the beeps",
    spies.calls.playBeeps.length === 1,
    `playBeeps=${spies.calls.playBeeps.length}`
  );
  timers.uninstall();
}

// --- 5. stop() unmutes once and immediately halts everything ------------
{
  const timers = installFakeTimers();
  const spies = createSpies();
  const loop = createWakeUpLoop(spies);
  loop.start();
  loop.stop();
  assert("stop() calls unmute exactly once", spies.calls.unmute === 1, `unmute=${spies.calls.unmute}`);
  const speakCountAtStop = spies.calls.speak.length;
  const beepCountAtStop = spies.calls.playBeeps.length;
  timers.advance(10_000); // even the fallback timer, if still pending, must be cleared
  assert(
    "stop() clears pending timers - no further speak/beep calls happen afterward",
    spies.calls.speak.length === speakCountAtStop && spies.calls.playBeeps.length === beepCountAtStop
  );
  assert("isActive() reports false after stop()", loop.isActive() === false);
  timers.uninstall();
}

// --- 6. stop() is a safe no-op when never started -----------------------
{
  const timers = installFakeTimers();
  const spies = createSpies();
  const loop = createWakeUpLoop(spies);
  let threw = false;
  try {
    loop.stop();
  } catch {
    threw = true;
  }
  assert("stop() never started never throws and never calls unmute", !threw && spies.calls.unmute === 0);
  timers.uninstall();
}

console.log(failures === 0 ? "\nAll wake-up loop checks passed." : `\n${failures} wake-up loop check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
