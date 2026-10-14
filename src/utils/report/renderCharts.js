// Off-screen Chart.js rendering for the PDF report: builds the same 3
// charts the Analytics panel/History tab already show on screen, but on a
// detached <canvas> that's never attached to the page, in a fixed light
// theme, at a higher pixel resolution so they print sharp regardless of
// the viewer's current site theme. Reuses the exact same config-builder
// functions the on-screen chart components export (see
// buildFatigueLineChartConfig/buildStateTimeChartConfig/
// buildBlinkDurationChartConfig) - not copies of their colors/shapes.
//
// `chart.js` itself is already a real, eager dependency of the app (loaded
// via src/utils/chartSetup.js at startup), so importing it here adds no new
// bundle weight - only this file, buildReport.js, renderPdf.js, and the
// jspdf/jspdf-autotable packages are behind the feature's one lazy
// dynamic import() (see useReportDownload.js).

import { Chart } from "chart.js";
import { buildFatigueLineChartConfig } from "../chartFatigueLineConfig.js";
import { buildStateTimeChartConfig } from "../chartStateTimeConfig.js";
import { buildBlinkDurationChartConfig } from "../chartBlinkDurationConfig.js";

// 2x a typical on-screen chart card's rendered size, for a crisp result once
// embedded (and scaled back down) in the PDF.
const CHART_PIXEL_WIDTH = 1600;
const CHART_PIXEL_HEIGHT = 900;

// Chart.js canvases are transparent by default; a PDF page is opaque white,
// so this one-off plugin paints a white background first, guaranteeing the
// captured PNG never shows through to whatever a given PDF viewer puts
// behind a transparent image.
const whiteBackgroundPlugin = {
  id: "reportWhiteBackground",
  beforeDraw(chart) {
    const { ctx } = chart;
    ctx.save();
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, chart.width, chart.height);
    ctx.restore();
  },
};

// Draws one chart config on a detached canvas and captures it as a PNG data
// URL (plus its pixel dimensions, so renderPdf.js can embed it at the
// correct aspect ratio instead of guessing), then destroys the Chart.js
// instance (in a `finally`, so a mid-render exception can never leak one).
// Every config passed in already sets `animation:false`, so Chart.js paints
// synchronously inside the constructor - toDataURL immediately after is
// safe, no extra wait needed.
function captureChart({ type, data, options, plugins = [] }) {
  const canvas = document.createElement("canvas");
  canvas.width = CHART_PIXEL_WIDTH;
  canvas.height = CHART_PIXEL_HEIGHT;
  const ctx = canvas.getContext("2d");

  const reportOptions = {
    ...options,
    // The on-screen configs set responsive:true so the chart fills its
    // container's layout box - but this canvas is never attached to the
    // DOM, so it has no container to measure, and Chart.js's responsive
    // resize logic would collapse it to 0x0 (producing a blank/invalid
    // image) if left on. Pinning the canvas's own width/height attributes
    // (set just above) and turning responsive off is what makes Chart.js
    // trust those pixel dimensions instead.
    responsive: false,
    maintainAspectRatio: false,
    // Already rendering at CHART_PIXEL_WIDTH/HEIGHT real pixels - doubling
    // again via devicePixelRatio would waste memory for no sharper result.
    devicePixelRatio: 1,
    // A per-instance override (not a global Chart.defaults mutation, which
    // would risk the on-screen "Geist Pixel" charts briefly picking up the
    // wrong font if one re-rendered at the same moment): the brief asks for
    // standard Helvetica in the PDF, matching jsPDF's own default text font.
    font: { family: "Helvetica, Arial, sans-serif" },
  };

  let chart;
  try {
    chart = new Chart(ctx, { type, data, options: reportOptions, plugins: [whiteBackgroundPlugin, ...plugins] });
    return { dataUrl: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height };
  } finally {
    chart?.destroy();
  }
}

// Renders the 3 report charts off-screen and returns a PNG data URL for
// each, or `null` for any chart with nothing to show - e.g. the
// blink-duration chart on a session saved before blink-quality tracking
// existed. renderPdf.js treats `null` as "omit this chart's section
// entirely", matching the on-screen empty-state behavior instead of
// printing a blank chart.
export async function renderReportCharts(chartData) {
  const { samples, startTime, distractionEpisodes, secondsAlert, secondsMild, secondsHigh, hasBlinkDurationData } =
    chartData;

  const fatiguePerclos =
    samples.length === 0
      ? null
      : captureChart({
          type: "line",
          ...buildFatigueLineChartConfig({
            samples,
            startTime,
            distractionEpisodes,
            liveForecast: null,
            theme: "light",
          }),
        });

  const stateTime =
    secondsAlert + secondsMild + secondsHigh <= 0
      ? null
      : captureChart({
          type: "doughnut",
          ...buildStateTimeChartConfig({ secondsAlert, secondsMild, secondsHigh, theme: "light" }),
        });

  const blinkDuration = !hasBlinkDurationData
    ? null
    : captureChart({
        type: "line",
        ...buildBlinkDurationChartConfig({ samples, startTime, theme: "light" }),
      });

  return { fatiguePerclos, stateTime, blinkDuration };
}
