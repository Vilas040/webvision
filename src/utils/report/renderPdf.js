// jsPDF drawing for the PDF session report. The only file that imports
// `jspdf`/`jspdf-autotable` - both are only ever reached via the dynamic
// import() in useReportDownload.js, so Vite/Rollup puts this file plus
// those two packages in their own lazy chunk, never the main bundle.
//
// Uses jsPDF's built-in Helvetica (never doc.addFont()) and millimetre
// units throughout, matching A4's 210x297mm. Brand presence comes from the
// logo image (rasterized from /favicon.svg) and the site's violet accent
// color drawn as plain vector shapes/text - no embedded pixel font.

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { formatDuration, formatPeakScore } from "../format.js";
import { MISSING } from "./buildReport.js";

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 15;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_RESERVE = 14; // room left at the bottom of every page for the page-number line

const ACCENT_COLOR = "#6d4aff"; // --color-primary (light theme), the same violet FatigueLineChart.jsx uses for the score line
const MUTED_TEXT_COLOR = "#6b6b80"; // matches the charts' own light-theme AXIS_COLOR
const HEADING_TEXT_COLOR = "#12142b"; // matches the charts' own light-theme TEXT_H_COLOR

// Verdict heading colors - same literal values as theme.js's
// STATE_COLORS_LIGHT, but keyed by the 3 verdict strings (buildReport.js's
// computeVerdict()) rather than the 3 fatigue-state strings, since those
// are different enums even though they share a color scale.
const VERDICT_COLOR = {
  "Mostly alert": "#15803d",
  "Signs of fatigue": "#b45309",
  "High fatigue detected": "#dc2626",
};

const CHART_SECTIONS = [
  { key: "fatiguePerclos", title: "Fatigue score & PERCLOS over time" },
  { key: "stateTime", title: "Time spent in each state" },
  { key: "blinkDuration", title: "Blink duration over time" },
];

// Renders `MISSING` (buildReport.js's sentinel for "this session predates
// this field") as the given label - the only place that string-ification
// happens, so buildReport.js stays free of presentation text. Everything
// else (a real number/string) passes straight through, via `format` if one
// is given.
function display(value, { missingLabel = "—", format } = {}) {
  if (value === MISSING) return missingLabel;
  if (value == null) return missingLabel;
  return format ? format(value) : String(value);
}

// Loaded once per module (the logo never changes within a page session) and
// reused across repeated exports without re-fetching/re-rasterizing.
let cachedLogoDataUrl = null;

// Rasterizes the static /favicon.svg (the one non-animated copy of the
// WebVision logo mark - see its own file comment) onto an offscreen canvas,
// larger than its native 32x32 viewBox so it stays crisp at print
// resolution, then reads it back out as a PNG data URL jsPDF can embed.
async function loadLogoDataUrl() {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;

  const response = await fetch("/favicon.svg");
  const svgText = await response.text();
  const svgUrl = `data:image/svg+xml;base64,${btoa(svgText)}`;

  const image = new Image();
  image.src = svgUrl;
  await image.decode();

  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  canvas.getContext("2d").drawImage(image, 0, 0, size, size);

  cachedLogoDataUrl = canvas.toDataURL("image/png");
  return cachedLogoDataUrl;
}

// Advances past a block of the given height, starting a new page first if
// it wouldn't fit above the footer reserve. Returns the Y to draw at.
function ensureSpace(doc, cursorY, neededHeight) {
  if (cursorY + neededHeight > PAGE_HEIGHT - FOOTER_RESERVE) {
    doc.addPage();
    return MARGIN;
  }
  return cursorY;
}

function drawHeader(doc, reportData, logoDataUrl) {
  const { meta } = reportData;
  const startDate = new Date(meta.startTime);

  if (logoDataUrl) {
    doc.addImage(logoDataUrl, "PNG", MARGIN, 12, 10, 10);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(HEADING_TEXT_COLOR);
  doc.text("WebVision — Session Report", MARGIN + 14, 19);

  const endLabel = meta.endTime ? new Date(meta.endTime).toLocaleTimeString() : "in progress";
  const driverPart = meta.driverName ? `  •  Driver: ${meta.driverName}${meta.tripType ? ` (${meta.tripType})` : ""}` : "";
  const metaLine =
    `${startDate.toLocaleDateString()}  •  ` +
    `${startDate.toLocaleTimeString()} – ${endLabel}  •  ` +
    `Duration: ${formatDuration(meta.durationSeconds)}` +
    driverPart;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(MUTED_TEXT_COLOR);
  doc.text(metaLine, MARGIN + 14, 25);

  doc.setDrawColor(ACCENT_COLOR);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, 30, PAGE_WIDTH - MARGIN, 30);

  return 38; // next cursorY
}

function drawSummary(doc, reportData, cursorY) {
  const { verdict, keyNumbers } = reportData;
  let y = cursorY;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(VERDICT_COLOR[verdict.verdict] ?? HEADING_TEXT_COLOR);
  doc.text(verdict.verdict, MARGIN, y);
  y += 6;

  if (verdict.reasons.length > 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(MUTED_TEXT_COLOR);
    doc.text(verdict.reasons.join("; "), MARGIN, y);
    y += 7;
  } else {
    y += 3;
  }

  const cells = [
    ["Average score", display(keyNumbers.avgScore, { format: (v) => String(Math.round(v)) })],
    ["Peak score", display(keyNumbers.peakScore, { format: formatPeakScore })],
    ["PERCLOS (avg)", display(keyNumbers.avgPerclos, { format: (v) => `${Math.round(v)}%` })],
    ["Microsleeps", display(keyNumbers.totalMicrosleeps)],
    ["Yawns", display(keyNumbers.totalYawns)],
    ["Nods", display(keyNumbers.totalNods)],
  ];

  const columnWidth = CONTENT_WIDTH / 3;
  cells.forEach(([label, value], index) => {
    const col = index % 3;
    const row = Math.floor(index / 3);
    const x = MARGIN + col * columnWidth;
    const rowY = y + row * 14;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(MUTED_TEXT_COLOR);
    doc.text(label, x, rowY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(HEADING_TEXT_COLOR);
    doc.text(value, x, rowY + 6);
  });

  return y + 14 * 2 + 6; // 2 rows of cells, plus a little breathing room
}

function drawCharts(doc, chartImages, cursorY) {
  let y = cursorY;
  for (const section of CHART_SECTIONS) {
    const chart = chartImages[section.key];
    if (!chart) continue; // no data for this chart - omit the whole section, not a blank box

    const height = CONTENT_WIDTH * (chart.height / chart.width);
    y = ensureSpace(doc, y, height + 8);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(HEADING_TEXT_COLOR);
    doc.text(section.title, MARGIN, y);
    y += 4;

    doc.addImage(chart.dataUrl, "PNG", MARGIN, y, CONTENT_WIDTH, height);
    y += height + 8;
  }
  return y;
}

function drawMetricsTables(doc, reportData, cursorY) {
  const { metricsTables } = reportData;
  let y = cursorY;

  const sections = [
    {
      title: "Eyes",
      rows: [
        ["Blinks", display(metricsTables.eyes.totalBlinks, { missingLabel: "Not recorded" })],
        [
          "Blink rate",
          display(metricsTables.eyes.avgBlinkRate, {
            missingLabel: "Not recorded",
            format: (v) => `${Math.round(v)}/min`,
          }),
        ],
        [
          "Average blink duration",
          display(metricsTables.eyes.avgBlinkDurationMs, {
            missingLabel: "Not recorded",
            format: (v) => `${Math.round(v)}ms`,
          }),
        ],
        ["Slow blinks", display(metricsTables.eyes.slowBlinks, { missingLabel: "Not recorded" })],
      ],
    },
    {
      title: "Mouth and head",
      rows: [
        ["Yawns", display(metricsTables.mouthHead.totalYawns)],
        ["Nods", display(metricsTables.mouthHead.totalNods)],
      ],
    },
    {
      title: "Attention",
      rows: [
        ["Distractions", display(metricsTables.attention.totalDistractions, { missingLabel: "Not recorded" })],
        [
          "Time distracted",
          display(metricsTables.attention.secondsDistracted, {
            missingLabel: "Not recorded",
            format: (v) => formatDuration(v),
          }),
        ],
      ],
    },
    {
      title: "Eye health",
      rows: [
        [
          "Eye breaks taken",
          metricsTables.eyeHealth.eyeBreaksTaken === MISSING || metricsTables.eyeHealth.eyeBreaksPrompted === MISSING
            ? "Not recorded"
            : `${metricsTables.eyeHealth.eyeBreaksTaken} / ${metricsTables.eyeHealth.eyeBreaksPrompted}`,
        ],
        [
          "Focused screen time",
          display(metricsTables.eyeHealth.secondsFocused, {
            missingLabel: "Not recorded",
            format: (v) => formatDuration(v),
          }),
        ],
      ],
    },
    {
      title: "Forecast",
      rows: [
        ["Early warnings", display(metricsTables.forecast.earlyWarnings, { missingLabel: "Not recorded" })],
        ["Forecast accuracy", display(metricsTables.forecast.forecastAccuracy, { missingLabel: "Not recorded" })],
      ],
    },
  ];

  for (const section of sections) {
    y = ensureSpace(doc, y, 14 + section.rows.length * 7);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(HEADING_TEXT_COLOR);
    doc.text(section.title, MARGIN, y);

    autoTable(doc, {
      startY: y + 2,
      margin: { left: MARGIN, right: MARGIN },
      head: [["Metric", "Value"]],
      body: section.rows,
      theme: "grid",
      styles: { font: "helvetica", fontSize: 9, textColor: HEADING_TEXT_COLOR },
      headStyles: { fillColor: ACCENT_COLOR, textColor: "#ffffff" },
    });

    y = doc.lastAutoTable.finalY + 8;
  }

  return y;
}

function drawTimeline(doc, reportData, cursorY) {
  const { timeline } = reportData;
  let y = ensureSpace(doc, cursorY, 20);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(HEADING_TEXT_COLOR);
  doc.text("Event timeline", MARGIN, y);

  autoTable(doc, {
    startY: y + 2,
    margin: { left: MARGIN, right: MARGIN },
    head: [["Elapsed", "Event"]],
    body: timeline.events.map((e) => [e.elapsed, e.label]),
    theme: "grid",
    styles: { font: "helvetica", fontSize: 8, textColor: HEADING_TEXT_COLOR },
    headStyles: { fillColor: ACCENT_COLOR, textColor: "#ffffff" },
    columnStyles: { 0: { cellWidth: 22 } },
  });

  y = doc.lastAutoTable.finalY + 4;

  if (timeline.omittedCount > 0) {
    y = ensureSpace(doc, y, 6);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8);
    doc.setTextColor(MUTED_TEXT_COLOR);
    doc.text(`…and ${timeline.omittedCount} more event(s) not shown.`, MARGIN, y);
    y += 6;
  }

  return y;
}

function drawRecommendations(doc, reportData, cursorY) {
  const { recommendations } = reportData;
  let y = ensureSpace(doc, cursorY, 14);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(HEADING_TEXT_COLOR);
  doc.text("Recommendations", MARGIN, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(HEADING_TEXT_COLOR);
  for (const tip of recommendations) {
    const lines = doc.splitTextToSize(`•  ${tip}`, CONTENT_WIDTH - 2);
    y = ensureSpace(doc, y, lines.length * 5 + 2);
    doc.text(lines, MARGIN, y);
    y += lines.length * 5 + 2;
  }

  return y;
}

const DISCLOSURE_TEXT =
  "Generated locally in your browser — no video or data left this device. WebVision is an assistive " +
  "research prototype, not a certified medical or automotive safety device. MCA project, Dayananda Sagar College of Engineering — Vilas G V.";

// Draws page numbers on every page, plus the fixed disclosure note on the
// last page only. Run once after all other content, since only at that
// point is the final page count known.
function drawFooters(doc) {
  const totalPages = doc.internal.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(MUTED_TEXT_COLOR);
    doc.text(`Page ${page} of ${totalPages}`, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 8, { align: "right" });

    if (page === totalPages) {
      const lines = doc.splitTextToSize(DISCLOSURE_TEXT, CONTENT_WIDTH - 30);
      doc.setFontSize(7.5);
      doc.text(lines, MARGIN, PAGE_HEIGHT - 8 - (lines.length - 1) * 3.5);
    }
  }
}

// Draws the full report and returns a `Blob` (application/pdf) ready to
// download. `reportData` comes from buildReport.js, `chartImages` from
// renderCharts.js (each entry either `{dataUrl,width,height}` or `null`).
export async function renderSessionReportPdf(reportData, chartImages) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });

  const logoDataUrl = await loadLogoDataUrl().catch(() => null);

  let y = drawHeader(doc, reportData, logoDataUrl);
  y = drawSummary(doc, reportData, y);
  y = drawCharts(doc, chartImages, y);
  y = drawMetricsTables(doc, reportData, y);
  y = drawTimeline(doc, reportData, y);
  drawRecommendations(doc, reportData, y);

  drawFooters(doc);

  return doc.output("blob");
}
