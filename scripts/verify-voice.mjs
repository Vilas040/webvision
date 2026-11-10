// Author-time correctness check for utils/voice.js: mocks
// window.speechSynthesis/SpeechSynthesisUtterance and checks priority
// interruption, per-type cooldowns, "no backlog", and the unsupported-API
// fallback. Plain Node, no browser - same "hand-rolled assert" convention
// as scripts/verify-forecast.mjs. Never imported by the app. Run with:
//   node scripts/verify-voice.mjs

let failures = 0;
function assert(label, condition, detail) {
  if (condition) {
    console.log(`PASS - ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${label}${detail ? ` (${detail})` : ""}`);
  }
}

// A minimal fake SpeechSynthesisUtterance: just enough surface (text,
// voice, volume, onend/onerror) for voice.js to use.
class FakeUtterance {
  constructor(text) {
    this.text = text;
    this.voice = undefined;
    this.volume = 1;
    this.rate = 1;
    this.onend = null;
    this.onerror = null;
  }
}

// A minimal fake speechSynthesis: records every speak()/cancel() call so
// the assertions below can inspect exactly what happened, and lets a test
// manually fire an utterance's onend to simulate it finishing.
function createFakeSynth(voices) {
  return {
    speakCalls: [],
    cancelCalls: 0,
    _voices: voices,
    getVoices() {
      return this._voices;
    },
    speak(utterance) {
      this.speakCalls.push(utterance);
    },
    cancel() {
      this.cancelCalls += 1;
    },
    addEventListener() {
      // No test here relies on the async voiceschanged path - getVoices()
      // above always returns the full list immediately.
    },
  };
}

function installFakeWindow(voices) {
  const synth = createFakeSynth(voices);
  globalThis.window = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: FakeUtterance,
  };
  return synth;
}

function uninstallFakeWindow() {
  delete globalThis.window;
}

const EN_IN_VOICE = { name: "Indian English", lang: "en-IN" };
const EN_GB_VOICE = { name: "British English", lang: "en-GB" };

async function withFreshVoiceModule() {
  // Each test gets its own fresh import by appending a cache-busting query
  // param - the module itself has no shared/global state, but this keeps
  // every test's createVoiceAnnouncer() call fully independent regardless.
  const mod = await import(`../src/utils/voice.js?t=${Date.now()}-${Math.random()}`);
  return mod;
}

// --- 1. Voice selection preference --------------------------------------
{
  installFakeWindow([EN_GB_VOICE, EN_IN_VOICE]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer();
  announcer.announceMild(0);
  const utterance = window.speechSynthesis.speakCalls[0];
  assert("prefers en-IN over en-GB when both are available", utterance.voice === EN_IN_VOICE);
  uninstallFakeWindow();
}

// --- 2. Priority interruption: High cancels a speaking Mild -------------
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer();
  announcer.announceMild(0);
  announcer.announceHigh(100);
  assert("a higher-priority message cancels the lower one speaking", synth.cancelCalls === 2, `cancelCalls=${synth.cancelCalls}`);
  assert("the higher-priority message was actually spoken", synth.speakCalls.length === 2 && synth.speakCalls[1].text.includes("High fatigue"));
  uninstallFakeWindow();
}

// --- 3. Lower-priority never interrupts a higher one speaking -----------
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer();
  announcer.announceHigh(0); // starts speaking, priority 4
  announcer.announceMild(100); // priority 1 - must be dropped
  assert("a lower-priority message is dropped while a higher one speaks", synth.speakCalls.length === 1, `speakCalls=${synth.speakCalls.length}`);
  assert("the lower-priority message never cancelled anything", synth.cancelCalls === 1, `cancelCalls=${synth.cancelCalls}`);
  uninstallFakeWindow();
}

// --- 4. Once the higher one finishes, a lower one speaks again ----------
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer();
  announcer.announceHigh(0);
  const highUtterance = synth.speakCalls[0];
  highUtterance.onend(); // simulate it finishing
  announcer.announceMild(100);
  assert("a lower-priority message can speak once the higher one has ended", synth.speakCalls.length === 2, `speakCalls=${synth.speakCalls.length}`);
  uninstallFakeWindow();
}

// --- 5. Per-type cooldown: same type twice within 30s is dropped --------
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer();
  announcer.announceMild(0);
  synth.speakCalls[0].onend(); // finished speaking well before the next call
  announcer.announceMild(5_000); // well within the 30s cooldown - dropped
  assert("same message type within its cooldown is dropped", synth.speakCalls.length === 1, `speakCalls=${synth.speakCalls.length}`);
  announcer.announceMild(30_001); // just past the 30s cooldown
  assert("same message type past its cooldown speaks again", synth.speakCalls.length === 2, `speakCalls=${synth.speakCalls.length}`);
  uninstallFakeWindow();
}

// --- 6. Microsleep's own shorter (8s) cooldown ---------------------------
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer();
  announcer.announceMicrosleep(0);
  synth.speakCalls[0].onend();
  announcer.announceMicrosleep(7_000); // still within 8s - dropped
  assert("microsleep within its 8s cooldown is dropped", synth.speakCalls.length === 1);
  announcer.announceMicrosleep(8_001); // past 8s - speaks again
  assert("microsleep past its 8s cooldown speaks again", synth.speakCalls.length === 2);
  uninstallFakeWindow();
}

// --- 7. No backlog: a burst of calls in one tick never queues ----------
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer();
  // Five different message types, all in the same instant (same nowMs) -
  // each one either cancels-and-speaks over whatever came before (if
  // strictly higher priority) or is dropped outright; nothing is ever
  // queued for later, so the speak() count only ever grows one at a time,
  // never more than once per call.
  announcer.announceMild(0); // priority 1 - speaks (nothing else going on)
  announcer.announceDistracted(0); // priority 3 > 1 - cancels mild, speaks
  announcer.announceEarlyWarning(0); // priority 2 <= 3 - dropped
  announcer.announceHigh(0); // priority 4 > 3 - cancels distracted, speaks
  announcer.announceMicrosleep(0); // priority 5 > 4 - cancels high, speaks
  assert(
    "a burst of calls never grows a queue - only the highest-priority one is left speaking",
    synth.speakCalls.length === 4,
    `speakCalls=${synth.speakCalls.length}`
  );
  assert(
    "the last message actually speaking is the highest-priority one (microsleep)",
    synth.speakCalls[synth.speakCalls.length - 1].text.includes("Wake up"),
    synth.speakCalls[synth.speakCalls.length - 1]?.text
  );
  uninstallFakeWindow();
}

// --- 8. onSpeakStart/onSpeakEnd fire around speak()/onend ----------------
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const started = [];
  const ended = [];
  const announcer = createVoiceAnnouncer({
    onSpeakStart: (type) => started.push(type),
    onSpeakEnd: (type) => ended.push(type),
  });
  announcer.announceHigh(0);
  assert("onSpeakStart fires when a message starts speaking", started.length === 1 && started[0] === "high");
  assert("onSpeakEnd has not fired yet", ended.length === 0);
  synth.speakCalls[0].onend();
  assert("onSpeakEnd fires once the utterance ends", ended.length === 1 && ended[0] === "high");
  uninstallFakeWindow();
}

// --- 9. prime() speaks one near-silent utterance, once -------------------
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer();
  announcer.prime();
  announcer.prime();
  assert("prime() speaks exactly once even when called twice", synth.speakCalls.length === 1, `speakCalls=${synth.speakCalls.length}`);
  assert("prime()'s utterance is volume 0", synth.speakCalls[0].volume === 0);
  uninstallFakeWindow();
}

// --- 10. Unsupported fallback: no window.speechSynthesis at all ---------
{
  uninstallFakeWindow();
  globalThis.window = {}; // window exists, but no speechSynthesis on it
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  let threw = false;
  let announcer;
  try {
    announcer = createVoiceAnnouncer();
    announcer.prime();
    announcer.announceHigh(0);
    announcer.announceMicrosleep(0);
  } catch {
    threw = true;
  }
  assert("unsupported browsers never throw", !threw);
  uninstallFakeWindow();
}

// --- 11. Speaking rate: 1.15 for everything except "Wake up!" -----------
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer();
  announcer.announceMild(0);
  assert("default speak() sets rate to 1.15", synth.speakCalls[0].rate === 1.15, `rate=${synth.speakCalls[0].rate}`);
  uninstallFakeWindow();
}

// --- 12. announceWakeUpOnce: rate 1.25, bypasses cooldown, calls onEnd --
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer();
  let endCount = 0;
  announcer.announceWakeUpOnce(0, { onEnd: () => (endCount += 1) });
  assert("announceWakeUpOnce sets rate to 1.25", synth.speakCalls[0].rate === 1.25, `rate=${synth.speakCalls[0].rate}`);
  assert(
    "announceWakeUpOnce speaks \"Wake up!\"",
    synth.speakCalls[0].text === "Wake up!",
    synth.speakCalls[0].text
  );
  // Called again immediately (well within the normal 8s microsleep
  // cooldown) - the loop's own active/stop state is what prevents overlap,
  // not voice.js's cooldown table, so this must still speak.
  announcer.announceWakeUpOnce(1, { onEnd: () => (endCount += 1) });
  assert(
    "announceWakeUpOnce bypasses the microsleep cooldown",
    synth.speakCalls.length === 2,
    `speakCalls=${synth.speakCalls.length}`
  );
  assert("onEnd has not fired yet", endCount === 0);
  synth.speakCalls[1].onend();
  assert("onEnd fires exactly once from onend", endCount === 1, `endCount=${endCount}`);
  uninstallFakeWindow();
}

// --- 13. Driver mode messages and setDriverMode() toggling ------------
{
  const synth = installFakeWindow([]);
  const { createVoiceAnnouncer, VOICE_MESSAGES, DRIVER_VOICE_MESSAGES } = await withFreshVoiceModule();
  const announcer = createVoiceAnnouncer({ driverMode: true });
  announcer.announceDistracted(0);
  assert(
    "driverMode=true speaks road-focused distraction line",
    synth.speakCalls[0].text === DRIVER_VOICE_MESSAGES.distracted && !synth.speakCalls[0].text.includes("screen"),
    synth.speakCalls[0]?.text
  );
  synth.speakCalls[0].onend();

  announcer.announceHigh(100);
  assert(
    "driverMode=true speaks pull-over High fatigue line",
    synth.speakCalls[1].text === DRIVER_VOICE_MESSAGES.high,
    synth.speakCalls[1]?.text
  );
  synth.speakCalls[1].onend();

  announcer.setDriverMode(false);
  announcer.announceDistracted(40_000);
  assert(
    "setDriverMode(false) restores desktop distraction message",
    synth.speakCalls[2].text === VOICE_MESSAGES.distracted,
    synth.speakCalls[2]?.text
  );
  synth.speakCalls[2].onend();

  announcer.setDriverMode(true);
  announcer.announceRecovery(50_000);
  assert(
    "setDriverMode(true) uses driving recovery message",
    synth.speakCalls[3].text === DRIVER_VOICE_MESSAGES.recovery,
    synth.speakCalls[3]?.text
  );
  uninstallFakeWindow();
}

console.log(failures === 0 ? "\nAll voice checks passed." : `\n${failures} voice check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
