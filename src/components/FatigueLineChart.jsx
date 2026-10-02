import { useMemo } from "react";
import { Line } from "react-chartjs-2";
import { useResolvedTheme, getStateColors } from "../utils/theme.js";
import { formatElapsedClock } from "../utils/format.js";

// How many x-axis labels Chart.js is allowed to show at once. It picks
// which ones to skip (autoSkip below) - this just caps the total so the
// axis never gets crowded, regardless of how many samples there are.
const MAX_X_AXIS_TICKS = 8;

// Chart.js draws on a <canvas>, which can only accept literal color
// strings - not CSS var(--x) references - so the axis/legend/gridline
// colors are written out here per theme, matching --muted/--border in
// src/index.css by hand (same reason theme.js's STATE_COLORS_LIGHT/DARK
// are duplicated instead of read from CSS).
const AXIS_COLOR = { light: "#79737f", dark: "#8b8592" };
const GRID_COLOR = { light: "#e2e0e6", dark: "#33323d" };
// Matching --surface/--text-h/--border per theme, for the tooltip below -
// Chart.js's own tooltip defaults don't adapt to the page theme at all.
const SURFACE_COLOR = { light: "#ffffff", dark: "#14131f" };
const TEXT_H_COLOR = { light: "#1a1720", dark: "#ffffff" };
const BORDER_COLOR = { light: "#e2e0e6", dark: "#27253a" };

// Line chart of fatigue score + PERCLOS over time. Used two places:
//  - the Live tab, fed the trailing 5-minute rolling window of samples
//  - the History tab's session detail view, fed one whole past session's samples
// Both pass a `samples` array of { t, score, perclos } plus the session's
// `startTime`, so each point can be labeled with elapsed time (mm:ss) since
// the session began, instead of a full wall-clock timestamp.
export default function FatigueLineChart({ samples, startTime }) {
  // Re-renders (and recomputes the colors below) whenever the user
  // toggles light/dark mode - see useResolvedTheme's comment in theme.js
  // for why this is a hook instead of a prop passed down from App.jsx.
  const theme = useResolvedTheme();
  const stateColors = getStateColors(theme);
  const axisColor = AXIS_COLOR[theme];
  const gridColor = GRID_COLOR[theme];
  const surfaceColor = SURFACE_COLOR[theme];
  const textHColor = TEXT_H_COLOR[theme];
  const borderColor = BORDER_COLOR[theme];

  // useMemo avoids rebuilding these objects on every render for no reason -
  // they only need to change when the underlying samples, or the theme
  // (which changes the line colors), do.
  const data = useMemo(() => {
    const labels = samples.map((s) => formatElapsedClock(s.t - startTime));
    return {
      labels,
      datasets: [
        {
          label: "Fatigue score",
          data: samples.map((s) => s.score),
          borderColor: stateColors["High fatigue"],
          backgroundColor: "transparent",
          pointRadius: 0,
          borderWidth: 2,
          tension: 0.25,
        },
        {
          label: "PERCLOS %",
          data: samples.map((s) => s.perclos),
          borderColor: stateColors["Mild fatigue"],
          backgroundColor: "transparent",
          pointRadius: 0,
          borderWidth: 2,
          tension: 0.25,
        },
      ],
    };
  }, [samples, startTime, stateColors]);

  const options = useMemo(
    () => ({
      // Animating a chart that redraws every few seconds just looks like
      // flicker, and costs CPU for nothing - keep it fully off.
      animation: false,
      responsive: true,
      // The chart resizes to fill its container (see .chart-container in
      // dashboard.css) instead of keeping a fixed aspect ratio.
      maintainAspectRatio: false,
      // Chart.js otherwise renders at the screen's full devicePixelRatio,
      // which can be 3+ on phones - that's a lot of extra pixels to redraw
      // every time a new sample comes in for no visible benefit. Capping it
      // at 2 keeps redraws cheap while still looking sharp.
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      scales: {
        x: {
          ticks: {
            color: axisColor,
            maxRotation: 0, // never tilt the mm:ss labels
            autoSkip: true, // let Chart.js drop labels that would overlap
            maxTicksLimit: MAX_X_AXIS_TICKS, // ...but never show more than this many
          },
          grid: { color: gridColor },
        },
        y: {
          min: 0,
          max: 100,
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

  // The empty state gets the same card treatment as the real chart (see
  // the wrapping <div> below) so History/Live don't show a bare, unstyled
  // line of text where a chart would otherwise be.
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
