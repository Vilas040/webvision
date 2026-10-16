import { chromium } from "playwright";
import { createServer } from "vite";

const REPO_ROOT = "C:/project/webvision";

const server = await createServer({ root: REPO_ROOT, server: { port: 5187 } });
await server.listen();
const url = "http://localhost:5187/?debug=1";

const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on("console", (msg) => console.log("CONSOLE:", msg.type(), msg.text()));
page.on("pageerror", (err) => console.log("PAGEERROR:", err.message));
await page.goto(url);
const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
await slideBtn.focus();
await slideBtn.press("Enter");
await page.waitForTimeout(1000);
console.log("HTML snippet:", (await page.content()).slice(0, 800));
await page.screenshot({ path: "C:/project/webvision/scripts/preview-output/debug-check.png", fullPage: true });
const sidebarCount = await page.locator(".app-sidebar").count();
console.log("sidebar count:", sidebarCount);
await browser.close();
await server.close();
