// Author-time verification for the sidebar-collapse + Live-page-idle-state
// fixes. Boots the real Vite dev server, opens the actual app in headless
// Chromium with a fake media-stream device (same convention every other
// screenshot-*.mjs/verify-*.mjs script in this repo already uses), and:
//   - screenshots the Live page at 1920x1080/1440x900/1024x768, light and
//     dark, sidebar expanded and collapsed (>=1200px only), in both the
//     idle (no camera) and monitoring (?debug=1 forced "done") states
//   - asserts document.documentElement.scrollWidth <= window.innerWidth on
//     every one (no horizontal overflow at any width/state)
//   - asserts the account slot's name/username are hidden (not merely
//     clipped) once the sidebar is collapsed, and visible once expanded
//   - asserts the idle state hides the left/score column placeholder cards
//     and shows the welcome panel (Turn-on-camera button + 3-step hint);
//     the monitoring state restores the normal 3-column layout
//   - screenshots 390x844 with the mobile nav drawer open and closed, and
//     asserts the drawer traps focus, locks body scroll, and Escape closes it
//
// Never imported by the app. Run with:
//   node scripts/verify-sidebar-live-fixes.mjs
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(REPO_ROOT, "scripts", "preview-output");
mkdirSync(OUT_DIR, { recursive: true });

const DESKTOP_VIEWPORTS = [
  { label: "1920x1080", width: 1920, height: 1080 },
  { label: "1440x900", width: 1440, height: 900 },
  { label: "1024x768", width: 1024, height: 768 },
];
const THEMES = ["dark", "light"];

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

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
}

async function enterApp(page, port) {
  await page.goto(`http://localhost:${port}/?debug=1`);
  const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
  await slideBtn.focus();
  await slideBtn.press("Enter");
  await page.waitForTimeout(600);
  const guestBtn = page.getByText("Continue as guest");
  if (await guestBtn.isVisible().catch(() => false)) {
    await guestBtn.click();
    await page.waitForTimeout(400);
  }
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

const PORT = 5189;
const server = await createServer({ root: REPO_ROOT, server: { port: PORT } });
await server.listen();
const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});

try {
  // --- Desktop/tablet: idle + monitoring, expanded + collapsed, light/dark ---
  for (const vp of DESKTOP_VIEWPORTS) {
    for (const theme of THEMES) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
      await enterApp(page, PORT);
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      await navigateToLive(page, vp.width);

      const prefix = `sidebar-live-${vp.label}-${theme}`;

      // --- Idle state (before turning the camera on) ---------------------
      await settle(page);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-1-idle-expanded.png`), fullPage: true });
      await assertNoOverflow(page, `${prefix}-idle-expanded`);
      const leftVisibleIdle = await page.locator(".live-left-column").isVisible().catch(() => false);
      const scoreVisibleIdle = await page.locator(".live-score-column").isVisible().catch(() => false);
      assert(`${prefix}-idle: left/score placeholder cards hidden`, !leftVisibleIdle && !scoreVisibleIdle);
      const welcomeVisible = await page.locator(".camera-turn-on-btn").isVisible().catch(() => false);
      const hintVisible = await page.locator(".idle-stepper-list").isVisible().catch(() => false);
      assert(`${prefix}-idle: welcome panel (turn-on button + 3-step hint) visible`, welcomeVisible && hintVisible);

      // The sidebar text slot is .account-menu-identity for a signed-in
      // user, .account-menu-guest-label for a guest ("Continue as guest",
      // used here) - visible only at the full >=1200px width (768-1199px
      // is forced icon-only regardless of the collapse toggle, same as the
      // user-collapsed rail at >=1200px - see app-shell.css).
      const identitySelector = ".app-sidebar-account-slot .account-menu-identity, .app-sidebar-account-slot .account-menu-guest-label";
      // The collapse toggle only renders >=1200px (see AppShell.jsx) -
      // below that the breakpoint itself already forces icon-only, so
      // there's nothing left to toggle.
      const canCollapse = vp.width >= 1200;

      if (canCollapse) {
        const identityVisibleExpanded = await page.locator(identitySelector).isVisible().catch(() => false);
        assert(`${prefix}-idle-expanded: account identity/guest label visible when expanded`, identityVisibleExpanded);
      }

      if (canCollapse) {
        // --- Sidebar collapsed (idle) ------------------------------------
        await page.locator(".site-header-nav-toggle").click();
        await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-2-idle-collapsed.png`), fullPage: true });
        await assertNoOverflow(page, `${prefix}-idle-collapsed`);
        const identityVisibleCollapsed = await page.locator(identitySelector).isVisible().catch(() => false);
        assert(`${prefix}-idle-collapsed: account identity/guest label hidden (not merely clipped)`, !identityVisibleCollapsed);
        const ariaExpanded = await page.locator(".site-header-nav-toggle").getAttribute("aria-expanded");
        assert(`${prefix}-idle-collapsed: toggle button aria-expanded=false`, ariaExpanded === "false", ariaExpanded);
        const wordmarkVisible = await page.locator(".logo-wordmark").isVisible().catch(() => false);
        assert(`${prefix}-idle-collapsed: WebVision wordmark remains visible`, wordmarkVisible);

        // Expand again before turning the camera on, so the monitoring pass
        // below starts from the same (expanded) baseline every time.
        await page.locator(".site-header-nav-toggle").click();
        await page.waitForTimeout(350);
      }

      // --- Monitoring state -----------------------------------------------
      await turnOnCamera(page);
      await page.evaluate(() => window.__driverModeDebug?.forceCalibrationStatus("done", 0));
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-3-monitoring-expanded.png`), fullPage: true });
      await assertNoOverflow(page, `${prefix}-monitoring-expanded`);
      const leftVisibleMonitoring = await page.locator(".live-left-column").isVisible().catch(() => false);
      const scoreVisibleMonitoring = await page.locator(".live-score-column").isVisible().catch(() => false);
      assert(`${prefix}-monitoring: normal 3-column layout restored`, leftVisibleMonitoring && scoreVisibleMonitoring);

      if (canCollapse) {
        // --- Sidebar collapsed (monitoring) ------------------------------
        await page.locator(".site-header-nav-toggle").click();
        await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-4-monitoring-collapsed.png`), fullPage: true });
        await assertNoOverflow(page, `${prefix}-monitoring-collapsed`);
        const wordmarkVisibleMonitoring = await page.locator(".logo-wordmark").isVisible().catch(() => false);
        assert(`${prefix}-monitoring-collapsed: WebVision wordmark remains visible`, wordmarkVisibleMonitoring);
      }

      await page.evaluate(() => window.__driverModeDebug?.clear());
      console.log(`${prefix}: screenshots captured`);
      await page.close();
    }
  }

  // --- Mobile: hamburger -> drawer open/closed ------------------------------
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await enterApp(page, PORT);
    await navigateToLive(page, 390);
    await settle(page);

    await page.screenshot({ path: path.join(OUT_DIR, "sidebar-live-390x844-1-drawer-closed.png"), fullPage: true });
    await assertNoOverflow(page, "390x844-drawer-closed");

    await page.locator(".site-header-nav-toggle").click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT_DIR, "sidebar-live-390x844-2-drawer-open.png"), fullPage: true });
    await assertNoOverflow(page, "390x844-drawer-open");

    const drawerVisible = await page.locator(".mobile-nav-drawer").isVisible().catch(() => false);
    assert("390x844-drawer-open: drawer visible", drawerVisible);
    const backdropVisible = await page.locator(".mobile-nav-drawer-backdrop").isVisible().catch(() => false);
    assert("390x844-drawer-open: backdrop visible", backdropVisible);
    const bodyOverflow = await page.evaluate(() => document.body.style.overflow);
    assert("390x844-drawer-open: body scroll locked", bodyOverflow === "hidden", bodyOverflow);
    const focusInsideDrawer = await page.evaluate(() => {
      const drawer = document.querySelector(".mobile-nav-drawer");
      return !!drawer && drawer.contains(document.activeElement);
    });
    assert("390x844-drawer-open: focus trapped inside drawer", focusInsideDrawer);

    await page.keyboard.press("Escape");
    await page.waitForTimeout(350);
    const drawerVisibleAfterEsc = await page.locator(".mobile-nav-drawer").isVisible().catch(() => false);
    assert("390x844: Escape closes the drawer", !drawerVisibleAfterEsc);
    const bodyOverflowAfterClose = await page.evaluate(() => document.body.style.overflow);
    assert("390x844: body scroll unlocked after close", bodyOverflowAfterClose !== "hidden", bodyOverflowAfterClose);

    console.log("390x844: screenshots captured");
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}

console.log(`\n${failures === 0 ? "All assertions passed." : `${failures} assertion(s) FAILED.`}`);
console.log("Review screenshots in scripts/preview-output/sidebar-live-*.png");
process.exitCode = failures > 0 ? 1 : 0;
