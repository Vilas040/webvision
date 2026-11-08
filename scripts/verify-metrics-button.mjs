import { chromium } from "playwright";
import { createServer } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");
const ARTIFACT_DIR = "C:/Users/VILAS/.gemini/antigravity/brain/0668c973-1619-4a55-be1a-c8482133dc13";

let failures = 0;
function assert(desc, condition, detail = "") {
  if (condition) {
    console.log(`  PASS: ${desc}`);
  } else {
    console.error(`  FAIL: ${desc} ${detail}`);
    failures++;
  }
}

const server = await createServer({
  root: REPO_ROOT,
  server: { port: 5195 },
});
await server.listen();
console.log("Test server running at http://localhost:5195");

const browser = await chromium.launch({
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});

function navContainerSelector(width) {
  return width < 768 ? ".app-bottom-tabs" : ".app-sidebar";
}

async function navigateToLive(page, width) {
  await page.locator(`${navContainerSelector(width)} [data-nav-id="live"]`).click();
  await page.waitForTimeout(300);
}

async function turnOnCamera(page) {
  const btn = page.locator(".camera-turn-on-btn");
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.waitForSelector(".live-layout:not(.live-layout-solo)", { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
}

try {
  for (const vp of [
    { name: "desktop", width: 1536, height: 864 },
    { name: "mobile", width: 393, height: 852 },
  ]) {
    console.log(`\nTesting ${vp.name} (${vp.width}x${vp.height})...`);
    const page = await browser.newPage({
      viewport: { width: vp.width, height: vp.height },
    });

    await page.goto("http://localhost:5195/?debug=1");
    // Enter app
    const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
    if (await slideBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await slideBtn.focus();
      await slideBtn.press("Enter");
      await page.waitForTimeout(600);
    }
    const guestBtn = page.getByText("Continue as guest");
    if (await guestBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await guestBtn.click();
      await page.waitForTimeout(600);
    }

    // Hide performance panel
    await page.addStyleTag({ content: ".performance-panel { display: none !important; }" });

    await navigateToLive(page, vp.width);
    await turnOnCamera(page);

    // Force calibration done so monitoring is active
    await page.evaluate(() => {
      window.__driverModeDebug?.forceCalibrationStatus("done", 0);
    });
    await page.waitForTimeout(600);

    const triggerBtn = page.locator(".live-metrics-trigger-btn");
    await triggerBtn.waitFor({ state: "visible", timeout: 8000 });

    // 1. Verify collapsed state
    const card = page.locator(".live-metrics-collapsible-card");
    assert(`${vp.name}: live-metrics card exists`, (await card.count()) > 0);
    assert(`${vp.name}: trigger button exists`, await triggerBtn.isVisible());

    const isExpandedInitial = await triggerBtn.getAttribute("aria-expanded");
    assert(`${vp.name}: initially aria-expanded is false`, isExpandedInitial === "false");

    const triggerText = await triggerBtn.innerText();
    assert(`${vp.name}: trigger shows Live metrics title`, triggerText.includes("Live metrics"));
    assert(`${vp.name}: trigger shows View action`, triggerText.includes("View"));

    const gridInitial = page.locator(".metric-tile-grid");
    assert(`${vp.name}: metric tiles NOT rendered initially`, (await gridInitial.count()) === 0);

    // Screenshot collapsed
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, `metrics-button-${vp.name}-collapsed.png`),
    });

    // 2. Click trigger to reveal metrics
    await triggerBtn.click();
    await page.waitForTimeout(300);

    const isExpandedOpen = await triggerBtn.getAttribute("aria-expanded");
    assert(`${vp.name}: after click aria-expanded is true`, isExpandedOpen === "true");

    const gridOpen = page.locator(".metric-tile-grid");
    assert(`${vp.name}: metric-tile-grid is now visible`, await gridOpen.isVisible());

    const tileCount = await page.locator(".metric-tile").count();
    assert(`${vp.name}: 9 metric tiles rendered`, tileCount >= 9, `found ${tileCount}`);

    const footerBtn = page.locator(".live-metrics-collapse-footer-btn");
    assert(`${vp.name}: footer collapse button is visible`, await footerBtn.isVisible());

    // Screenshot revealed
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, `metrics-button-${vp.name}-revealed.png`),
    });

    // 3. Click footer button to collapse
    await footerBtn.click();
    await page.waitForTimeout(300);

    const isExpandedClosed = await triggerBtn.getAttribute("aria-expanded");
    assert(`${vp.name}: after footer click aria-expanded is false`, isExpandedClosed === "false");
    assert(`${vp.name}: metric-tile-grid is hidden again`, (await gridInitial.count()) === 0);

    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}

if (failures > 0) {
  console.error(`\nFAILED with ${failures} error(s)`);
  process.exit(1);
} else {
  console.log("\nALL LIVE METRICS BUTTON TESTS PASSED!");
}
