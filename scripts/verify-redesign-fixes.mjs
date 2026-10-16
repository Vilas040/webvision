// Author-time verification for the critical-bug + layout fixes (calibration
// gating, horizontal overflow, Live page layout, Driver HUD glanceability).
// Boots the real Vite dev server, opens the actual app in headless Chromium
// with a fake camera device (so cameraState genuinely reaches "live"
// through the real app logic), and:
//   - screenshots the Live page at 1920x1080/1440x900/1280x800/390x844,
//     light and dark, in 6 states: before calibration, during calibration,
//     monitoring, and each alert banner (mild/high/microsleep) - the last
//     3 simulated via the existing ?debug=1 -> window.__driverModeDebug
//     hook, same convention every other screenshot-*.mjs script already
//     uses (display-only substitution, never touches real detection logic)
//   - screenshots the Driver HUD in Alert and High at 1920x1080/844x390
//   - asserts document.documentElement.scrollWidth <= window.innerWidth on
//     EVERY screenshot (no horizontal overflow at any width/state)
//   - asserts no vertical page scroll on the Live page specifically at
//     1920x1080/1440x900 (document.documentElement.scrollHeight <=
//     window.innerHeight)
//   - asserts the pre-calibration state shows no score/PERCLOS/alert UI
//
// Never imported by the app. Run with:
//   node scripts/verify-redesign-fixes.mjs
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(REPO_ROOT, "scripts", "preview-output");
mkdirSync(OUT_DIR, { recursive: true });

const LIVE_VIEWPORTS = [
  { label: "1920x1080", width: 1920, height: 1080, checkVerticalScroll: true },
  { label: "1440x900", width: 1440, height: 900, checkVerticalScroll: true },
  { label: "1280x800", width: 1280, height: 800, checkVerticalScroll: false },
  { label: "390x844", width: 390, height: 844, checkVerticalScroll: false },
];
const THEMES = ["dark", "light"];
const DRIVER_VIEWPORTS = [
  { label: "1920x1080", width: 1920, height: 1080 },
  { label: "844x390", width: 844, height: 390 },
];

let failures = 0;
function assert(label, condition, detail = "") {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}  ${detail}`);
  }
}

async function assertNoOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert(`${label}: no horizontal page overflow`, scrollWidth <= innerWidth, `scrollWidth=${scrollWidth} innerWidth=${innerWidth}`);
}

async function assertNoVerticalScroll(page, label) {
  const { scrollHeight, innerHeight } = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  assert(`${label}: no vertical page scroll`, scrollHeight <= innerHeight, `scrollHeight=${scrollHeight} innerHeight=${innerHeight}`);
}

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
}

async function enterApp(page) {
  await page.goto("http://localhost:5187/?debug=1");
  const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
  await slideBtn.focus();
  await slideBtn.press("Enter");
  await page.waitForTimeout(600);
  const guestBtn = page.getByText("Continue as guest");
  if (await guestBtn.isVisible().catch(() => false)) {
    await guestBtn.click();
    await page.waitForTimeout(400);
  }
  // ?debug=1 is only needed here for window.__driverModeDebug (forcing
  // calibration/fatigue states) - it also happens to auto-enable the
  // unrelated Performance debug panel (AppView.jsx's showPerformancePanel
  // default), a real but opt-in developer tool that adds its own real
  // height and isn't part of what a normal user's Live page ever shows.
  // Hidden here so the vertical-scroll assertions measure the page real
  // users actually see, not this test harness's own side effect.
  await page.addStyleTag({ content: ".performance-panel { display: none !important; }" });
  await settle(page);
}

function navContainerSelector(width) {
  return width < 768 ? ".app-bottom-tabs" : ".app-sidebar";
}

async function navigateToLive(page, width) {
  await page.locator(`${navContainerSelector(width)} [data-nav-id="live"]`).click();
  await page.waitForTimeout(150);
}

async function turnOnCamera(page) {
  const btn = page.locator(".camera-turn-on-btn");
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.waitForSelector(".live-layout:not(.live-layout-solo)", { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
}

const server = await createServer({ root: REPO_ROOT, server: { port: 5187 } });
await server.listen();
const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});

try {
  // --- Live page: every viewport x theme x state ---------------------------
  for (const vp of LIVE_VIEWPORTS) {
    for (const theme of THEMES) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
      await enterApp(page);
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      await navigateToLive(page, vp.width);
      await turnOnCamera(page);

      const prefix = `redesign-${vp.label}-${theme}`;

      // --- Before calibration: real cameraState, no debug override -----
      await settle(page);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-1-before-calibration.png`), fullPage: true });
      await assertNoOverflow(page, `${prefix}-before-calibration`);
      if (vp.checkVerticalScroll) await assertNoVerticalScroll(page, `${prefix}-before-calibration`);
      const gaugeValue = await page.locator(".live-score-card .fatigue-gauge-value").textContent().catch(() => null);
      assert(
        `${prefix}-before-calibration: score ring shows "-" (Calibrate first), not a real score`,
        gaugeValue?.trim() === "—",
        gaugeValue
      );
      const perclosTile = await page
        .locator(".metric-tile:has-text('PERCLOS') .metric-tile-value")
        .textContent()
        .catch(() => null);
      assert(`${prefix}-before-calibration: PERCLOS tile shows "-"`, perclosTile?.trim() === "—", perclosTile);
      const bannerCount = await page.locator(".alert-toast").count();
      assert(`${prefix}-before-calibration: no alert banner before calibration`, bannerCount === 0, String(bannerCount));

      // --- During calibration ------------------------------------------
      await page.evaluate(() => window.__driverModeDebug?.forceCalibrationStatus("running", 7));
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-2-during-calibration.png`), fullPage: true });
      await assertNoOverflow(page, `${prefix}-during-calibration`);
      if (vp.checkVerticalScroll) await assertNoVerticalScroll(page, `${prefix}-during-calibration`);

      // --- Monitoring (calibration done, Alert state) -------------------
      await page.evaluate(() => window.__driverModeDebug?.forceCalibrationStatus("done", 0));
      await page.evaluate(() => window.__driverModeDebug?.forceFatigueState("Alert"));
      // Longer than CALIBRATION_PROMPT_EXIT_MS (250ms, CameraStage.jsx) so
      // the calibration prompt's own fade/scale-out animation has actually
      // finished before the screenshot, not caught mid-transition.
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-3-monitoring.png`), fullPage: true });
      await assertNoOverflow(page, `${prefix}-monitoring`);
      if (vp.checkVerticalScroll) await assertNoVerticalScroll(page, `${prefix}-monitoring`);
      const monitoringBannerCount = await page.locator(".alert-toast").count();
      assert(`${prefix}-monitoring: no alert banner while Alert`, monitoringBannerCount === 0, String(monitoringBannerCount));

      // --- Alert banners: mild / high / microsleep -----------------------
      const bannerStates = [
        { label: "4-banner-mild", fatigueState: "Mild fatigue", microsleep: false },
        { label: "5-banner-high", fatigueState: "High fatigue", microsleep: false },
        { label: "6-banner-microsleep", fatigueState: "High fatigue", microsleep: true },
      ];
      for (const bs of bannerStates) {
        await page.evaluate((s) => window.__driverModeDebug?.forceFatigueState(s.fatigueState, { microsleep: s.microsleep }), bs);
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-${bs.label}.png`), fullPage: true });
        await assertNoOverflow(page, `${prefix}-${bs.label}`);
        if (vp.checkVerticalScroll) await assertNoVerticalScroll(page, `${prefix}-${bs.label}`);
        const visibleBanner = await page.locator(".alert-toast").count();
        assert(`${prefix}-${bs.label}: alert banner is showing`, visibleBanner > 0, String(visibleBanner));
      }

      await page.evaluate(() => window.__driverModeDebug?.clear());
      console.log(`${prefix}: screenshots captured`);
      await page.close();
    }
  }

  // --- Driver HUD: Alert and High at the 2 required viewports --------------
  for (const vp of DRIVER_VIEWPORTS) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    await enterApp(page);
    await page.evaluate(() => localStorage.removeItem("webvision.driverModeAcknowledged"));
    await page.evaluate(() => window.__driverModeDebug?.enterDriverMode());
    await page.waitForSelector(".driver-mode-overlay");
    await page.evaluate(() => window.__driverModeDebug?.hideAck());
    await page.evaluate(() => window.__driverModeDebug?.forceCalibrationStatus("done", 0));

    for (const state of [
      { label: "alert", fatigueState: "Alert" },
      { label: "high", fatigueState: "High fatigue" },
    ]) {
      await page.evaluate((s) => window.__driverModeDebug?.forceFatigueState(s.fatigueState), state);
      await page.waitForSelector(".driver-ring-wrap");
      await page.waitForTimeout(200);
      const prefix = `driver-hud-fix-${vp.label}-${state.label}`;
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}.png`), fullPage: true });
      await assertNoOverflow(page, prefix);

      const tileValueFontSize = await page
        .locator(".driver-status-value")
        .first()
        .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      assert(`${prefix}: tile value font-size is >=28px`, tileValueFontSize >= 28, String(tileValueFontSize));
    }

    await page.evaluate(() => window.__driverModeDebug?.exitDriverMode());
    await page.evaluate(() => window.__driverModeDebug?.clear());
    await page.close();
    console.log(`driver-hud-fix-${vp.label}: screenshots captured`);
  }
} finally {
  await browser.close();
  await server.close();
}

console.log(`\n${failures === 0 ? "All assertions passed." : `${failures} assertion(s) FAILED.`}`);
console.log("Review screenshots in scripts/preview-output/redesign-*.png and driver-hud-fix-*.png");
process.exitCode = failures > 0 ? 1 : 0;
