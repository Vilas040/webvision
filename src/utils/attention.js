// Distraction / attention detection: tracks whether the user is looking
// away from the screen (yaw/pitch sustained past a threshold) or has left
// the frame entirely ("away"). Pure logic only, no DOM dependencies - same
// factory-function-holding-private-state pattern as createHeadNodDetector/
// createPerclosTracker in fatigue.js/fatigueScore.js.
//
// This module holds NO baseline itself - callers pass already
// baseline-relative angles (yawOffsetDeg, pitchDropDeg). That keeps this
// detector trivially testable (feed it degrees-off-baseline directly) and
// keeps all baseline/fallback-to-0 logic at the call site, same as the
// pitch-pause check in AppView.jsx.

// Sustained yaw beyond this (either direction) counts as "looking away".
export const YAW_ENTER_DEG = 25;
// Hysteresis: must drop back under this (not all the way to 0) to exit -
// ~5 degrees inside ENTER, so a reading that hovers right at the threshold
// doesn't flicker in and out every frame.
export const YAW_EXIT_DEG = 20;

// Sustained downward pitch beyond this (e.g. looking at a phone in the lap)
// counts as "looking away".
export const PITCH_DOWN_ENTER_DEG = 20;
// Hysteresis exit threshold for pitch, same ~5 degree gap as yaw above.
export const PITCH_DOWN_EXIT_DEG = 15;

// How long the enter condition must hold CONTINUOUSLY before it counts as
// "Distracted" - this is what tells a brief nod/glance apart from someone
// actually looking away. The sustain timer resets the instant the angle
// dips back under the enter threshold, so nothing shorter than this can
// ever trigger a transition.
export const DISTRACTION_SUSTAIN_MS = 3000;

// How long with no face detected before counting as "Away".
export const AWAY_SUSTAIN_MS = 3000;

// Short moving-average window applied to the raw per-frame angles before
// thresholding, so one noisy frame can't flip the state on its own.
export const SMOOTHING_WINDOW_MS = 500;

// Keeps a short, time-windowed moving average of recent {t, v} samples.
// Time-based (not frame-count-based) so it behaves the same regardless of
// the camera's actual frame rate.
function createMovingAverage(windowMs) {
  const samples = [];
  return {
    push(t, v) {
      samples.push({ t, v });
      while (samples.length > 0 && t - samples[0].t > windowMs) {
        samples.shift();
      }
      let sum = 0;
      for (const s of samples) sum += s.v;
      return sum / samples.length;
    },
    reset() {
      samples.length = 0;
    },
  };
}

// Stateful factory tracking the user's attention status over time.
// `update({ yawOffsetDeg, pitchDropDeg, faceDetected, nowMs })` should be
// called once per frame:
//   - yawOffsetDeg: current yaw minus the calibrated baseline yaw (either
//     sign - this detector takes the absolute value itself).
//   - pitchDropDeg: baseline pitch minus current pitch (positive = looking
//     down), the same sign convention as the existing head-nod detector.
//   - faceDetected: whether a face was found this frame. When false,
//     yawOffsetDeg/pitchDropDeg are ignored.
//   - nowMs: a monotonic timestamp (performance.now()-style).
//
// Returns { status, justEnteredDistracted, justEnteredAway, justExited }.
export function createDistractionDetector({
  yawEnterDeg = YAW_ENTER_DEG,
  yawExitDeg = YAW_EXIT_DEG,
  pitchDownEnterDeg = PITCH_DOWN_ENTER_DEG,
  pitchDownExitDeg = PITCH_DOWN_EXIT_DEG,
  distractionSustainMs = DISTRACTION_SUSTAIN_MS,
  awaySustainMs = AWAY_SUSTAIN_MS,
  smoothingWindowMs = SMOOTHING_WINDOW_MS,
} = {}) {
  let status = "focused"; // "focused" | "distracted" | "away"
  const yawAverage = createMovingAverage(smoothingWindowMs);
  const pitchAverage = createMovingAverage(smoothingWindowMs);
  let overSince = null; // when the enter condition started holding continuously
  let noFaceSince = null;

  return {
    update({ yawOffsetDeg = 0, pitchDropDeg = 0, faceDetected, nowMs }) {
      let justEnteredDistracted = false;
      let justEnteredAway = false;
      let justExited = false;

      if (!faceDetected) {
        // Can't measure a pose with no face - freeze the pose-based state
        // (don't let stale smoothed values or the sustain timer carry
        // forward once a face is found again).
        overSince = null;
        yawAverage.reset();
        pitchAverage.reset();

        if (noFaceSince === null) noFaceSince = nowMs;
        if (status !== "away" && nowMs - noFaceSince >= awaySustainMs) {
          status = "away";
          justEnteredAway = true;
        }
        return { status, justEnteredDistracted, justEnteredAway, justExited };
      }

      noFaceSince = null;
      if (status === "away") {
        status = "focused";
        justExited = true;
      }

      const smoothedYaw = yawAverage.push(nowMs, Math.abs(yawOffsetDeg));
      const smoothedPitchDrop = pitchAverage.push(nowMs, pitchDropDeg);

      const enter = smoothedYaw > yawEnterDeg || smoothedPitchDrop > pitchDownEnterDeg;
      const exit = smoothedYaw < yawExitDeg && smoothedPitchDrop < pitchDownExitDeg;

      if (status === "distracted") {
        if (exit) {
          status = "focused";
          justExited = true;
          overSince = null;
        }
      } else if (enter) {
        if (overSince === null) overSince = nowMs;
        if (nowMs - overSince >= distractionSustainMs) {
          status = "distracted";
          justEnteredDistracted = true;
          overSince = null;
        }
      } else {
        overSince = null;
      }

      return { status, justEnteredDistracted, justEnteredAway, justExited };
    },

    getStatus() {
      return status;
    },
  };
}
