// Author-time visual-check tool for the redesigned Driver mode HUD.
// Boots the real Vite dev server, opens the actual app in headless
// Chromium, and screenshots:
//   - the landing page with the new "Driver mode" pill under the slide
//     control
//   - the one-time safety notice
//   - the Driver-styled calibration screen
//   - the HUD in every state: Alert/Mild/High+microsleep/Distracted/Away,
//     camera-preview hidden, both exit-confirmation variants (dashboard
//     entry's 3-button layout, home entry's 2-button layout), and both
//     drive-summary variants
//   - one light-theme spot check, confirming the HUD stays dark
//     regardless of the page's own theme
// at 844x390 (primary), 390x844, 1440x900, and 1920x1080.
//
// Known limitation (same one scripts/screenshot-driver-mode.mjs/
// screenshot-forecast.mjs already document): headless Chromium can't
// produce a real face, so every fatigue/calibration/attention state is
// forced via the ?debug=1-gated window.__driverModeDebug hook
// (AppView.jsx/CameraStage.jsx/DriverMode.jsx) rather than a real
// camera/calibration flow - that hook only ever substitutes what's
// DISPLAYED, never real detection/session logic, and does not exist at
// all without ?debug=1.
//
// Replaces scripts/screenshot-driver-mode.mjs, whose target CSS classes
// (.driver-mode-state-word etc.) no longer exist after this redesign.
//
// Never imported by the app. Run with:
//   node scripts/screenshot-driver-hud.mjs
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
  { label: "844x390", width: 844, height: 390 },
  { label: "390x844", width: 390, height: 844 },
  { label: "1440x900", width: 1440, height: 900 },
  { label: "1920x1080", width: 1920, height: 1080 },
];

const HUD_STATES = [
  { label: "alert", fatigueState: "Alert" },
  { label: "mild", fatigueState: "Mild fatigue" },
  { label: "high-microsleep", fatigueState: "High fatigue", microsleep: true },
  { label: "distracted", fatigueState: "Alert", attentionAlertType: "distracted" },
  { label: "away", fatigueState: "Alert", attentionAlertType: "away" },
];

const server = await createServer({ root: REPO_ROOT, server: { port: 5185 } });
await server.listen();
const BASE_URL = "http://localhost:5185";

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

async function settle(page) {
  // Lets the self-hosted pixel font finish its font-display:swap reflow
  // before any screenshot/measurement - otherwise a "before" shot taken
  // pre-swap and an "after" shot taken post-swap differ by a few px for
  // reasons that have nothing to do with this redesign.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
}

async function clearDriverModeStorage(page) {
  await page.evaluate(() => {
    localStorage.removeItem("webvision.driverModeAcknowledged");
  });
}

// A fresh browser profile (no "remember me" account) lands on the sign-in
// screen instead of the dashboard, now that local accounts exist - AppView
// (and its ?debug=1 window.__driverModeDebug hook) never mounts until past
// it. "Continue as guest" is the same no-account path a real first-time
// visitor would take.
async function continueAsGuestIfPrompted(page) {
  const guestBtn = page.getByText("Continue as guest");
  if (await guestBtn.isVisible().catch(() => false)) {
    await guestBtn.click();
    await page.waitForTimeout(400);
  }
}

for (const { label: vpLabel, width, height } of VIEWPORTS) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  const prefix = `driver-hud-${vpLabel}`;

  // --- Landing page with the new Driver mode pill -----------------------
  await page.goto(`${BASE_URL}/?debug=1`);
  await settle(page);
  await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-landing.png`), fullPage: true });
  const pillText = await page.locator(".hero-driver-mode-pill").textContent();
  assert(`${vpLabel}: landing page shows the Driver mode pill`, !!pillText && pillText.includes("Driver mode"), pillText);

  // --- Enter the normal app (dashboard entry path) -----------------------
  const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
  await slideBtn.focus();
  await slideBtn.press("Enter");
  await page.waitForTimeout(600);
  await continueAsGuestIfPrompted(page);
  await settle(page);

  // --- Safety notice ------------------------------------------------------
  await clearDriverModeStorage(page);
  await page.evaluate(() => window.__driverModeDebug.showAck());
  await page.waitForSelector(".driver-mode-ack");
  await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-safety-notice.png`), fullPage: true });
  const ackText = await page.locator(".driver-mode-ack-text").textContent();
  assert(
    `${vpLabel}: safety notice shows the exact required text`,
    ackText?.includes("Driver mode is an assistive demo, not a safety device"),
    ackText
  );
  await page.evaluate(() => window.__driverModeDebug.hideAck());

  // --- Dashboard-entry Driver mode: calibration, then every HUD state ----
  await page.evaluate(() => window.__driverModeDebug.enterDriverMode());
  await page.waitForSelector(".driver-mode-overlay");

  // Positive proof the camera never remounted across the whole
  // enter -> exit cycle below: tag the real <video> element once, then
  // check the same tagged node is still there after exiting.
  await page.evaluate(() => {
    document.querySelector(".video-el").dataset.mountProbe = "same-node";
  });

  await page.evaluate(() => window.__driverModeDebug.forceCalibrationStatus("running", 7));
  await page.waitForSelector(".driver-calibration");
  await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-calibration.png`), fullPage: true });
  assert(`${vpLabel}: calibration screen shows the countdown ring`, await page.locator(".driver-calibration .fatigue-gauge").count() > 0);

  await page.evaluate(() => window.__driverModeDebug.forceCalibrationStatus("done", 0));
  await page.waitForSelector(".driver-ring-wrap");

  for (const state of HUD_STATES) {
    await page.evaluate((s) => {
      window.__driverModeDebug.forceFatigueState(s.fatigueState, { microsleep: !!s.microsleep });
      window.__driverModeDebug.forceAttentionAlertType(s.attentionAlertType ?? null);
    }, state);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-${state.label}.png`), fullPage: true });

    const ringWordText = await page.locator(".driver-ring-wrap .fatigue-gauge-value").textContent();
    assert(`${vpLabel}-${state.label}: ring word is visible`, !!ringWordText && ringWordText.length > 0, ringWordText);

    // .video-frame must stay fixed-position/visible (never
    // display:none) in every state - it's still the real video.
    const videoFrameDisplay = await page.locator(".video-frame").evaluate((el) => getComputedStyle(el).display);
    assert(`${vpLabel}-${state.label}: .video-frame is never display:none`, videoFrameDisplay !== "none", videoFrameDisplay);
  }

  // Back to a plain Alert state before the camera-hidden/exit-confirm
  // screenshots, so those aren't confused by a leftover High-alert pulse.
  await page.evaluate(() => {
    window.__driverModeDebug.forceFatigueState("Alert");
    window.__driverModeDebug.forceAttentionAlertType(null);
  });

  // --- Camera preview hidden ----------------------------------------------
  await page.evaluate(() => window.__driverModeDebug.setCameraPreviewHidden(true));
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-camera-hidden.png`), fullPage: true });
  const previewOpacity = await page.locator(".video-frame").evaluate((el) => getComputedStyle(el).opacity);
  assert(`${vpLabel}: hidden camera preview is opacity 0 (not unmounted)`, previewOpacity === "0", previewOpacity);
  await page.evaluate(() => window.__driverModeDebug.setCameraPreviewHidden(false));

  // --- Exit confirmation (dashboard-entry: 3 buttons) ---------------------
  await page.evaluate(() => window.__driverModeDebug.openExitConfirm());
  await page.waitForSelector(".driver-exit-confirm");
  await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-exit-confirm-dashboard.png`), fullPage: true });
  const dashboardButtonCount = await page.locator(".driver-exit-confirm-actions .btn").count();
  assert(`${vpLabel}: dashboard-entry exit confirm shows 3 buttons`, dashboardButtonCount === 3, String(dashboardButtonCount));
  await page.evaluate(() => window.__driverModeDebug.closeExitConfirm());

  // --- Drive summary (dashboard variant) -----------------------------------
  await page.evaluate(() => window.__driverModeDebug.openSummaryCard("dashboard"));
  await page.waitForSelector(".driver-summary-card");
  await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-summary-dashboard.png`), fullPage: true });
  const backToDashboardText = await page.locator(".driver-summary-actions .btn-primary").textContent();
  assert(`${vpLabel}: dashboard summary's trailing button says Back to dashboard`, backToDashboardText?.includes("Back to dashboard"), backToDashboardText);
  await page.evaluate(() => window.__driverModeDebug.closeSummaryCard());

  // --- Exit Driver mode, confirm the camera never remounted ---------------
  await page.evaluate(() => window.__driverModeDebug.exitDriverMode());
  await page.waitForTimeout(700);
  const mountProbeSurvived = await page.evaluate(
    () => document.querySelector(".video-el")?.dataset.mountProbe === "same-node"
  );
  assert(`${vpLabel}: <video> element survived the full enter->exit Driver mode cycle (no remount)`, mountProbeSurvived);
  await page.evaluate(() => window.__driverModeDebug.clear());

  // --- Light theme spot check: the HUD must stay dark regardless ----------
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await page.evaluate(() => window.__driverModeDebug.enterDriverMode());
  await page.evaluate(() => window.__driverModeDebug.forceCalibrationStatus("done", 0));
  await page.evaluate(() => window.__driverModeDebug.forceFatigueState("Alert"));
  await page.waitForSelector(".driver-ring-wrap");
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-light-theme-alert.png`), fullPage: true });
  const overlayBg = await page.locator(".driver-mode-overlay").evaluate((el) => getComputedStyle(el).backgroundColor);
  assert(`${vpLabel}: HUD background stays dark under the light theme`, overlayBg === "rgb(10, 10, 15)", overlayBg);
  await page.evaluate(() => window.__driverModeDebug.exitDriverMode());
  await page.evaluate(() => window.__driverModeDebug.clear());
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });

  await page.close();

  // --- Fresh #drive (home-page) entry: the 2-button/home-variant flows ---
  const homePage = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  await homePage.goto(`${BASE_URL}/?debug=1#drive`);
  await settle(homePage);
  await continueAsGuestIfPrompted(homePage);
  await homePage.waitForSelector(".driver-mode-overlay");
  await homePage.evaluate(() => window.__driverModeDebug.hideAck());
  await homePage.evaluate(() => window.__driverModeDebug.forceCalibrationStatus("done", 0));
  await homePage.evaluate(() => window.__driverModeDebug.forceFatigueState("Alert"));
  await homePage.waitForSelector(".driver-ring-wrap");

  await homePage.evaluate(() => window.__driverModeDebug.openExitConfirm());
  await homePage.waitForSelector(".driver-exit-confirm");
  await homePage.screenshot({ path: path.join(OUT_DIR, `${prefix}-exit-confirm-home.png`), fullPage: true });
  const homeButtonCount = await homePage.locator(".driver-exit-confirm-actions .btn").count();
  assert(`${vpLabel}: home-entry exit confirm shows 2 buttons`, homeButtonCount === 2, String(homeButtonCount));
  await homePage.evaluate(() => window.__driverModeDebug.closeExitConfirm());

  await homePage.evaluate(() => window.__driverModeDebug.openSummaryCard("home"));
  await homePage.waitForSelector(".driver-summary-card");
  await homePage.screenshot({ path: path.join(OUT_DIR, `${prefix}-summary-home.png`), fullPage: true });
  const backHomeText = await homePage.locator(".driver-summary-actions .btn-primary").textContent();
  assert(`${vpLabel}: home summary's trailing button says Back home`, backHomeText?.includes("Back home"), backHomeText);

  await homePage.close();

  console.log(`${vpLabel}: screenshots captured`);
}

await browser.close();
await server.close();

console.log(`\n${assertFailures === 0 ? "All layout assertions passed." : `${assertFailures} layout assertion(s) FAILED.`}`);
process.exitCode = assertFailures > 0 ? 1 : 0;
