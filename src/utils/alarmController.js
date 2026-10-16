// The looping High-fatigue/microsleep alarm - a sharp, continuous two-tone
// siren (Web Audio API), independent of the one-shot note/chime system in
// alerts.js. Two exports: `createAlarmController` (the imperative audio/
// vibration engine - start/stop/isRinging) and `decideAlarmAction` (a pure
// function holding the exact "should it be ringing right now" decision, so
// it's unit-testable without a browser or an AudioContext). Every tunable
// number is a named constant below, same convention as alerts.js.

// --- Pulse shape ------------------------------------------------------------
// A classic two-tone siren: the oscillator's frequency alternates between
// these two notes, one pulse at a time.
export const ALARM_WAVEFORM = "square";
export const ALARM_FREQ_LOW_HZ = 1000;
export const ALARM_FREQ_HIGH_HZ = 1500;

// Each pulse is ON for this long, then OFF for this long, repeating for as
// long as the alarm rings.
export const ALARM_PULSE_ON_SECONDS = 0.15;
export const ALARM_PULSE_OFF_SECONDS = 0.1;
export const ALARM_PULSE_PERIOD_SECONDS = ALARM_PULSE_ON_SECONDS + ALARM_PULSE_OFF_SECONDS;

// Fast attack/release on every pulse - avoids the audible "click" a square
// wave jumping straight to/from full volume would otherwise make. The
// release finishes well inside the OFF gap, so there's real silence between
// pulses rather than a lingering tail.
export const ALARM_PULSE_ATTACK_SECONDS = 0.008;
export const ALARM_PULSE_RELEASE_SECONDS = 0.02;

// This pulse's own peak gain, BEFORE the shared masterGain (which the
// volume slider controls - see alerts.js's setMasterVolume) scales it down
// further. Kept a little under 1 to leave the compressor some headroom.
export const ALARM_PEAK_GAIN = 0.9;

// Softens the square wave's harsh high harmonics without dulling its sharp
// character - a dedicated filter for the alarm only, separate from the
// gentler 2500Hz warmth filter the existing Mild/legacy notes use.
export const ALARM_LOWPASS_FREQUENCY_HZ = 5000;

// --- Overall ring envelope (separate from the per-pulse envelope above) ---
export const ALARM_RAMP_UP_SECONDS = 0.3; // gradual fade-in when ringing starts
export const ALARM_STOP_RAMP_SECONDS = 0.05; // fast, click-free fade-out on stop

// --- Safety limit -----------------------------------------------------------
export const ALARM_MAX_RING_SECONDS = 120; // 2 minutes

// --- Scheduling ("a tale of two clocks" lookahead pattern) ------------------
// A plain setInterval alone would drift/stall under JS timer throttling
// (especially in a backgrounded tab) - instead, each tick schedules every
// pulse that falls within the next ALARM_SCHEDULE_LOOKAHEAD_SECONDS directly
// on the sample-accurate Web Audio clock, so playback stays gapless even if
// the tick itself fires late. 1 full second of lookahead comfortably covers
// typical background-tab timer throttling (browsers also generally exempt
// an audibly-playing tab from their harshest throttling tiers).
export const ALARM_SCHEDULE_LOOKAHEAD_SECONDS = 1.0;
export const ALARM_SCHEDULER_INTERVAL_MS = 100;

// --- Vibration ---------------------------------------------------------------
// navigator.vibrate(pattern) plays once and stops on its own - re-issuing it
// on this same cadence as the pulses is what makes it "repeat".
export const ALARM_VIBRATE_PATTERN_MS = [150, 100];

// --- Recovery condition (used by decideAlarmAction, not the audio engine) ---
export const EYES_RECOVERED_MS = 1000;

// ---------------------------------------------------------------------------
// The audio/vibration engine
// ---------------------------------------------------------------------------

// `audioContext`/`masterGain` are the SAME shared instances every other
// sound in alerts.js already uses - routing into masterGain is what makes
// the volume slider cap the alarm too, with no extra plumbing. Returns
// { start, stop, isRinging }. Exactly one of these should ever exist per
// AudioContext (see AppView.jsx's alarmControllerRef) - `start()` being a
// no-op while already ringing is what makes "only one alarm can ring at a
// time" hold even if called redundantly.
export function createAlarmController(audioContext, masterGain) {
  let ringing = false;
  let oscillator = null;
  let pulseGain = null;
  let envelopeGain = null;
  let lowpass = null;
  let pulseIndex = 0;
  let nextPulseTime = 0;
  let schedulerIntervalId = null;
  let vibrateIntervalId = null;
  let maxDurationTimeoutId = null;

  // Queues every pulse's frequency + gain envelope up to
  // ALARM_SCHEDULE_LOOKAHEAD_SECONDS ahead of the audio clock. Safe to call
  // repeatedly (each call only adds pulses past wherever it left off).
  function scheduleUpcomingPulses() {
    const horizon = audioContext.currentTime + ALARM_SCHEDULE_LOOKAHEAD_SECONDS;
    while (nextPulseTime < horizon) {
      const isHighTone = pulseIndex % 2 === 1;
      const freq = isHighTone ? ALARM_FREQ_HIGH_HZ : ALARM_FREQ_LOW_HZ;
      const onStart = nextPulseTime;
      const peakTime = onStart + ALARM_PULSE_ATTACK_SECONDS;
      const releaseStart = onStart + ALARM_PULSE_ON_SECONDS;
      const releaseEnd = releaseStart + ALARM_PULSE_RELEASE_SECONDS;

      oscillator.frequency.setValueAtTime(freq, onStart);
      pulseGain.gain.setValueAtTime(0, onStart);
      pulseGain.gain.linearRampToValueAtTime(ALARM_PEAK_GAIN, peakTime);
      pulseGain.gain.setValueAtTime(ALARM_PEAK_GAIN, releaseStart);
      pulseGain.gain.linearRampToValueAtTime(0, releaseEnd);

      pulseIndex += 1;
      nextPulseTime = onStart + ALARM_PULSE_PERIOD_SECONDS;
    }
  }

  // `onMaxDurationReached` is called once if the 2-minute cap is what ended
  // the ring (not a manual stop()) - AppView uses this to avoid instantly
  // restarting it next frame while the underlying condition is still true.
  function start({ onMaxDurationReached } = {}) {
    if (ringing) return;
    ringing = true;
    pulseIndex = 0;

    oscillator = audioContext.createOscillator();
    pulseGain = audioContext.createGain();
    envelopeGain = audioContext.createGain();
    lowpass = audioContext.createBiquadFilter();

    oscillator.type = ALARM_WAVEFORM;
    lowpass.type = "lowpass";
    lowpass.frequency.value = ALARM_LOWPASS_FREQUENCY_HZ;

    oscillator.connect(pulseGain);
    pulseGain.connect(envelopeGain);
    envelopeGain.connect(lowpass);
    lowpass.connect(masterGain);

    const startTime = audioContext.currentTime;
    envelopeGain.gain.setValueAtTime(0, startTime);
    envelopeGain.gain.linearRampToValueAtTime(1, startTime + ALARM_RAMP_UP_SECONDS);

    nextPulseTime = startTime;
    scheduleUpcomingPulses();
    oscillator.start(startTime);

    schedulerIntervalId = setInterval(scheduleUpcomingPulses, ALARM_SCHEDULER_INTERVAL_MS);

    if (navigator.vibrate) {
      navigator.vibrate(ALARM_VIBRATE_PATTERN_MS);
      vibrateIntervalId = setInterval(() => {
        navigator.vibrate(ALARM_VIBRATE_PATTERN_MS);
      }, ALARM_PULSE_PERIOD_SECONDS * 1000);
    }

    maxDurationTimeoutId = setTimeout(() => {
      stop();
      onMaxDurationReached?.();
    }, ALARM_MAX_RING_SECONDS * 1000);
  }

  // Idempotent - safe to call even when not ringing (e.g. unconditionally
  // from an unmount/cleanup path). Ramps down quickly from whatever the
  // CURRENT gain actually is (correct even mid-pulse), so there's never an
  // audible click, then frees every node once the oscillator actually stops.
  function stop() {
    if (!ringing) return;
    ringing = false;

    clearInterval(schedulerIntervalId);
    clearInterval(vibrateIntervalId);
    clearTimeout(maxDurationTimeoutId);
    schedulerIntervalId = null;
    vibrateIntervalId = null;
    maxDurationTimeoutId = null;

    if (navigator.vibrate) navigator.vibrate(0);

    const now = audioContext.currentTime;
    const stopTime = now + ALARM_STOP_RAMP_SECONDS;
    pulseGain.gain.cancelScheduledValues(now);
    envelopeGain.gain.cancelScheduledValues(now);
    envelopeGain.gain.setValueAtTime(envelopeGain.gain.value, now);
    envelopeGain.gain.linearRampToValueAtTime(0, stopTime);

    const nodesToFree = [oscillator, pulseGain, envelopeGain, lowpass];
    oscillator.stop(stopTime);
    oscillator.onended = () => {
      nodesToFree.forEach((node) => node.disconnect());
    };

    oscillator = null;
    pulseGain = null;
    envelopeGain = null;
    lowpass = null;
  }

  function isRinging() {
    return ringing;
  }

  // Silences the ring's overall gain (e.g. while a voice alert speaks over
  // it - see createVoiceAnnouncer's onSpeakStart/onSpeakEnd in AppView.jsx),
  // then `unmute` ramps it back to full - the voice and the siren take
  // turns, never overlapping, both always at full volume (no ducking to a
  // partial level). Both just ramp the same envelopeGain node start()/
  // stop() already use for the ring's own fade-in/out, so the siren's
  // per-pulse pattern (pulseGain, scheduled separately by
  // scheduleUpcomingPulses's own interval) keeps running untouched
  // underneath - pulses stay in cadence while muted, so unmute() resumes
  // exactly in sync instead of restarting. isRinging() still reports true
  // while muted - the ring episode itself hasn't stopped, only its audible
  // output has. No-op if nothing is currently ringing (envelopeGain is null
  // between rings), so callers never need to check isRinging() first.
  const MUTE_RAMP_SECONDS = 0.05; // just long enough to avoid an audible click

  function mute() {
    if (!envelopeGain) return;
    const now = audioContext.currentTime;
    envelopeGain.gain.cancelScheduledValues(now);
    envelopeGain.gain.setValueAtTime(envelopeGain.gain.value, now);
    envelopeGain.gain.linearRampToValueAtTime(0, now + MUTE_RAMP_SECONDS);
  }

  function unmute() {
    if (!envelopeGain) return;
    const now = audioContext.currentTime;
    envelopeGain.gain.cancelScheduledValues(now);
    envelopeGain.gain.setValueAtTime(envelopeGain.gain.value, now);
    envelopeGain.gain.linearRampToValueAtTime(1, now + MUTE_RAMP_SECONDS);
  }

  return { start, stop, isRinging, mute, unmute };
}

// ---------------------------------------------------------------------------
// The start/stop decision (pure - no timers, refs, or audio in here)
// ---------------------------------------------------------------------------

// Called once per detection frame (see AppView.jsx's detectFrame) with the
// current fatigue/microsleep/recovery state plus the alarm's own current
// (isRinging) and sticky (ringingForMicrosleep/silenced) state, and returns
// what to do plus the next values for those two sticky flags - the caller
// just stores them back into its refs and acts on `action`. Kept pure so
// the exact rules (especially the two different stop conditions) can be
// unit-tested directly, with no AudioContext or React involved.
export function decideAlarmAction({
  fatigueState, // "Alert" | "Mild fatigue" | "High fatigue"
  microsleepActive,
  eyesOpenDurationMs,
  isRinging,
  ringingForMicrosleep, // sticky: was a microsleep part of this ring episode
  silenced, // sticky: did the user/app explicitly silence this episode
  soundEnabled,
  isSnoozed,
}) {
  // Condition (b): the episode is over the moment the state drops below
  // High - stop if still ringing, and reset both sticky flags so a FRESH
  // High-fatigue episode later starts with a clean slate.
  if (fatigueState !== "High fatigue") {
    return {
      action: isRinging ? "stop" : "none",
      ringingForMicrosleep: false,
      silenced: false,
    };
  }

  // Still "High fatigue" from here on. Latches true for the rest of this
  // ring episode the moment a microsleep is seen, even if it began after
  // the ring already started for score reasons alone.
  const nextRingingForMicrosleep = ringingForMicrosleep || microsleepActive;

  if (!isRinging) {
    if (!silenced && soundEnabled && !isSnoozed) {
      return { action: "start", ringingForMicrosleep: microsleepActive, silenced };
    }
    return { action: "none", ringingForMicrosleep: nextRingingForMicrosleep, silenced };
  }

  // Condition (a): already ringing because of a microsleep (at some point
  // during this episode) - once the eyes have been open continuously for
  // EYES_RECOVERED_MS, stop early, even if the (slower-moving) smoothed
  // fatigue score hasn't dropped below High yet.
  if (nextRingingForMicrosleep && !microsleepActive && eyesOpenDurationMs >= EYES_RECOVERED_MS) {
    return { action: "stop", ringingForMicrosleep: false, silenced };
  }

  return { action: "none", ringingForMicrosleep: nextRingingForMicrosleep, silenced };
}
