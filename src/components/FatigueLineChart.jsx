import { useMemo } from "react";
import { Line } from "react-chartjs-2";
import { STATE_COLORS } from "../utils/theme.js";
import { formatElapsedClock } from "../utils/format.js";

// How many x-axis labels Chart.js is allowed to show at once. It picks
// which ones to skip (autoSkip below) - this just caps the total so the
// axis never gets crowded, regardless of how many samples there are.
const MAX_X_AXIS_TICKS = 8;

// Line chart of fatigue score + PERCLOS over time. Used two places:
//  - the Live tab, fed the trailing 5-minute rolling window of samples
//  - the History tab's session detail view, fed one whole past session's samples
// Both pass a `samples` array of { t, score, perclos } plus the session's
// `startTime`, so each point can be labeled with elapsed time (mm:ss) since
// the session began, instead of a full wall-clock timestamp.
export default function FatigueLineChart({ samples, startTime }) {
  // useMemo avoids rebuilding these objects on every render for no reason -
  // they only need to change when the underlying samples do.
  const data = useMemo(() => {
    const labels = samples.map((s) => formatElapsedClock(s.t - startTime));
    return {
      labels,
      datasets: [
        {
          label: "Fatigue score",
          data: samples.map((s) => s.score),
          borderColor: STATE_COLORS["High fatigue"],
          backgroundColor: "transparent",
          pointRadius: 0,
          borderWidth: 2,
          tension: 0.25,
        },
        {
          label: "PERCLOS %",
          data: samples.map((s) => s.perclos),
          borderColor: STATE_COLORS["Mild fatigue"],
          backgroundColor: "transparent",
          pointRadius: 0,
          borderWidth: 2,
          tension: 0.25,
        },
      ],
    };
  }, [samples, startTime]);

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
            maxRotation: 0, // never tilt the mm:ss labels
            autoSkip: true, // let Chart.js drop labels that would overlap
            maxTicksLimit: MAX_X_AXIS_TICKS, // ...but never show more than this many
          },
        },
        y: { min: 0, max: 100 },
      },
      plugins: {
        legend: { position: "top" },
      },
    }),
    []
  );

  if (samples.length === 0) {
    return <p className="chart-empty-message">No data yet - keep monitoring to build up the chart.</p>;
  }

  return (
    <div className="chart-container">
      <Line data={data} options={options} />
    </div>
  );
}
