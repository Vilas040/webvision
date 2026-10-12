import { useMemo } from "react";
import { Doughnut } from "react-chartjs-2";
import { useResolvedTheme, getStateColors } from "../utils/theme.js";

// Chart.js draws on a <canvas>, which can only accept literal color
// strings - not CSS var(--x) references - so the legend text color is
// written out here per theme, matching --muted in src/index.css by hand
// (same reason theme.js's STATE_COLORS_LIGHT/DARK are duplicated instead
// of read from CSS).
const AXIS_COLOR = { light: "#6b6b80", dark: "#8b8592" };
// Matching --card-bg/--text-h/--card-border per theme - the doughnut's
// slice border (so segments separate cleanly against either card
// background instead of relying on Chart.js's own default border color)
// and the tooltip (otherwise entirely Chart.js defaults, which don't
// adapt). Light values match the --card-bg/--card-border tokens
// (index.css) rather than the old --surface/--border, which were almost
// the same lightness as the new tinted --bg and read as too faint.
const SURFACE_COLOR = { light: "#fbfbfe", dark: "#14131f" };
const TEXT_H_COLOR = { light: "#12142b", dark: "#ffffff" };
const BORDER_COLOR = { light: "rgba(109, 74, 255, 0.18)", dark: "#27253a" };

// Doughnut chart of how many seconds were spent in each fatigue state.
// Used on both tabs: the Live tab passes the current session's running
// totals, the History tab passes one past session's final totals.
export default function StateTimeChart({ secondsAlert, secondsMild, secondsHigh }) {
  // Re-renders (and recomputes the colors below) whenever the user
  // toggles light/dark mode.
  const theme = useResolvedTheme();
  const stateColors = getStateColors(theme);
  const axisColor = AXIS_COLOR[theme];
  const surfaceColor = SURFACE_COLOR[theme];
  const textHColor = TEXT_H_COLOR[theme];
  const borderColorValue = BORDER_COLOR[theme];

  const total = secondsAlert + secondsMild + secondsHigh;

  const data = useMemo(
    () => ({
      labels: ["Alert", "Mild fatigue", "High fatigue"],
      datasets: [
        {
          data: [secondsAlert, secondsMild, secondsHigh],
          backgroundColor: [stateColors.Alert, stateColors["Mild fatigue"], stateColors["High fatigue"]],
          borderColor: surfaceColor,
          borderWidth: 1,
        },
      ],
    }),
    [secondsAlert, secondsMild, secondsHigh, stateColors, surfaceColor]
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
          backgroundColor: surfaceColor,
          titleColor: textHColor,
          bodyColor: textHColor,
          borderColor: borderColorValue,
          borderWidth: 1,
          callbacks: {
            // Chart.js's own default title callback already renders the
            // slice's name (e.g. "Alert") above the body - suppressing it
            // here is what stops that name showing up TWICE, since the
            // label callback below also needs it (to build one single
            // "Alert: 0m 20s (100%)" line).
            title: () => "",
            // One line: name, minutes:seconds, and this slice's share of
            // the total (not just raw seconds).
            label(context) {
              const seconds = Math.round(context.parsed);
              const minutes = Math.floor(seconds / 60);
              const remainder = seconds % 60;
              const percent = total > 0 ? Math.round((context.parsed / total) * 100) : 0;
              return `${context.label}: ${minutes}m ${remainder}s (${percent}%)`;
            },
          },
        },
      },
    }),
    [axisColor, surfaceColor, textHColor, borderColorValue, total]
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
