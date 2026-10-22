import { chromium } from "playwright";

const browser = await chromium.launch({
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--no-sandbox"]
});

// Desktop dark
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
await page.goto("http://localhost:5173/#app", { waitUntil: "networkidle" });
await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
await page.waitForTimeout(400);

await page.locator('.app-sidebar [data-nav-id="analytics"]').click();
await page.waitForTimeout(400);
await page.screenshot({ path: "scripts/preview-output/analytics_desktop_dark.png" });

// Desktop light
await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
await page.waitForTimeout(400);
await page.screenshot({ path: "scripts/preview-output/analytics_desktop_light.png" });

// Desktop dark collapsed
await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
await page.locator('.site-header-nav-toggle').click();
await page.waitForTimeout(400);
await page.screenshot({ path: "scripts/preview-output/analytics_desktop_collapsed.png" });

// Mobile viewport
const mobilePage = await browser.newPage({ viewport: { width: 375, height: 812 } });
await mobilePage.goto("http://localhost:5173/#app", { waitUntil: "networkidle" });
await mobilePage.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
await mobilePage.waitForTimeout(400);
await mobilePage.locator('.app-bottom-tabs [data-nav-id="analytics"]').click();
await mobilePage.waitForTimeout(400);
await mobilePage.screenshot({ path: "scripts/preview-output/analytics_mobile_dark.png" });

console.log("All preview screenshots generated successfully!");
await browser.close();


