// Builds BlinkDurationChart.jsx's Chart.js `data`/`options`. Kept in its
// own file (rather than exported alongside the component) so Vite's Fast
// Refresh can still treat BlinkDurationChart.jsx as "only exports a
// component" - same convention format.js's own top comment documents - and
// so the PDF report's off-screen renderer (src/utils/report/renderCharts.js)
// can reuse this exact function with theme forced to "light".

import { formatElapsedClock } from "./format.js";
import { SLOW_BLINK_MS } from "./blinkQuality.js";

// How many x-axis labels Chart.js is allowed to show at once - same cap as
// chartFatigueLineConfig.js, for the same reason.
const MAX_X_AXIS_TICKS = 8;

// Chart.js draws on a <canvas>, which can only accept literal color strings - these
// mirror chartFatigueLineConfig.js's own per-theme constants (same reason: no
// var(--x) on canvas), kept duplicated here rather than imported since each chart
// owns its colors.
const AXIS_COLOR = { light: "#6b6b80", dark: "#8b8592" };
const GRID_COLOR = { light: "rgba(109, 74, 255, 0.15)", dark: "#33323d" };
const SURFACE_COLOR = { light: "#fbfbfe", dark: "#14131f" };
const TEXT_H_COLOR = { light: "#12142b", dark: "#ffffff" };
const BORDER_COLOR = { light: "rgba(109, 74, 255, 0.18)", dark: "#27253a" };
// A dedicated color for the blink-duration line, distinct from the fatigue/PERCLOS
// lines so this chart doesn't read as "another view of the same two series".
const BLINK_LINE_COLOR = { light: "#0d6efd", dark: "#60a5fa" };
// Faint neutral dashed line for the SLOW_BLINK_MS reference - same idea as
// chartFatigueLineConfig.js's distraction-band shading: a quiet background marker,
// not a second data series competing with the real one.
const SLOW_LINE_COLOR = { light: "rgba(107, 107, 128, 0.45)", dark: "rgba(139, 133, 146, 0.5)" };

// Line chart of average blink duration over time, with a faint dashed reference line
// at SLOW_BLINK_MS. Used two places, same `samples`/`startTime` shape as
// chartFatigueLineConfig.js:
//  - the Live tab, fed the trailing 5-minute rolling window of samples
//  - the History tab's session detail view, fed one whole past session's samples
// Each sample's avgBlinkMs is a snapshot of the live rolling 60s average at that
// moment (same pattern as the existing `bpm` field), defaulting to 0 for samples from
// before this feature existed or recorded while there weren't enough blinks yet.
export function buildBlinkDurationChartConfig({ samples, startTime, theme = "dark" }) {
  const axisColor = AXIS_COLOR[theme];
  const gridColor = GRID_COLOR[theme];
  const surfaceColor = SURFACE_COLOR[theme];
  const textHColor = TEXT_H_COLOR[theme];
  const borderColor = BORDER_COLOR[theme];
  const blinkLineColor = BLINK_LINE_COLOR[theme];
  const slowLineColor = SLOW_LINE_COLOR[theme];

  const labels = samples.map((s) => formatElapsedClock(startTime == null ? 0 : s.t - startTime));
  const data = {
    labels,
    datasets: [
      {
        label: "Avg blink duration",
        data: samples.map((s) => s.avgBlinkMs ?? 0),
        borderColor: blinkLineColor,
        backgroundColor: "transparent",
        pointRadius: 0,
        borderWidth: 2,
        tension: 0.25,
      },
      {
        label: "slow",
        data: samples.map(() => SLOW_BLINK_MS),
        borderColor: slowLineColor,
        backgroundColor: "transparent",
        pointRadius: 0,
        borderWidth: 1,
        borderDash: [6, 4],
        tension: 0,
      },
    ],
  };

  const options = {
    animation: false,
    responsive: true,
    maintainAspectRatio: false,
    devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    scales: {
      x: {
        ticks: {
          color: axisColor,
          maxRotation: 0,
          autoSkip: true,
          maxTicksLimit: MAX_X_AXIS_TICKS,
        },
        grid: { color: gridColor },
      },
      y: {
        min: 0,
        ticks: { color: axisColor },
        grid: { color: gridColor },
      },
    },
    plugins: {
      legend: { position: "top", labels: { color: axisColor } },
      tooltip: {
        backgroundColor: surfaceColor,
        titleColor: textHColor,
        bodyColor: textHColor,
        borderColor,
        borderWidth: 1,
      },
    },
  };

  return { data, options };
}
