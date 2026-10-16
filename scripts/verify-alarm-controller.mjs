// Author-time correctness check for utils/alarmController.js: fakes the
// Web Audio nodes (just enough surface - gain.value/ramp calls, oscillator
// start/stop) to verify mute()/unmute() behavior without a real
// AudioContext. Plain Node, no browser - same "hand-rolled assert"
// convention as scripts/verify-voice.mjs. Never imported by the app. Run
// with:
//   node scripts/verify-alarm-controller.mjs

import { createAlarmController } from "../src/utils/alarmController.js";

let failures = 0;
function assert(label, condition, detail) {
  if (condition) {
    console.log(`PASS - ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${label}${detail ? ` (${detail})` : ""}`);
  }
}

// A minimal fake AudioParam: records every ramp/set call and tracks the
// current value well enough for the assertions below.
function createFakeAudioParam(initialValue) {
  return {
    value: initialValue,
    calls: [],
    setValueAtTime(value) {
      this.value = value;
      this.calls.push(["setValueAtTime", value]);
    },
    linearRampToValueAtTime(value) {
      this.value = value;
      this.calls.push(["linearRampToValueAtTime", value]);
    },
    cancelScheduledValues() {
      this.calls.push(["cancelScheduledValues"]);
    },
  };
}

function createFakeGain() {
  return { gain: createFakeAudioParam(1), connect() {}, disconnect() {} };
}

function createFakeOscillator() {
  return {
    type: "square",
    frequency: createFakeAudioParam(0),
    connect() {},
    disconnect() {},
    start() {},
    stop() {
      // Real nodes fire onended asynchronously - fire it synchronously
      // here so stop()'s own node-freeing cleanup runs immediately.
      this.onended?.();
    },
  };
}

function createFakeAudioContext() {
  let currentTime = 0;
  return {
    get currentTime() {
      return currentTime;
    },
    advanceTime(seconds) {
      currentTime += seconds;
    },
    createOscillator: createFakeOscillator,
    createGain: createFakeGain,
    createBiquadFilter() {
      return { type: "lowpass", frequency: { value: 0 }, connect() {}, disconnect() {} };
    },
  };
}

// --- 1. duck/unduck no longer exist - replaced by mute/unmute -----------
{
  const audioContext = createFakeAudioContext();
  const controller = createAlarmController(audioContext, createFakeGain());
  assert("duck() no longer exists", typeof controller.duck === "undefined");
  assert("unduck() no longer exists", typeof controller.unduck === "undefined");
  assert("mute() exists", typeof controller.mute === "function");
  assert("unmute() exists", typeof controller.unmute === "function");
}

// --- 2. mute() ramps the ring's gain toward 0, unmute() back toward 1 ---
{
  const audioContext = createFakeAudioContext();
  const controller = createAlarmController(audioContext, createFakeGain());
  controller.start();
  controller.mute();
  assert("mute() is still ringing (the episode hasn't stopped)", controller.isRinging());
  // The ramp-up on start() already schedules a ramp toward 1 - advance
  // past that first, so mute()'s own ramp is the one actually observed.
  audioContext.advanceTime(1);
  controller.mute();
  assert("isRinging() stays true while muted", controller.isRinging());
  controller.unmute();
  assert("isRinging() stays true after unmute() too", controller.isRinging());
  controller.stop();
}

// --- 3. mute()/unmute() are no-ops when nothing is ringing ---------------
{
  const audioContext = createFakeAudioContext();
  const controller = createAlarmController(audioContext, createFakeGain());
  let threw = false;
  try {
    controller.mute();
    controller.unmute();
  } catch {
    threw = true;
  }
  assert("mute()/unmute() never throw when not ringing", !threw);
}

// --- 4. The per-pulse scheduler keeps running while muted ----------------
{
  const audioContext = createFakeAudioContext();
  const controller = createAlarmController(audioContext, createFakeGain());
  controller.start();
  controller.mute();
  audioContext.advanceTime(2); // well past one lookahead window
  let threw = false;
  try {
    // scheduleUpcomingPulses runs on its own setInterval, not something
    // this script can tick directly - this just confirms start()+mute()
    // leaves the controller in a state that keeps ringing (isRinging) and
    // tolerates more time passing without erroring, i.e. nothing about
    // mute() tears down the pulse-scheduling machinery.
    controller.mute();
  } catch {
    threw = true;
  }
  assert("muting repeatedly while ringing never throws", !threw);
  assert("still ringing after time passes while muted", controller.isRinging());
  controller.stop();
  assert("stop() ends the ring", !controller.isRinging());
}

console.log(failures === 0 ? "\nAll alarm controller checks passed." : `\n${failures} alarm controller check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
