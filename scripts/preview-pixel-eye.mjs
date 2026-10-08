// Author-time visual-check tool for the pixel-art eye hero
// (../src/components/landing/PixelEye.jsx / EyeHero.jsx): boots the real
// Vite dev server, opens the actual landing page in headless Chromium, and
// screenshots the hero at both themes x both widths, plus mid-blink,
// mid-glitch-burst, and closed/microsleep frames. Never imported by the
// app. Run with:
//   node scripts/preview-pixel-eye.mjs
//
// This renders the REAL production component/CSS (not a hand-reimplemented
// approximation). Frames are captured by POLLING the real DOM for the
// class/attribute PixelEye.jsx's own timer chain adds (.is-blinking,
// .is-burst, data-mood="high") rather than guessing fixed delays - so each
// shot is a real instance of that moment, not a lucky timing guess.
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

      console.log(`${prefix}: open✓ blink${blinked ? "✓" : "✗"} closed${closed ? "✓" : "✗"} burst${burst ? "✓" : "✗"}`);
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
