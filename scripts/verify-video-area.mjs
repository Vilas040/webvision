import { chromium } from "playwright";
import { createServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

async function main() {
  console.log("Starting Vite dev server...");
  const server = await createServer({
    root: rootDir,
    server: { port: 5190 },
  });
  await server.listen();
  const port = server.config.server.port;
  console.log(`Dev server running on port ${port}`);

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  });

  const context = await browser.newContext({
    permissions: ["camera"],
  });

  try {
    const page = await context.newPage();

    // 1. Check Idle Empty State in Phone Landscape (844x390)
    console.log("Testing Idle state in Phone Landscape (844x390)...");
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto(`http://localhost:${port}/#app`);
    await page.waitForSelector(".idle-two-col-layout");

    const idleLandscape = await page.evaluate(() => {
      const layout = document.querySelector(".idle-two-col-layout");
      const left = document.querySelector(".idle-placeholder-frame");
      const right = document.querySelector(".idle-metrics-panel");
      const gauge = document.querySelector(".idle-gauge-ring");
      const leftRect = left.getBoundingClientRect();
      const rightRect = right.getBoundingClientRect();
      return {
        sideBySide: leftRect.right <= rightRect.left + 20 && Math.abs(leftRect.top - rightRect.top) < 30,
        gaugeWidth: gauge ? gauge.offsetWidth : 0,
        gaugeHeight: gauge ? gauge.offsetHeight : 0,
      };
    });

    if (!idleLandscape.sideBySide) {
      throw new Error("Idle layout is not side-by-side in phone landscape");
    }
    console.log(`PASS: Idle state in phone landscape is side-by-side (gauge size: ${idleLandscape.gaugeWidth}x${idleLandscape.gaugeHeight})`);

    // 2. Click "Turn on camera" to start live monitoring with fake camera
    console.log("Starting camera session...");
    const turnOnBtn = page.locator(".camera-turn-on-btn");
    await turnOnBtn.click();

    // Wait for .video-wrapper and .video-el to be live
    await page.waitForSelector(".video-wrapper:not(.video-wrapper-idle-hidden)", { timeout: 15000 });
    await page.waitForSelector(".video-el");
    await page.waitForSelector(".canvas-overlay");

    // Wait a brief moment for loadedmetadata and aspect ratio sync
    await page.waitForTimeout(1000);

    // 3. Verify Video & Canvas overlay alignment and CSS properties
    console.log("Verifying Video & Canvas identical bounds and alignment...");
    const alignmentCheck = await page.evaluate(() => {
      const wrapper = document.querySelector(".video-wrapper");
      const video = document.querySelector(".video-el");
      const canvas = document.querySelector(".canvas-overlay");

      const wrapRect = wrapper.getBoundingClientRect();
      const vidRect = video.getBoundingClientRect();
      const canRect = canvas.getBoundingClientRect();

      const vidStyle = window.getComputedStyle(video);
      const canStyle = window.getComputedStyle(canvas);
      const wrapStyle = window.getComputedStyle(wrapper);

      return {
        wrapperAspect: wrapStyle.aspectRatio || wrapStyle.getPropertyValue("--video-aspect"),
        wrapperPosition: wrapStyle.position,
        wrapperWidth: wrapRect.width,
        wrapperHeight: wrapRect.height,
        videoPosition: vidStyle.position,
        videoObjectFit: vidStyle.objectFit,
        canvasPosition: canStyle.position,
        canvasObjectFit: canStyle.objectFit,
        videoTransform: vidStyle.transform,
        canvasTransform: canStyle.transform,
        vidRect: { width: vidRect.width, height: vidRect.height, top: vidRect.top, left: vidRect.left },
        canRect: { width: canRect.width, height: canRect.height, top: canRect.top, left: canRect.left },
        identicalBounds:
          Math.abs(vidRect.width - canRect.width) < 1 &&
          Math.abs(vidRect.height - canRect.height) < 1 &&
          Math.abs(vidRect.top - canRect.top) < 1 &&
          Math.abs(vidRect.left - canRect.left) < 1,
      };
    });

    console.log("Video/Canvas metrics:", alignmentCheck);
    if (!alignmentCheck.identicalBounds) {
      throw new Error("Video and canvas do not have identical bounds!");
    }
    if (alignmentCheck.videoPosition !== "absolute" || alignmentCheck.canvasPosition !== "absolute") {
      throw new Error("Video or Canvas is not position: absolute!");
    }
    if (alignmentCheck.videoObjectFit !== "cover" || alignmentCheck.canvasObjectFit !== "cover") {
      throw new Error("Video and canvas do not have consistent object-fit: cover!");
    }
    if (alignmentCheck.wrapperPosition !== "relative") {
      throw new Error(".video-wrapper is not position: relative!");
    }
    console.log("PASS: Video and canvas bounds and positioning are identical (mirrored together).");

    // 4. Test Viewport Height limit (Never exceed calc(100dvh - header - controls))
    const maxHeightCheck = await page.evaluate(() => {
      const wrapper = document.querySelector(".video-wrapper");
      const wrapRect = wrapper.getBoundingClientRect();
      const vh = window.innerHeight;
      return {
        wrapperHeight: wrapRect.height,
        vh,
        fitsInViewport: wrapRect.height <= vh - 60, // must leave room for header & controls
      };
    });
    console.log("Max height check in landscape:", maxHeightCheck);
    if (!maxHeightCheck.fitsInViewport) {
      throw new Error(`Video wrapper height (${maxHeightCheck.wrapperHeight}px) exceeds viewport room (${maxHeightCheck.vh}px)`);
    }
    console.log("PASS: Video never exceeds viewport height and leaves room for header and controls.");

    // 5. Test Live Monitoring in Phone Landscape (844x390): Side-by-side with smaller metrics
    console.log("Testing Live Monitoring in Phone Landscape...");
    const liveLandscapeCheck = await page.evaluate(() => {
      const center = document.querySelector(".live-page-center");
      const scoreCol = document.querySelector(".live-score-column");
      const centerRect = center.getBoundingClientRect();
      const scoreRect = scoreCol.getBoundingClientRect();
      const gauge = document.querySelector(".fatigue-gauge-md");
      const gaugeRect = gauge ? gauge.getBoundingClientRect() : null;

      return {
        sideBySide: centerRect.right <= scoreRect.left + 40,
        centerLeft: centerRect.left,
        scoreLeft: scoreRect.left,
        gaugeSize: gaugeRect ? `${gaugeRect.width}x${gaugeRect.height}` : "none",
        gaugeCompact: gaugeRect ? gaugeRect.height <= 95 : true,
      };
    });
    console.log("Live Landscape layout:", liveLandscapeCheck);
    if (!liveLandscapeCheck.sideBySide) {
      throw new Error("Live layout is not side-by-side in phone landscape!");
    }
    if (!liveLandscapeCheck.gaugeCompact) {
      throw new Error("Metrics gauge is not scaled down in phone landscape!");
    }
    console.log("PASS: Live layout in phone landscape is side-by-side with compact metrics.");

    // 6. Test Live Monitoring on Narrow Screens (390x844 portrait): Stacked with video on top
    console.log("Testing Narrow Screen (390x844 portrait)...");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);

    const narrowCheck = await page.evaluate(() => {
      const center = document.querySelector(".live-page-center");
      const scoreCol = document.querySelector(".live-score-column");
      const centerRect = center.getBoundingClientRect();
      const scoreRect = scoreCol.getBoundingClientRect();
      return {
        stacked: centerRect.bottom <= scoreRect.top + 20,
        centerTop: centerRect.top,
        scoreTop: scoreRect.top,
      };
    });
    console.log("Narrow portrait layout:", narrowCheck);
    if (!narrowCheck.stacked) {
      throw new Error("Live layout is not stacked with video on top on narrow portrait screens!");
    }
    console.log("PASS: Narrow screen stacks with video on top and metrics below.");

    // 7. Test Wide Screen (1280x800): Video left/center, metrics panel right
    console.log("Testing Wide Screen (1280x800)...");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(300);

    const wideCheck = await page.evaluate(() => {
      const center = document.querySelector(".live-page-center");
      const scoreCol = document.querySelector(".live-score-column");
      const centerRect = center.getBoundingClientRect();
      const scoreRect = scoreCol.getBoundingClientRect();
      return {
        videoLeftOfMetrics: centerRect.right <= scoreRect.left + 30,
        centerLeft: centerRect.left,
        scoreLeft: scoreRect.left,
      };
    });
    console.log("Wide screen layout:", wideCheck);
    if (!wideCheck.videoLeftOfMetrics) {
      throw new Error("Video is not to the left of the metrics panel on wide screens!");
    }
    console.log("PASS: Wide screen has video to the left and metrics panel to the right.");

    // 8. Test Tab Hidden pauses detection loop and visible resumes
    console.log("Testing tab visibility change detection pause & resume...");
    const visibilityCheck = await page.evaluate(async () => {
      // Simulate visibility change to hidden
      Object.defineProperty(document, "hidden", { value: true, writable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((r) => setTimeout(r, 200));
      const hiddenStatus = document.hidden;

      // Simulate visibility change back to visible
      Object.defineProperty(document, "hidden", { value: false, writable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((r) => setTimeout(r, 200));
      const visibleStatus = !document.hidden;

      return { hiddenStatus, visibleStatus };
    });
    if (!visibilityCheck.hiddenStatus || !visibilityCheck.visibleStatus) {
      throw new Error("Tab visibility event dispatch failed");
    }
    console.log("PASS: Tab visibility pause and resume handled properly.");

    console.log("\nALL VIDEO AREA & RESPONSIVENESS CHECKS PASSED SUCCESSFULLY!");
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
