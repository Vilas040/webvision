// Chart.js plugin: draws faint shaded vertical bands behind the fatigue
// line chart for each distraction/away episode, so the two signals can be
// visually compared on one timeline. The chart's x-axis is a category
// scale (one tick per sample, see FatigueLineChart.jsx's `labels`), so this
// plugin translates each episode's real start/end timestamp into the
// sample INDEX position the chart actually plots, rather than assuming a
// fixed time-per-pixel.

// Finds the (possibly fractional) sample index closest to `timeMs`,
// clamped to the array's bounds, linearly interpolating between the two
// samples that bracket it so a band edge isn't snapped to whichever
// sample happens to be nearest.
function indexForTime(samples, timeMs) {
  if (samples.length === 0) return null;
  if (timeMs <= samples[0].t) return 0;
  const lastIndex = samples.length - 1;
  if (timeMs >= samples[lastIndex].t) return lastIndex;

  for (let i = 0; i < lastIndex; i++) {
    if (samples[i].t <= timeMs && timeMs <= samples[i + 1].t) {
      const span = samples[i + 1].t - samples[i].t;
      const frac = span === 0 ? 0 : (timeMs - samples[i].t) / span;
      return i + frac;
    }
  }
  return null;
}

// Returns a one-off Chart.js plugin object (not globally registered - see
// its `plugins={[...]}` usage in FatigueLineChart.jsx) that shades the
// chart area for each `{ start, end }` episode in `episodes`.
export function createDistractionBandsPlugin(samples, episodes, bandColor) {
  return {
    id: "distractionBands",
    beforeDatasetsDraw(chart) {
      if (!episodes || episodes.length === 0 || !samples || samples.length === 0) return;
      const { ctx, chartArea, scales } = chart;
      if (!chartArea) return;

      ctx.save();
      ctx.fillStyle = bandColor;
      for (const episode of episodes) {
        const startIndex = indexForTime(samples, episode.start);
        const endIndex = indexForTime(samples, episode.end);
        if (startIndex === null || endIndex === null) continue;

        const xStart = scales.x.getPixelForValue(startIndex);
        const xEnd = scales.x.getPixelForValue(endIndex);
        const left = Math.min(xStart, xEnd);
        const width = Math.max(2, Math.abs(xEnd - xStart));
        ctx.fillRect(left, chartArea.top, width, chartArea.bottom - chartArea.top);
      }
      ctx.restore();
    },
  };
}
