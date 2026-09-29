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
import {
  createAlertCooldownTracker,
  createBreakSuggestionRotator,
  createMasterAudioChain,
  setMasterVolume,
  playMildAlert,
  playHighAlert,
  playMicrosleepAlert,
  playTestSound,
} from "./utils/alerts.js";

// localStorage keys for the settings saved between visits.
const SOUND_ENABLED_STORAGE_KEY = "webvision.soundEnabled";
const NOTIFICATIONS_ENABLED_STORAGE_KEY = "webvision.notificationsEnabled";
const ALERT_VOLUME_STORAGE_KEY = "webvision.alertVolume";
// Volume slider's starting position (70%) before the user has touched it.
const DEFAULT_ALERT_VOLUME = 0.7;

// Reads a "true"/"false" string setting back out of localStorage, falling
// back to `defaultValue` the first time (before the user has touched it).
function readStoredBoolean(key, defaultValue) {
  const raw = localStorage.getItem(key);
  return raw === null ? defaultValue : raw === "true";
}

// Reads a numeric setting (the volume slider) back out of localStorage.
function readStoredNumber(key, defaultValue) {
  const raw = localStorage.getItem(key);
  const parsed = raw === null ? NaN : parseFloat(raw);
  return Number.isNaN(parsed) ? defaultValue : parsed;
}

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

  // --- Milestone 7 alert state ---
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState(() =>
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );
  const [soundEnabled, setSoundEnabled] = useState(() =>
    readStoredBoolean(SOUND_ENABLED_STORAGE_KEY, true)
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState(() =>
    readStoredBoolean(NOTIFICATIONS_ENABLED_STORAGE_KEY, true)
  );
  // Alert volume slider, 0 (silent) to 1 (MASTER_VOLUME_MAX, alerts.js's ceiling).
  const [alertVolume, setAlertVolume] = useState(() =>
    readStoredNumber(ALERT_VOLUME_STORAGE_KEY, DEFAULT_ALERT_VOLUME)
  );
  const [currentBreakTip, setCurrentBreakTip] = useState("");
  const [snoozeSecondsLeft, setSnoozeSecondsLeft] = useState(0);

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

  // --- Milestone 7 alert refs ---
  // The real AudioContext, created lazily on the user's first click (browsers
  // block audio that isn't started from a user gesture). Shared by every
  // alert sound - we only ever create one.
  const audioContextRef = useRef(null);
  // The master gain node every note plays through (see createMasterAudioChain
  // in utils/alerts.js). Its level is set from the volume slider.
  const masterGainRef = useRef(null);
  // Decides whether a Mild/High fatigue alert is allowed to fire right now,
  // enforcing ALERT_COOLDOWN_SECONDS and the snooze window.
  const alertCooldownTrackerRef = useRef(createAlertCooldownTracker());
  // Hands back one break suggestion at a time, rotating every few seconds.
  const breakRotatorRef = useRef(createBreakSuggestionRotator());
  // Mirrors of the sound/notifications toggles, read inside detectFrame()
  // (which closes over the render it was created in, same reason
  // calibrationStatusRef exists above) so a toggle takes effect immediately.
  const soundEnabledRef = useRef(soundEnabled);
  const notificationsEnabledRef = useRef(notificationsEnabled);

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

  // Keep the alert refs in sync whenever the user flips a settings toggle.
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);
  useEffect(() => {
    notificationsEnabledRef.current = notificationsEnabled;
  }, [notificationsEnabled]);

  // Ticks the break-suggestion rotation and the snooze countdown on their
  // own timer, independent of the face-detection loop above - otherwise
  // both would silently freeze whenever no face is being detected (e.g. the
  // user briefly looks away while snoozed), even though the snooze itself
  // is tracked by wall-clock time under the hood and keeps expiring on
  // schedule regardless.
  useEffect(() => {
    const intervalId = setInterval(() => {
      const now = performance.now();
      breakRotatorRef.current.tick(now);
      setCurrentBreakTip(breakRotatorRef.current.getCurrent());
      setSnoozeSecondsLeft(
        Math.ceil(alertCooldownTrackerRef.current.getSnoozeRemainingMs(now) / 1000)
      );
    }, 500);
    return () => clearInterval(intervalId);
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
        // Kept as a local variable (not just React state) so the alert
        // check right below always sees this frame's value immediately -
        // setFatigueState() is async and wouldn't be readable yet.
        const currentFatigueState = getFatigueState(smoothedScore, microsleepActiveRef.current);
        setFatigueState(currentFatigueState);
        setFaceDetected(true);

        // --- Alerts: beep/notify if allowed (only while a face is actually
        // being read, so a frozen/stale fatigue state can't trigger one) ---
        if (currentFatigueState === "Mild fatigue" || currentFatigueState === "High fatigue") {
          // A live microsleep is urgent enough to skip the cooldown (but not
          // the snooze - see createAlertCooldownTracker's comment on why).
          const bypassCooldown = microsleepActiveRef.current;
          const alertAllowed = alertCooldownTrackerRef.current.shouldFire(currentFatigueState, now, {
            bypassCooldown,
          });

          if (alertAllowed) {
            if (soundEnabledRef.current && audioContextRef.current && masterGainRef.current) {
              if (currentFatigueState === "High fatigue" && microsleepActiveRef.current) {
                playMicrosleepAlert(audioContextRef.current, masterGainRef.current);
              } else if (currentFatigueState === "High fatigue") {
                playHighAlert(audioContextRef.current, masterGainRef.current);
              } else {
                playMildAlert(audioContextRef.current, masterGainRef.current);
              }
            }

            const canNotify =
              typeof Notification !== "undefined" && Notification.permission === "granted";
            if (
              currentFatigueState === "High fatigue" &&
              notificationsEnabledRef.current &&
              document.hidden &&
              canNotify
            ) {
              new Notification("WebVision", {
                body: microsleepActiveRef.current
                  ? "Microsleep detected"
                  : "High fatigue detected",
              });
            }
          }
        }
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

  // Creates the shared AudioContext (+ its master gain/filter chain) on
  // first use, and resumes it if the browser suspended it. Must be called
  // directly from a click handler - browsers refuse to start audio that
  // wasn't triggered by a user gesture.
  function unlockAudio() {
    if (!audioContextRef.current) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      audioContextRef.current = new AudioContextClass();
      const { masterGain } = createMasterAudioChain(audioContextRef.current);
      masterGainRef.current = masterGain;
      setMasterVolume(masterGainRef.current, alertVolume);
    }
    if (audioContextRef.current.state === "suspended") {
      audioContextRef.current.resume();
    }
    setAudioUnlocked(true);
  }

  function handleStartCalibration() {
    unlockAudio();
    calibrationSessionRef.current = createCalibrationSession();
    calibrationStatusRef.current = "running";
    setCalibrationStatus("running");
  }

  function handleEnableNotifications() {
    if (typeof Notification === "undefined") return;
    Notification.requestPermission().then(setNotificationPermission);
  }

  function handleSnooze() {
    alertCooldownTrackerRef.current.snooze(performance.now());
  }

  // Plays a short preview so the user can judge the volume slider. Also
  // unlocks audio, so this button works even before "Enable alerts" is
  // clicked - a button click is a user gesture too.
  function handleTestSound() {
    unlockAudio();
    playTestSound(audioContextRef.current, masterGainRef.current);
  }

  function handleVolumeChange(event) {
    const next = Number(event.target.value);
    setAlertVolume(next);
    localStorage.setItem(ALERT_VOLUME_STORAGE_KEY, String(next));
    // Update the live master gain immediately, if audio has been unlocked,
    // so dragging the slider is heard in real time.
    if (masterGainRef.current) {
      setMasterVolume(masterGainRef.current, next);
    }
  }

  function handleToggleSound() {
    setSoundEnabled((prev) => {
      const next = !prev;
      localStorage.setItem(SOUND_ENABLED_STORAGE_KEY, String(next));
      return next;
    });
  }

  function handleToggleNotifications() {
    setNotificationsEnabled((prev) => {
      const next = !prev;
      localStorage.setItem(NOTIFICATIONS_ENABLED_STORAGE_KEY, String(next));
      return next;
    });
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

      {/* Alert controls: unlock sound, ask for notification permission, snooze. */}
      <div
        style={{
          margin: "0 0 16px",
          display: "flex",
          justifyContent: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <button
          onClick={unlockAudio}
          disabled={audioUnlocked}
          style={{ padding: "6px 12px", fontSize: 13, cursor: "pointer" }}
        >
          {audioUnlocked ? "Alerts enabled" : "Enable alerts"}
        </button>
        <button
          onClick={handleEnableNotifications}
          disabled={notificationPermission !== "default"}
          style={{ padding: "6px 12px", fontSize: 13, cursor: "pointer" }}
        >
          {notificationPermission === "granted"
            ? "Notifications on"
            : notificationPermission === "denied"
            ? "Notifications blocked"
            : notificationPermission === "unsupported"
            ? "Notifications unsupported"
            : "Enable notifications"}
        </button>
        <button
          onClick={handleSnooze}
          disabled={snoozeSecondsLeft > 0}
          style={{ padding: "6px 12px", fontSize: 13, cursor: "pointer" }}
        >
          {snoozeSecondsLeft > 0 ? `Snoozed (${snoozeSecondsLeft}s)` : "Snooze 5 minutes"}
        </button>
        <button onClick={handleTestSound} style={{ padding: "6px 12px", fontSize: 13, cursor: "pointer" }}>
          Test sound
        </button>
      </div>

      {/* Settings: sound / notification toggles + volume, saved to localStorage. */}
      <div
        style={{
          margin: "0 0 20px",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          gap: 20,
          fontSize: 13,
          flexWrap: "wrap",
        }}
      >
        <label style={{ cursor: "pointer" }}>
          <input type="checkbox" checked={soundEnabled} onChange={handleToggleSound} /> Sound
          alerts
        </label>
        <label style={{ cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={notificationsEnabled}
            onChange={handleToggleNotifications}
          />{" "}
          Browser notifications
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
          Alert volume
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={alertVolume}
            onChange={handleVolumeChange}
            style={{ cursor: "pointer" }}
          />
          {Math.round(alertVolume * 100)}%
        </label>
      </div>

      {/* Alert banner: hidden on Alert, yellow on Mild fatigue, red on High
          fatigue/microsleep. Shows a rotating break suggestion. */}
      {fatigueState !== "Alert" && (
        <div
          style={{
            maxWidth: 480,
            margin: "0 auto 16px",
            padding: "12px 16px",
            borderRadius: 8,
            textAlign: "left",
            background: fatigueState === "High fatigue" ? "#fdecea" : "#fff8e1",
            border: `1px solid ${fatigueState === "High fatigue" ? "#c62828" : "#f9a825"}`,
            color: fatigueState === "High fatigue" ? "#c62828" : "#8d6d00",
          }}
        >
          <p style={{ margin: 0, fontWeight: "bold" }}>
            {fatigueState === "High fatigue"
              ? microsleepActive
                ? "Microsleep detected"
                : "High fatigue detected"
              : "Mild fatigue detected"}
          </p>
          <p style={{ margin: "4px 0 0" }}>Take a break: {currentBreakTip}</p>
        </div>
      )}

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
                  Microsleep detected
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
