// Author-time visual-check tool for the Live page redesign (slim sidebar
// with row nav items + collapse rail, logo/header alignment, the true
// 3-column grid, the collapsed monitoring chip, the merged Session card +
// eye-break progress bar + colored recent-events dots, the right column's
// score card + metric tile grid, and the full-width alert banner with its
// 3 fixed copy strings). Boots the real Vite dev server, opens the actual
// app in headless Chromium, and screenshots the Live page at the 5
// viewports / both themes / 3 states the redesign review calls for.
//
// Unlike scripts/screenshot-redesign.mjs and scripts/screenshot-forecast.mjs
// (which document that headless Chromium can't produce a real face for
// MediaPipe, so they only capture the Live page's pre-camera idle state),
// this script launches Chromium with a fake media-stream device
// (--use-fake-device-for-media-stream/--use-fake-ui-for-media-stream,
// standard Chromium flags - no app code changes) so getUserMedia succeeds
// and cameraState genuinely becomes "live" through the real app logic,
// unmodified. From there it uses the EXISTING ?debug=1 ->
// window.__driverModeDebug hooks (forceCalibrationStatus, forceFatigueState)
// to reach the "monitoring" and "microsleep banner" states, exactly as the
// review asks ("simulate states with the existing dev-only flag") - no new
// debug hooks are added. Calibration itself never completes (no real face
// is ever detected), so every live-only numeric value is whatever its
// zero/initial default is - that's fine here: this script is about
// layout/alignment, not real detection numbers.
//
// Never imported by the app. Run with:
//   node scripts/screenshot-live-redesign.mjs
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(REPO_ROOT, "scripts", "preview-output");
mkdirSync(OUT_DIR, { recursive: true });

const VIEWPORTS = [
  { label: "1920x1080", width: 1920, height: 1080 },
  { label: "1440x900", width: 1440, height: 900 },
  { label: "1280x800", width: 1280, height: 800 },
  { label: "1024x768", width: 1024, height: 768 },
  { label: "390x844", width: 390, height: 844 },
];
const THEMES = ["dark", "light"];

const server = await createServer({ root: REPO_ROOT, server: { port: 5186 } });
await server.listen();
const url = "http://localhost:5186/?debug=1";

const browser = await chromium.launch({
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});

async function enterApp(page) {
  await page.goto(url);
  const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
  await slideBtn.focus();
  await slideBtn.press("Enter");
  await page.waitForTimeout(600);
  // A fresh browser profile (no "remember me" account) lands on the
  // sign-in screen instead of the dashboard - "Continue as guest" is the
  // same no-account path a real first-time visitor would take.
  const guestBtn = page.getByText("Continue as guest");
  if (await guestBtn.isVisible().catch(() => false)) {
    await guestBtn.click();
    await page.waitForTimeout(400);
  }
  await page.evaluate(() => document.fonts.ready);
}

function navContainerSelector(width) {
  return width < 768 ? ".app-bottom-tabs" : ".app-sidebar";
}

async function navigateToLive(page, width) {
  await page.locator(`${navContainerSelector(width)} [data-nav-id="live"]`).click();
  await page.waitForTimeout(150);
}

async function turnOnCamera(page) {
  // Idle state's "Turn on camera" button - real getUserMedia, served by
  // the fake device Chromium was launched with above.
  const btn = page.locator(".camera-turn-on-btn");
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.waitForSelector(".live-layout:not(.live-layout-solo)", { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
}

try {
  for (const { label: vpLabel, width, height } of VIEWPORTS) {
    for (const theme of THEMES) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      await enterApp(page);
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      await navigateToLive(page, width);
      await turnOnCamera(page);

      const prefix = `live-redesign-${vpLabel}-${theme}`;

      // --- Normal state: monitoring chip (calibration forced "done") ---
      await page.evaluate(() => window.__driverModeDebug?.forceCalibrationStatus("done"));
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-normal.png`), fullPage: true });

      // --- Microsleep banner state ---
      await page.evaluate(() =>
        window.__driverModeDebug?.forceFatigueState("High fatigue", { microsleep: true })
      );
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-microsleep.png`), fullPage: true });
      await page.evaluate(() => window.__driverModeDebug?.forceFatigueState("Alert"));

      // --- Sidebar collapsed state (>=1200px only - the toggle only
      // renders there; see AppShell.jsx) ---
      if (width >= 1200) {
        await page.locator(".app-sidebar-collapse-btn").click();
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-sidebar-collapsed.png`), fullPage: true });
      }

      console.log(`${prefix}: screenshots captured`);
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}

console.log("\nDone - review scripts/preview-output/live-redesign-*.png");
