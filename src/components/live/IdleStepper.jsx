// A static, numbered-circle preview of the "Camera -> Calibrate -> Monitor"
// flow, shown inside the welcome card before the camera is on (see
// CameraStage.jsx's idle branch). NOT a reuse of Stepper.jsx, which only
// mounts once isLive and tracks real progress (cameraState/
// calibrationStatus) - this one has no state to track yet, so step 1 is
// always shown as the current one. Reuses live-layout.css's existing
// .stepper-* classes (dots/labels/connecting lines) so it looks consistent
// with the real Stepper once it takes over.
const STEPS = [{ label: "Camera" }, { label: "Calibrate" }, { label: "Monitor" }];

export default function IdleStepper() {
  return (
    <ol className="stepper-list idle-stepper-list" aria-label="How it works">
      {STEPS.map((step, index) => (
        <li key={step.label} className={`stepper-item stepper-item-${index === 0 ? "active" : "upcoming"}`}>
          <span className="stepper-dot">{index + 1}</span>
          <span className="stepper-item-label">{step.label}</span>
          {index < STEPS.length - 1 && <span className="stepper-connector" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}
