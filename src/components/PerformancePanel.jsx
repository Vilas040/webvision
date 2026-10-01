// A small debug panel showing live performance numbers - how fast the face
// detection model is actually running, on this specific device. Hidden by
// default (see the "Show performance" checkbox in App.jsx); meant for
// testing/tuning, not for regular users.
//
// This component is purely presentational: it just displays the numbers
// it's handed as props. All the actual measuring (timing the detection
// call, counting frames) happens in App.jsx's detection loop, the same way
// SummaryCards.jsx only displays numbers computed elsewhere.
export default function PerformancePanel({
  fps,
  avgLatencyMs,
  minLatencyMs,
  maxLatencyMs,
  videoWidth,
  videoHeight,
  isTouch,
}) {
  return (
    <div className="performance-panel">
      <h3 className="performance-panel-title">Performance (debug)</h3>
      <div className="performance-grid tabular-nums">
        <p>Detection FPS: {fps}</p>
        {/* .toFixed(1) rounds to one decimal place, e.g. 23.456 -> "23.5" -
            plenty precise for a human reading this, and avoids a long
            jittery-looking number. */}
        <p>Avg latency: {avgLatencyMs.toFixed(1)} ms</p>
        <p>Min latency: {minLatencyMs.toFixed(1)} ms</p>
        <p>Max latency: {maxLatencyMs.toFixed(1)} ms</p>
        <p>
          Video: {videoWidth}&times;{videoHeight}
        </p>
        <p>Touch device: {isTouch ? "Yes" : "No"}</p>
      </div>
    </div>
  );
}
