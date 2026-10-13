// Author-time visual-check tool for the fatigue forecast feature (new
// "Forecast" MetricGroup card, ForecastToast, live chart projection, and
// the two new "Early warnings"/"Forecast accuracy" stat cards). Boots the
// real Vite dev server, opens the actual app in headless Chromium, injects
// a synthetic session straight into IndexedDB (same shape storage.js/
// session.js produce, extended with forecastWarning events + their
// outcome), opens it in the History tab, and screenshots the Analytics
// panel + session detail - at both 1440px/390px and both themes. Also
// asserts (via real DOM) that the two new stat cards are present and the
// existing FatigueLineChart/StateTimeChart row still splits evenly (same
// technique scripts/preview-blink-quality.mjs already uses).
//
// Known limitation (see the plan's own note): this canNOT exercise the
// LIVE "Forecast" card actually reading "Rising (High in ~N min)", or the
// live chart's dashed projection - both require MediaPipe to detect a real
// face and calibration to finish, which headless Chromium can't fake
// without a real face video fixture. This script instead captures the
// Live tab's camera-off/idle layout, to confirm nothing there shifted.
//
// Never imported by the app. Run with:
//   node scripts/screenshot-forecast.mjs
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(REPO_ROOT, "scripts", "preview-output");
mkdirSync(OUT_DIR, { recursive: true });

const WIDTHS = [
  { label: "1440", width: 1440, height: 900 },
  { label: "390", width: 390, height: 844 },
];
const THEMES = ["dark", "light"];

// A ~6-minute session with a rising score (so there's something plausible
// for the forecast to have been tracking), two early warnings (one hit,
// one miss, so the accuracy card reads a real "50%" rather than "-"), and
// matching summary tallies.
function buildFakeSession() {
  const startTime = Date.now() - 6 * 60 * 1000;
  const samples = [];
  for (let i = 0; i < 72; i += 1) {
    const t = startTime + i * 5000;
    samples.push({ t, score: 10 + i * 0.5, perclos: 2 + i * 0.3, ear: 0.28, bpm: 14, avgBlinkMs: 220, faceDetected: true });
  }
  const events = [
    { t: startTime + 60_000, type: "forecastWarning", predictedMinutes: 4, outcome: "hit" },
    { t: startTime + 240_000, type: "forecastWarning", predictedMinutes: 5, outcome: "miss" },
  ];

  return {
    id: "preview-forecast-session",
    startTime,
    endTime: startTime + 6 * 60 * 1000,
    samples,
    events,
    distractionEpisodes: [],
    summary: {
      avgScore: 28,
      peakScore: 46,
      totalBlinks: 40,
      totalYawns: 1,
      totalNods: 1,
      totalMicrosleeps: 0,
      totalAlerts: 1,
      secondsAlert: 200,
      secondsMild: 160,
      secondsHigh: 0,
      totalDistractions: 0,
      secondsDistracted: 0,
      avgBlinkDurationMs: 220,
      slowBlinks: 2,
      avgBlinkRate: 12,
      earlyWarnings: 2,
      forecastHits: 1,
      forecastMisses: 1,
    },
  };
}

async function injectFakeSession(page, session) {
  await page.evaluate((s) => {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("webvision", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("sessions")) {
          const store = db.createObjectStore("sessions", { keyPath: "id" });
          store.createIndex("startTime", "startTime");
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("sessions", "readwrite");
        tx.objectStore("sessions").put(s);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }, session);
}

const server = await createServer({ root: REPO_ROOT, server: { port: 5183 } });
await server.listen();
const url = "http://localhost:5183/";

const browser = await chromium.launch();
let assertFailures = 0;
function assert(label, condition, detail = "") {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    assertFailures += 1;
    console.log(`  FAIL  ${label}  ${detail}`);
  }
}

try {
  for (const { label, width, height } of WIDTHS) {
    for (const theme of THEMES) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
      await page.goto(url);
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
        localStorage.setItem("webvision.analyticsOpen", "true");
      }, theme);
      const session = buildFakeSession();
      await injectFakeSession(page, session);
      await page.reload();
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);

      // Past the landing page's "Slide to enter" gate - same keyboard
      // shortcut scripts/preview-blink-quality.mjs already uses.
      const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
      await slideBtn.focus();
      await slideBtn.press("Enter");
      await page.waitForTimeout(600);

      const prefix = `forecast-${label}-${theme}`;

      // --- Live tab, camera-off/idle layout - confirms nothing shifted ---
      await page.waitForSelector(".camera-idle-face");
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-live-idle.png`), fullPage: true });

      // --- Analytics panel (no camera needed - isAnalyticsOpen is persisted) ---
      await page.waitForSelector(".analytics-panel");
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-analytics.png`), fullPage: true });

      // The original charts-row (FatigueLineChart + StateTimeChart) must still
      // split evenly - the forecast projection lives INSIDE FatigueLineChart
      // (a canvas plugin), not as a new sibling chart, so nothing should have
      // changed here.
      const chartsRows = await page.$$(".analytics-panel > .charts-row");
      if (chartsRows.length >= 1) {
        const firstRowChildren = await chartsRows[0].$$(":scope > *");
        assert(`${prefix}: first charts-row still has exactly 2 children`, firstRowChildren.length === 2, `got ${firstRowChildren.length}`);
        if (firstRowChildren.length === 2) {
          const box0 = await firstRowChildren[0].boundingBox();
          const box1 = await firstRowChildren[1].boundingBox();
          const widthsClose = box0 && box1 && Math.abs(box0.width - box1.width) < 2;
          assert(
            `${prefix}: FatigueLineChart/StateTimeChart remain equal width`,
            widthsClose,
            `box0.width=${box0?.width} box1.width=${box1?.width}`
          );
        }
      }

      // The Live tab's own Analytics cards reflect the CURRENT live session
      // (currentSummary in AppView.jsx), not the injected fake History
      // session - since no camera/session has run here, "Forecast
      // accuracy" should correctly read "-" (nothing resolved yet), same
      // as computeForecastAccuracy's own 0-resolved case.
      const cardLabels = await page.$$eval(".analytics-panel .card-label", (els) => els.map((e) => e.textContent));
      for (const cardLabel of ["Early warnings", "Forecast accuracy"]) {
        assert(`${prefix}: stat card "${cardLabel}" present`, cardLabels.includes(cardLabel), `labels=${JSON.stringify(cardLabels)}`);
      }

      // --- History tab: open the injected session, screenshot SessionDetail ---
      await page.getByRole("button", { name: "History" }).click();
      const historyPanel = page.locator(".tab-panel:not(.tab-panel-hidden)");
      await historyPanel.locator(".session-list-item").first().click({ timeout: 5000 });
      await historyPanel.locator(".charts-row").first().waitFor({ timeout: 5000 });
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-history.png`), fullPage: true });

      const historyCardLabels = await historyPanel.locator(".card-label").allTextContents();
      for (const cardLabel of ["Early warnings", "Forecast accuracy"]) {
        assert(`${prefix}: History stat card "${cardLabel}" present`, historyCardLabels.includes(cardLabel), `labels=${JSON.stringify(historyCardLabels)}`);
      }
      const historyCardValues = await historyPanel.locator(".card").evaluateAll((els) =>
        els.map((e) => ({ label: e.querySelector(".card-label")?.textContent, value: e.querySelector(".card-value")?.textContent }))
      );
      const historyAccuracyCard = historyCardValues.find((c) => c.label === "Forecast accuracy");
      assert(
        `${prefix}: History Forecast accuracy reads "50%" for the injected 1 hit / 1 miss`,
        historyAccuracyCard?.value === "50%",
        `got ${historyAccuracyCard?.value}`
      );
      const historyEarlyWarningsCard = historyCardValues.find((c) => c.label === "Early warnings");
      assert(
        `${prefix}: History Early warnings reads "2"`,
        historyEarlyWarningsCard?.value === "2",
        `got ${historyEarlyWarningsCard?.value}`
      );

      console.log(`${prefix}: screenshots captured`);
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}

console.log(`\n${assertFailures === 0 ? "All layout assertions passed." : `${assertFailures} layout assertion(s) FAILED.`}`);
process.exitCode = assertFailures > 0 ? 1 : 0;
