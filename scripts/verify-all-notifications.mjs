import { chromium } from "playwright";
import path from "node:path";

const ARTIFACT_DIR = "C:/Users/VILAS/.gemini/antigravity/brain/0668c973-1619-4a55-be1a-c8482133dc13";

let failures = 0;
function assert(desc, condition, detail = "") {
  if (condition) {
    console.log(`  PASS: ${desc}`);
  } else {
    console.error(`  FAIL: ${desc} ${detail}`);
    failures++;
  }
}

const browser = await chromium.launch({
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});

try {
  for (const vp of [
    { name: "desktop-1536", width: 1536, height: 864 },
    { name: "desktop-1280", width: 1280, height: 800 },
    { name: "mobile-393", width: 393, height: 852 },
    { name: "mobile-320", width: 320, height: 568 },
  ]) {
    console.log(`\n================ Viewport: ${vp.name} ================`);
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    await page.goto("http://localhost:5173/?debug=1");

    const slideBtn = page.locator('[aria-label="Slide to enter the app"]');
    if (await slideBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await slideBtn.press("Enter");
      await page.waitForTimeout(400);
    }
    const guestBtn = page.getByText("Continue as guest");
    if (await guestBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await guestBtn.click();
      await page.waitForTimeout(400);
    }

    await page.addStyleTag({ content: ".performance-panel { display: none !important; }" });

    const navSel = vp.width < 768 ? ".app-bottom-tabs" : ".app-sidebar";
    await page.locator(`${navSel} [data-nav-id="live"]`).click();
    await page.waitForTimeout(300);

    const camBtn = page.locator(".camera-turn-on-btn");
    if (await camBtn.isVisible()) {
      await camBtn.click();
      await page.waitForSelector(".live-layout:not(.live-layout-solo)", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(1000);
    }

    await page.evaluate(() => window.__driverModeDebug?.forceCalibrationStatus("done", 0));
    await page.waitForTimeout(400);

    const checkOverlap = (r1, r2) => {
      if (!r1 || !r2) return false;
      return !(r1.right <= r2.left || r1.left >= r2.right || r1.bottom <= r2.top || r1.top >= r2.bottom);
    };

    const scenarios = [
      {
        name: "high-fatigue",
        setup: () => window.__driverModeDebug?.forceFatigueState("High fatigue", { microsleep: false }),
      },
      {
        name: "microsleep",
        setup: () => window.__driverModeDebug?.forceFatigueState("High fatigue", { microsleep: true }),
      },
      {
        name: "mild-fatigue",
        setup: () => window.__driverModeDebug?.forceFatigueState("Mild fatigue", { microsleep: false }),
      },
      {
        name: "distraction",
        setup: () => {
          window.__driverModeDebug?.forceFatigueState("Alert");
          window.__driverModeDebug?.forceAttentionAlertType("distracted");
        },
      },
      {
        name: "forecast",
        setup: () => {
          window.__driverModeDebug?.forceFatigueState("Alert");
          window.__driverModeDebug?.forceAttentionAlertType(null);
          window.__driverModeDebug?.forceEyeBreakState(null);
          window.__driverModeDebug?.forceForecastWarning({ minutes: 5 });
        },
      },
      {
        name: "eyebreak",
        setup: () => {
          window.__driverModeDebug?.forceFatigueState("Alert");
          window.__driverModeDebug?.forceAttentionAlertType(null);
          window.__driverModeDebug?.forceForecastWarning(null);
          window.__driverModeDebug?.forceEyeBreakState("breakDue", { verifiedSeconds: 5 });
        },
      },
    ];

    for (const sc of scenarios) {
      await page.evaluate(sc.setup);
      await page.waitForTimeout(500);

      const metrics = await page.evaluate(() => {
        const toast = document.querySelector(".alert-toast");
        if (!toast) return { found: false };

        const wrapper = document.querySelector(".video-wrapper");
        const wrapRect = wrapper?.getBoundingClientRect();
        const toastRect = toast.getBoundingClientRect();

        const actions = toast.querySelector(".alert-toast-actions");
        const actionsRect = actions?.getBoundingClientRect();

        const silenceBtn = toast.querySelector(".alert-toast-silence");
        const silenceRect = silenceBtn?.getBoundingClientRect();

        const snoozeBtn = toast.querySelector(".alert-toast-btn");
        const snoozeRect = snoozeBtn?.getBoundingClientRect();

        const dismissBtn = toast.querySelector(".alert-toast-dismiss");
        const dismissRect = dismissBtn?.getBoundingClientRect();

        const body = toast.querySelector(".alert-toast-body");
        const bodyRect = body?.getBoundingClientRect();

        const noFace = document.querySelector(".face-not-detected-badge");
        const noFaceRect = noFace && window.getComputedStyle(noFace).display !== "none" ? noFace.getBoundingClientRect() : null;

        const toggle = document.querySelector(".video-theme-toggle");
        const toggleRect = toggle?.getBoundingClientRect();

        const checkO = (r1, r2) => {
          if (!r1 || !r2) return false;
          return !(r1.right <= r2.left || r1.left >= r2.right || r1.bottom <= r2.top || r1.top >= r2.bottom);
        };

        return {
          found: true,
          wrapRect,
          toastRect,
          bodyOverlapsActions: checkO(bodyRect, actionsRect),
          snoozeOverlapsDismiss: checkO(snoozeRect, dismissRect),
          silenceOverlapsSnooze: checkO(silenceRect, snoozeRect),
          noFaceOverlapsToast: checkO(noFaceRect, toastRect),
          noFaceOverlapsActions: checkO(noFaceRect, actionsRect),
          toggleOverlapsToast: checkO(toggleRect, toastRect),
          toggleOverlapsActions: checkO(toggleRect, actionsRect),
          toastFitsInsideWrapper: toastRect.left >= (wrapRect?.left ?? 0) - 2 && toastRect.right <= (wrapRect?.right ?? 9999) + 2,
          hasSnooze: Boolean(snoozeBtn),
          hasDismiss: Boolean(dismissBtn),
        };
      });

      if (!metrics.found) {
        console.log(`  (scenario ${sc.name} toast not mounted on ${vp.name})`);
        continue;
      }

      assert(`${vp.name} [${sc.name}]: body does not overlap actions`, !metrics.bodyOverlapsActions);
      if (metrics.hasSnooze && metrics.hasDismiss) {
        assert(`${vp.name} [${sc.name}]: snooze does not overlap dismiss`, !metrics.snoozeOverlapsDismiss);
      }
      assert(`${vp.name} [${sc.name}]: no-face badge does not overlap toast`, !metrics.noFaceOverlapsToast);
      assert(`${vp.name} [${sc.name}]: no-face badge does not overlap actions`, !metrics.noFaceOverlapsActions);
      assert(`${vp.name} [${sc.name}]: theme toggle does not overlap toast`, !metrics.toggleOverlapsToast);
      assert(`${vp.name} [${sc.name}]: theme toggle does not overlap actions`, !metrics.toggleOverlapsActions);
      assert(`${vp.name} [${sc.name}]: toast fits inside video wrapper`, metrics.toastFitsInsideWrapper);

      await page.screenshot({
        path: path.join(ARTIFACT_DIR, `audit-verified-${vp.name}-${sc.name}.png`),
      });
    }

    await page.close();
  }
} finally {
  await browser.close();
}

if (failures > 0) {
  console.error(`\nFAILED: ${failures} assertions failed`);
  process.exit(1);
} else {
  console.log("\nALL NOTIFICATION & SNOOZE/DISMISS AUDIT CHECKS PASSED!");
}
