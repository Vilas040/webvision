// Author-time visual-check tool for the 20-20-20 eye-break reminder
// feature (new "Eye-break reminders" settings toggle + interval select,
// the "Next eye break" MetricGroup row, EyeBreakToast, and the two new
// "Eye breaks taken"/"Focused screen time" stat cards). Boots the real
// Vite dev server, opens the actual app in headless Chromium, injects a
// synthetic session straight into IndexedDB (same shape storage.js/
// session.js produce, extended with the eyeBreak* summary fields), opens
// it in the History tab, and screenshots the session detail - at both
// 1440px/390px and both themes. Also asserts (via real DOM) that the two
// new stat cards read the expected values.
//
// Known limitation (same one scripts/screenshot-forecast.mjs and
// scripts/screenshot-driver-mode.mjs already document for their own live-
// only UI): this canNOT exercise the LIVE EyeBreakToast, the "Next eye
// break" MetricGroup row, or the Settings popover's new toggle+select -
// all three require MediaPipe to detect a real face and calibration to
// finish (isLive), which headless Chromium can't fake without a real face
// video fixture. This script instead captures the Live tab's camera-off/
// idle layout, to confirm nothing there shifted, and exercises every new
// bit of UI that IS reachable without a camera (the History stat cards).
//
// Never imported by the app. Run with:
//   node scripts/screenshot-eyebreak.mjs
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

// A short session with 4 eye-break prompts, 3 completed and 1 skipped (so
// the stat card reads a real "3 / 4" rather than "0 / 0"), and 18 minutes
// of focused screen time (so "Focused screen time" reads "18:00").
function buildFakeSession() {
  const startTime = Date.now() - 20 * 60 * 1000;
  const samples = [];
  for (let i = 0; i < 24; i += 1) {
    const t = startTime + i * 5000;
    samples.push({ t, score: 20, perclos: 3, ear: 0.28, bpm: 14, avgBlinkMs: 220, faceDetected: true });
  }
  const events = [
    { t: startTime + 60_000, type: "eyeBreakPrompt" },
    { t: startTime + 80_000, type: "eyeBreakDone" },
    { t: startTime + 300_000, type: "eyeBreakPrompt" },
    { t: startTime + 320_000, type: "eyeBreakDone" },
    { t: startTime + 600_000, type: "eyeBreakPrompt" },
    { t: startTime + 601_000, type: "eyeBreakSkipped" },
    { t: startTime + 900_000, type: "eyeBreakPrompt" },
    { t: startTime + 920_000, type: "eyeBreakDone" },
  ];

  return {
    id: "preview-eyebreak-session",
    startTime,
    endTime: startTime + 20 * 60 * 1000,
    samples,
    events,
    distractionEpisodes: [],
    summary: {
      avgScore: 20,
      peakScore: 24,
      totalBlinks: 60,
      totalYawns: 0,
      totalNods: 0,
      totalMicrosleeps: 0,
      totalAlerts: 0,
      secondsAlert: 1200,
      secondsMild: 0,
      secondsHigh: 0,
      totalDistractions: 0,
      secondsDistracted: 0,
      avgBlinkDurationMs: 220,
      slowBlinks: 1,
      avgBlinkRate: 12,
      earlyWarnings: 0,
      forecastHits: 0,
      forecastMisses: 0,
      eyeBreaksPrompted: 4,
      eyeBreaksTaken: 3,
      eyeBreaksSkipped: 1,
      secondsFocused: 18 * 60,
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

const server = await createServer({ root: REPO_ROOT, server: { port: 5186 } });
await server.listen();
const url = "http://localhost:5186/";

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
      }, theme);
      const session = buildFakeSession();
      await injectFakeSession(page, session);
      await page.reload();
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);

      const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
      await slideBtn.focus();
      await slideBtn.press("Enter");
      await page.waitForTimeout(600);
      await page.evaluate(() => document.fonts.ready);

      const prefix = `eyebreak-${label}-${theme}`;

      // --- Live tab, camera-off/idle layout - confirms nothing shifted ---
      // (the toast, the "Next eye break" row, and the Settings popover's
      // new controls all require a real isLive camera - see the header
      // comment's known limitation.)
      await page.waitForSelector(".camera-idle-face");
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-live-idle.png`), fullPage: true });

      // --- History tab: open the injected session, screenshot SessionDetail ---
      await page.getByRole("button", { name: "History" }).click();
      const historyPanel = page.locator(".tab-panel:not(.tab-panel-hidden)");
      await historyPanel.locator(".session-list-item").first().click({ timeout: 5000 });
      await historyPanel.locator(".charts-row").first().waitFor({ timeout: 5000 });
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-history.png`), fullPage: true });

      const historyCardValues = await historyPanel.locator(".card").evaluateAll((els) =>
        els.map((e) => ({ label: e.querySelector(".card-label")?.textContent, value: e.querySelector(".card-value")?.textContent }))
      );
      const eyeBreaksCard = historyCardValues.find((c) => c.label === "Eye breaks taken");
      assert(`${prefix}: "Eye breaks taken" card reads "3 / 4"`, eyeBreaksCard?.value === "3 / 4", `got ${eyeBreaksCard?.value}`);
      const focusedTimeCard = historyCardValues.find((c) => c.label === "Focused screen time");
      assert(
        `${prefix}: "Focused screen time" card reads "18:00"`,
        focusedTimeCard?.value === "18:00",
        `got ${focusedTimeCard?.value}`
      );

      // The original card grid must still just be one more card wider, not
      // restructured - a loose sanity check that nothing else broke.
      assert(
        `${prefix}: History stat cards include both new eye-break cards alongside the existing ones`,
        historyCardValues.some((c) => c.label === "Duration") && historyCardValues.some((c) => c.label === "Blinks"),
        `labels=${JSON.stringify(historyCardValues.map((c) => c.label))}`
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
