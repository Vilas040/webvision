// Alert behavior for Milestone 7: banner text, break-suggestion rotation,
// beep sound (Web Audio API), and cooldown/snooze rate-limiting.
//
// Pure logic only (same style as fatigue.js / fatigueScore.js) except for
// playBeep(), which is the one function that has to touch the real Web
// Audio API. Every tunable number lives here as a named constant with a
// short comment, so it's easy to find and retune without hunting through
// App.jsx.

// ---------------------------------------------------------------------------
// Cooldown / snooze
// ---------------------------------------------------------------------------

// The same alert level (e.g. "Mild fatigue") won't play a sound / send a
// notification again sooner than this many seconds, so alerts don't spam.
export const ALERT_COOLDOWN_SECONDS = 60;

// How long "Snooze 5 minutes" silences sound + notifications for.
export const SNOOZE_MINUTES = 5;
export const SNOOZE_SECONDS = SNOOZE_MINUTES * 60;

// ---------------------------------------------------------------------------
// Break suggestions
// ---------------------------------------------------------------------------

// Shown one at a time in the alert banner, rotating while the banner is up.
export const BREAK_SUGGESTIONS = [
  "Look at something 20 feet away for 20 seconds.",
  "Stand up and stretch.",
  "Drink some water.",
  "Rest your eyes for a minute.",
  "Take a short walk.",
];

// How often (in seconds) the shown tip changes while a banner is visible.
export const BREAK_SUGGESTION_ROTATE_SECONDS = 8;

// ---------------------------------------------------------------------------
// Sound (Web Audio API synth - no audio files)
// ---------------------------------------------------------------------------
// All the numbers below are named constants on purpose, so you can retune
// the sound (pitch, length, loudness, timing) just by editing a number here
// - nothing about the sound is hardcoded inside the functions further down.

// The waveform every note uses. "sine" and "triangle" are the two soft,
// rounded waveforms the Web Audio API offers - no harsh buzzing like
// "square" or "sawtooth" would give.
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

// --- High fatigue / microsleep: a two-note chime, played a few times ---
// The chime alternates a higher note then a lower one, e.g. 880Hz -> 660Hz.
export const CHIME_NOTE_FREQUENCIES_HZ = [880, 660];
export const CHIME_NOTE_GAP_SECONDS = 0.12; // short gap between the two notes of one chime
export const CHIME_REPEAT_COUNT = 3; // how many times the whole chime repeats

export const HIGH_CHIME_PEAK_VOLUME = 0.75;
export const HIGH_CHIME_REPEAT_GAP_SECONDS = 0.3; // pause between repeats for High fatigue

// Microsleep reuses the same chime, just a little louder and repeating a
// little faster, so it stands out as more urgent than plain High fatigue.
export const MICROSLEEP_CHIME_PEAK_VOLUME = 0.9;
export const MICROSLEEP_CHIME_REPEAT_GAP_SECONDS = 0.15;

// How long one full chime (both notes, one after another) takes to finish
// playing, used to space out the repeats above.
const CHIME_DURATION_SECONDS =
  CHIME_NOTE_GAP_SECONDS + NOTE_ATTACK_SECONDS + NOTE_DECAY_SECONDS;

// Builds the shared master gain + low-pass filter chain that every alert
// sound plays through: oscillator -> note gain (envelope) -> masterGain ->
// lowpassFilter -> speakers. Call this once per AudioContext and reuse the
// returned nodes (see setMasterVolume for how the volume slider hooks in).
export function createMasterAudioChain(audioContext) {
  const masterGain = audioContext.createGain();
  const lowpassFilter = audioContext.createBiquadFilter();

  lowpassFilter.type = "lowpass";
  lowpassFilter.frequency.value = LOWPASS_FREQUENCY_HZ;

  masterGain.connect(lowpassFilter);
  lowpassFilter.connect(audioContext.destination);

  return { masterGain, lowpassFilter };
}

// Applies the user's volume slider (a 0-1 fraction) on top of the
// MASTER_VOLUME_MAX ceiling. Safe to call any time, including mid-sound.
export function setMasterVolume(masterGain, volumeFraction) {
  masterGain.gain.value = MASTER_VOLUME_MAX * volumeFraction;
}

// Plays a single note with the click-free attack/decay envelope described
// above, routed through `masterGain` (which is already connected to the
// low-pass filter and speakers). This is the one building block every alert
// sound below is made of.
function playNote(audioContext, masterGain, frequencyHz, peakVolume) {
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

// Plays the two-note chime once (e.g. 880Hz then 660Hz), with a short gap
// between the notes. `setTimeout` is used (instead of Web Audio's own
// sample-accurate scheduling) to keep this simple - a beep doesn't need
// millisecond-perfect timing.
function playChimeOnce(audioContext, masterGain, peakVolume) {
  const [firstFrequencyHz, secondFrequencyHz] = CHIME_NOTE_FREQUENCIES_HZ;
  playNote(audioContext, masterGain, firstFrequencyHz, peakVolume);
  setTimeout(() => {
    playNote(audioContext, masterGain, secondFrequencyHz, peakVolume);
  }, CHIME_NOTE_GAP_SECONDS * 1000);
}

// Plays the two-note chime CHIME_REPEAT_COUNT times, with `repeatGapSeconds`
// of silence between each repeat.
function playChimeRepeated(audioContext, masterGain, peakVolume, repeatGapSeconds) {
  const repeatIntervalSeconds = CHIME_DURATION_SECONDS + repeatGapSeconds;
  for (let repeat = 0; repeat < CHIME_REPEAT_COUNT; repeat++) {
    setTimeout(() => {
      playChimeOnce(audioContext, masterGain, peakVolume);
    }, repeat * repeatIntervalSeconds * 1000);
  }
}

// --- The three sounds the app actually plays ---

// A single gentle note for Mild fatigue.
export function playMildAlert(audioContext, masterGain) {
  playNote(audioContext, masterGain, MILD_TONE_FREQUENCY_HZ, MILD_TONE_PEAK_VOLUME);
}

// The two-note chime, repeated, for High fatigue.
export function playHighAlert(audioContext, masterGain) {
  playChimeRepeated(
    audioContext,
    masterGain,
    HIGH_CHIME_PEAK_VOLUME,
    HIGH_CHIME_REPEAT_GAP_SECONDS
  );
}

// The same chime as High fatigue, but a little louder and repeating a
// little faster - reserved for an active microsleep.
export function playMicrosleepAlert(audioContext, masterGain) {
  playChimeRepeated(
    audioContext,
    masterGain,
    MICROSLEEP_CHIME_PEAK_VOLUME,
    MICROSLEEP_CHIME_REPEAT_GAP_SECONDS
  );
}

// Preview sound for the "Test sound" button: the Mild note, followed
// shortly after by one iteration of the High-fatigue chime. Short, but
// demonstrates both tones so the user can judge the volume slider.
export function playTestSound(audioContext, masterGain) {
  playMildAlert(audioContext, masterGain);
  setTimeout(() => {
    playChimeOnce(audioContext, masterGain, HIGH_CHIME_PEAK_VOLUME);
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
