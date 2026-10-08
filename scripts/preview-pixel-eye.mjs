// Author-time visual-check tool for the pixel-art eye hero
// (../src/components/landing/PixelEye.jsx / EyeHero.jsx): boots the real
// Vite dev server, opens the actual landing page in headless Chromium, and
// screenshots the hero at both themes x both widths: open, mid-blink,
// mid-glitch-burst, closed/microsleep, half-lid/droopy, looking left/right,
// and the iris tracking a simulated pointer at two corners of the hero
// box. Never imported by the app. Run with:
//   node scripts/preview-pixel-eye.mjs
//
// This renders the REAL production component/CSS (not a hand-reimplemented
// approximation). Frames are captured by POLLING the real DOM for the
// class/attribute PixelEye.jsx's own timer chain adds (.is-blinking,
// .is-burst, data-mood/-gaze/-tracking) rather than guessing fixed delays -
// so each shot is a real instance of that moment, not a lucky timing guess.
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(REPO_ROOT, "scripts", "preview-output");
mkdirSync(OUT_DIR, { recursive: true });

const WIDTHS = [
  { label: "1440", width: 1440, height: 900 },
  { label: "390", width: 390, height: 844 },
];
const THEMES = ["dark", "light"];

const server = await createServer({ root: REPO_ROOT, server: { port: 5181 } });
await server.listen();
const url = `http://localhost:5181/`;

const browser = await chromium.launch();
try {
  for (const { label, width, height } of WIDTHS) {
    for (const theme of THEMES) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
      await page.goto(url);
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      await page.waitForSelector(".eye-hero .pixel-eye-stage");

      const prefix = `pixel-eye-${label}-${theme}`;
      const eyeHandle = await page.$(".eye-hero");
      await eyeHandle.screenshot({ path: path.join(OUT_DIR, `${prefix}-open.png`) });

      // Both blink and burst are short (~150-420ms) one-shot CSS
      // animations - a single fixed-delay screenshot after detecting the
      // trigger class is a coin flip on exactly which instant it lands on
      // (steps() jump-end means nothing visibly moves until the END of
      // the first step interval, and the whole thing can be over again
      // before a slow round-trip even gets a screenshot queued). Instead,
      // capture a short filmstrip at fixed intervals through the active
      // window, so at least one frame is guaranteed to land mid-effect.
      async function captureFilmstrip(triggerClass, name, frames, intervalMs) {
        const ok = await page
          .waitForFunction(
            (cls) => document.querySelector(".eye-hero .pixel-eye-stage")?.classList.contains(cls),
            triggerClass,
            { timeout: 20000 },
          )
          .catch(() => null);
        if (!ok) return false;
        for (let i = 0; i < frames; i += 1) {
          await eyeHandle.screenshot({ path: path.join(OUT_DIR, `${prefix}-${name}-f${i}.png`) });
          await page.waitForTimeout(intervalMs);
        }
        return true;
      }

      const blinked = await captureFilmstrip("is-blinking", "blink", 5, 60);

      const closed = await page
        .waitForFunction(() => document.querySelector(".eye-hero .pixel-eye-stage")?.dataset.mood === "high", {
          timeout: 20000,
        })
        .catch(() => null);
      if (closed) {
        await page.waitForTimeout(80);
        await eyeHandle.screenshot({ path: path.join(OUT_DIR, `${prefix}-closed.png`) });
      }

      const burst = await captureFilmstrip("is-burst", "glitch-burst", 5, 60);

      // The mood loop now only spends ~2-2.7s in "mild" before moving on -
      // wait for it, let the droopy lid's own stepped transition settle
      // (350ms), then re-check we're STILL in "mild" right before
      // shooting (not "high" by then) - retrying a few times rather than
      // risking a half-transitioned frame.
      async function captureHalf() {
        for (let attempt = 0; attempt < 4; attempt += 1) {
          const ok = await page
            .waitForFunction(() => document.querySelector(".eye-hero .pixel-eye-stage")?.dataset.mood === "mild", { timeout: 20000 })
            .catch(() => null);
          if (!ok) return false;
          await page.waitForTimeout(350);
          const stillMild = await page.evaluate(() => {
            const stage = document.querySelector(".eye-hero .pixel-eye-stage");
            return stage?.dataset.mood === "mild" && !stage.classList.contains("is-blinking");
          });
          if (stillMild) {
            await eyeHandle.screenshot({ path: path.join(OUT_DIR, `${prefix}-half.png`) });
            return true;
          }
        }
        return false;
      }
      const half = await captureHalf();

      // Idle glances fire every 3-6s at random (left/right, picked 50/50) -
      // poll generously rather than guessing when one happens to land.
      async function captureGaze(direction) {
        const ok = await page
          .waitForFunction(
            (dir) => document.querySelector(".eye-hero .pixel-eye-stage")?.dataset.gaze === dir,
            direction,
            { timeout: 30000 },
          )
          .catch(() => null);
        if (ok) await eyeHandle.screenshot({ path: path.join(OUT_DIR, `${prefix}-look-${direction}.png`) });
        return Boolean(ok);
      }
      const lookedLeft = await captureGaze("left");
      const lookedRight = await captureGaze("right");

      // Pointer tracking: move the mouse to a point INSIDE the hero box
      // (not just inside .eye-hero's own rect - near its corners, same
      // area the corner brackets/HUD chips occupy) and wait for the real
      // data-tracking attribute PixelEye.jsx sets once EyeHero's handler
      // calls setPointerActive(true), rather than guessing a delay.
      async function capturePointer(name, xFrac, yFrac) {
        const box = await eyeHandle.boundingBox();
        if (!box) return false;
        await page.mouse.move(box.x + box.width * xFrac, box.y + box.height * yFrac, { steps: 12 });
        const ok = await page
          .waitForFunction(() => document.querySelector(".eye-hero .pixel-eye-stage")?.dataset.tracking === "true", { timeout: 5000 })
          .catch(() => null);
        if (ok) {
          await page.waitForTimeout(100); // let the throttled gaze write land
          // The mood loop keeps cycling while the pointer tracks - avoid
          // landing the shot during the brief "high"/closed-eye phase,
          // which would hide the very iris offset we're trying to show.
          await page
            .waitForFunction(() => document.querySelector(".eye-hero .pixel-eye-stage")?.dataset.mood !== "high", { timeout: 4000 })
            .catch(() => null);
          await eyeHandle.screenshot({ path: path.join(OUT_DIR, `${prefix}-pointer-${name}.png`) });
        }
        return Boolean(ok);
      }
      const pointerTR = await capturePointer("top-right", 0.85, 0.15);
      const pointerBL = await capturePointer("bottom-left", 0.15, 0.85);
      await page.mouse.move(0, 0);

      console.log(
        `${prefix}: open✓ blink${blinked ? "✓" : "✗"} closed${closed ? "✓" : "✗"} burst${burst ? "✓" : "✗"} half${half ? "✓" : "✗"} ` +
          `left${lookedLeft ? "✓" : "✗"} right${lookedRight ? "✓" : "✗"} pointerTR${pointerTR ? "✓" : "✗"} pointerBL${pointerBL ? "✓" : "✗"}`,
      );
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
