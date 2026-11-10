// Alert behavior: banner text, break-suggestion rotation, Mild fatigue's
// one-shot chime + the "Test sound" preview (Web Audio API), and
// cooldown/snooze rate-limiting. High fatigue/microsleep's own sound is a
// separate, continuous looping alarm - see src/utils/alarmController.js -
// not a one-shot note like everything in this file.
//
// Pure logic only (same style as fatigue.js / fatigueScore.js) except for
// the functions that have to touch the real Web Audio API. Every tunable
// number lives here as a named constant with a short comment, so it's easy
// to find and retune without hunting through App.jsx.

// ---------------------------------------------------------------------------
// Cooldown / snooze
// ---------------------------------------------------------------------------

// The same alert level (e.g. "Mild fatigue") won't play a sound / send a
// notification again sooner than this many seconds, so alerts don't spam.
export const ALERT_COOLDOWN_SECONDS = 60;

// How long "Snooze 5 minutes" silences sound + notifications for.
export const SNOOZE_MINUTES = 5;
export const SNOOZE_SECONDS = SNOOZE_MINUTES * 60;

// How long the primary microsleep alert ("Microsleep detected") remains visibly
// active after the eyes reopen before transitioning into the post-recovery
// notice, so waking users can actually focus on and read the alert.
export const MICROSLEEP_ACTIVE_HOLD_MS = 2000;

// How long Distracted / Away / Microsleep alerts remain visible in a
// post-recovery confirmation state ("You were distracted", "You fell asleep")
// once the user looks back or the active hold ends, so users never miss
// what triggered the alert or notification.
export const ALERT_RECOVERY_HOLD_MS = 4000;

// ---------------------------------------------------------------------------
// Break suggestions
// ---------------------------------------------------------------------------

// Shown one at a time in the desk alert context, rotating while the banner is up.
export const BREAK_SUGGESTIONS = [
  "Look at something 20 feet away for 20 seconds.",
  "Stand up and stretch.",
  "Drink some water.",
  "Rest your eyes for a minute.",
  "Take a short walk.",
];

// Driver-mode alert messages (separate from desk BREAK_SUGGESTIONS so Driver HUD
// never tells an active driver to stand up, walk, or rest their eyes).
export const DRIVER_MILD_SUGGESTIONS = [
  "Plan a rest stop at the next safe exit.",
  "Open a window or cool the cabin air.",
  "Schedule a break at a rest area soon.",
  "Stay alert and keep steady lane focus.",
];

export const DRIVER_HIGH_SUGGESTIONS = [
  "Pull over at the next safe stop and rest.",
  "Park in a safe area before driving on.",
  "Stop driving drowsy — rest or switch.",
];

export const DRIVER_MICROSLEEP_MESSAGE = "Pull over immediately and park safely.";

// Compact Drive Mode active + post-recovery copy (budgeted to fit cleanly in
// the HUD's 2-line mobile portrait/landscape banner slot without ellipsis).
export const DRIVER_ATTENTION_MESSAGES = {
  distracted: {
    activeTitle: "Distracted — eyes off road.",
    activeMessage: "Keep focus ahead on traffic.",
    recoveredTitle: "You were distracted.",
    recoveredMessage: "Eyes back ahead on the road.",
  },
  away: {
    activeTitle: "Driver not visible.",
    activeMessage: "Keep your face aimed at the road.",
    recoveredTitle: "You were out of frame.",
    recoveredMessage: "Stay centered toward the road.",
  },
};

export const DRIVER_MICROSLEEP_RECOVERY = {
  title: "You fell asleep.",
  message: "Microsleep occurred — pull over safely.",
};

// How often (in seconds) the shown tip changes while a banner is visible.
export const BREAK_SUGGESTION_ROTATE_SECONDS = 8;

// ---------------------------------------------------------------------------
// Sound (Web Audio API synth - no audio files)
// ---------------------------------------------------------------------------
// All the numbers below are named constants on purpose, so you can retune
// the sound (pitch, length, loudness, timing) just by editing a number here
// - nothing about the sound is hardcoded inside the functions further down.

// The waveform Mild fatigue's gentle note uses. "sine" and "triangle" are
// the two soft, rounded waveforms the Web Audio API offers - no harsh
// buzzing like "square" or "sawtooth" would give (that's deliberately what
// the separate looping alarm uses instead - see alarmController.js).
export const ALERT_WAVEFORM = "sine";

// --- Master output chain (every note passes through this on its way out) ---
// A single master gain node caps the overall loudness, and a low-pass filter
// after it softens the tone by quietly rolling off higher frequencies -
// think of it as a gentle "warmth" knob.
export const MASTER_VOLUME_MAX = 0.3; // absolute ceiling; the volume slider (0-1) scales below this
export const LOWPASS_FREQUENCY_HZ = 2500; // frequencies above this get softened

// --- Every note's gain envelope (this is what avoids clicks/pops) ---
// A note doesn't just switch on and off - it fades in fast, then fades out
// slowly, like a soft mallet hit. Jumping straight to full volume (or
// straight to 0) makes an audible "click", so we ramp instead.
export const NOTE_ATTACK_SECONDS = 0.015; // ~15ms fade-in to the note's peak volume
export const NOTE_DECAY_SECONDS = 0.4; // ~400ms fade-out back down afterwards (within the 300-500ms range)
// exponentialRampToValueAtTime can never target exactly 0, so this tiny
// value stands in for "silent" at the start/end of every note.
export const NOTE_MIN_GAIN = 0.0001;

// --- Mild fatigue: a single gentle note ---
export const MILD_TONE_FREQUENCY_HZ = 660;
export const MILD_TONE_PEAK_VOLUME = 0.6; // relative loudness (0-1), scaled by the master volume

// --- Distraction / "eyes off screen": a short two-note chime ---
// Descending two-note pair (unlike Mild's single note and the High/
// microsleep siren's harsher waveform/pitch), so it's immediately
// distinguishable by ear from both other alert sounds.
export const DISTRACTION_CHIME_FREQUENCIES_HZ = [880, 660];
export const DISTRACTION_CHIME_NOTE_GAP_SECONDS = 0.12; // gap between the two notes
export const DISTRACTION_CHIME_PEAK_VOLUME = 0.45; // quieter than Mild's - a soft, non-urgent nudge

// --- Eye break done: a short two-note chime -----------------------------
// Ascending two-note pair - the opposite order from the distraction chime's
// descending pair - so completing an eye break reads as a small positive
// "ding" by ear, distinct from the distraction nudge above.
export const EYE_BREAK_CHIME_FREQUENCIES_HZ = [660, 880];
export const EYE_BREAK_CHIME_NOTE_GAP_SECONDS = 0.12; // same gap as the distraction chime
export const EYE_BREAK_CHIME_PEAK_VOLUME = 0.45; // same quiet, non-urgent loudness as the distraction chime

// --- High fatigue / microsleep -----------------------------------------
// These no longer get their own one-shot chime - see
// src/utils/alarmController.js for the continuous looping alarm that
// replaced playHighAlert/playMicrosleepAlert.

// How long the "Test sound" button's alarm preview rings for, before
// stopping itself automatically.
export const TEST_ALARM_PREVIEW_SECONDS = 1.5;

// Builds the shared master gain + low-pass filter + compressor chain that
// every alert sound (and the looping alarm) plays through: oscillator ->
// note gain (envelope) -> masterGain -> lowpassFilter -> compressor ->
// speakers. Call this once per AudioContext and reuse the returned nodes
// (see setMasterVolume for how the volume slider hooks in). The compressor
// is what keeps the whole mix (including the new, louder alarm) from ever
// clipping, regardless of how many sounds happen to overlap.
export function createMasterAudioChain(audioContext) {
  const masterGain = audioContext.createGain();
  const lowpassFilter = audioContext.createBiquadFilter();
  const compressor = audioContext.createDynamicsCompressor();

  lowpassFilter.type = "lowpass";
  lowpassFilter.frequency.value = LOWPASS_FREQUENCY_HZ;

  masterGain.connect(lowpassFilter);
  lowpassFilter.connect(compressor);
  compressor.connect(audioContext.destination);

  return { masterGain, lowpassFilter, compressor };
}

// Applies the user's volume slider (a 0-1 fraction) on top of the
// MASTER_VOLUME_MAX ceiling. Safe to call any time, including mid-sound.
export function setMasterVolume(masterGain, volumeFraction) {
  masterGain.gain.value = MASTER_VOLUME_MAX * volumeFraction;
}

// Plays a single note with the click-free attack/decay envelope described
// above, routed through `masterGain` (which is already connected to the
// low-pass filter and speakers). This is the one building block every alert
// sound below (including playWakeUpBeeps) is made of.
export function playNote(audioContext, masterGain, frequencyHz, peakVolume) {
  const oscillator = audioContext.createOscillator();
  const noteGain = audioContext.createGain();

  oscillator.type = ALERT_WAVEFORM;
  oscillator.frequency.value = frequencyHz;

  const startTime = audioContext.currentTime;
  const peakTime = startTime + NOTE_ATTACK_SECONDS;
  const endTime = peakTime + NOTE_DECAY_SECONDS;

  // The envelope: almost silent -> ramp up to peakVolume -> ramp back down
  // to almost silent. This shape is what makes the note sound like a soft
  // "bloop" instead of a harsh click.
  noteGain.gain.setValueAtTime(NOTE_MIN_GAIN, startTime);
  noteGain.gain.exponentialRampToValueAtTime(peakVolume, peakTime);
  noteGain.gain.exponentialRampToValueAtTime(NOTE_MIN_GAIN, endTime);

  oscillator.connect(noteGain);
  noteGain.connect(masterGain);

  oscillator.start(startTime);
  oscillator.stop(endTime);

  // Free the nodes once the note finishes playing - nothing is left running.
  oscillator.onended = () => {
    oscillator.disconnect();
    noteGain.disconnect();
  };
}

// A single gentle note for Mild fatigue - unchanged, still the only sound
// Mild ever plays (no loop).
export function playMildAlert(audioContext, masterGain) {
  playNote(audioContext, masterGain, MILD_TONE_FREQUENCY_HZ, MILD_TONE_PEAK_VOLUME);
}

// A short, quiet two-note chime for "Distracted"/"Away" - played once per
// alert (no loop, unlike the High fatigue/microsleep siren), and
// deliberately a different pitch pair/volume from playMildAlert above so
// the two are easy to tell apart by ear.
export function playDistractionChime(audioContext, masterGain) {
  const [firstHz, secondHz] = DISTRACTION_CHIME_FREQUENCIES_HZ;
  playNote(audioContext, masterGain, firstHz, DISTRACTION_CHIME_PEAK_VOLUME);
  setTimeout(() => {
    playNote(audioContext, masterGain, secondHz, DISTRACTION_CHIME_PEAK_VOLUME);
  }, (NOTE_ATTACK_SECONDS + NOTE_DECAY_SECONDS + DISTRACTION_CHIME_NOTE_GAP_SECONDS) * 1000);
}

// A short, quiet two-note chime played once an eye break completes - same
// construction as playDistractionChime, just ascending instead of
// descending so the two are easy to tell apart by ear.
export function playEyeBreakChime(audioContext, masterGain) {
  const [firstHz, secondHz] = EYE_BREAK_CHIME_FREQUENCIES_HZ;
  playNote(audioContext, masterGain, firstHz, EYE_BREAK_CHIME_PEAK_VOLUME);
  setTimeout(() => {
    playNote(audioContext, masterGain, secondHz, EYE_BREAK_CHIME_PEAK_VOLUME);
  }, (NOTE_ATTACK_SECONDS + NOTE_DECAY_SECONDS + EYE_BREAK_CHIME_NOTE_GAP_SECONDS) * 1000);
}

// --- Microsleep wake-up loop: two sharp beeps ---------------------------
// Played between each "Wake up!" utterance by src/utils/wakeUpLoop.js -
// same pitch twice (not a two-note pair like the chimes above), tighter
// gap and louder, so it reads as urgent rather than a gentle nudge.
export const WAKE_UP_BEEP_FREQUENCY_HZ = 1100;
export const WAKE_UP_BEEP_GAP_SECONDS = 0.1;
export const WAKE_UP_BEEP_PEAK_VOLUME = 0.7;

export function playWakeUpBeeps(audioContext, masterGain, onDone) {
  playNote(audioContext, masterGain, WAKE_UP_BEEP_FREQUENCY_HZ, WAKE_UP_BEEP_PEAK_VOLUME);
  setTimeout(() => {
    playNote(audioContext, masterGain, WAKE_UP_BEEP_FREQUENCY_HZ, WAKE_UP_BEEP_PEAK_VOLUME);
    setTimeout(() => onDone?.(), (NOTE_ATTACK_SECONDS + NOTE_DECAY_SECONDS) * 1000);
  }, (NOTE_ATTACK_SECONDS + NOTE_DECAY_SECONDS + WAKE_UP_BEEP_GAP_SECONDS) * 1000);
}

// Preview sound for the "Test sound" button: the Mild note, followed
// shortly after by a short preview of the looping alarm (started, then
// stopped again after TEST_ALARM_PREVIEW_SECONDS) - demonstrates both
// severity levels so the user can judge the volume slider. Skips the alarm
// preview if a REAL alarm is already ringing, so a test click can never cut
// a genuine alert short.
export function playTestSound(audioContext, masterGain, alarmController) {
  playMildAlert(audioContext, masterGain);
  if (alarmController.isRinging()) return;
  setTimeout(() => {
    if (alarmController.isRinging()) return;
    alarmController.start();
    setTimeout(() => alarmController.stop(), TEST_ALARM_PREVIEW_SECONDS * 1000);
  }, (NOTE_ATTACK_SECONDS + NOTE_DECAY_SECONDS + 0.15) * 1000);
}

// ---------------------------------------------------------------------------
// Alert cooldown tracker
// ---------------------------------------------------------------------------

// Stateful tracker deciding whether an alert is *allowed* to fire right now.
// Call `shouldFire(level, timestampMs)` each time the fatigue level is
// Mild/High; it returns true at most once per ALERT_COOLDOWN_SECONDS for a
// given level, and never while snoozed. Same "factory function holding
// private state" pattern as createPerclosTracker/createMicrosleepTracker in
// fatigueScore.js.
export function createAlertCooldownTracker({
  cooldownSeconds = ALERT_COOLDOWN_SECONDS,
} = {}) {
  const lastFiredAtMs = {}; // alert level -> timestamp it last fired
  let snoozedUntilMs = 0;

  return {
    // Returns true if an alert should fire now, and if so remembers that so
    // the same level won't fire again within the cooldown window.
    // `bypassCooldown: true` (used for a live microsleep) skips the
    // per-level cooldown check, but snooze always wins - snooze means
    // "leave me alone" even during a microsleep.
    shouldFire(level, timestampMs, { bypassCooldown = false } = {}) {
      if (timestampMs < snoozedUntilMs) return false;

      const lastFired = lastFiredAtMs[level];
      const withinCooldown =
        lastFired !== undefined && timestampMs - lastFired < cooldownSeconds * 1000;
      if (withinCooldown && !bypassCooldown) return false;

      lastFiredAtMs[level] = timestampMs;
      return true;
    },

    // Silences all alerts until `durationSeconds` from now.
    snooze(timestampMs, durationSeconds = SNOOZE_SECONDS) {
      snoozedUntilMs = timestampMs + durationSeconds * 1000;
    },

    isSnoozed(timestampMs) {
      return timestampMs < snoozedUntilMs;
    },

    getSnoozeRemainingMs(timestampMs) {
      return Math.max(0, snoozedUntilMs - timestampMs);
    },
  };
}

// ---------------------------------------------------------------------------
// Break suggestion rotator
// ---------------------------------------------------------------------------

// Stateful helper that hands back one suggestion at a time and moves to the
// next one every BREAK_SUGGESTION_ROTATE_SECONDS. Call `tick(timestampMs)`
// on each animation frame (cheap - it only advances when enough time has
// passed) and read `getCurrent()` for the banner text.
export function createBreakSuggestionRotator({
  suggestions = BREAK_SUGGESTIONS,
  rotateSeconds = BREAK_SUGGESTION_ROTATE_SECONDS,
} = {}) {
  let index = 0;
  let lastRotatedAtMs = null;

  return {
    tick(timestampMs) {
      if (lastRotatedAtMs === null) {
        lastRotatedAtMs = timestampMs;
        return;
      }
      if (timestampMs - lastRotatedAtMs >= rotateSeconds * 1000) {
        index = (index + 1) % suggestions.length;
        lastRotatedAtMs = timestampMs;
      }
    },

    getCurrent() {
      return suggestions[index];
    },
  };
}
