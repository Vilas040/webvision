import { useEffect, useRef, useState } from "react";
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { calculateAverageEAR, createBlinkDetector } from "./utils/fatigue.js";

// Where MediaPipe's face landmark model file lives.
// This is Google's own public model, so we can just point at it directly
// instead of downloading and shipping it ourselves.
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [status, setStatus] = useState("Starting camera...");
  const [ear, setEar] = useState(0);
  const [blinkCount, setBlinkCount] = useState(0);
  const [blinksPerMinute, setBlinksPerMinute] = useState(0);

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
    // Lives for the whole effect (i.e. the whole detection session), so blink state
    // persists frame to frame the same way faceLandmarker does.
    const blinkDetector = createBlinkDetector();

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

        // Feed this frame's landmarks into the EAR/blink logic (src/utils/fatigue.js)
        // and reflect the results in the UI.
        const now = performance.now();
        const avgEAR = calculateAverageEAR(landmarks, canvas.width, canvas.height);
        blinkDetector.update(avgEAR, now);
        setEar(avgEAR);
        setBlinkCount(blinkDetector.getBlinkCount());
        setBlinksPerMinute(blinkDetector.getBlinksPerMinute(now));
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

      <div style={{ display: "flex", justifyContent: "center", gap: 24 }}>
        <p>EAR: {ear.toFixed(3)}</p>
        <p>Blinks: {blinkCount}</p>
        <p>Blinks/min: {blinksPerMinute}</p>
      </div>
    </div>
  );
}
