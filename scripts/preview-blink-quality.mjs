// Author-time visual-check tool for the blink-quality feature (Eyes MetricGroup
// secondary rows, 3 new stat cards, new "Blink duration over time" chart). Boots the
// real Vite dev server, opens the actual app in headless Chromium, injects a
// synthetic session straight into IndexedDB (same shape storage.js/session.js
// produce), opens it in the History tab, and screenshots the Analytics panel (no
// camera needed - isAnalyticsOpen is a persisted localStorage flag, independent of
// camera state) and the session detail view - at both 1440px/390px and both themes.
// Also asserts (via real DOM bounding boxes) that the existing FatigueLineChart/
// StateTimeChart row still splits evenly, i.e. the new chart did NOT get added as a
// 3rd child of the existing .charts-row (which would shrink both to 1/3 width).
//
// Never imported by the app. Run with:
//   node scripts/preview-blink-quality.mjs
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

// A realistic ~2-minute session: avg blink duration drifts up from ~180ms toward
// ~430ms (crossing the SLOW_BLINK_MS=400 reference line), so the new chart has
// something worth looking at. Events include a mix of normal/slow blinks, a yawn,
// and a nod - no event longer than 1000ms, matching the fixed detector behavior.
function buildFakeSession() {
  const startTime = Date.now() - 2 * 60 * 1000;
  const samples = [];
  for (let i = 0; i < 24; i += 1) {
    const t = startTime + i * 5000;
    const avgBlinkMs = Math.round(180 + (430 - 180) * (i / 23));
    samples.push({ t, score: 20 + i, perclos: 2 + i * 0.5, ear: 0.28, bpm: 14, avgBlinkMs, faceDetected: true });
  }
  const events = [];
  for (let i = 0; i < 18; i += 1) {
    const t = startTime + i * 6000 + 1000;
    const durationMs = Math.round(150 + (420 - 150) * (i / 17));
    events.push({ t, type: "blink", durationMs });
  }
  events.push({ t: startTime + 70_000, type: "yawn" });
  events.push({ t: startTime + 95_000, type: "nod" });

  const qualifyingBlinks = events.filter((e) => e.type === "blink");
  const slowBlinks = qualifyingBlinks.filter((e) => e.durationMs >= 400).length;
  const avgBlinkDurationMs = Math.round(
    qualifyingBlinks.reduce((s, e) => s + e.durationMs, 0) / qualifyingBlinks.length
  );
  const avgBlinkRate = Math.round((qualifyingBlinks.length / 2) * 10) / 10; // ~2 min session

  return {
    id: "preview-blink-quality-session",
    startTime,
    endTime: startTime + 2 * 60 * 1000,
    samples,
    events,
    distractionEpisodes: [],
    summary: {
      avgScore: 35,
      peakScore: 55,
      totalBlinks: qualifyingBlinks.length,
      totalYawns: 1,
      totalNods: 1,
      totalMicrosleeps: 0,
      totalAlerts: 0,
      secondsAlert: 90,
      secondsMild: 30,
      secondsHigh: 0,
      totalDistractions: 0,
      secondsDistracted: 0,
      avgBlinkDurationMs,
      slowBlinks,
      avgBlinkRate,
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

const server = await createServer({ root: REPO_ROOT, server: { port: 5182 } });
await server.listen();
const url = "http://localhost:5182/";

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

      // Past the landing page's "Slide to enter" gate - Enter/Space activates it
      // immediately without needing to simulate a drag gesture (see its own
      // keyboard-accessibility comment in SlideToStart.jsx).
      const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
      await slideBtn.focus();
      await slideBtn.press("Enter");
      await page.waitForTimeout(600);

      const prefix = `blink-quality-${label}-${theme}`;

      // --- Analytics panel (no camera needed - isAnalyticsOpen is persisted) ---
      await page.waitForSelector(".analytics-panel");
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-analytics.png`), fullPage: true });

      // Assert the ORIGINAL charts-row (FatigueLineChart + StateTimeChart) still
      // splits evenly - i.e. the new BlinkDurationChart did NOT get added as a 3rd
      // flex child of it (which would shrink both existing charts to 1/3 width).
      const chartsRows = await page.$$(".analytics-panel > .charts-row");
      assert(`${prefix}: exactly 2 charts-rows in Analytics (original + new)`, chartsRows.length === 2, `got ${chartsRows.length}`);
      if (chartsRows.length >= 1) {
        const firstRowChildren = await chartsRows[0].$$(":scope > *");
        assert(`${prefix}: first charts-row still has exactly 2 children`, firstRowChildren.length === 2, `got ${firstRowChildren.length}`);
        if (firstRowChildren.length === 2) {
          const box0 = await firstRowChildren[0].boundingBox();
          const box1 = await firstRowChildren[1].boundingBox();
          const widthsClose = box0 && box1 && Math.abs(box0.width - box1.width) < 2;
          assert(
            `${prefix}: FatigueLineChart/StateTimeChart remain equal width (not shrunk to 1/3)`,
            widthsClose,
            `box0.width=${box0?.width} box1.width=${box1?.width}`
          );
        }
      }
      if (chartsRows.length >= 2) {
        const secondRowChildren = await chartsRows[1].$$(":scope > *");
        assert(`${prefix}: second charts-row has exactly 1 child (the new chart)`, secondRowChildren.length === 1, `got ${secondRowChildren.length}`);
      }

      // Assert the new stat cards are present among the existing ones.
      const cardLabels = await page.$$eval(".analytics-panel .card-label", (els) => els.map((e) => e.textContent));
      for (const label of ["Blink rate", "Avg blink duration", "Slow blinks"]) {
        assert(`${prefix}: stat card "${label}" present`, cardLabels.includes(label), `labels=${JSON.stringify(cardLabels)}`);
      }

      // --- History tab: open the injected session, screenshot SessionDetail ---
      // The Live tab panel (with its own Analytics charts-rows) stays mounted but
      // hidden (not unmounted) while History is active, so every selector below is
      // scoped to the active (non-hidden) tab panel to avoid matching the Live tab's
      // own hidden .charts-row elements.
      await page.getByRole("button", { name: "History" }).click();
      const historyPanel = page.locator(".tab-panel:not(.tab-panel-hidden)");
      await historyPanel.locator(".session-list-item").first().click({ timeout: 5000 });
      await historyPanel.locator(".charts-row").first().waitFor({ timeout: 5000 });
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-history.png`), fullPage: true });

      const historyCardLabels = await historyPanel.locator(".card-label").allTextContents();
      for (const cardLabel of ["Blink rate", "Avg blink duration", "Slow blinks"]) {
        assert(`${prefix}: History stat card "${cardLabel}" present`, historyCardLabels.includes(cardLabel), `labels=${JSON.stringify(historyCardLabels)}`);
      }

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
