// The microsleep alarm's repeating cadence: speak "Wake up!" -> two sharp
// beeps -> speak "Wake up!" -> two beeps -> ... for as long as the loop is
// active. A standalone, dependency-injected factory (same "factory function
// holding private state" convention as createAlarmController/
// createVoiceAnnouncer) so it's unit-testable with fakes, with no
// AudioContext/speechSynthesis/React of its own - see AppView.jsx for how
// the real `speak`/`playBeeps`/`mute`/`unmute` are wired in.
//
// The underlying siren (via `mute`/`unmute`) is silenced for the WHOLE loop,
// not toggled per cycle - this cadence fully replaces the continuous siren
// tone for as long as a microsleep is driving the alarm, rather than the
// siren briefly resuming between each beep-pair and the next utterance.

// Chrome/Edge sometimes never fire SpeechSynthesisUtterance's onend - this
// fallback advances the loop anyway if it doesn't show up in time.
export const WAKE_UP_ONEND_FALLBACK_MS = 1500;
const BEEP_TO_NEXT_SPEECH_MS = 400;

export function createWakeUpLoop({ speak, playBeeps, mute, unmute }) {
  let active = false;
  let fallbackTimeoutId = null;
  let nextStepTimeoutId = null;

  function step() {
    if (!active) return;

    let settled = false;
    const advance = () => {
      // Guards onend firing AFTER the fallback timeout already advanced -
      // without this, a late onend would double-fire the beeps.
      if (settled) return;
      settled = true;
      clearTimeout(fallbackTimeoutId);
      playBeeps(() => {
        if (!active) return;
        nextStepTimeoutId = setTimeout(step, BEEP_TO_NEXT_SPEECH_MS);
      });
    };

    speak({ onEnd: advance });
    fallbackTimeoutId = setTimeout(advance, WAKE_UP_ONEND_FALLBACK_MS);
  }

  return {
    start() {
      if (active) return;
      active = true;
      mute();
      step();
    },
    // Idempotent - safe to call even when not active (e.g. unconditionally
    // from Silence/eyes-reopened/the 2-minute cap). Stops immediately: no
    // further speak/beep calls happen after this returns.
    stop() {
      if (!active) {
        return;
      }
      active = false;
      clearTimeout(fallbackTimeoutId);
      clearTimeout(nextStepTimeoutId);
      unmute();
    },
    isActive() {
      return active;
    },
  };
}
