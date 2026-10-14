// Builds StateTimeChart.jsx's Chart.js `data`/`options`. Kept in its own
// file (rather than exported alongside the component) so Vite's Fast
// Refresh can still treat StateTimeChart.jsx as "only exports a component" -
// same convention format.js's own top comment documents - and so the PDF
// report's off-screen renderer (src/utils/report/renderCharts.js) can reuse
// this exact function with theme forced to "light".

import { getStateColors } from "./theme.js";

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

export function buildStateTimeChartConfig({ secondsAlert, secondsMild, secondsHigh, theme = "dark" }) {
  const stateColors = getStateColors(theme);
  const axisColor = AXIS_COLOR[theme];
  const surfaceColor = SURFACE_COLOR[theme];
  const textHColor = TEXT_H_COLOR[theme];
  const borderColorValue = BORDER_COLOR[theme];
  const total = secondsAlert + secondsMild + secondsHigh;

  const data = {
    labels: ["Alert", "Mild fatigue", "High fatigue"],
    datasets: [
      {
        data: [secondsAlert, secondsMild, secondsHigh],
        backgroundColor: [stateColors.Alert, stateColors["Mild fatigue"], stateColors["High fatigue"]],
        borderColor: surfaceColor,
        borderWidth: 1,
      },
    ],
  };

  const options = {
    animation: false,
    responsive: true,
    maintainAspectRatio: false,
    // See the matching comment in chartFatigueLineConfig.js - caps redraw
    // cost on high-DPI phone screens.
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
  };

  return { data, options };
}
