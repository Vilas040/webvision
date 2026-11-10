// Spoken fatigue/attention alerts via the Web Speech API's
// speechSynthesis - a thin, framework-free wrapper (no DOM/React/Web Audio
// of its own) so this stays fully unit-testable with a mocked
// window.speechSynthesis (see scripts/verify-voice.mjs), same
// "factory function holding private state" convention as
// alerts.js/alarmController.js.

// Priority tiers: a HIGHER-priority message cancels a lower one that's
// currently speaking; a message at the SAME or LOWER priority never
// interrupts one already speaking - it's simply dropped. Nothing is ever
// queued (no array of "messages waiting their turn" exists anywhere in
// this module), which is what guarantees there's never a backlog.
const PRIORITY = {
  microsleep: 5,
  high: 4,
  distracted: 3,
  away: 3,
  earlyWarning: 2,
  mild: 1,
  recovery: 1,
  // Eye breaks are their own independent cadence (every N minutes of
  // focused time, not a fatigue/attention signal), so they sit alongside
  // earlyWarning/mild rather than competing with them - a fatigue or
  // distraction message in progress still wins, same as everything else
  // here, but an eye-break message won't itself interrupt one of those.
  eyeBreak: 2,
  eyeBreakDone: 1,
};

// Per-message-type cooldown, in ms - the SAME type won't speak again
// sooner than this, independent of every other type's own cooldown.
// Microsleep gets a much shorter one so "Wake up!" can keep repeating for
// as long as the microsleep itself continues.
const DEFAULT_COOLDOWN_MS = 30_000;
const MICROSLEEP_COOLDOWN_MS = 8_000;
const COOLDOWN_MS_BY_TYPE = {
  microsleep: MICROSLEEP_COOLDOWN_MS,
};

// Exact message copy, kept as named constants so scripts/verify-voice.mjs
// (and anything else) can reference the real text instead of duplicating it.
export const VOICE_MESSAGES = {
  mild: "You're showing early signs of fatigue. Consider a short break.",
  high: "High fatigue detected. Please stop and rest.",
  microsleep: "Wake up! Your eyes were closed.",
  distracted: "Eyes on the screen, please.",
  away: "Are you still there?",
  earlyWarning: "Fatigue is rising. Take a break in the next few minutes.",
  recovery: "Welcome back. You seem alert again.",
  eyeBreak: "Time for an eye break. Look at something far away for 20 seconds.",
  eyeBreakDone: "Nice. Eye break complete.",
  // Spoken on a loop (see src/utils/wakeUpLoop.js) while a microsleep alarm
  // is active - short on purpose, since it repeats every cycle alongside
  // two sharp beeps rather than being said once like `microsleep` below.
  wakeUp: "Wake up!",
};

// Driver-mode spoken alerts — tailored for someone actively operating a vehicle
// (never says "Eyes on the screen" or desktop break phrasing while driving).
export const DRIVER_VOICE_MESSAGES = {
  mild: "Mild fatigue detected. Plan a rest stop soon.",
  high: "High fatigue detected. Pull over safely and rest.",
  microsleep: "Wake up! Pull over immediately and park safely.",
  distracted: "Keep your eyes on the road.",
  away: "Driver not visible. Keep watching the road.",
  earlyWarning: "Fatigue is rising. Plan a safe rest stop ahead.",
  recovery: "You seem alert again. Drive safely.",
  wakeUp: "Wake up!",
};

// Speaking rate for every announcement - `wakeUp` is noticeably faster/more
// urgent than everything else, which all share one calmer rate. Pitch is
// left at the browser default (natural) for both.
const DEFAULT_RATE = 1.15;
const WAKE_UP_RATE = 1.25;

// Voice language preference, most to least preferred - see pickVoice.
const VOICE_LANG_PREFERENCE = ["en-IN", "en-GB", "en-US"];

// Picks the best available voice for `voices` (the array
// speechSynthesis.getVoices() returns): an exact match for each preferred
// language in order, falling back to any English voice, falling back to
// null (meaning "leave utterance.voice unset and let the browser use its
// own default").
function pickVoice(voices) {
  for (const lang of VOICE_LANG_PREFERENCE) {
    const match = voices.find((v) => v.lang === lang);
    if (match) return match;
  }
  const anyEnglish = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("en"));
  return anyEnglish ?? null;
}

// Stateful factory - call once and reuse. `onSpeakStart(type)`/
// `onSpeakEnd(type)` fire right before an utterance is spoken and once it
// actually finishes (or errors) - AppView.jsx uses these to duck/restore
// the looping alarm's own volume while a message speaks over it, without
// this module needing to know anything about Web Audio.
export function createVoiceAnnouncer({ onSpeakStart, onSpeakEnd, driverMode = false } = {}) {
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;

  let inDriverMode = Boolean(driverMode);
  let voice = null;
  let primed = false;
  // The priority of whatever is currently being spoken, or null while
  // silent - the single piece of state every gate below checks.
  let currentlySpeakingPriority = null;
  const lastSpokenAtMs = {};

  function messageFor(type) {
    if (inDriverMode && DRIVER_VOICE_MESSAGES[type]) {
      return DRIVER_VOICE_MESSAGES[type];
    }
    return VOICE_MESSAGES[type];
  }

  if (supported) {
    const synth = window.speechSynthesis;
    const loadVoice = () => {
      voice = pickVoice(synth.getVoices());
    };
    loadVoice();
    // Edge and Chrome often report zero voices on the very first call -
    // the real list arrives asynchronously, signaled by this event. Only
    // needed once: if a voice was already found above, this never fires
    // uselessly since `{ once: true }` self-removes either way.
    if (!voice && typeof synth.addEventListener === "function") {
      synth.addEventListener("voiceschanged", loadVoice, { once: true });
    }
  }

  function cooldownMsFor(type) {
    return COOLDOWN_MS_BY_TYPE[type] ?? DEFAULT_COOLDOWN_MS;
  }

  function speak(type, text, nowMs, { rate = DEFAULT_RATE } = {}) {
    if (!supported) return; // fail silently - no speechSynthesis at all

    const lastAt = lastSpokenAtMs[type];
    if (lastAt !== undefined && nowMs - lastAt < cooldownMsFor(type)) return;

    const priority = PRIORITY[type] ?? 0;
    if (currentlySpeakingPriority !== null && priority <= currentlySpeakingPriority) return;

    lastSpokenAtMs[type] = nowMs;

    const synth = window.speechSynthesis;
    synth.cancel(); // no-op if nothing was speaking

    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.rate = rate;
    if (voice) utterance.voice = voice;

    // Set BEFORE calling speak(), not after - two calls landing in the
    // same tick must both see the updated priority immediately, or they
    // could both pass the gate above and both call speak().
    currentlySpeakingPriority = priority;

    function clearSpeaking() {
      currentlySpeakingPriority = null;
      onSpeakEnd?.(type);
    }
    utterance.onend = clearSpeaking;
    utterance.onerror = clearSpeaking;

    onSpeakStart?.(type);
    synth.speak(utterance);
  }

  return {
    // Unlocks speech synthesis on the user's first click/gesture (several
    // browsers silently refuse to speak anything before one) by speaking
    // one near-silent utterance. Idempotent - safe to call on every
    // "Turn on camera" click without re-priming every time.
    prime() {
      if (!supported || primed) return;
      primed = true;
      // Defensive: a stuck/leftover utterance from a previous load could
      // otherwise leave speechSynthesis.speaking stuck true, which would
      // block this very call from actually unlocking anything.
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(" ");
      utterance.volume = 0;
      window.speechSynthesis.speak(utterance);
    },
    // Speaks "Wake up!" once, bypassing speak()'s own priority/cooldown
    // gate entirely - this is called repeatedly in a tight loop by
    // src/utils/wakeUpLoop.js, whose own active/stop state is what
    // prevents overlap, not a cooldown table (the normal 8s microsleep
    // cooldown would otherwise block nearly every repeat). `onEnd` fires
    // once the utterance finishes or errors, so the loop can chain the
    // next step - it's deliberately not routed through onSpeakStart/
    // onSpeakEnd either, since the loop manages its own mute/unmute for
    // the whole cycle rather than per utterance.
    announceWakeUpOnce(nowMs, { onEnd } = {}) {
      if (!supported) {
        onEnd?.();
        return;
      }
      lastSpokenAtMs.microsleep = nowMs;
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(messageFor("wakeUp"));
      utterance.rate = WAKE_UP_RATE;
      if (voice) utterance.voice = voice;
      utterance.onend = () => onEnd?.();
      utterance.onerror = () => onEnd?.();
      window.speechSynthesis.speak(utterance);
    },
    setDriverMode(enabled) {
      inDriverMode = Boolean(enabled);
    },
    announceMild(nowMs) {
      speak("mild", messageFor("mild"), nowMs);
    },
    announceHigh(nowMs) {
      speak("high", messageFor("high"), nowMs);
    },
    announceMicrosleep(nowMs) {
      speak("microsleep", messageFor("microsleep"), nowMs);
    },
    announceDistracted(nowMs) {
      speak("distracted", messageFor("distracted"), nowMs);
    },
    announceAway(nowMs) {
      speak("away", messageFor("away"), nowMs);
    },
    announceEarlyWarning(nowMs) {
      speak("earlyWarning", messageFor("earlyWarning"), nowMs);
    },
    announceRecovery(nowMs) {
      speak("recovery", messageFor("recovery"), nowMs);
    },
    announceEyeBreak(nowMs) {
      speak("eyeBreak", messageFor("eyeBreak"), nowMs);
    },
    announceEyeBreakDone(nowMs) {
      speak("eyeBreakDone", messageFor("eyeBreakDone"), nowMs);
    },
  };
}
