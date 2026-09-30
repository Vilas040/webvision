import { useMemo } from "react";
import { Doughnut } from "react-chartjs-2";
import { useResolvedTheme, getStateColors } from "../utils/theme.js";

// Chart.js draws on a <canvas>, which can only accept literal color
// strings - not CSS var(--x) references - so the legend text color is
// written out here per theme, matching --muted in src/index.css by hand
// (same reason theme.js's STATE_COLORS_LIGHT/DARK are duplicated instead
// of read from CSS).
const AXIS_COLOR = { light: "#79737f", dark: "#8b8592" };

// Doughnut chart of how many seconds were spent in each fatigue state.
// Used on both tabs: the Live tab passes the current session's running
// totals, the History tab passes one past session's final totals.
export default function StateTimeChart({ secondsAlert, secondsMild, secondsHigh }) {
  // Re-renders (and recomputes the colors below) whenever the user
  // toggles light/dark mode.
  const theme = useResolvedTheme();
  const stateColors = getStateColors(theme);
  const axisColor = AXIS_COLOR[theme];

  const total = secondsAlert + secondsMild + secondsHigh;

  const data = useMemo(
    () => ({
      labels: ["Alert", "Mild fatigue", "High fatigue"],
      datasets: [
        {
          data: [secondsAlert, secondsMild, secondsHigh],
          backgroundColor: [stateColors.Alert, stateColors["Mild fatigue"], stateColors["High fatigue"]],
          borderWidth: 1,
        },
      ],
    }),
    [secondsAlert, secondsMild, secondsHigh, stateColors]
  );

  const options = useMemo(
    () => ({
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      // See the matching comment in FatigueLineChart.jsx - caps redraw cost
      // on high-DPI phone screens.
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      plugins: {
        legend: { position: "bottom", labels: { color: axisColor } },
        tooltip: {
          callbacks: {
            // Show minutes:seconds instead of raw seconds in the tooltip.
            label(context) {
              const seconds = Math.round(context.parsed);
              const minutes = Math.floor(seconds / 60);
              const remainder = seconds % 60;
              return `${context.label}: ${minutes}m ${remainder}s`;
            },
          },
        },
      },
    }),
    [axisColor]
  );

  // The empty state gets the same card treatment as the real chart (see
  // the wrapping <div> below) so History/Live don't show a bare, unstyled
  // line of text where a chart would otherwise be.
  return (
    <div className="card chart-card">
      {total <= 0 ? (
        <p className="chart-empty-message">No data yet.</p>
      ) : (
        <div className="chart-container chart-container-small">
          <Doughnut data={data} options={options} />
        </div>
      )}
    </div>
  );
}
