import FatigueGauge from "../FatigueGauge.jsx";

// Shortened specifically for the big ring - "MILD FATIGUE"/"HIGH FATIGUE"
// elsewhere in the app (toasts, voice, the old DriverMode copy) stay
// exactly as they are; this is a ring-only display choice, confirmed
// against the spec's own "ALERT/MILD/HIGH" wording.
const RING_WORD = {
  Alert: "ALERT",
  "Mild fatigue": "MILD",
  "High fatigue": "HIGH",
};

// The Driver HUD's centerpiece: one big ring (reusing the same
// FatigueGauge every other fatigue score in the app uses, just at a new
// "xl" size - see live-gauge.css). FatigueGauge's own center slot already
// renders `valueText` big and `label` small underneath (see CameraStage's
// normal-mode usage: valueText=score, label=state name) - here that's
// simply swapped, so the state word reads as the prominent one and the
// score sits underneath it, per the spec. Distracted/Away never appear
// here - they show only in DriverStatusStrip's own attention tile.
export default function DriverRing({ fatigueState, fatigueStateClass, scorePercent }) {
  return (
    <FatigueGauge
      value={scorePercent}
      stateClass={fatigueStateClass}
      size="xl"
      valueText={RING_WORD[fatigueState] ?? "ALERT"}
      label={`SCORE · ${scorePercent}`}
    />
  );
}
