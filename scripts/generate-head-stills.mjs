// Renders the landing hero's real three.js head scene
// (../src/components/landing/headScene.js, via
// scripts/preview-harness/index.html) to two transparent, 3/4-view WebP
// stills - one per theme - used by HeadStillImage.jsx wherever three.js
// shouldn't run at all (the app's camera idle panel, and the hero's own
// reduced-motion/no-WebGL fallback). Run with:
//   npm run generate:head-stills
//
// Author-time only: not imported by the app. Uses the SAME scene module
// the live hero does (not a hand-reimplemented approximation), so these
// stills can never silently drift from what actually ships.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..");
const PORT = 5180;

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
  ".glb": "model/gltf-binary",
  ".txt": "text/plain",
};

function startServer() {
  const server = createServer(async (req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    // Mirrors Vite's own convention: anything under public/ is served at
    // the site root - tried first since that's where /models/*.glb lives.
    const candidates = [path.join(REPO_ROOT, "public", urlPath), path.join(REPO_ROOT, urlPath)];
    for (const filePath of candidates) {
      try {
        const body = await readFile(filePath);
        res.setHeader("Content-Type", CONTENT_TYPES[path.extname(filePath)] || "application/octet-stream");
        res.end(body);
        return;
      } catch {
        // try the next candidate
      }
    }
    res.statusCode = 404;
    res.end("Not found: " + urlPath);
  });
  return new Promise((resolve) => server.listen(PORT, () => resolve(server)));
}

// A fixed, slightly-off-center 3/4 angle - matches the live hero's idle
// framing (not a straight-on front view, which would hide the head's 3D
// shape - the entire point of this redesign).
const POSE = { yaw: 35, pitch: -4 };

async function renderStill(page, theme) {
  const url = `http://localhost:${PORT}/scripts/preview-harness/index.html?theme=${theme}&yaw=${POSE.yaw}&pitch=${POSE.pitch}`;
  await page.goto(url);
  await page.waitForFunction(
    () => document.title === "HARNESS_READY" || document.title === "HARNESS_ERROR",
    { timeout: 20000 },
  );
  const title = await page.title();
  if (title === "HARNESS_ERROR") {
    const err = await page.evaluate(() => window.__HARNESS_ERROR__);
    throw new Error(`Harness failed to build the scene (${theme}): ${err}`);
  }
  const dataUrl = await page.evaluate(() => document.getElementById("stage").toDataURL("image/webp", 0.92));
  const base64 = dataUrl.replace(/^data:image\/webp;base64,/, "");
  return Buffer.from(base64, "base64");
}

const server = await startServer();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 800 } });
  for (const theme of ["dark", "light"]) {
    const bytes = await renderStill(page, theme);
    const outPath = path.join(REPO_ROOT, "src", "assets", `head-idle-${theme}.webp`);
    await writeFile(outPath, bytes);
    console.log(`Wrote ${path.relative(REPO_ROOT, outPath)} (${bytes.length} bytes)`);
  }
} finally {
  await browser.close();
  server.close();
}
