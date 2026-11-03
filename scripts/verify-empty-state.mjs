import { chromium } from "playwright";
import { createServer } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");

async function main() {
  const server = await createServer({
    root: REPO_ROOT,
    server: { port: 5183 },
  });
  await server.listen();
  console.log("Dev server running on port 5183");

  const browser = await chromium.launch({
    headless: true,
  });

  // Test 1: Desktop layout, loading state, and responsive stacking
  {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      permissions: ["camera"],
    });
    const page = await context.newPage();

    await page.goto("http://localhost:5183/#app");
    const guestBtn = page.getByText("Continue as guest");
    if (await guestBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await guestBtn.click();
    }

    await page.waitForSelector(".idle-two-col-layout", { timeout: 8000 });
    console.log("PASS: .idle-two-col-layout mounted successfully");

    // Check left column
    const placeholder = page.locator(".idle-placeholder-frame");
    const placeholderText = await placeholder.textContent();
    if (!placeholderText.includes("Start monitoring session") || !placeholderText.includes("Turn on camera")) {
      throw new Error("Placeholder missing title or Turn on camera text: " + placeholderText);
    }
    console.log("PASS: Left column has title and 'Turn on camera' button");

    // Check right column metrics panel
    const metricsPanel = page.locator(".idle-metrics-panel");
    const metricsText = await metricsPanel.textContent();
    const metricsExpected = ["Live metrics preview", "Fatigue score", "Blink rate", "Eye closure", "Yawns", "Focus", "--"];
    for (const text of metricsExpected) {
      if (!metricsText.includes(text)) {
        throw new Error(`Metrics panel missing '${text}': ${metricsText}`);
      }
    }
    console.log("PASS: Right column has greyed-out metrics panel with '--' values");

    // Click "Turn on camera" and verify loading state
    const button = page.locator(".camera-turn-on-btn");
    await button.click();

    await page.waitForSelector(".camera-turn-on-btn.is-loading", { timeout: 3000 });
    const isDisabled = await page.locator(".camera-turn-on-btn").isDisabled();
    const btnText = await page.locator(".camera-turn-on-btn").textContent();
    const hasSpinner = await page.locator(".camera-turn-on-btn .btn-spinner").isVisible();

    if (!isDisabled || !btnText.includes("Starting camera…") || !hasSpinner) {
      throw new Error(`Button loading state mismatch: disabled=${isDisabled}, text=${btnText}, spinner=${hasSpinner}`);
    }
    console.log("PASS: On click, button displays spinner, disabled attribute, and 'Starting camera…'");

    // Check mobile responsive view
    await page.setViewportSize({ width: 500, height: 800 });
    await page.waitForTimeout(400);

    const layoutBox = await page.locator(".idle-two-col-layout").boundingBox();
    const leftColBox = await page.locator(".idle-placeholder-frame").boundingBox();
    const rightColBox = await page.locator(".idle-metrics-panel").boundingBox();

    console.log("Mobile layout box:", { layoutWidth: layoutBox.width, leftY: leftColBox.y, rightY: rightColBox.y });
    if (rightColBox.y <= leftColBox.y) {
      throw new Error("Columns did not stack vertically on mobile (rightCol Y is not below leftCol Y)");
    }
    console.log("PASS: Responsive stacking under 768px verified (columns stack vertically)");
    await context.close();
  }

  // Test 2: Error card on camera failure / denied
  {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      permissions: [], // No camera permission
    });
    const page = await context.newPage();

    // Mock getUserMedia to throw NotAllowedError
    await page.addInitScript(() => {
      if (navigator.mediaDevices) {
        navigator.mediaDevices.getUserMedia = () => {
          const err = new Error("Permission denied by user");
          err.name = "NotAllowedError";
          return Promise.reject(err);
        };
      }
    });

    await page.goto("http://localhost:5183/#app");
    const guestBtn = page.getByText("Continue as guest");
    if (await guestBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await guestBtn.click();
    }

    await page.waitForSelector(".camera-turn-on-btn", { timeout: 8000 });
    await page.locator(".camera-turn-on-btn").click();

    await page.waitForSelector(".idle-error-card", { timeout: 4000 });
    const errorCardText = await page.locator(".idle-error-card").textContent();
    console.log("Error card text:", errorCardText);

    if (!errorCardText.includes("denied") || !errorCardText.includes("Retry")) {
      throw new Error("Error card does not contain denied message or Retry button: " + errorCardText);
    }
    console.log("PASS: Inline error card correctly displays clear message and Retry button on failure");

    // Verify Retry button is interactive
    const retryBtn = page.locator(".idle-error-card .btn-retry");
    if (!(await retryBtn.isVisible())) {
      throw new Error("Retry button is not visible");
    }
    console.log("PASS: Retry button is present in error card");
    await context.close();
  }

  await browser.close();
  await server.close();
  console.log("\nALL VERIFICATIONS PASSED SUCCESSFULLY!");
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
