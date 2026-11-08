// Author-time verification for the audio/UI redesign fixes (welcome panel,
// live/calibration layout, metric tiles, sidebar/logo alignment, History,
// Profile). Boots the real Vite dev server, opens the actual app in
// headless Chromium with a fake media-stream device (same convention every
// other screenshot-*.mjs/verify-*.mjs script in this repo already uses),
// and:
//   - screenshots the welcome panel, camera-on-no-face, calibration
//     (prompt + running), monitoring, History, and Profile, at
//     1920x1080/1440x900/390x844, light and dark, sidebar expanded and
//     collapsed (>=1200px only)
//   - asserts no horizontal page overflow on every one
//   - asserts the idle eye illustration/stepper aren't clipped, the
//     calibration panel fits within the viewport height, metric tile
//     values are never truncated, the History list header text and
//     Profile's "Current password" label are visible and unclipped
//   - asserts .app-shell-body's background matches the header/sidebar's
//     --surface tone (no dark strip), and the logo's left edge lines up
//     with the sidebar's nav icon column, both expanded and collapsed
//
// Deliberately NOT wired into `npm test` - like verify-sidebar-live-
// fixes.mjs, this needs Playwright + a live dev server and takes real
// wall-clock time (the no-face transition alone needs ~6s of real waiting
// per pass), which doesn't belong in the fast, no-browser unit-test chain.
// Run with:
//   node scripts/verify-ui-redesign.mjs
// Then actually open the PNGs in scripts/preview-output/ and look at them -
// these assertions catch hard overflow/clipping, not "does this look good".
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
];
const MOBILE_VIEWPORT = { label: "390x844", width: 390, height: 844 };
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

// Fails if `selector` exists but is clipped by `container` (defaults to
// the viewport) - used for the eye illustration, the stepper, the
// "Current password" label, etc. Passes silently if the element isn't
// present at all (some scenarios legitimately don't render every element).
async function assertNotClipped(page, label, selector, containerSelector) {
  const result = await page.evaluate(
    ({ selector, containerSelector }) => {
      const el = document.querySelector(selector);
      if (!el) return { present: false };
      const r = el.getBoundingClientRect();
      const containerRect = containerSelector
        ? document.querySelector(containerSelector)?.getBoundingClientRect()
        : { top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight };
      if (!containerRect) return { present: false };
      return {
        present: true,
        fits:
          r.top >= containerRect.top - 1 &&
          r.left >= containerRect.left - 1 &&
          r.bottom <= containerRect.bottom + 1 &&
          r.right <= containerRect.right + 1 &&
          r.width > 0 &&
          r.height > 0,
        rect: { top: r.top, left: r.left, bottom: r.bottom, right: r.right },
        containerRect,
      };
    },
    { selector, containerSelector }
  );
  if (!result.present) return; // nothing to assert - element not in this scenario
  assert(`${label}: ${selector} not clipped`, result.fits, JSON.stringify(result));
}

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
}

// Usernames must be 3-20 chars (see utils/auth.js's USERNAME_RE) - "ui" +
// 8 random base36 chars comfortably fits with room to spare.
function randomUsername() {
  return `ui${Math.random().toString(36).slice(2, 10)}`;
}

// Signs up a fresh local account (not a guest) so the Profile scenario
// (gated on a real currentUser, see AppView.jsx) works in every pass -
// each browser.newPage() is its own isolated context/storage, so a
// randomized username is just a defensive extra, not load-bearing.
async function enterAppSignedUp(page, port, username) {
  await page.goto(`http://localhost:${port}/?debug=1`);
  const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
  await slideBtn.focus();
  await slideBtn.press("Enter");
  await page.waitForTimeout(600);

  const signUpTab = page.getByRole("tab", { name: "Sign up" });
  if (await signUpTab.isVisible().catch(() => false)) {
    await signUpTab.click();
    await page.locator("#signup-fullname").fill("UI Test");
    await page.locator("#signup-username").fill(username);
    await page.locator("#signup-email").fill(`${username}@example.com`);
    await page.locator("#signup-password").fill("password123");
    await page.locator("#signup-confirm-password").fill("password123");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForTimeout(600);
  }
  await page.addStyleTag({ content: ".performance-panel { display: none !important; }" });
  await settle(page);
}

function navContainerSelector(width) {
  return width < 768 ? ".app-bottom-tabs" : ".app-sidebar";
}

async function navigateTo(page, width, navId) {
  await page.locator(`${navContainerSelector(width)} [data-nav-id="${navId}"]`).click();
  await page.waitForTimeout(150);
}

async function openProfile(page, width) {
  if (width < 768) {
    await page.locator(".site-header-nav-toggle").click();
    await page.waitForTimeout(250);
    await page.locator(".mobile-nav-drawer .account-menu-trigger").click();
  } else {
    await page.locator(".app-sidebar-account-slot .account-menu-trigger").click();
  }
  await page.waitForTimeout(150);
  await page.getByRole("menuitem", { name: "Profile" }).click();
  await page.waitForTimeout(250);
}

async function turnOnCamera(page) {
  const btn = page.locator(".camera-turn-on-btn");
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.waitForSelector(".live-layout:not(.live-layout-solo)", { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
}

// Expanded: the logo's own visible mark should start at the same x as the
// nav items' icon column (spec: "left edge must align with the icon
// column"). Collapsed: the spec is different - "centred exactly over the
// rail" - so this compares the logo mark's CENTER against the collapsed
// rail's own center instead of trying to match the (much narrower) nav
// icon's left edge, which the wider logo mark can't match without
// overflowing the 64px rail.
async function checkLogoSidebarAlignment(page, label, { collapsed = false } = {}) {
  if (collapsed) {
    const result = await page.evaluate(() => {
      const logoMark = document.querySelector(".site-header-logo-btn-sidebar-collapsed .logo-mark");
      const rail = document.querySelector(".app-sidebar-collapsed");
      if (!logoMark || !rail) return null;
      const logoRect = logoMark.getBoundingClientRect();
      const railRect = rail.getBoundingClientRect();
      return { logoCenter: logoRect.left + logoRect.width / 2, railCenter: railRect.left + railRect.width / 2 };
    });
    if (!result) return;
    const diff = Math.abs(result.logoCenter - result.railCenter);
    assert(`${label}: logo centered over the collapsed rail`, diff <= 2, `diff=${diff.toFixed(1)}px`);
    return;
  }
  const result = await page.evaluate(() => {
    const logoMark = document.querySelector(".site-header-logo-btn-sidebar-aligned .logo-mark");
    const navIcon = document.querySelector(".app-sidebar .app-nav-icon");
    if (!logoMark || !navIcon) return null;
    return { logoLeft: logoMark.getBoundingClientRect().left, iconLeft: navIcon.getBoundingClientRect().left };
  });
  if (!result) return;
  const diff = Math.abs(result.logoLeft - result.iconLeft);
  assert(`${label}: logo left edge lines up with sidebar icon column`, diff <= 2, `diff=${diff.toFixed(1)}px`);
}

async function checkNoMetricTileTruncation(page, label) {
  const truncated = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".metric-tile-value")).filter((el) => el.scrollWidth > el.clientWidth + 1).length
  );
  assert(`${label}: no metric tile value is truncated`, truncated === 0, `truncatedCount=${truncated}`);
}

async function checkShellSurfaceBackground(page, label) {
  const result = await page.evaluate(() => {
    const body = document.querySelector(".app-shell-body");
    const header = document.querySelector(".site-header-solid");
    if (!body || !header) return null;
    return { body: getComputedStyle(body).backgroundColor, header: getComputedStyle(header).backgroundColor };
  });
  if (!result) return;
  assert(`${label}: content area matches header's surface tone (no dark strip)`, result.body === result.header, JSON.stringify(result));
}

const PORT = 5190;
const server = await createServer({ root: REPO_ROOT, server: { port: PORT } });
await server.listen();
const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});

try {
  for (const vp of DESKTOP_VIEWPORTS) {
    for (const theme of THEMES) {
      const username = randomUsername();
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
      await enterAppSignedUp(page, PORT, username);
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      await navigateTo(page, vp.width, "live");

      const prefix = `ui-redesign-${vp.label}-${theme}`;
      const canCollapse = vp.width >= 1200;

      // --- 1. Welcome panel (idle) -----------------------------------------
      await settle(page);
      // Live-page screenshots use the plain viewport (not fullPage) -
      // .live-left-column is position:sticky at this breakpoint, which
      // Playwright's fullPage stitching can render behind the fixed
      // sidebar on a page taller than the viewport; "does it fit in the
      // viewport" is exactly what's being checked here anyway, so a
      // viewport-only capture is both the more correct AND the cleaner
      // screenshot for this scenario.
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-1-welcome.png`) });
      await assertNoOverflow(page, `${prefix}-welcome`);
      await assertNotClipped(page, `${prefix}-welcome`, ".eye-hero-camera", ".idle-welcome-card");
      await assertNotClipped(page, `${prefix}-welcome`, ".idle-stepper-list", ".idle-welcome-card");
      const headingVisible = await page.locator(".idle-welcome-title").isVisible().catch(() => false);
      assert(`${prefix}-welcome: heading visible`, headingVisible);
      const bulbOnWelcome = await page.locator(".camera-overlay-idle .video-theme-toggle, .idle-welcome-card .video-theme-toggle").isVisible().catch(() => false);
      assert(`${prefix}-welcome: no theme bulb on the welcome panel itself`, !bulbOnWelcome);
      await checkShellSurfaceBackground(page, `${prefix}-welcome`);
      if (canCollapse) await checkLogoSidebarAlignment(page, `${prefix}-welcome-expanded`);

      // --- 2. Camera on, calibration prompt --------------------------------
      await turnOnCamera(page);
      await settle(page);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-2-calibration-prompt.png`) });
      await assertNoOverflow(page, `${prefix}-calibration-prompt`);
      await assertNotClipped(page, `${prefix}-calibration-prompt`, ".calibration-prompt", null);
      await assertNotClipped(page, `${prefix}-calibration-prompt`, ".video-wrapper", null);

      // --- 3. Calibration running -------------------------------------------
      const startBtn = page.locator(".calibration-start-btn");
      if (await startBtn.isVisible().catch(() => false)) {
        await startBtn.click();
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-3-calibration-running.png`) });
        await assertNoOverflow(page, `${prefix}-calibration-running`);
      }

      // --- 4. Camera on, no face (natural ~6s timeout - no debug hook) ----
      await page.waitForTimeout(6_500);
      // Expand live metrics if collapsed so tile fallbacks can be asserted
      await page.evaluate(() => window.__driverModeDebug?.forceMetricsOpen?.(true));
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-4-no-face.png`) });
      await assertNoOverflow(page, `${prefix}-no-face`);
      const noFaceDashes = await page.evaluate(() =>
        Array.from(document.querySelectorAll(".metric-tile-value")).filter((el) => el.textContent.trim() === "—").length
      );
      assert(`${prefix}-no-face: raw metric tiles fall back to an em dash while no face is detected`, noFaceDashes > 0, `dashCount=${noFaceDashes}`);
      await checkNoMetricTileTruncation(page, `${prefix}-no-face`);

      // --- 5. Monitoring (forced calibration done, same convention as
      //        verify-sidebar-live-fixes.mjs) ------------------------------
      await page.evaluate(() => {
        window.__driverModeDebug?.forceCalibrationStatus("done", 0);
        window.__driverModeDebug?.forceMetricsOpen?.(true);
      });
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-5-monitoring-expanded.png`) });
      await assertNoOverflow(page, `${prefix}-monitoring-expanded`);
      await checkNoMetricTileTruncation(page, `${prefix}-monitoring-expanded`);
      const stepperConnectorVisible = await page
        .locator(".metric-tile-grid")
        .isVisible()
        .catch(() => false);
      assert(`${prefix}-monitoring-expanded: metric tile grid visible`, stepperConnectorVisible);

      if (canCollapse) {
        await page.locator(".site-header-nav-toggle").click();
        await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-6-monitoring-collapsed.png`) });
        await assertNoOverflow(page, `${prefix}-monitoring-collapsed`);
        await checkLogoSidebarAlignment(page, `${prefix}-monitoring-collapsed`, { collapsed: true });
        // Expand again before moving on, so every later pass in this page
        // session starts from the same (expanded) baseline.
        await page.locator(".site-header-nav-toggle").click();
        await page.waitForTimeout(350);
      }
      await page.evaluate(() => window.__driverModeDebug?.clear());

      // --- 6. History ---------------------------------------------------
      await navigateTo(page, vp.width, "history");
      await settle(page);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-7-history.png`), fullPage: true });
      await assertNoOverflow(page, `${prefix}-history`);
      const historyTitleVisible = await page.locator(".history-list-title").isVisible().catch(() => false);
      assert(`${prefix}-history: "Sessions (N)" header visible`, historyTitleVisible);
      const deleteAllIconVisible = await page.locator(".history-delete-all-btn").isVisible().catch(() => false);
      assert(`${prefix}-history: small icon delete-all button visible`, deleteAllIconVisible);

      // --- 7. Profile -----------------------------------------------------
      await openProfile(page, vp.width);
      await settle(page);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-8-profile.png`), fullPage: true });
      await assertNoOverflow(page, `${prefix}-profile`);
      await assertNotClipped(page, `${prefix}-profile`, 'label[for="profile-current-password"]', null);
      await checkShellSurfaceBackground(page, `${prefix}-profile`);

      console.log(`${prefix}: screenshots captured`);
      await page.close();
    }
  }

  // --- Mobile pass: one viewport, both themes, no sidebar to collapse ----
  for (const theme of THEMES) {
    const username = randomUsername();
    const page = await browser.newPage({ viewport: { width: MOBILE_VIEWPORT.width, height: MOBILE_VIEWPORT.height }, deviceScaleFactor: 1 });
    await enterAppSignedUp(page, PORT, username);
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    await navigateTo(page, MOBILE_VIEWPORT.width, "live");

    const prefix = `ui-redesign-${MOBILE_VIEWPORT.label}-${theme}`;

    await settle(page);
    await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-1-welcome.png`) });
    await assertNoOverflow(page, `${prefix}-welcome`);
    await assertNotClipped(page, `${prefix}-welcome`, ".eye-hero-camera", ".idle-welcome-card");

    await turnOnCamera(page);
    await settle(page);
    await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-2-calibration-prompt.png`) });
    await assertNoOverflow(page, `${prefix}-calibration-prompt`);

    await page.waitForTimeout(6_500);
    await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-4-no-face.png`) });
    await assertNoOverflow(page, `${prefix}-no-face`);

    await page.evaluate(() => {
      window.__driverModeDebug?.forceCalibrationStatus("done", 0);
      window.__driverModeDebug?.forceMetricsOpen?.(true);
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-5-monitoring.png`) });
    await assertNoOverflow(page, `${prefix}-monitoring`);
    await checkNoMetricTileTruncation(page, `${prefix}-monitoring`);
    await page.evaluate(() => window.__driverModeDebug?.clear());

    await navigateTo(page, MOBILE_VIEWPORT.width, "history");
    await settle(page);
    await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-7-history.png`), fullPage: true });
    await assertNoOverflow(page, `${prefix}-history`);

    await openProfile(page, MOBILE_VIEWPORT.width);
    await settle(page);
    await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-8-profile.png`), fullPage: true });
    await assertNoOverflow(page, `${prefix}-profile`);
    await assertNotClipped(page, `${prefix}-profile`, 'label[for="profile-current-password"]', null);

    console.log(`${prefix}: screenshots captured`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}

console.log(`\n${failures === 0 ? "All assertions passed." : `${failures} assertion(s) FAILED.`}`);
console.log("Review screenshots in scripts/preview-output/ui-redesign-*.png");
process.exitCode = failures > 0 ? 1 : 0;
