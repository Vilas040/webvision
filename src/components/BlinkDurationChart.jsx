import { useMemo } from "react";
import { Line } from "react-chartjs-2";
import { useResolvedTheme } from "../utils/theme.js";
import { formatElapsedClock } from "../utils/format.js";
import { SLOW_BLINK_MS } from "../utils/blinkQuality.js";

// How many x-axis labels Chart.js is allowed to show at once - same cap as
// FatigueLineChart.jsx, for the same reason.
const MAX_X_AXIS_TICKS = 8;

// Chart.js draws on a <canvas>, which can only accept literal color strings - these
// mirror FatigueLineChart.jsx's own per-theme constants (same reason: no var(--x) on
// canvas), kept duplicated here rather than imported since each chart owns its colors.
const AXIS_COLOR = { light: "#6b6b80", dark: "#8b8592" };
const GRID_COLOR = { light: "rgba(109, 74, 255, 0.15)", dark: "#33323d" };
const SURFACE_COLOR = { light: "#fbfbfe", dark: "#14131f" };
const TEXT_H_COLOR = { light: "#12142b", dark: "#ffffff" };
const BORDER_COLOR = { light: "rgba(109, 74, 255, 0.18)", dark: "#27253a" };
// A dedicated color for the blink-duration line, distinct from the fatigue/PERCLOS
// lines so this chart doesn't read as "another view of the same two series".
const BLINK_LINE_COLOR = { light: "#0d6efd", dark: "#60a5fa" };
// Faint neutral dashed line for the SLOW_BLINK_MS reference - same idea as
// FatigueLineChart.jsx's distraction-band shading: a quiet background marker, not a
// second data series competing with the real one.
const SLOW_LINE_COLOR = { light: "rgba(107, 107, 128, 0.45)", dark: "rgba(139, 133, 146, 0.5)" };

// Line chart of average blink duration over time, with a faint dashed reference line
// at SLOW_BLINK_MS. Used two places, same `samples`/`startTime` shape as
// FatigueLineChart.jsx:
//  - the Live tab, fed the trailing 5-minute rolling window of samples
//  - the History tab's session detail view, fed one whole past session's samples
// Each sample's avgBlinkMs is a snapshot of the live rolling 60s average at that
// moment (same pattern as the existing `bpm` field), defaulting to 0 for samples from
// before this feature existed or recorded while there weren't enough blinks yet.
export default function BlinkDurationChart({ samples, startTime }) {
  const theme = useResolvedTheme();
  const axisColor = AXIS_COLOR[theme];
  const gridColor = GRID_COLOR[theme];
  const surfaceColor = SURFACE_COLOR[theme];
  const textHColor = TEXT_H_COLOR[theme];
  const borderColor = BORDER_COLOR[theme];
  const blinkLineColor = BLINK_LINE_COLOR[theme];
  const slowLineColor = SLOW_LINE_COLOR[theme];

  const data = useMemo(() => {
    const labels = samples.map((s) => formatElapsedClock(startTime == null ? 0 : s.t - startTime));
    return {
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
  }, [samples, startTime, blinkLineColor, slowLineColor]);

  const options = useMemo(
    () => ({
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
    }),
    [axisColor, gridColor, surfaceColor, textHColor, borderColor]
  );

  return (
    <div className="card chart-card">
      {samples.length === 0 ? (
        <p className="chart-empty-message">No data yet - keep monitoring to build up the chart.</p>
      ) : (
        <div className="chart-container">
          <Line data={data} options={options} />
        </div>
      )}
    </div>
  );
}
