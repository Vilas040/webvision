// Builds FatigueLineChart.jsx's Chart.js `data`/`options`/`plugins`. Kept in
// its own file (rather than exported alongside the component) so Vite's
// Fast Refresh can still treat FatigueLineChart.jsx as "only exports a
// component" - same convention format.js's own top comment documents, and
// the same reason this is reusable from a non-component context: the PDF
// report's off-screen renderer (src/utils/report/renderCharts.js) calls
// this exact function with theme forced to "light", instead of a second
// copy of these colors/shapes living in two places.

import { formatElapsedClock } from "./format.js";
import { createDistractionBandsPlugin } from "./chartDistractionBands.js";
import { createForecastProjectionPlugin, PROJECTION_MAX_HORIZON_MIN } from "./chartForecastProjection.js";
import { FATIGUE_MILD_MAX } from "./fatigueScore.js";

// How many x-axis labels Chart.js is allowed to show at once. It picks
// which ones to skip (autoSkip below) - this just caps the total so the
// axis never gets crowded, regardless of how many samples there are.
const MAX_X_AXIS_TICKS = 8;

// Chart.js draws on a <canvas>, which can only accept literal color
// strings - not CSS var(--x) references - so the axis/legend/gridline
// colors are written out here per theme, matching --muted/--card-border in
// src/index.css by hand (same reason theme.js's STATE_COLORS_LIGHT/DARK
// are duplicated instead of read from CSS). Light's gridline color is
// tied to the indigo --card-border hue (not the old neutral --border),
// which was almost the same lightness as the new tinted --bg and nearly
// disappeared.
const AXIS_COLOR = { light: "#6b6b80", dark: "#8b8592" };
const GRID_COLOR = { light: "rgba(109, 74, 255, 0.15)", dark: "#33323d" };
// Matching --card-bg/--text-h/--card-border per theme, for the tooltip
// below - Chart.js's own tooltip defaults don't adapt to the page theme at
// all.
const SURFACE_COLOR = { light: "#fbfbfe", dark: "#14131f" };
const TEXT_H_COLOR = { light: "#12142b", dark: "#ffffff" };
const BORDER_COLOR = { light: "rgba(109, 74, 255, 0.18)", dark: "#27253a" };
// Light mode only: the two lines get their OWN dedicated colors, distinct
// from the donut's green/amber/red fatigue-state palette - reusing that
// palette here (e.g. fatigue score in "High fatigue" red) made every score
// line look like a standing error regardless of its actual value. Dark
// mode keeps its original colors (the same stateColors["High fatigue"]/
// ["Mild fatigue"] values this used to read) exactly as-is.
const SCORE_LINE_COLOR = { light: "#6d4aff", dark: "#f87171" }; // light: --color-primary violet; dark: unchanged
const PERCLOS_LINE_COLOR = { light: "#0d9488", dark: "#fbbf24" }; // light: teal; dark: unchanged
// Faint neutral shading for distraction/away periods - deliberately NOT one
// of the fatigue-state colors above (this isn't a fatigue signal), derived
// from AXIS_COLOR's own neutral grey hue at low alpha so it reads as "a
// quiet background band", not a third data series competing with the lines.
const DISTRACTION_BAND_COLOR = { light: "rgba(107, 107, 128, 0.12)", dark: "rgba(139, 133, 146, 0.14)" };
// The forecast projection reuses the fatigue score line's own color (not a
// new one), just much fainter - it should read as "a faint hint of where
// this line is headed", not a competing data series.
const PROJECTION_LINE_COLOR = { light: "rgba(109, 74, 255, 0.45)", dark: "rgba(248, 113, 113, 0.5)" };

// `samples` is a `{ t, score, perclos }` array plus the session's
// `startTime`, so each point can be labeled with elapsed time (mm:ss) since
// the session began, instead of a full wall-clock timestamp.
//
// `liveForecast` is optional and Live-only (the History tab's session-detail
// view, and the PDF report, always pass null): when its trend is "rising", a
// faint dashed projection is drawn from the last point out to the High
// threshold or PROJECTION_MAX_HORIZON_MIN minutes ahead, whichever comes
// first. Passing it also reserves a little extra blank horizontal room on
// this chart (padding `labels`/`data` with empty/null entries - never
// touching `samples` itself) so that projection has somewhere to be drawn
// instead of being clipped at the last real point's pixel position.
export function buildFatigueLineChartConfig({
  samples,
  startTime,
  distractionEpisodes = [],
  liveForecast = null,
  theme = "dark",
}) {
  const axisColor = AXIS_COLOR[theme];
  const gridColor = GRID_COLOR[theme];
  const surfaceColor = SURFACE_COLOR[theme];
  const textHColor = TEXT_H_COLOR[theme];
  const borderColor = BORDER_COLOR[theme];
  const scoreLineColor = SCORE_LINE_COLOR[theme];
  const perclosLineColor = PERCLOS_LINE_COLOR[theme];
  const distractionBandColor = DISTRACTION_BAND_COLOR[theme];
  const projectionLineColor = PROJECTION_LINE_COLOR[theme];

  // Only reserve extra pixel room (and only draw the projection at all) once
  // there's a real rising trend with a positive slope - otherwise this chart
  // behaves exactly as it did before this feature existed.
  const showProjection = liveForecast?.trend === "rising" && liveForecast.slopePerMin > 0;

  const labels = samples.map((s) => formatElapsedClock(startTime == null ? 0 : s.t - startTime));
  const scoreData = samples.map((s) => s.score);
  const perclosData = samples.map((s) => s.perclos);

  if (showProjection && samples.length >= 2) {
    const msPerIndex = samples[samples.length - 1].t - samples[samples.length - 2].t;
    if (msPerIndex > 0) {
      const padCount = Math.min(60, Math.ceil((PROJECTION_MAX_HORIZON_MIN * 60_000) / msPerIndex));
      for (let i = 0; i < padCount; i += 1) {
        labels.push("");
        scoreData.push(null);
        perclosData.push(null);
      }
    }
  }

  const data = {
    labels,
    datasets: [
      {
        label: "Fatigue score",
        data: scoreData,
        borderColor: scoreLineColor,
        backgroundColor: "transparent",
        pointRadius: 0,
        borderWidth: 2,
        tension: 0.25,
      },
      {
        label: "PERCLOS %",
        data: perclosData,
        borderColor: perclosLineColor,
        backgroundColor: "transparent",
        pointRadius: 0,
        borderWidth: 2,
        tension: 0.25,
      },
    ],
  };

  const distractionBandsPlugin = createDistractionBandsPlugin(samples, distractionEpisodes, distractionBandColor);
  const forecastProjectionPlugin = createForecastProjectionPlugin(
    samples,
    liveForecast,
    projectionLineColor,
    FATIGUE_MILD_MAX
  );

  const options = {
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
  };

  return { data, options, plugins: [distractionBandsPlugin, forecastProjectionPlugin] };
}
