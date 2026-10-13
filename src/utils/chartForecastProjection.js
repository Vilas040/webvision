// Chart.js plugin: draws a faint dashed projection line on the LIVE fatigue
// line chart only, extending from the current score along the fitted trend
// (see utils/forecast.js) up to the High threshold or a fixed number of
// minutes ahead, whichever comes first. Never touches the chart's real
// `data`/`labels` - it paints directly on the canvas, same technique as
// chartDistractionBands.js, so nothing here is ever saved to history and
// the x-axis labels are never affected.

// How far ahead the projection is allowed to reach, even if the High
// threshold is still further out than this.
export const PROJECTION_MAX_HORIZON_MIN = 10;

// Returns a one-off Chart.js plugin object (not globally registered - see
// its `plugins={[...]}` usage in FatigueLineChart.jsx). Only draws anything
// while `liveForecast.trend === "rising"` - a stable/falling/not-ready
// forecast has nothing worth projecting.
export function createForecastProjectionPlugin(samples, liveForecast, lineColor, highThreshold) {
  return {
    id: "forecastProjection",
    afterDatasetsDraw(chart) {
      if (!liveForecast || liveForecast.trend !== "rising" || !samples || samples.length < 2) return;
      const { slopePerMin } = liveForecast;
      if (!(slopePerMin > 0)) return;

      const { ctx, chartArea, scales } = chart;
      if (!chartArea) return;

      const lastIndex = samples.length - 1;
      const lastSample = samples[lastIndex];
      const prevSample = samples[lastIndex - 1];
      const msPerIndex = lastSample.t - prevSample.t;
      if (!(msPerIndex > 0)) return;

      // How many minutes ahead to project: far enough to reach the High
      // threshold, capped at PROJECTION_MAX_HORIZON_MIN either way.
      const minutesToHighCap =
        highThreshold > lastSample.score ? (highThreshold - lastSample.score) / slopePerMin : 0;
      const horizonMin = Math.max(0, Math.min(PROJECTION_MAX_HORIZON_MIN, minutesToHighCap || PROJECTION_MAX_HORIZON_MIN));
      if (horizonMin <= 0) return;

      const targetScore = Math.min(highThreshold, lastSample.score + slopePerMin * horizonMin);
      const targetIndex = lastIndex + (horizonMin * 60_000) / msPerIndex;

      const x0 = scales.x.getPixelForValue(lastIndex);
      const y0 = scales.y.getPixelForValue(lastSample.score);
      const x1 = scales.x.getPixelForValue(targetIndex);
      const y1 = scales.y.getPixelForValue(targetScore);

      ctx.save();
      ctx.beginPath();
      ctx.rect(chartArea.left, chartArea.top, chartArea.right - chartArea.left, chartArea.bottom - chartArea.top);
      ctx.clip();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.restore();
    },
  };
}
