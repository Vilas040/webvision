import { useMemo } from "react";
import { Doughnut } from "react-chartjs-2";
import { STATE_COLORS } from "../utils/theme.js";

// Doughnut chart of how many seconds were spent in each fatigue state.
// Used on both tabs: the Live tab passes the current session's running
// totals, the History tab passes one past session's final totals.
export default function StateTimeChart({ secondsAlert, secondsMild, secondsHigh }) {
  const total = secondsAlert + secondsMild + secondsHigh;

  const data = useMemo(
    () => ({
      labels: ["Alert", "Mild fatigue", "High fatigue"],
      datasets: [
        {
          data: [secondsAlert, secondsMild, secondsHigh],
          backgroundColor: [STATE_COLORS.Alert, STATE_COLORS["Mild fatigue"], STATE_COLORS["High fatigue"]],
          borderWidth: 1,
        },
      ],
    }),
    [secondsAlert, secondsMild, secondsHigh]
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
        legend: { position: "bottom" },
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
    []
  );

  if (total <= 0) {
    return <p className="chart-empty-message">No data yet.</p>;
  }

  return (
    <div className="chart-container chart-container-small">
      <Doughnut data={data} options={options} />
    </div>
  );
}
