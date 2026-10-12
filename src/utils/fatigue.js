// Eye Aspect Ratio (EAR) and blink detection, computed from MediaPipe FaceLandmarker
// landmarks. Pure logic only - no DOM/React dependencies - so it stays easy to test
// and reuse outside the video-rendering loop in App.jsx.

// Six-point landmark sets for EAR, ordered [outer corner, top-1, top-2, inner corner,
// bottom-1, bottom-2] to match the standard EAR formula below.
export const RIGHT_EYE_INDICES = [33, 160, 158, 133, 153, 144];
export const LEFT_EYE_INDICES = [362, 385, 387, 263, 373, 380];

// EAR drops sharply (well below ~0.2 for most faces) when an eye closes. Kept as a
// constant so it's easy to retune without hunting through the detector logic.
export const EAR_THRESHOLD = 0.2;

// EAR must stay below the threshold for at least this many consecutive frames before
// rising again, so a single noisy/jittery frame doesn't get counted as a blink.
export const MIN_CONSECUTIVE_FRAMES = 2;

// A closure at or above this length is a long closure/microsleep (see
// fatigueScore.js's MICROSLEEP_MIN_DURATION_MS), not a blink - excluded from blinkCount
// and every blink-duration stat built on top of it, so they all agree with each other.
export const MAX_BLINK_DURATION_MS = 1000;

// Straight-line distance between two {x, y} pixel points.
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// MediaPipe landmarks are normalized to 0-1 relative to the video frame; convert to
// actual pixel coordinates using the video's rendered width/height.
function toPixelPoint(landmark, videoWidth, videoHeight) {
  return { x: landmark.x * videoWidth, y: landmark.y * videoHeight };
}

// EAR = (‖p2-p6‖ + ‖p3-p5‖) / (2 * ‖p1-p4‖) - the two vertical eyelid distances
// averaged, relative to the horizontal eye width. Open eyes give a larger ratio;
// closed eyes collapse the vertical distances toward zero.
export function calculateEyeAspectRatio(landmarks, eyeIndices, videoWidth, videoHeight) {
  const [p1, p2, p3, p4, p5, p6] = eyeIndices.map((index) =>
    toPixelPoint(landmarks[index], videoWidth, videoHeight)
  );

  const verticalA = distance(p2, p6);
  const verticalB = distance(p3, p5);
  const horizontal = distance(p1, p4);

  return (verticalA + verticalB) / (2 * horizontal);
}

// Average EAR across both eyes for one face's landmarks - smooths out per-eye noise
// and asymmetric blinks/winks.
export function calculateAverageEAR(landmarks, videoWidth, videoHeight) {
  const rightEAR = calculateEyeAspectRatio(landmarks, RIGHT_EYE_INDICES, videoWidth, videoHeight);
  const leftEAR = calculateEyeAspectRatio(landmarks, LEFT_EYE_INDICES, videoWidth, videoHeight);
  return (rightEAR + leftEAR) / 2;
}

// Stateful blink tracker. Call `update(ear, timestampMs)` once per frame; it counts a
// blink whenever EAR dips below the threshold for at least `minConsecutiveFrames`
// frames and then rises back above it within MAX_BLINK_DURATION_MS (a longer closure is
// a long closure/microsleep, not a blink - see MAX_BLINK_DURATION_MS above). Also keeps
// a rolling log of blink timestamps so blinks-per-minute can be derived from a trailing
// 60s window.
export function createBlinkDetector({
  threshold = EAR_THRESHOLD,
  minConsecutiveFrames = MIN_CONSECUTIVE_FRAMES,
} = {}) {
  let framesBelowThreshold = 0;
  let blinkCount = 0;
  const blinkTimestamps = [];
  let closedSinceMs = null; // timestamp of the first frame below threshold this closure
  let lastBlinkDurationMs = null; // duration of the most recently completed blink

  return {
    // Returns true if this call just completed a blink.
    update(ear, timestampMs) {
      if (ear < threshold) {
        if (framesBelowThreshold === 0) {
          closedSinceMs = timestampMs;
        }
        framesBelowThreshold += 1;
        return false;
      }

      const durationMs = closedSinceMs !== null ? timestampMs - closedSinceMs : null;
      const completedBlink =
        framesBelowThreshold >= minConsecutiveFrames &&
        durationMs !== null &&
        durationMs <= MAX_BLINK_DURATION_MS;
      if (completedBlink) {
        blinkCount += 1;
        blinkTimestamps.push(timestampMs);
        lastBlinkDurationMs = durationMs;
      }
      framesBelowThreshold = 0;
      closedSinceMs = null;
      return completedBlink;
    },

    getBlinkCount() {
      return blinkCount;
    },

    // Blinks in the trailing 60s window - a 60s count already doubles as a per-minute
    // rate, so no extra scaling is needed. Also prunes older timestamps as a side effect.
    getBlinksPerMinute(nowMs) {
      const windowMs = 60_000;
      while (blinkTimestamps.length > 0 && nowMs - blinkTimestamps[0] > windowMs) {
        blinkTimestamps.shift();
      }
      return blinkTimestamps.length;
    },

    // Duration (ms) of the most recently completed blink, or null if none yet.
    getLastBlinkDurationMs() {
      return lastBlinkDurationMs;
    },
  };
}

// ---------------------------------------------------------------------------
// Mouth Aspect Ratio (MAR) and yawn detection
// ---------------------------------------------------------------------------

// Inner-lip landmarks used for MAR: a single vertical pair (top/bottom of the
// inner lip opening) over the horizontal mouth width (corner to corner).
export const MOUTH_INDICES = { top: 13, bottom: 14, left: 78, right: 308 };

// MAR rises well above this when the mouth opens wide (yawning); tune to taste.
export const MAR_THRESHOLD = 0.6;

// MAR must stay above the threshold continuously for at least this long before
// it's counted as a yawn (as opposed to talking/momentary mouth opening).
export const YAWN_MIN_DURATION_MS = 1500;

// MAR = vertical mouth opening / horizontal mouth width. Same shape as EAR, but
// with a single vertical pair since a yawn's mouth opening is well captured by
// the inner-lip top/bottom distance alone.
export function calculateMouthAspectRatio(landmarks, videoWidth, videoHeight) {
  const top = toPixelPoint(landmarks[MOUTH_INDICES.top], videoWidth, videoHeight);
  const bottom = toPixelPoint(landmarks[MOUTH_INDICES.bottom], videoWidth, videoHeight);
  const left = toPixelPoint(landmarks[MOUTH_INDICES.left], videoWidth, videoHeight);
  const right = toPixelPoint(landmarks[MOUTH_INDICES.right], videoWidth, videoHeight);

  const vertical = distance(top, bottom);
  const horizontal = distance(left, right);

  return vertical / horizontal;
}

// Stateful yawn tracker. Call `update(mar, timestampMs)` once per frame. Unlike
// blink detection (frame-count based), yawns are defined by a wall-clock
// duration, so this tracks timestamps directly rather than counting frames -
// that keeps the 1.5s threshold correct regardless of frame rate.
export function createYawnDetector({
  threshold = MAR_THRESHOLD,
  minDurationMs = YAWN_MIN_DURATION_MS,
} = {}) {
  let aboveSince = null; // timestamp when MAR most recently crossed above threshold
  let countedThisEpisode = false; // guards against counting the same yawn twice
  let yawnCount = 0;
  const yawnTimestamps = [];

  return {
    // Returns true if this call just completed (newly counted) a yawn.
    update(mar, timestampMs) {
      if (mar <= threshold) {
        aboveSince = null;
        countedThisEpisode = false;
        return false;
      }

      if (aboveSince === null) {
        aboveSince = timestampMs;
      }

      const sustainedMs = timestampMs - aboveSince;
      if (sustainedMs >= minDurationMs && !countedThisEpisode) {
        countedThisEpisode = true;
        yawnCount += 1;
        yawnTimestamps.push(timestampMs);
        return true;
      }
      return false;
    },

    getYawnCount() {
      return yawnCount;
    },

    // Number of yawns in the trailing `windowMs` window (e.g. 5 minutes for
    // the fatigue score). Also prunes older timestamps as a side effect.
    getYawnsInWindow(nowMs, windowMs) {
      while (yawnTimestamps.length > 0 && nowMs - yawnTimestamps[0] > windowMs) {
        yawnTimestamps.shift();
      }
      return yawnTimestamps.length;
    },
  };
}

// ---------------------------------------------------------------------------
// Head pose (pitch/yaw/roll) and nod detection
// ---------------------------------------------------------------------------

// How long (from the first frame) to sample pitch to establish the "upright"
// baseline. Assumes the user holds a roughly neutral head position at startup.
export const NOD_BASELINE_DURATION_MS = 3000;

// A nod is counted when pitch falls this many degrees below the baseline.
export const NOD_PITCH_DROP_DEG = 15;

// The pitch drop must be sustained for at least this long to count as a
// deliberate nod rather than a brief glance down.
export const NOD_MIN_DURATION_MS = 1000;

// MediaPipe's facial transformation matrix is a 4x4 rigid transform (rotation +
// translation) stored column-major in `matrix.data` (a flat array), i.e.
// element (row, col) lives at `data[col * rows + row]`.
function matrixAt(matrix, row, col) {
  return matrix.data[col * matrix.rows + row];
}

// Decomposes the rotation part of the facial transformation matrix into
// pitch/yaw/roll (degrees), assuming the composition R = Ry(yaw) * Rx(pitch) *
// Rz(roll) - a standard convention for head pose (Y = up/yaw, X = right/pitch,
// Z = forward/roll). Working through that matrix product gives closed-form
// extraction formulas:
//   pitch = asin(-R[1][2])
//   yaw   = atan2(R[0][2], R[2][2])
//   roll  = atan2(R[1][0], R[1][1])
//
// IMPORTANT: whether "pitch decreases" or "pitch increases" corresponds to
// tilting the head down depends on the exact axis convention of MediaPipe's
// canonical face model, which isn't guaranteed by the formula alone. Verify
// this against the temporary console.log in App.jsx: if pitch goes UP when
// tilting the head down (chin toward chest), negate the pitch value where
// it's read out of this function's result in App.jsx (e.g.
// `const pitch = -headPose.pitch;`) rather than changing this function.
export function computeHeadPose(matrix) {
  const r02 = matrixAt(matrix, 0, 2);
  const r12 = matrixAt(matrix, 1, 2);
  const r22 = matrixAt(matrix, 2, 2);
  const r10 = matrixAt(matrix, 1, 0);
  const r11 = matrixAt(matrix, 1, 1);

  const radToDeg = 180 / Math.PI;
  const pitch = Math.asin(-r12) * radToDeg;
  const yaw = Math.atan2(r02, r22) * radToDeg;
  const roll = Math.atan2(r10, r11) * radToDeg;

  return { pitch, yaw, roll };
}

// Stateful head-nod tracker. Call `update(pitch, timestampMs)` once per frame
// with pitch in degrees (from `computeHeadPose`). Spends the first
// `baselineDurationMs` collecting samples to establish a "neutral" baseline
// pitch, then counts a nod whenever pitch sustains a drop below that baseline
// for at least `minDurationMs` (same once-per-episode pattern as the yawn
// detector).
// `initialBaseline`, if provided, skips the automatic calibration window
// entirely and uses that value as the baseline from the first frame - lets a
// manual calibration flow (e.g. a "Start Calibration" button) override the
// automatic 3s-of-startup baseline.
export function createHeadNodDetector({
  baselineDurationMs = NOD_BASELINE_DURATION_MS,
  dropThresholdDeg = NOD_PITCH_DROP_DEG,
  minDurationMs = NOD_MIN_DURATION_MS,
  initialBaseline = null,
} = {}) {
  let calibrationStart = null;
  let calibrationSamples = [];
  let baseline = initialBaseline;

  let droppedSince = null; // timestamp when pitch most recently dropped below baseline - threshold
  let countedThisEpisode = false;
  let nodCount = 0;
  const nodTimestamps = [];

  return {
    // Returns true if this call just completed (newly counted) a nod.
    update(pitch, timestampMs) {
      if (baseline === null) {
        if (calibrationStart === null) {
          calibrationStart = timestampMs;
        }
        calibrationSamples.push(pitch);

        if (timestampMs - calibrationStart >= baselineDurationMs) {
          baseline = calibrationSamples.reduce((sum, p) => sum + p, 0) / calibrationSamples.length;
          calibrationSamples = [];
        }
        return false;
      }

      const drop = baseline - pitch;
      if (drop <= dropThresholdDeg) {
        droppedSince = null;
        countedThisEpisode = false;
        return false;
      }

      if (droppedSince === null) {
        droppedSince = timestampMs;
      }

      const sustainedMs = timestampMs - droppedSince;
      if (sustainedMs >= minDurationMs && !countedThisEpisode) {
        countedThisEpisode = true;
        nodCount += 1;
        nodTimestamps.push(timestampMs);
        return true;
      }
      return false;
    },

    // Null until the baseline calibration window has elapsed (or immediately
    // non-null if `initialBaseline` was provided).
    getBaseline() {
      return baseline;
    },

    getNodCount() {
      return nodCount;
    },

    // Number of nods in the trailing `windowMs` window (e.g. 5 minutes for
    // the fatigue score). Also prunes older timestamps as a side effect.
    getNodsInWindow(nowMs, windowMs) {
      while (nodTimestamps.length > 0 && nowMs - nodTimestamps[0] > windowMs) {
        nodTimestamps.shift();
      }
      return nodTimestamps.length;
    },
  };
}
