import { chromium } from "playwright";
import { createServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

async function main() {
  console.log("Starting Vite dev server for toast overlap verification...");
  const server = await createServer({
    root: rootDir,
    server: { port: 5195 },
  });
  await server.listen();
  const port = server.config.server.port;
  console.log(`Dev server running on port ${port}`);

  const browser = await chromium.launch({ headless: true });

  try {
    // -------------------------------------------------------------------------
    // TEST 1: iPhone 16 (393 x 852) - Mobile Portrait
    // -------------------------------------------------------------------------
    console.log("\n--- Testing Mobile Viewport: iPhone 16 (393x852) ---");
    const mobileContext = await browser.newContext({
      viewport: { width: 393, height: 852 },
    });
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto(`http://localhost:${port}/#app`);
    await mobilePage.waitForSelector(".video-wrapper", { state: "attached" });

    const mobileResults = await mobilePage.evaluate(() => {
      const wrapper = document.querySelector(".video-wrapper");
      wrapper.classList.remove("video-wrapper-idle-hidden");
      const wrapRect = wrapper.getBoundingClientRect();

      const toggle = document.querySelector(".video-theme-toggle");
      const toggleRect = toggle.getBoundingClientRect();

      // 1. Mount Mild Alert Toast (like user's screenshot)
      const mildToast = document.createElement("div");
      mildToast.className = "alert-toast alert-toast-mild alert-toast-enter";
      mildToast.innerHTML = `
        <div class="alert-toast-icon-wrap"><svg class="alert-toast-icon" viewBox="0 0 24 24"><path d="M12 2L2 22h20L12 2z"/></svg></div>
        <div class="alert-toast-body"><p class="alert-toast-title">Early signs of fatigue</p></div>
        <div class="alert-toast-actions">
          <button type="button" class="alert-toast-dismiss">Dismiss</button>
        </div>
      `;
      wrapper.appendChild(mildToast);
      const mildRect = mildToast.getBoundingClientRect();

      // Check overlap between mild toast and theme toggle
      const mildOverlapsToggle =
        mildRect.right > toggleRect.left &&
        mildRect.left < toggleRect.right &&
        mildRect.bottom > toggleRect.top &&
        mildRect.top < toggleRect.bottom;

      // 2. Mount "No face detected" badge while toast is active
      const noFaceBadge = document.createElement("div");
      noFaceBadge.className = "face-not-detected-badge face-not-detected-badge-shifted";
      noFaceBadge.textContent = "No face detected";
      wrapper.appendChild(noFaceBadge);
      const badgeRect = noFaceBadge.getBoundingClientRect();

      const badgeOverlapsMild =
        badgeRect.right > mildRect.left &&
        badgeRect.left < mildRect.right &&
        badgeRect.bottom > mildRect.top &&
        badgeRect.top < mildRect.bottom;

      wrapper.removeChild(mildToast);

      // 3. Mount High Fatigue Toast (with Silence, Snooze, Dismiss)
      const highToast = document.createElement("div");
      highToast.className = "alert-toast alert-toast-high alert-toast-enter";
      highToast.innerHTML = `
        <div class="alert-toast-icon-wrap"><svg class="alert-toast-icon" viewBox="0 0 24 24"><path d="M12 2L2 22h20L12 2z"/></svg></div>
        <div class="alert-toast-body"><p class="alert-toast-title">High fatigue</p></div>
        <div class="alert-toast-actions">
          <button type="button" class="alert-toast-silence"><span>Silence</span></button>
          <button type="button" class="alert-toast-btn"><svg viewBox="0 0 24 24"><path d="M12 2z"/></svg></button>
          <button type="button" class="alert-toast-dismiss">Dismiss</button>
        </div>
      `;
      wrapper.appendChild(highToast);
      const highRect = highToast.getBoundingClientRect();

      const highOverlapsToggle =
        highRect.right > toggleRect.left &&
        highRect.left < toggleRect.right &&
        highRect.bottom > toggleRect.top &&
        highRect.top < toggleRect.bottom;

      return {
        wrapRect: { width: wrapRect.width, left: wrapRect.left, right: wrapRect.right },
        toggleRect: { top: toggleRect.top, bottom: toggleRect.bottom, left: toggleRect.left, right: toggleRect.right },
        toggleAtBottom: toggleRect.top > wrapRect.top + wrapRect.height / 2,
        mildRect: { top: mildRect.top, bottom: mildRect.bottom, left: mildRect.left, right: mildRect.right, width: mildRect.width },
        mildOverlapsToggle,
        badgeRect: { top: badgeRect.top, bottom: badgeRect.bottom },
        badgeBelowMild: badgeRect.top >= mildRect.bottom,
        badgeOverlapsMild,
        highRect: { top: highRect.top, bottom: highRect.bottom, width: highRect.width },
        highOverlapsToggle,
      };
    });

    console.log("Mobile metrics:", mobileResults);
    if (!mobileResults.toggleAtBottom) {
      throw new Error("Theme toggle is NOT at the bottom on mobile!");
    }
    if (mobileResults.mildOverlapsToggle) {
      throw new Error("Mild alert toast collides with theme toggle on mobile!");
    }
    if (mobileResults.highOverlapsToggle) {
      throw new Error("High alert toast collides with theme toggle on mobile!");
    }
    if (mobileResults.badgeOverlapsMild || !mobileResults.badgeBelowMild) {
      throw new Error("No face detected badge collides with alert toast on mobile!");
    }
    console.log("PASS: Mobile (iPhone 16) has zero overlap between toasts, theme toggle, and no-face badge.");
    await mobileContext.close();

    // -------------------------------------------------------------------------
    // TEST 2: iPhone SE (320 x 568) - Extra Narrow Mobile
    // -------------------------------------------------------------------------
    console.log("\n--- Testing Extra Narrow Mobile: iPhone SE (320x568) ---");
    const narrowContext = await browser.newContext({
      viewport: { width: 320, height: 568 },
    });
    const narrowPage = await narrowContext.newPage();
    await narrowPage.goto(`http://localhost:${port}/#app`);
    await narrowPage.waitForSelector(".video-wrapper", { state: "attached" });

    const narrowResults = await narrowPage.evaluate(() => {
      const wrapper = document.querySelector(".video-wrapper");
      wrapper.classList.remove("video-wrapper-idle-hidden");
      const wrapRect = wrapper.getBoundingClientRect();
      const toggle = document.querySelector(".video-theme-toggle");
      const toggleRect = toggle.getBoundingClientRect();

      const toast = document.createElement("div");
      toast.className = "alert-toast alert-toast-mild alert-toast-enter";
      toast.innerHTML = `
        <div class="alert-toast-icon-wrap"><svg class="alert-toast-icon" viewBox="0 0 24 24"><path d="M12 2L2 22h20L12 2z"/></svg></div>
        <div class="alert-toast-body"><p class="alert-toast-title">Early signs of fatigue</p></div>
        <div class="alert-toast-actions">
          <button type="button" class="alert-toast-dismiss">Dismiss</button>
        </div>
      `;
      wrapper.appendChild(toast);
      const toastRect = toast.getBoundingClientRect();

      return {
        wrapWidth: wrapRect.width,
        toastWidth: toastRect.width,
        toastFitsInWrapper: toastRect.width <= wrapRect.width,
        toggleAtBottom: toggleRect.top > wrapRect.top + wrapRect.height / 2,
        overlaps:
          toastRect.right > toggleRect.left &&
          toastRect.left < toggleRect.right &&
          toastRect.bottom > toggleRect.top &&
          toastRect.top < toggleRect.bottom,
      };
    });

    console.log("Narrow 320px metrics:", narrowResults);
    if (!narrowResults.toggleAtBottom) {
      throw new Error("Theme toggle is NOT at the bottom on 320px!");
    }
    if (narrowResults.overlaps) {
      throw new Error("Toast collides with theme toggle on 320px!");
    }
    if (!narrowResults.toastFitsInWrapper) {
      throw new Error("Toast overflows video wrapper on 320px!");
    }
    console.log("PASS: Extra narrow mobile (320px) has zero overlap and cleanly bounds inside wrapper.");
    await narrowContext.close();

    // -------------------------------------------------------------------------
    // TEST 3: PC / Desktop Viewport (1280 x 800) - Uncompromised Desktop Layout
    // -------------------------------------------------------------------------
    console.log("\n--- Testing Desktop Viewport (1280x800) ---");
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const desktopPage = await desktopContext.newPage();
    await desktopPage.goto(`http://localhost:${port}/#app`);
    await desktopPage.waitForSelector(".video-wrapper", { state: "attached" });

    const desktopResults = await desktopPage.evaluate(() => {
      const wrapper = document.querySelector(".video-wrapper");
      wrapper.classList.remove("video-wrapper-idle-hidden");
      const wrapRect = wrapper.getBoundingClientRect();
      const toggle = document.querySelector(".video-theme-toggle");
      const toggleRect = toggle.getBoundingClientRect();

      const toast = document.createElement("div");
      toast.className = "alert-toast alert-toast-mild alert-toast-enter";
      toast.innerHTML = `
        <div class="alert-toast-icon-wrap"><svg class="alert-toast-icon" viewBox="0 0 24 24"><path d="M12 2L2 22h20L12 2z"/></svg></div>
        <div class="alert-toast-body"><p class="alert-toast-title">Early signs of fatigue</p></div>
        <div class="alert-toast-actions">
          <button type="button" class="alert-toast-dismiss">Dismiss</button>
        </div>
      `;
      wrapper.appendChild(toast);
      const toastRect = toast.getBoundingClientRect();

      const centerDiff = Math.abs(wrapRect.left + wrapRect.width / 2 - (toastRect.left + toastRect.width / 2));
      const distanceToToggle = toggleRect.left - toastRect.right;

      return {
        toggleAtTopRight: toggleRect.top < wrapRect.top + 30 && toggleRect.right > wrapRect.right - 30,
        toastCentered: centerDiff < 5,
        distanceToToggle,
        overlaps:
          toastRect.right > toggleRect.left &&
          toastRect.left < toggleRect.right &&
          toastRect.bottom > toggleRect.top &&
          toastRect.top < toggleRect.bottom,
      };
    });

    console.log("Desktop metrics:", desktopResults);
    if (!desktopResults.toggleAtTopRight) {
      throw new Error("Theme toggle is NOT in the top-right corner on PC desktop!");
    }
    if (!desktopResults.toastCentered) {
      throw new Error("Alert toast is NOT horizontally centered on desktop!");
    }
    if (desktopResults.overlaps || desktopResults.distanceToToggle < 40) {
      throw new Error(`Insufficient clearance between desktop toast and theme toggle (${desktopResults.distanceToToggle}px)!`);
    }
    console.log(`PASS: Desktop (1280x800) layout intact: toggle in top-right, toast centered with ${desktopResults.distanceToToggle.toFixed(1)}px clearance.`);
    await desktopContext.close();

    // -------------------------------------------------------------------------
    // TEST 4: Phone Landscape Viewport (844 x 390)
    // -------------------------------------------------------------------------
    console.log("\n--- Testing Phone Landscape Viewport (844x390) ---");
    const landscapeContext = await browser.newContext({
      viewport: { width: 844, height: 390 },
    });
    const landscapePage = await landscapeContext.newPage();
    await landscapePage.goto(`http://localhost:${port}/#app`);
    await landscapePage.waitForSelector(".video-wrapper", { state: "attached" });

    const landscapeResults = await landscapePage.evaluate(() => {
      const wrapper = document.querySelector(".video-wrapper");
      wrapper.classList.remove("video-wrapper-idle-hidden");
      const wrapRect = wrapper.getBoundingClientRect();
      const toggle = document.querySelector(".video-theme-toggle");
      const toggleRect = toggle.getBoundingClientRect();

      const toast = document.createElement("div");
      toast.className = "alert-toast alert-toast-mild alert-toast-enter";
      toast.innerHTML = `
        <div class="alert-toast-icon-wrap"><svg class="alert-toast-icon" viewBox="0 0 24 24"><path d="M12 2L2 22h20L12 2z"/></svg></div>
        <div class="alert-toast-body"><p class="alert-toast-title">Early signs of fatigue</p></div>
        <div class="alert-toast-actions">
          <button type="button" class="alert-toast-dismiss">Dismiss</button>
        </div>
      `;
      wrapper.appendChild(toast);
      const toastRect = toast.getBoundingClientRect();

      return {
        toggleAtBottom: toggleRect.top > wrapRect.top + wrapRect.height / 2,
        overlaps:
          toastRect.right > toggleRect.left &&
          toastRect.left < toggleRect.right &&
          toastRect.bottom > toggleRect.top &&
          toastRect.top < toggleRect.bottom,
      };
    });

    console.log("Landscape metrics:", landscapeResults);
    if (!landscapeResults.toggleAtBottom) {
      throw new Error("Theme toggle is NOT at the bottom in phone landscape!");
    }
    if (landscapeResults.overlaps) {
      throw new Error("Toast collides with theme toggle in phone landscape!");
    }
    console.log("PASS: Phone landscape (844x390) has zero overlap.");
    await landscapeContext.close();

    console.log("\nALL NOTIFICATION OVERLAP CHECKS PASSED SUCCESSFULLY!");
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});

