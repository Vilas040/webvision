import { formatDuration, formatPeakScore, formatElapsedClock } from "../utils/format.js";

// A responsive row of small stat cards, reused on both the Live tab
// (current session so far) and the History tab (one past session).
// Purely presentational - just formats and displays the numbers it's given.
export default function SummaryCards({
  durationSeconds,
  avgScore,
  peakScore,
  totalBlinks,
  totalYawns,
  totalNods,
  totalMicrosleeps,
  totalAlerts,
  totalDistractions,
  secondsDistracted,
  avgBlinkRate,
  avgBlinkDurationMs,
  slowBlinks,
  earlyWarnings,
  forecastAccuracy,
  eyeBreaksPrompted,
  eyeBreaksTaken,
  secondsFocused,
}) {
  const cards = [
    { label: "Duration", value: formatDuration(durationSeconds) },
    { label: "Average score", value: Math.round(avgScore) },
    { label: "Peak score", value: formatPeakScore(peakScore) },
    { label: "Blinks", value: totalBlinks },
    { label: "Blink rate", value: `${Math.round(avgBlinkRate)}/min` },
    { label: "Avg blink duration", value: `${Math.round(avgBlinkDurationMs)}ms` },
    { label: "Slow blinks", value: slowBlinks },
    { label: "Yawns", value: totalYawns },
    { label: "Nods", value: totalNods },
    { label: "Microsleeps", value: totalMicrosleeps },
    { label: "Alerts shown", value: totalAlerts },
    { label: "Distractions", value: totalDistractions },
    { label: "Time distracted", value: formatElapsedClock(secondsDistracted * 1000) },
    { label: "Early warnings", value: earlyWarnings ?? 0 },
    { label: "Forecast accuracy", value: forecastAccuracy },
    { label: "Eye breaks taken", value: `${eyeBreaksTaken ?? 0} / ${eyeBreaksPrompted ?? 0}` },
    { label: "Focused screen time", value: formatElapsedClock((secondsFocused ?? 0) * 1000) },
  ];

  return (
    <div className="cards-grid">
      {cards.map((card) => (
        <div className="card" key={card.label}>
          <p className="card-value tabular-nums">{card.value}</p>
          <p className="card-label">{card.label}</p>
        </div>
      ))}
    </div>
  );
}
