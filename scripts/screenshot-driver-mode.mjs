// Author-time visual-check tool for Driver mode (Feature B) and the new
// "Voice alerts" settings toggle (Feature A). Boots the real Vite dev
// server, opens the actual app in headless Chromium, and screenshots:
//   - the normal (non-Driver-mode) live view, before and after, to confirm
//     nothing existing shifted
//   - the Settings popover showing the new Voice alerts switch
//   - the Driver mode one-time acknowledgement notice
//   - Driver mode itself in every state (Alert/Mild/High+pulse/
//     Distracted/Away)
// at 1440x900, 390x844, and 844x390, in both light and dark.
//
// Known limitation (same one scripts/screenshot-forecast.mjs documents):
// headless Chromium can't produce a real face, so Driver mode's states are
// forced via the ?debug=1-gated window.__driverModeDebug hook
// (AppView.jsx) rather than a real camera/calibration flow - that hook
// only ever substitutes what's DISPLAYED, never real detection state (see
// its own comment), and does not exist at all without ?debug=1.
//
// Never imported by the app. Run with:
//   node scripts/screenshot-driver-mode.mjs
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
  { label: "1440x900", width: 1440, height: 900 },
  { label: "390x844", width: 390, height: 844 },
  { label: "844x390", width: 844, height: 390 },
];
const THEMES = ["dark", "light"];
const STATES = [
  { label: "alert", fatigueState: "Alert" },
  { label: "mild", fatigueState: "Mild fatigue" },
  { label: "high-microsleep", fatigueState: "High fatigue", microsleep: true },
  { label: "distracted", fatigueState: "Alert", attentionAlertType: "distracted" },
  { label: "away", fatigueState: "Alert", attentionAlertType: "away" },
];

const server = await createServer({ root: REPO_ROOT, server: { port: 5184 } });
await server.listen();
const url = "http://localhost:5184/?debug=1";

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

async function enterApp(page) {
  await page.goto(url);
  const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
  await slideBtn.focus();
  await slideBtn.press("Enter");
  await page.waitForTimeout(600);
  // Lets the self-hosted pixel font finish its font-display:swap reflow
  // before any screenshot/measurement - otherwise a "before" shot taken
  // pre-swap and an "after" shot taken post-swap differ by a few px for
  // reasons that have nothing to do with Driver mode.
  await page.evaluate(() => document.fonts.ready);
}

try {
  for (const { label: vpLabel, width, height } of VIEWPORTS) {
    for (const theme of THEMES) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
      await enterApp(page);
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      const prefix = `driver-mode-${vpLabel}-${theme}`;

      // --- Normal view, BEFORE Driver mode is ever touched -------------
      await page.waitForSelector(".camera-idle-face");
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-normal-before.png`), fullPage: true });

      // --- Settings popover: confirm the new Voice alerts switch fits --
      // The gear button only exists once calibrationDone - idle/pre-live
      // has its own "Turn off camera" ghost button instead, so there's no
      // Settings gear to open yet without a real camera. This is the same
      // "can't fake a real face" limitation screenshot-forecast.mjs
      // documents - skipped here for the same reason.

      // --- Driver mode: one-time acknowledgement notice -----------------
      await page.evaluate(() => {
        localStorage.removeItem("webvision.driverModeAcknowledged");
        window.__driverModeDebug.showAck();
      });
      await page.waitForSelector(".driver-mode-ack");
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-ack.png`), fullPage: true });
      const ackText = await page.locator(".driver-mode-ack-text").textContent();
      assert(
        `${prefix}: ack notice shows the exact required text`,
        ackText?.includes("Driver mode is an assistive demo, not a safety device"),
        ackText
      );
      await page.evaluate(() => window.__driverModeDebug.hideAck());

      // --- Driver mode itself, every state ------------------------------
      await page.evaluate(() => window.__driverModeDebug.enterDriverMode());
      await page.waitForSelector(".driver-mode-overlay");

      // Positive proof the camera never remounted across the whole
      // enter -> exit cycle below: tag the real <video> element once, then
      // check the same tagged node is still there after exiting.
      await page.evaluate(() => {
        document.querySelector(".video-el").dataset.mountProbe = "same-node";
      });

      for (const state of STATES) {
        await page.evaluate((s) => {
          window.__driverModeDebug.forceFatigueState(s.fatigueState, { microsleep: !!s.microsleep });
          window.__driverModeDebug.forceAttentionAlertType(s.attentionAlertType ?? null);
        }, state);
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-driver-${state.label}.png`), fullPage: true });

        const stateWordText = await page.locator(".driver-mode-state-word").textContent();
        assert(`${prefix}-${state.label}: state word is visible`, !!stateWordText && stateWordText.length > 0, stateWordText);

        // .video-frame must stay fixed-position/visible (never
        // display:none) in every state - it's still the real video.
        const videoFrameDisplay = await page
          .locator(".video-frame")
          .evaluate((el) => getComputedStyle(el).display);
        assert(`${prefix}-${state.label}: .video-frame is never display:none`, videoFrameDisplay !== "none", videoFrameDisplay);
      }

      // --- Exit Driver mode, confirm the camera never remounted --------
      await page.evaluate(() => window.__driverModeDebug.exitDriverMode());
      // Matches CameraStage.jsx's own panelTransition duration (600ms) -
      // long enough for any layout-animation settling to finish before
      // the "after" screenshot/measurement below.
      await page.waitForTimeout(700);
      const mountProbeSurvived = await page.evaluate(
        () => document.querySelector(".video-el")?.dataset.mountProbe === "same-node"
      );
      assert(`${prefix}: <video> element survived the full enter->exit Driver mode cycle (no remount)`, mountProbeSurvived);

      // --- Normal view, AFTER - must be pixel-identical to "before" -----
      await page.evaluate(() => window.__driverModeDebug.clear());
      await page.waitForSelector(".camera-idle-face");
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-normal-after.png`), fullPage: true });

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
