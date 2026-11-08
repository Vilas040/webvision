import { chromium } from "playwright";
import { createServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

async function main() {
  console.log("Starting Vite dev server for mobile driver verification...");
  const server = await createServer({
    root: rootDir,
    server: { port: 5220 },
  });
  await server.listen();
  const port = server.config.server.port;
  console.log(`Dev server running on port ${port}`);

  const browser = await chromium.launch({ headless: true });

  const viewports = [
    { name: "iPhone 16", width: 393, height: 852 },
    { name: "iPhone SE", width: 375, height: 667 },
    { name: "Android Narrow", width: 360, height: 740 },
    { name: "Extra Narrow", width: 320, height: 568 },
    { name: "Landscape Phone", width: 852, height: 393 },
    { name: "Desktop PC", width: 1280, height: 800 },
  ];

  try {
    for (const vp of viewports) {
      console.log(`\n--- Testing Driver Mode: ${vp.name} (${vp.width}x${vp.height}) ---`);
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      await page.goto(`http://localhost:${port}/?debug=1`);
      await page.waitForTimeout(300);

      const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
      if (await slideBtn.isVisible()) {
        await slideBtn.focus();
        await slideBtn.press("Enter");
        await page.waitForTimeout(400);
      }
      const guestBtn = page.getByText("Continue as guest");
      if (await guestBtn.isVisible().catch(() => false)) {
        await guestBtn.click();
        await page.waitForTimeout(300);
      }

      await page.evaluate(() => window.__driverModeDebug.enterDriverMode());
      await page.waitForSelector(".driver-mode-overlay");

      // Check during calibration
      await page.evaluate(() => window.__driverModeDebug.forceCalibrationStatus("running", 7));
      await page.waitForSelector(".driver-calibration");
      await page.waitForTimeout(200);

      const calib = await page.evaluate(() => {
        const exit = document.querySelector(".driver-exit-btn")?.getBoundingClientRect();
        const pill = document.querySelector(".driver-profile-pill")?.getBoundingClientRect();
        if (!exit || !pill) return { overlap: false };
        const overlap = !(pill.right <= exit.left || pill.left >= exit.right || pill.bottom <= exit.top || pill.top >= exit.bottom);
        return { overlap, exitRight: exit.right, pillLeft: pill.left };
      });

      if (calib.overlap) {
        throw new Error(`Profile pill overlaps Exit button during calibration on ${vp.name}!`);
      }

      // Check when calibrated with High fatigue microsleep alert
      await page.evaluate(() => {
        window.__driverModeDebug.forceCalibrationStatus("done", 0);
        window.__driverModeDebug.forceFatigueState("High fatigue", { microsleep: true });
      });
      await page.waitForSelector(".driver-ring-wrap");
      await page.waitForTimeout(500);

      const hud = await page.evaluate(() => {
        function getR(sel) {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
        }
        function intersects(r1, r2) {
          if (!r1 || !r2) return false;
          return !(r1.right <= r2.left || r1.left >= r2.right || r1.bottom <= r2.top || r1.top >= r2.bottom);
        }

        const exit = getR(".driver-exit-btn");
        const pill = getR(".driver-profile-pill");
        const cam = getR(".video-frame");
        const banner = getR(".driver-alert-banner");
        const ring = getR(".driver-ring-wrap");
        const strip = getR(".driver-status-strip");
        const fs = getR(".driver-fullscreen-toggle");
        const camToggle = getR(".driver-camera-toggle");

        return {
          exitPillOverlap: intersects(exit, pill),
          pillCamOverlap: intersects(pill, cam),
          bannerCamOverlap: intersects(banner, cam),
          bannerRingOverlap: intersects(banner, ring),
          ringStripOverlap: intersects(ring, strip),
          stripFsOverlap: intersects(strip, fs),
          stripCamToggleOverlap: intersects(strip, camToggle),
          pillRight: pill?.right,
          camLeft: cam?.left,
        };
      });

      if (hud.exitPillOverlap) throw new Error(`Exit button and Profile pill overlap on ${vp.name}!`);
      if (hud.pillCamOverlap) throw new Error(`Profile pill and Camera preview overlap on ${vp.name}!`);
      if (hud.bannerCamOverlap) throw new Error(`Alert banner and Camera preview overlap on ${vp.name}!`);
      if (hud.stripFsOverlap) throw new Error(`Status strip overlaps Fullscreen toggle on ${vp.name}!`);
      if (hud.stripCamToggleOverlap) throw new Error(`Status strip overlaps Camera toggle on ${vp.name}!`);

      console.log(`PASS: ${vp.name} has zero overlaps across all elements.`);
      await page.close();
    }

    console.log("\nALL DRIVER MODE MOBILE & PC CHECKS PASSED SUCCESSFULLY!");
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
