import { chromium } from "playwright";
import { createServer } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(REPO_ROOT, "scripts", "preview-output");

const server = await createServer({ root: REPO_ROOT, server: { port: 5192 } });
await server.listen();

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

try {
  await page.goto("http://localhost:5192/");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });

  // Slide to enter -> redirects to auth screen
  const slideHandle = page.locator(".slide-to-start-handle");
  await slideHandle.waitFor({ state: "visible" });
  await slideHandle.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(700);

  // Measure initial Sign In height
  const signinCardBox = await page.locator(".auth-card").boundingBox();
  const signinContentBox = await page.locator(".auth-tab-content-area").boundingBox();
  console.log(`Initial Sign In content height: ${signinContentBox.height.toFixed(1)}px, card height: ${signinCardBox.height.toFixed(1)}px`);
  await page.screenshot({ path: path.join(OUT_DIR, "anim-0-signin.png") });

  // Click Sign up tab
  await page.getByRole("tab", { name: "Sign up" }).click();

  // Sample during the transition
  await page.waitForTimeout(60);
  const mid1Box = await page.locator(".auth-tab-content-area").boundingBox();
  console.log(`60ms after click - content height: ${mid1Box.height.toFixed(1)}px`);
  await page.screenshot({ path: path.join(OUT_DIR, "anim-1-mid-fadeout.png") });

  await page.waitForTimeout(140);
  const mid2Box = await page.locator(".auth-tab-content-area").boundingBox();
  console.log(`200ms after click - content height: ${mid2Box.height.toFixed(1)}px`);
  await page.screenshot({ path: path.join(OUT_DIR, "anim-2-mid-expansion.png") });

  await page.waitForTimeout(350);
  const signupCardBox = await page.locator(".auth-card").boundingBox();
  const signupContentBox = await page.locator(".auth-tab-content-area").boundingBox();
  console.log(`550ms settled Sign Up - content height: ${signupContentBox.height.toFixed(1)}px, card height: ${signupCardBox.height.toFixed(1)}px`);
  await page.screenshot({ path: path.join(OUT_DIR, "anim-3-signup-settled.png") });

  // Switch back to Sign in
  await page.getByRole("tab", { name: "Sign in" }).click();
  await page.waitForTimeout(200);
  const backMidBox = await page.locator(".auth-tab-content-area").boundingBox();
  console.log(`Switching back - 200ms content height: ${backMidBox.height.toFixed(1)}px`);

  await page.waitForTimeout(400);
  const backSettledBox = await page.locator(".auth-tab-content-area").boundingBox();
  console.log(`Back settled - content height: ${backSettledBox.height.toFixed(1)}px`);
  await page.screenshot({ path: path.join(OUT_DIR, "anim-4-signin-back.png") });

  console.log("Animation check complete!");
} finally {
  await browser.close();
  await server.close();
}
