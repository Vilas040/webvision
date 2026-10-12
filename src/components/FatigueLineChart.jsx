import { useMemo } from "react";
import { Line } from "react-chartjs-2";
import { useResolvedTheme } from "../utils/theme.js";
import { formatElapsedClock } from "../utils/format.js";
import { createDistractionBandsPlugin } from "../utils/chartDistractionBands.js";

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

// Line chart of fatigue score + PERCLOS over time. Used two places:
//  - the Live tab, fed the trailing 5-minute rolling window of samples
//  - the History tab's session detail view, fed one whole past session's samples
// Both pass a `samples` array of { t, score, perclos } plus the session's
// `startTime`, so each point can be labeled with elapsed time (mm:ss) since
// the session began, instead of a full wall-clock timestamp.
export default function FatigueLineChart({ samples, startTime, distractionEpisodes = [] }) {
  // Re-renders (and recomputes the colors below) whenever the user
  // toggles light/dark mode - see useResolvedTheme's comment in theme.js
  // for why this is a hook instead of a prop passed down from App.jsx.
  const theme = useResolvedTheme();
  const axisColor = AXIS_COLOR[theme];
  const gridColor = GRID_COLOR[theme];
  const surfaceColor = SURFACE_COLOR[theme];
  const textHColor = TEXT_H_COLOR[theme];
  const borderColor = BORDER_COLOR[theme];
  const scoreLineColor = SCORE_LINE_COLOR[theme];
  const perclosLineColor = PERCLOS_LINE_COLOR[theme];
  const distractionBandColor = DISTRACTION_BAND_COLOR[theme];

  // useMemo avoids rebuilding these objects on every render for no reason -
  // they only need to change when the underlying samples, or the theme
  // (which changes the line colors), do.
  const data = useMemo(() => {
    // Defensive: `startTime` should always be a real timestamp by the time
    // any sample exists (see AppView.jsx's calibration gate), but guarding
    // against a null/undefined startTime here too is what stops a raw
    // epoch-ms timestamp from ever being formatted as if it were itself an
    // elapsed duration (`s.t - null` would otherwise coerce to `s.t`).
    const labels = samples.map((s) => formatElapsedClock(startTime == null ? 0 : s.t - startTime));
    return {
      labels,
      datasets: [
        {
          label: "Fatigue score",
          data: samples.map((s) => s.score),
          borderColor: scoreLineColor,
          backgroundColor: "transparent",
          pointRadius: 0,
          borderWidth: 2,
          tension: 0.25,
        },
        {
          label: "PERCLOS %",
          data: samples.map((s) => s.perclos),
          borderColor: perclosLineColor,
          backgroundColor: "transparent",
          pointRadius: 0,
          borderWidth: 2,
          tension: 0.25,
        },
      ],
    };
  }, [samples, startTime, scoreLineColor, perclosLineColor]);

  // A one-off plugin (not globally registered) so no other chart is
  // affected - see createDistractionBandsPlugin's own comment.
  const distractionBandsPlugin = useMemo(
    () => createDistractionBandsPlugin(samples, distractionEpisodes, distractionBandColor),
    [samples, distractionEpisodes, distractionBandColor]
  );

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
          <Line data={data} options={options} plugins={[distractionBandsPlugin]} />
        </div>
      )}
    </div>
  );
}
