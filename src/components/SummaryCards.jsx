import { formatDuration, formatPeakScore } from "../utils/format.js";
import { ClockIcon, EyeIcon, MouthIcon, TargetIcon, ChartIcon, MoonIcon } from "./icons/Icons.jsx";

// A responsive row of small stat cards, grouped into labeled sections,
// reused on both the Session analytics page (current session so far) and
// the History page (one past session). Purely presentational - just
// formats and displays the numbers it's given; every value still comes
// from the same session summary object as before this redesign.
//
// Grouped (Overview / Eyes / Mouth & head / Attention / Forecast / Eye
// health) instead of one flat grid, per the dashboard redesign - same
// card data, just organized so a reader can scan one topic at a time
// instead of 17 cards in no particular order.
const SECTIONS = [
  {
    title: "Overview",
    icon: ClockIcon,
    cards: ({ durationSeconds, avgScore, peakScore }) => [
      { label: "Duration", value: formatDuration(durationSeconds) },
      { label: "Average score", value: Math.round(avgScore) },
      { label: "Peak score", value: formatPeakScore(peakScore) },
    ],
  },
  {
    title: "Eyes",
    icon: EyeIcon,
    cards: ({ totalBlinks, avgBlinkRate, avgBlinkDurationMs, slowBlinks }) => [
      { label: "Blinks", value: totalBlinks },
      { label: "Blink rate", value: `${Math.round(avgBlinkRate)}/min` },
      { label: "Avg blink duration", value: `${Math.round(avgBlinkDurationMs)}ms` },
      { label: "Slow blinks", value: slowBlinks },
    ],
  },
  {
    title: "Mouth & head",
    icon: MouthIcon,
    cards: ({ totalYawns, totalNods }) => [
      { label: "Yawns", value: totalYawns },
      { label: "Nods", value: totalNods },
    ],
  },
  {
    title: "Attention",
    icon: TargetIcon,
    cards: ({ totalDistractions, secondsDistracted, secondsFocused, totalAlerts }) => [
      { label: "Distractions", value: totalDistractions },
      // True durations (how long, not when) - formatDuration's "45s"/"2m
      // 50s"/"1h 05m" style, same as every other duration in the app.
      { label: "Time distracted", value: formatDuration(secondsDistracted) },
      { label: "Focused screen time", value: formatDuration(secondsFocused ?? 0) },
      { label: "Alerts shown", value: totalAlerts },
    ],
  },
  {
    title: "Forecast",
    icon: ChartIcon,
    cards: ({ earlyWarnings, forecastAccuracy }) => [
      { label: "Early warnings", value: earlyWarnings ?? 0 },
      { label: "Forecast accuracy", value: forecastAccuracy },
    ],
  },
  {
    title: "Eye health",
    icon: MoonIcon,
    cards: ({ eyeBreaksTaken, eyeBreaksPrompted, totalMicrosleeps }) => [
      { label: "Eye breaks taken", value: `${eyeBreaksTaken ?? 0} / ${eyeBreaksPrompted ?? 0}` },
      { label: "Microsleeps", value: totalMicrosleeps },
    ],
  },
];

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
  const data = {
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
  };

  return (
    <div className="summary-sections">
      {SECTIONS.map((section) => {
        const Icon = section.icon;
        return (
          <section className="summary-section" key={section.title}>
            <div className="panel-header summary-section-header">
              <Icon className="panel-header-icon" />
              <h3 className="panel-header-title">{section.title}</h3>
            </div>
            <div className="cards-grid">
              {section.cards(data).map((card) => (
                <div className="card" key={card.label}>
                  <p className="card-value tabular-nums">{card.value}</p>
                  <p className="card-label">{card.label}</p>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
