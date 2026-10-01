import { CameraIcon, TargetIcon, EyeIcon, CheckIcon } from "../icons/Icons.jsx";

// A step's current status is computed purely from existing state - no new
// tracking needed. Step 0 (Camera) is done once the camera is actually
// live; step 1 (Calibrate) is done once calibration finishes; step 2
// (Monitoring) is "active" from that point on (there's no step after it
// to mark it "done").
const STEPS = [
  { label: "Camera", icon: CameraIcon },
  { label: "Calibrate", icon: TargetIcon },
  { label: "Monitoring", icon: EyeIcon },
];

// One short "what to do next" line per step, shown below the steps.
const STEP_HINTS = [
  "Click “Turn on camera” below to get started.",
  "Start calibration when you're ready - it only takes about 10 seconds.",
  "You're all set - we'll alert you if signs of fatigue show up.",
];

// The 3-step progress indicator at the top of the Live view. Purely
// presentational - AppView already tracks cameraState/calibrationStatus
// for its own reasons; this just reads them to decide which step to
// highlight, it doesn't add any new state of its own.
export default function Stepper({ cameraState, calibrationStatus }) {
  // "no-face" is still fundamentally live (camera + model are up, detection
  // keeps running) - it just means no face is visible right now, which
  // isn't a reason to send the user back to "Camera" step one.
  const cameraDone = cameraState === "live" || cameraState === "no-face";
  const calibrationDone = calibrationStatus === "done";

  // Which step (0, 1, or 2) counts as "the current one" right now.
  const currentIndex = !cameraDone ? 0 : !calibrationDone ? 1 : 2;

  return (
    <div className="stepper">
      <ol className="stepper-list">
        {STEPS.map((step, index) => {
          const status = index < currentIndex ? "done" : index === currentIndex ? "active" : "upcoming";
          const Icon = step.icon;
          return (
            <li key={step.label} className={`stepper-item stepper-item-${status}`}>
              <span className="stepper-dot">{status === "done" ? <CheckIcon /> : <Icon />}</span>
              <span className="stepper-item-label">{step.label}</span>
              {/* A connecting line segment after every step except the
                  last - a plain CSS line, not animated (this view keeps
                  motion limited), just recolored once a step is done. */}
              {index < STEPS.length - 1 && <span className="stepper-connector" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
      <p className="stepper-hint">{STEP_HINTS[currentIndex]}</p>
    </div>
  );
}
