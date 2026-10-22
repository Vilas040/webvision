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
    id: "overview",
    title: "Overview",
    icon: ClockIcon,
    accent: "var(--color-primary)",
    cards: ({ durationSeconds, avgScore, peakScore }) => [
      { label: "Duration", value: formatDuration(durationSeconds) },
      { label: "Average score", value: Math.round(avgScore) },
      { label: "Peak score", value: formatPeakScore(peakScore) },
    ],
  },
  {
    id: "eyes",
    title: "Eyes",
    icon: EyeIcon,
    accent: "#38bdf8",
    cards: ({ totalBlinks, avgBlinkRate, avgBlinkDurationMs, slowBlinks }) => [
      { label: "Blinks", value: totalBlinks },
      { label: "Blink rate", value: `${Math.round(avgBlinkRate)}/min` },
      { label: "Avg blink duration", value: `${Math.round(avgBlinkDurationMs)}ms` },
      { label: "Slow blinks", value: slowBlinks },
    ],
  },
  {
    id: "mouth",
    title: "Mouth & head",
    icon: MouthIcon,
    accent: "#f59e0b",
    cards: ({ totalYawns, totalNods }) => [
      { label: "Yawns", value: totalYawns },
      { label: "Nods", value: totalNods },
    ],
  },
  {
    id: "attention",
    title: "Attention",
    icon: TargetIcon,
    accent: "#10b981",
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
    id: "forecast",
    title: "Forecast",
    icon: ChartIcon,
    accent: "#818cf8",
    cards: ({ earlyWarnings, forecastAccuracy }) => [
      { label: "Early warnings", value: earlyWarnings ?? 0 },
      { label: "Forecast accuracy", value: forecastAccuracy },
    ],
  },
  {
    id: "health",
    title: "Eye health",
    icon: MoonIcon,
    accent: "#ec4899",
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
        const cardList = section.cards(data);
        return (
          <section
            className={`summary-section summary-section-${section.id}`}
            key={section.title}
            style={{ "--section-accent": section.accent }}
          >
            <div className="panel-header summary-section-header">
              <span className="summary-section-icon-badge" aria-hidden="true">
                <Icon className="panel-header-icon" />
              </span>
              <h3 className="panel-header-title">{section.title}</h3>
              <span className="summary-section-count">{cardList.length} metrics</span>
            </div>
            <div className={`cards-grid cards-grid-${cardList.length}`}>
              {cardList.map((card) => (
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
