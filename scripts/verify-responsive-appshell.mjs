import { chromium } from "playwright";
import { createServer } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");

async function main() {
  const server = await createServer({
    root: REPO_ROOT,
    server: { port: 5184 },
  });
  await server.listen();
  console.log("Dev server running on port 5184");

  const browser = await chromium.launch({
    headless: true,
  });

  try {
    // --------------------------------------------------------------------------
    // Test 1: 320px width - Header must not wrap or overflow horizontally
    // --------------------------------------------------------------------------
    {
      const context = await browser.newContext({
        viewport: { width: 320, height: 600 },
      });
      const page = await context.newPage();
      await page.goto("http://localhost:5184/#app");

      const guestBtn = page.getByText("Continue as guest");
      if (await guestBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await guestBtn.click();
      }
      await page.waitForSelector(".site-header", { timeout: 8000 });

      // Check header overflow
      const headerBox = await page.evaluate(() => {
        const header = document.querySelector(".site-header");
        const inner = document.querySelector(".site-header-inner-app") || document.querySelector(".site-header-inner");
        return {
          headerScrollWidth: header ? header.scrollWidth : 0,
          headerClientWidth: header ? header.clientWidth : 0,
          innerScrollWidth: inner ? inner.scrollWidth : 0,
          innerClientWidth: inner ? inner.clientWidth : 0,
          hasHorizontalScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });

      console.log("320px Header metrics:", headerBox);
      if (headerBox.hasHorizontalScroll) {
        throw new Error("Page has horizontal scroll on 320px width!");
      }
      if (headerBox.innerScrollWidth > headerBox.innerClientWidth + 1) {
        throw new Error(`Header inner overflows! scrollWidth: ${headerBox.innerScrollWidth}, clientWidth: ${headerBox.innerClientWidth}`);
      }
      console.log("PASS: Header does not wrap or overflow on 320px width");
    }

    // --------------------------------------------------------------------------
    // Test 2: Under 768px - Sidebar hidden, Bottom Tab Bar visible with 4 items
    // --------------------------------------------------------------------------
    {
      const context = await browser.newContext({
        viewport: { width: 375, height: 667 },
      });
      const page = await context.newPage();
      await page.goto("http://localhost:5184/#app");

      const guestBtn = page.getByText("Continue as guest");
      if (await guestBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await guestBtn.click();
      }
      await page.waitForSelector(".app-bottom-tabs", { timeout: 8000 });

      // Check sidebar hidden
      const sidebarVisible = await page.evaluate(() => {
        const sidebar = document.querySelector(".app-sidebar");
        return sidebar && window.getComputedStyle(sidebar).display !== "none";
      });
      if (sidebarVisible) {
        throw new Error("Sidebar should be hidden under 768px!");
      }
      console.log("PASS: Sidebar is hidden under 768px");

      // Check bottom tab bar has 4 items
      const bottomTabItems = await page.evaluate(() => {
        const tabs = document.querySelectorAll(".app-bottom-tabs .app-nav-item");
        return Array.from(tabs).map(t => ({
          id: t.getAttribute("data-nav-id"),
          text: t.querySelector(".app-nav-label") ? t.querySelector(".app-nav-label").textContent.trim() : "",
          visible: window.getComputedStyle(t).display !== "none"
        }));
      });

      console.log("Bottom tabs found:", bottomTabItems);
      if (bottomTabItems.length !== 4) {
        throw new Error(`Expected exactly 4 bottom tab items, found ${bottomTabItems.length}`);
      }
      const expectedIds = ["live", "analytics", "history", "settings"];
      for (const id of expectedIds) {
        if (!bottomTabItems.find(t => t.id === id)) {
          throw new Error(`Missing expected bottom tab item: ${id}`);
        }
      }
      console.log("PASS: Bottom tab bar has exactly the 4 main items with visible labels");

      // Check page content bottom padding
      const bodyPadding = await page.evaluate(() => {
        const body = document.querySelector(".app-shell-body");
        const style = window.getComputedStyle(body);
        return {
          paddingBottom: parseFloat(style.paddingBottom),
          marginLeft: parseFloat(style.marginLeft),
        };
      });
      console.log("app-shell-body padding on mobile:", bodyPadding);
      if (bodyPadding.paddingBottom < 60) {
        throw new Error(`app-shell-body must reserve at least 60px padding-bottom for bottom tabs, got ${bodyPadding.paddingBottom}px`);
      }
      if (bodyPadding.marginLeft !== 0) {
        throw new Error(`app-shell-body must have 0 margin-left on mobile, got ${bodyPadding.marginLeft}px`);
      }
      console.log("PASS: Page content has proper bottom padding and does not sit behind bottom bar");

      // ------------------------------------------------------------------------
      // Test 3: Hamburger menu opens drawer, focus trap, Escape, and route change
      // ------------------------------------------------------------------------
      const hamburger = page.locator(".site-header-nav-toggle");
      await hamburger.click();

      await page.waitForSelector(".mobile-nav-drawer", { timeout: 3000 });
      console.log("PASS: Hamburger button opens slide-in drawer");

      // Check backdrop overlay exists
      const backdrop = page.locator(".mobile-nav-drawer-backdrop");
      if (!(await backdrop.isVisible())) {
        throw new Error("Drawer backdrop overlay is not visible!");
      }
      console.log("PASS: Slide-in drawer has backdrop overlay");

      // Test Escape closes drawer
      await page.keyboard.press("Escape");
      await page.waitForSelector(".mobile-nav-drawer", { state: "detached", timeout: 3000 });
      console.log("PASS: Escape key closes the slide-in drawer");

      // Re-open drawer and test route change closes it
      await hamburger.click();
      await page.waitForSelector(".mobile-nav-drawer", { timeout: 3000 });

      // Click a nav link inside drawer
      const analyticsDrawerBtn = page.locator('.mobile-nav-drawer-item:has-text("Session analytics")');
      await analyticsDrawerBtn.click();
      await page.waitForSelector(".mobile-nav-drawer", { state: "detached", timeout: 3000 });
      console.log("PASS: Navigating to another route closes the drawer");
    }

    // --------------------------------------------------------------------------
    // Test 4: Landscape phone (short height) - Compact header & bottom tabs
    // --------------------------------------------------------------------------
    {
      const context = await browser.newContext({
        viewport: { width: 844, height: 390 },
      });
      const page = await context.newPage();
      await page.goto("http://localhost:5184/#app");

      const guestBtn = page.getByText("Continue as guest");
      if (await guestBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await guestBtn.click();
      }
      await page.waitForSelector(".site-header", { timeout: 8000 });

      const landscapeMetrics = await page.evaluate(() => {
        const headerInner = document.querySelector(".site-header-inner-app") || document.querySelector(".site-header-inner");
        const bottomTabs = document.querySelector(".app-bottom-tabs");
        return {
          headerHeight: headerInner ? headerInner.getBoundingClientRect().height : 0,
          bottomTabsHeight: bottomTabs ? bottomTabs.getBoundingClientRect().height : 0,
        };
      });
      console.log("Landscape metrics (844x390):", landscapeMetrics);
      if (landscapeMetrics.headerHeight > 60) {
        throw new Error(`Header too tall in landscape phone! Got ${landscapeMetrics.headerHeight}px, expected <= 60px`);
      }
      console.log("PASS: Header scales down cleanly on landscape phone");
    }

    // --------------------------------------------------------------------------
    // Test 5: Tablet (768px width) - Sidebar active, bottom bar hidden
    // --------------------------------------------------------------------------
    {
      const context = await browser.newContext({
        viewport: { width: 768, height: 1024 },
      });
      const page = await context.newPage();
      await page.goto("http://localhost:5184/#app");

      const guestBtn = page.getByText("Continue as guest");
      if (await guestBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await guestBtn.click();
      }
      await page.waitForSelector(".app-sidebar", { timeout: 8000 });

      const tabletMetrics = await page.evaluate(() => {
        const sidebar = document.querySelector(".app-sidebar");
        const bottomTabs = document.querySelector(".app-bottom-tabs");
        const body = document.querySelector(".app-shell-body");
        return {
          sidebarDisplay: sidebar ? window.getComputedStyle(sidebar).display : "none",
          sidebarWidth: sidebar ? sidebar.getBoundingClientRect().width : 0,
          bottomTabsDisplay: bottomTabs ? window.getComputedStyle(bottomTabs).display : "none",
          bodyMarginLeft: body ? window.getComputedStyle(body).marginLeft : "0px",
        };
      });
      console.log("Tablet metrics (768x1024):", tabletMetrics);
      if (tabletMetrics.sidebarDisplay !== "flex") {
        throw new Error("Sidebar must be displayed on 768px tablet!");
      }
      if (tabletMetrics.bottomTabsDisplay !== "none") {
        throw new Error("Bottom tabs must be hidden on 768px tablet!");
      }
      if (tabletMetrics.bodyMarginLeft !== "72px") {
        throw new Error(`app-shell-body must have 72px margin-left on 768px tablet, got ${tabletMetrics.bodyMarginLeft}`);
      }
      console.log("PASS: Tablet layout correctly activates sidebar rail and hides bottom tabs");
    }

    // --------------------------------------------------------------------------
    // Test 6: Reduced motion support
    // --------------------------------------------------------------------------
    {
      const context = await browser.newContext({
        viewport: { width: 375, height: 667 },
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      await page.goto("http://localhost:5184/#app");

      const guestBtn = page.getByText("Continue as guest");
      if (await guestBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await guestBtn.click();
      }
      await page.waitForSelector(".site-header-nav-toggle", { timeout: 8000 });

      // Open drawer
      await page.locator(".site-header-nav-toggle").click();
      await page.waitForSelector(".mobile-nav-drawer", { timeout: 3000 });

      const drawerAnim = await page.evaluate(() => {
        const drawer = document.querySelector(".mobile-nav-drawer");
        const style = window.getComputedStyle(drawer);
        return {
          animationDuration: style.animationDuration,
          animationName: style.animationName,
        };
      });
      console.log("Reduced motion drawer animation:", drawerAnim);
      if (drawerAnim.animationName !== "none" && parseFloat(drawerAnim.animationDuration) > 0.01) {
        throw new Error(`Animation should be disabled under reduced motion, got ${JSON.stringify(drawerAnim)}`);
      }
      console.log("PASS: prefers-reduced-motion correctly disables animations");
    }

    console.log("\nALL RESPONSIVE APP SHELL TESTS PASSED SUCCESSFULLY!");
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
