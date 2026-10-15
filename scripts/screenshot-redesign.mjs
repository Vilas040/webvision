// Author-time visual-check tool for the dashboard redesign (AppShell
// sidebar/bottom-tab-bar navigation, the Live/Session analytics/History
// pages, and the Settings drawer). Boots the real Vite dev server, opens
// the actual app in headless Chromium, and screenshots every page with
// Settings opened on top of each one, at the 4 breakpoints and both
// themes the redesign spec calls for - plus a concrete overlap check
// (elementFromPoint through the settings drawer's own area) rather than
// just eyeballing screenshots for the z-index bug this redesign fixes.
//
// Headless Chromium can't produce a real face, so the Live page here
// shows its pre-camera idle state (same limitation
// scripts/screenshot-driver-mode.mjs documents) - this script is about
// layout/alignment/overlap, not detection, so that's fine: Settings is
// reachable from the sidebar/tab-bar regardless of camera state now
// (unlike before this redesign, when it only existed once calibration
// was done).
//
// Never imported by the app. Run with:
//   node scripts/screenshot-redesign.mjs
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
  { label: "1920x1080", width: 1920, height: 1080 },
  { label: "1024x768", width: 1024, height: 768 },
  { label: "390x844", width: 390, height: 844 },
];
const THEMES = ["dark", "light"];
const PAGES = [
  { id: "live", label: "Live" },
  { id: "analytics", label: "Session analytics" },
  { id: "history", label: "History" },
];

const server = await createServer({ root: REPO_ROOT, server: { port: 5185 } });
await server.listen();
const url = "http://localhost:5185/?debug=1";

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
  await page.evaluate(() => document.fonts.ready);
}

// Both the sidebar (>=768px) and the bottom tab bar (<768px) always exist
// in the DOM (CSS shows exactly one per breakpoint) - scope to whichever
// is actually visible at this viewport instead of an ambiguous locator
// that would match both.
function navContainerSelector(width) {
  return width < 768 ? ".app-bottom-tabs" : ".app-sidebar";
}

async function navigateTo(page, width, pageId) {
  await page.locator(`${navContainerSelector(width)} [data-nav-id="${pageId}"]`).click();
  await page.waitForTimeout(150);
}

async function openSettings(page, width) {
  await page.locator(`${navContainerSelector(width)} [data-nav-id="settings"]`).click();
  await page.waitForSelector(".settings-drawer");
  await page.waitForTimeout(150);
}

async function closeSettings(page) {
  await page.locator(".settings-drawer-close").click();
  await page.waitForTimeout(150);
}

try {
  for (const { label: vpLabel, width, height } of VIEWPORTS) {
    for (const theme of THEMES) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
      await enterApp(page);
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      const prefix = `redesign-${vpLabel}-${theme}`;

      for (const { id: pageId, label: pageLabel } of PAGES) {
        await navigateTo(page, width, pageId);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-${pageId}.png`), fullPage: true });

        // --- Settings open on top of this page - the actual bug check ---
        await openSettings(page, width);
        await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-${pageId}-settings.png`), fullPage: true });

        // Concrete overlap proof: a point inside the settings drawer's own
        // body must resolve (via the real DOM hit-test, not just "looks
        // right in a screenshot") to an element INSIDE .settings-drawer -
        // if the old bug were still present, elementFromPoint here would
        // return the page content sitting on top of it instead.
        const drawerBox = await page.locator(".settings-drawer").boundingBox();
        const hitInsideDrawer = await page.evaluate(({ x, y }) => {
          const el = document.elementFromPoint(x, y);
          return !!el?.closest(".settings-drawer");
        }, { x: drawerBox.x + drawerBox.width / 2, y: drawerBox.y + Math.min(80, drawerBox.height / 2) });
        assert(
          `${prefix}-${pageId}: Settings drawer is never covered by the ${pageLabel} page underneath it`,
          hitInsideDrawer
        );

        await closeSettings(page);
      }

      console.log(`${prefix}: screenshots captured`);
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}

console.log(`\n${assertFailures === 0 ? "All overlap assertions passed." : `${assertFailures} overlap assertion(s) FAILED.`}`);
process.exitCode = assertFailures > 0 ? 1 : 0;
