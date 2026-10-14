// Author-time content check for the PDF session report feature. Boots the
// real Vite dev server, opens the actual app in headless Chromium (so
// <canvas>/Chart.js are real), runs buildReport -> renderReportCharts ->
// renderSessionReportPdf for a full-featured and an old-format fake session
// (see scripts/report-test-fixtures.mjs), writes both PDFs to
// scripts/output/ (gitignored), and extracts their text via pdfjs-dist to
// confirm key numbers/words made it into the document. Same structural
// pattern as scripts/screenshot-forecast.mjs. Never imported by the app.
//
// Does NOT render a PNG preview itself - Playwright's bundled Chromium
// ships without the PDF-viewer plugin (confirmed while building this
// script: direct navigation to a PDF is always treated as a download, and
// an <embed type="application/pdf"> reports "Couldn't load plugin"), and
// driving pdfjs-dist's own renderer inside that same page hung indefinitely
// rather than failing cleanly. Visual review of the written PDFs is done
// directly afterwards (Claude's Read tool opens .pdf files natively).
// Run with:
//   node scripts/generate-report-samples.mjs
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  buildFullFeaturedSession,
  fullFeaturedSessionDurationSeconds,
  buildOldFormatSession,
  oldFormatSessionDurationSeconds,
} from "./report-test-fixtures.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(REPO_ROOT, "scripts", "output");
mkdirSync(OUT_DIR, { recursive: true });

let failures = 0;
function assert(label, condition, detail = "") {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}  ${detail}`);
  }
}

const FIXTURES = [
  {
    name: "full",
    session: buildFullFeaturedSession(),
    durationSeconds: fullFeaturedSessionDurationSeconds(),
  },
  {
    name: "old",
    session: buildOldFormatSession(),
    durationSeconds: oldFormatSessionDurationSeconds(),
  },
];

const server = await createServer({ root: REPO_ROOT, server: { port: 5184 } });
await server.listen();
const url = "http://localhost:5184/";

const browser = await chromium.launch();

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(url);

  for (const { name, session, durationSeconds } of FIXTURES) {
    console.log(`\n--- ${name} session ---`);

    // Runs the real app's own ESM modules directly via Vite's dev-server
    // module graph (no separate bundling step), the same trick
    // scripts/screenshot-forecast.mjs relies on implicitly by loading the
    // actual app. Returns the generated PDF's bytes as a plain array so
    // they can cross back out of the page context into Node.
    const bytes = await page.evaluate(
      async ({ session, durationSeconds }) => {
        const { buildReport } = await import("/src/utils/report/buildReport.js");
        const { renderReportCharts } = await import("/src/utils/report/renderCharts.js");
        const { renderSessionReportPdf } = await import("/src/utils/report/renderPdf.js");

        const reportData = buildReport(session, { durationSeconds });
        const chartImages = await renderReportCharts(reportData.chartData);
        const blob = await renderSessionReportPdf(reportData, chartImages);
        const buf = await blob.arrayBuffer();
        return Array.from(new Uint8Array(buf));
      },
      { session, durationSeconds }
    );

    const pdfPath = path.join(OUT_DIR, `webvision-report-${name}.pdf`);
    writeFileSync(pdfPath, Buffer.from(bytes));
    console.log(`  wrote ${pdfPath} (${bytes.length} bytes)`);
    assert(`${name}: PDF file is non-trivial in size`, bytes.length > 5000, `${bytes.length} bytes`);

    await extractAndCheckText(name, pdfPath, session, durationSeconds);
  }
} finally {
  await browser.close();
  await server.close();
}

// Loads pdfjs-dist's Node-compatible ("legacy") build and concatenates the
// text of every page, then checks a handful of known values from the
// fixture actually appear somewhere in it - a light-touch check, not full
// table-cell parsing.
async function extractAndCheckText(name, pdfPath, session, durationSeconds) {
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(readFileSync(pdfPath));
  const doc = await pdfjsLib.getDocument({ data, useWorkerFetch: false, isEvalSupported: false }).promise;

  let fullText = "";
  for (let i = 1; i <= doc.numPages; i += 1) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    fullText += content.items.map((item) => item.str).join(" ") + "\n";
  }

  console.log(`  extracted text from ${doc.numPages} page(s)`);

  assert(`${name}: title is present`, fullText.includes("WebVision") && fullText.includes("Session Report"));
  assert(`${name}: page-number footer is present`, /Page 1 of \d+/.test(fullText));
  assert(`${name}: duration (minutes) is present`, fullText.includes(`${Math.round(durationSeconds / 60)}m`));
  assert(
    `${name}: microsleep count is present`,
    fullText.includes(String(session.summary.totalMicrosleeps ?? 0))
  );
  assert(`${name}: disclosure footer note is present`, fullText.includes("Generated locally in your browser"));

  if (name === "full") {
    assert(`${name}: 'High fatigue detected' verdict is present`, fullText.includes("High fatigue detected"));
    assert(`${name}: 'Not recorded' never appears (every field present)`, !fullText.includes("Not recorded"));
    assert(`${name}: event-timeline truncation note is present`, fullText.includes("more event(s) not shown"));
  } else {
    assert(`${name}: 'Not recorded' appears for missing fields`, fullText.includes("Not recorded"));
  }
}

console.log(failures === 0 ? "\nAll report-sample checks passed." : `\n${failures} report-sample check(s) FAILED.`);
process.exitCode = failures > 0 ? 1 : 0;
