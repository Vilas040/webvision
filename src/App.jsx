import { useEffect, useRef, useState } from "react";
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import {
  calculateAverageEAR,
  createBlinkDetector,
  EAR_THRESHOLD,
  calculateMouthAspectRatio,
  createYawnDetector,
  MAR_THRESHOLD,
  computeHeadPose,
  createHeadNodDetector,
} from "./utils/fatigue.js";
import {
  createCalibrationSession,
  createPerclosTracker,
  createMicrosleepTracker,
  computeRawFatigueScore,
  applyEma,
  getFatigueState,
  HEAD_PITCH_PAUSE_DEG,
  FATIGUE_EVENT_WINDOW_MS,
  CALIBRATION_EAR_THRESHOLD_RATIO,
} from "./utils/fatigueScore.js";

// Where MediaPipe's face landmark model file lives.
// This is Google's own public model, so we can just point at it directly
// instead of downloading and shipping it ourselves.
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

// Colors for the fatigue score bar, keyed to the three states from
// getFatigueState() in utils/fatigueScore.js.
const STATE_COLORS = {
  Alert: "#2e7d32",
  "Mild fatigue": "#f9a825",
  "High fatigue": "#c62828",
};

export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [status, setStatus] = useState("Starting camera...");
  const [ear, setEar] = useState(0);
  const [blinkCount, setBlinkCount] = useState(0);
  const [blinksPerMinute, setBlinksPerMinute] = useState(0);
  const [mar, setMar] = useState(0);
  const [yawnCount, setYawnCount] = useState(0);
  const [pitch, setPitch] = useState(0);
  const [nodCount, setNodCount] = useState(0);

  // --- Milestone 6 display state ---
  const [faceDetected, setFaceDetected] = useState(false);
  const [perclos, setPerclos] = useState(0);
  const [microsleepActive, setMicrosleepActive] = useState(false);
  const [fatigueScore, setFatigueScore] = useState(0);
  const [fatigueState, setFatigueState] = useState("Alert");
  // 'idle' -> 'running' -> 'done'. Kept in state purely to re-render the
  // calibration button/countdown; the detection loop reads calibrationStatusRef
  // instead (see note on that ref below).
  const [calibrationStatus, setCalibrationStatus] = useState("idle");
  const [calibrationSecondsLeft, setCalibrationSecondsLeft] = useState(0);

  // --- Detector/tracker instances, created once and mutated in place ---
  // These live in refs (not useState) because:
  //   1. detectFrame() runs inside a requestAnimationFrame loop started by an
  //      effect with an empty dependency array, so it only "sees" state values
  //      from the render it was created in - refs avoid that staleness.
  //   2. The "Start Calibration" button (a plain onClick handler) needs to be
  //      able to rebuild blinkDetector/headNodDetector with calibrated values,
  //      and refs let it do that without re-running the whole detection effect.
  const blinkDetectorRef = useRef(createBlinkDetector());
  const yawnDetectorRef = useRef(createYawnDetector());
  const headNodDetectorRef = useRef(createHeadNodDetector());
  const perclosTrackerRef = useRef(createPerclosTracker());
  const microsleepTrackerRef = useRef(createMicrosleepTracker());
  const calibrationSessionRef = useRef(null);
  const calibrationStatusRef = useRef("idle"); // source of truth read inside detectFrame
  // Current eye-closed threshold. Starts at the library default and becomes
  // 0.7 * baseline EAR once calibration finishes (CALIBRATION_EAR_THRESHOLD_RATIO).
  const earThresholdRef = useRef(EAR_THRESHOLD);
  // Manually-set pitch baseline from calibration, if any. Until calibration
  // runs, we fall back to headNodDetector's own auto-calibrated baseline.
  const manualPitchBaselineRef = useRef(null);
  // Holds the previous smoothed fatigue score between frames (EMA state).
  const fatigueScoreRef = useRef(0);
  // Current microsleep flag, read synchronously within the same frame it's
  // computed (the setMicrosleepActive state setter is async, so it can't be
  // read back later in the same detectFrame() call).
  const microsleepActiveRef = useRef(false);

  // --- Effect 1: turn the webcam on (unchanged from before) ---
  useEffect(() => {
    let stream = null;
    let cancelled = false;

    async function startCamera() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: "user" },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        videoRef.current.srcObject = stream;
        setStatus("Camera is on");
      } catch (err) {
        setStatus("Could not access camera: " + err.message);
      }
    }

    startCamera();

    // cleanup: turn the camera off when the page closes
    return () => {
      cancelled = true;
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // --- Effect 2: load the face landmark model and start detecting ---
  useEffect(() => {
    let faceLandmarker = null;
    let animationFrameId = null;
    let cancelled = false;
    // Throttles the temporary pitch console.log to once per second (see below).
    let lastPitchLogTime = 0;

    async function setupFaceLandmarker() {
      // FilesetResolver downloads the WASM files that MediaPipe needs
      // to actually run the AI model inside the browser.
      const filesetResolver = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
      );

      // Create the face landmark detector itself. "VIDEO" mode tells it
      // to expect a continuous stream of frames (as opposed to single images).
      faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
        baseOptions: {
          modelAssetPath: MODEL_URL,
        },
        runningMode: "VIDEO",
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
      });

      if (cancelled) {
        faceLandmarker.close();
        return;
      }

      // Once the model is ready, start the detect-and-draw loop.
      detectFrame();
    }

    function detectFrame() {
      const video = videoRef.current;
      const canvas = canvasRef.current;

      // If the video isn't actually playing yet, just try again next frame.
      if (!video || video.readyState < 2) {
        animationFrameId = requestAnimationFrame(detectFrame);
        return;
      }

      // Make the canvas the same pixel size as the video, so the landmark
      // coordinates (which are 0-1 fractions of the video size) line up.
      if (canvas.width !== video.videoWidth) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }

      // Run the model on the current video frame. `performance.now()` gives
      // it a timestamp so it knows this frame comes after the last one.
      const result = faceLandmarker.detectForVideo(video, performance.now());

      // Draw the landmarks on top of the video.
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (result.faceLandmarks.length > 0) {
        const landmarks = result.faceLandmarks[0]; // landmarks of the first (only) face
        ctx.fillStyle = "#00ff00";
        for (const point of landmarks) {
          // point.x and point.y are fractions (0 to 1) of the video size,
          // so multiply by canvas size to get actual pixel positions.
          const x = point.x * canvas.width;
          const y = point.y * canvas.height;
          ctx.beginPath();
          ctx.arc(x, y, 1.5, 0, 2 * Math.PI);
          ctx.fill();
        }

        const now = performance.now();

        // Raw EAR/MAR for this frame (always computed/displayed, regardless
        // of calibration or pause state below).
        const avgEAR = calculateAverageEAR(landmarks, canvas.width, canvas.height);
        const avgMAR = calculateMouthAspectRatio(landmarks, canvas.width, canvas.height);
        setEar(avgEAR);
        setMar(avgMAR);

        // Head pose / pitch (needed below for both nod detection and the
        // "looking down" pause check, so compute it before anything else).
        let currentPitch = null;
        if (result.facialTransformationMatrixes.length > 0) {
          const headPose = computeHeadPose(result.facialTransformationMatrixes[0]);
          currentPitch = headPose.pitch;
          // TEMPORARY: verify which direction pitch moves when tilting the head down.
          // See the sign-direction comment on computeHeadPose in fatigue.js for how to
          // flip it if "down" turns out to increase pitch instead of decreasing it.
          if (now - lastPitchLogTime >= 1000) {
            lastPitchLogTime = now;
            console.log(`[pitch check] pitch=${currentPitch.toFixed(1)}deg`);
          }
          headNodDetectorRef.current.update(currentPitch, now);
          setPitch(currentPitch);
          setNodCount(headNodDetectorRef.current.getNodCount());
        }

        // --- Calibration: feed samples while running, apply results once done ---
        if (calibrationStatusRef.current === "running" && currentPitch !== null) {
          const { remainingMs, isDone } = calibrationSessionRef.current.update(
            avgEAR,
            avgMAR,
            currentPitch,
            now
          );
          setCalibrationSecondsLeft(Math.ceil(remainingMs / 1000));

          if (isDone) {
            const { baselineEAR, baselinePitch } = calibrationSessionRef.current.getResults();
            const newThreshold = baselineEAR * CALIBRATION_EAR_THRESHOLD_RATIO;

            earThresholdRef.current = newThreshold;
            manualPitchBaselineRef.current = baselinePitch;

            // Rebuild the detectors that depend on the calibrated values.
            blinkDetectorRef.current = createBlinkDetector({ threshold: newThreshold });
            headNodDetectorRef.current = createHeadNodDetector({ initialBaseline: baselinePitch });
            perclosTrackerRef.current = createPerclosTracker();
            microsleepTrackerRef.current = createMicrosleepTracker();
            fatigueScoreRef.current = 0;

            setBlinkCount(0);
            setNodCount(0);

            calibrationStatusRef.current = "done";
            setCalibrationStatus("done");
          }
        }

        // --- Pause condition: don't trust EAR while looking away or yawning ---
        const pitchBaseline =
          manualPitchBaselineRef.current !== null
            ? manualPitchBaselineRef.current
            : headNodDetectorRef.current.getBaseline();
        const isPitchOff =
          currentPitch !== null &&
          pitchBaseline !== null &&
          Math.abs(currentPitch - pitchBaseline) > HEAD_PITCH_PAUSE_DEG;
        const isYawning = avgMAR > MAR_THRESHOLD;
        const isPaused = isPitchOff || isYawning;

        // Yawn detection always runs (it's what defines isYawning above, and
        // yawns should still be counted/feed the fatigue score either way).
        yawnDetectorRef.current.update(avgMAR, now);
        setYawnCount(yawnDetectorRef.current.getYawnCount());

        if (!isPaused) {
          blinkDetectorRef.current.update(avgEAR, now);
          const isClosed = avgEAR < earThresholdRef.current;
          perclosTrackerRef.current.update(isClosed, now);
          microsleepActiveRef.current = microsleepTrackerRef.current.update(isClosed, now);
          setMicrosleepActive(microsleepActiveRef.current);
        }
        setBlinkCount(blinkDetectorRef.current.getBlinkCount());
        setBlinksPerMinute(blinkDetectorRef.current.getBlinksPerMinute(now));

        // --- Fatigue score: PERCLOS + recent yawns + recent nods, smoothed ---
        const currentPerclos = perclosTrackerRef.current.getPerclos();
        const yawnsInWindow = yawnDetectorRef.current.getYawnsInWindow(now, FATIGUE_EVENT_WINDOW_MS);
        const nodsInWindow = headNodDetectorRef.current.getNodsInWindow(now, FATIGUE_EVENT_WINDOW_MS);
        const rawScore = computeRawFatigueScore({
          perclos: currentPerclos,
          yawnsInWindow,
          nodsInWindow,
        });
        const smoothedScore = applyEma(fatigueScoreRef.current, rawScore);
        fatigueScoreRef.current = smoothedScore;

        setPerclos(currentPerclos);
        setFatigueScore(smoothedScore);
        setFatigueState(getFatigueState(smoothedScore, microsleepActiveRef.current));
        setFaceDetected(true);
      } else {
        // No face this frame: don't update the fatigue score, just flag it.
        setFaceDetected(false);
      }

      // Schedule the next frame, keeping the loop going.
      animationFrameId = requestAnimationFrame(detectFrame);
    }

    setupFaceLandmarker();

    // cleanup: stop the loop and free the model when the page closes
    return () => {
      cancelled = true;
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      if (faceLandmarker) faceLandmarker.close();
    };
  }, []);

  function handleStartCalibration() {
    calibrationSessionRef.current = createCalibrationSession();
    calibrationStatusRef.current = "running";
    setCalibrationStatus("running");
  }

  const scorePercent = Math.round(fatigueScore);
  const barColor = STATE_COLORS[fatigueState] ?? STATE_COLORS.Alert;

  return (
    <div style={{ textAlign: "center", padding: 20 }}>
      <h1>WebVision</h1>

      {/* This wrapper lets us stack the canvas exactly on top of the video */}
      <div style={{ position: "relative", display: "inline-block" }}>
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          style={{ width: 640, maxWidth: "100%", borderRadius: 8, transform: "scaleX(-1)" }}
        />
        {/* The canvas is drawn on top of the video, mirrored the same way,
            so the green dots line up with the face in the video. */}
        <canvas
          ref={canvasRef}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            transform: "scaleX(-1)",
            pointerEvents: "none",
          }}
        />
      </div>

      <p>{status}</p>

      <div style={{ margin: "16px 0" }}>
        <button
          onClick={handleStartCalibration}
          disabled={calibrationStatus === "running"}
          style={{ padding: "8px 16px", fontSize: 14, cursor: "pointer" }}
        >
          {calibrationStatus === "running"
            ? `Calibrating... ${calibrationSecondsLeft}s`
            : calibrationStatus === "done"
            ? "Recalibrate"
            : "Start Calibration"}
        </button>
      </div>

      {/* Fatigue score + PERCLOS. Frozen (not updating) whenever no face is
          detected, per the "pause the score" requirement. */}
      <div style={{ maxWidth: 480, margin: "0 auto 20px" }}>
        {!faceDetected ? (
          <p style={{ fontWeight: "bold", color: "#c62828" }}>No face detected</p>
        ) : (
          <>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 14,
                marginBottom: 4,
              }}
            >
              <span>
                Fatigue: <strong style={{ color: barColor }}>{fatigueState}</strong>
              </span>
              <span>{scorePercent} / 100</span>
            </div>
            <div
              style={{
                height: 16,
                background: "#e0e0e0",
                borderRadius: 8,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  height: "100%",
                  width: `${scorePercent}%`,
                  background: barColor,
                  transition: "width 0.3s ease, background 0.3s ease",
                }}
              />
            </div>
            <p style={{ fontSize: 13, marginTop: 6 }}>
              PERCLOS: {perclos.toFixed(1)}%
              {microsleepActive && (
                <span style={{ color: "#c62828", fontWeight: "bold", marginLeft: 12 }}>
                  Microsleep!
                </span>
              )}
            </p>
          </>
        )}
      </div>

      <div style={{ display: "flex", justifyContent: "center", gap: 24, flexWrap: "wrap" }}>
        <p>EAR: {ear.toFixed(3)}</p>
        <p>Blinks: {blinkCount}</p>
        <p>Blinks/min: {blinksPerMinute}</p>
        <p>MAR: {mar.toFixed(3)}</p>
        <p>Yawns: {yawnCount}</p>
        <p>Pitch: {pitch.toFixed(1)}&deg;</p>
        <p>Nods: {nodCount}</p>
      </div>
    </div>
  );
}
