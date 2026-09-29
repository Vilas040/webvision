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
// frames and then rises back above it. Also keeps a rolling log of blink timestamps
// so blinks-per-minute can be derived from a trailing 60s window.
export function createBlinkDetector({
  threshold = EAR_THRESHOLD,
  minConsecutiveFrames = MIN_CONSECUTIVE_FRAMES,
} = {}) {
  let framesBelowThreshold = 0;
  let blinkCount = 0;
  const blinkTimestamps = [];

  return {
    // Returns true if this call just completed a blink.
    update(ear, timestampMs) {
      if (ear < threshold) {
        framesBelowThreshold += 1;
        return false;
      }

      const completedBlink = framesBelowThreshold >= minConsecutiveFrames;
      if (completedBlink) {
        blinkCount += 1;
        blinkTimestamps.push(timestampMs);
      }
      framesBelowThreshold = 0;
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
  };
}
