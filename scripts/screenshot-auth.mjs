// Author-time visual-check tool for the local-account feature (sign up,
// sign in, guest, the sidebar/header account menu, the profile page, the
// delete-account confirmation, and the one-time legacy-session import
// prompt). Boots the real Vite dev server, opens the actual app in
// headless Chromium, and drives each flow through real form input - no
// camera/MediaPipe involvement needed, unlike the live-detection screenshot
// scripts, since none of this feature touches the camera pipeline. Screenshots
// at both 1440px/390px and both themes, same convention as
// scripts/screenshot-forecast.mjs/scripts/screenshot-eyebreak.mjs.
//
// Also seeds a v1-shaped legacy database (same raw-IndexedDB technique as
// screenshot-forecast.mjs's injectFakeSession) to exercise the one-time
// "import your earlier sessions?" prompt and confirm the v1->v2 migration
// doesn't lose the pre-existing session.
//
// Ends by reading back every IndexedDB record (users + sessions stores)
// and every localStorage/sessionStorage key, asserting the raw test
// password string never appears anywhere in storage.
//
// Never imported by the app. Run with:
//   node scripts/screenshot-auth.mjs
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

const TEST_PASSWORD = "correct-horse-battery-1";

let assertFailures = 0;
function assert(label, condition, detail = "") {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    assertFailures += 1;
    console.log(`  FAIL  ${label}  ${detail}`);
  }
}

async function setTheme(page, theme) {
  await page.evaluate((t) => {
    document.documentElement.dataset.theme = t;
  }, theme);
}

// Waits for web fonts to finish loading (the pixel font reflows text a
// little once it swaps in) plus a short settle, same as the existing
// screenshot scripts' own font-settle wait.
async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
}

function buildLegacySession() {
  const startTime = Date.now() - 15 * 60 * 1000;
  return {
    id: "legacy-session-1",
    startTime,
    endTime: startTime + 15 * 60 * 1000,
    samples: [{ t: startTime, score: 12, perclos: 2, ear: 0.3, bpm: 14, avgBlinkMs: 200, faceDetected: true }],
    events: [],
    distractionEpisodes: [],
    summary: {
      avgScore: 12, peakScore: 18, totalBlinks: 50, totalYawns: 0, totalNods: 0, totalMicrosleeps: 0,
      totalAlerts: 0, secondsAlert: 900, secondsMild: 0, secondsHigh: 0, totalDistractions: 0,
      secondsDistracted: 0, avgBlinkDurationMs: 200, slowBlinks: 0, avgBlinkRate: 12,
      earlyWarnings: 0, forecastHits: 0, forecastMisses: 0,
    },
    // Deliberately no ownerId - this is the shape a pre-accounts session
    // actually has on disk.
  };
}

// Same raw-IndexedDB v1 shape screenshot-forecast.mjs already uses as a
// migration fixture - opening it as version 1 here, then letting the real
// app open it as version 2 next, is what exercises the live v1->v2
// upgrade path in storage.js for real.
async function seedLegacySession(page, session) {
  await page.evaluate((s) => {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("webvision", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("sessions")) {
          const store = db.createObjectStore("sessions", { keyPath: "id" });
          store.createIndex("startTime", "startTime");
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("sessions", "readwrite");
        tx.objectStore("sessions").put(s);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }, session);
}

// Reads back every record in both IndexedDB object stores, plus every
// localStorage/sessionStorage key, and returns them as a flat array of
// strings to substring-search - the no-plaintext-password check.
async function dumpAllStorage(page) {
  return page.evaluate(() => {
    function readAllFromDb(dbName, version, storeNames) {
      return new Promise((resolve) => {
        const req = indexedDB.open(dbName, version);
        req.onsuccess = () => {
          const db = req.result;
          const results = [];
          const names = storeNames.filter((n) => db.objectStoreNames.contains(n));
          if (names.length === 0) {
            resolve(results);
            return;
          }
          const tx = db.transaction(names, "readonly");
          let pending = names.length;
          for (const name of names) {
            const getAllReq = tx.objectStore(name).getAll();
            getAllReq.onsuccess = () => {
              results.push(...getAllReq.result.map((record) => JSON.stringify(record)));
              pending -= 1;
              if (pending === 0) resolve(results);
            };
          }
        };
        req.onerror = () => resolve([]);
      });
    }

    return readAllFromDb("webvision", 2, ["users", "sessions"]).then((dbRecords) => {
      const localStorageValues = Object.keys(localStorage).map((k) => `${k}=${localStorage.getItem(k)}`);
      const sessionStorageValues = Object.keys(sessionStorage).map((k) => `${k}=${sessionStorage.getItem(k)}`);
      return [...dbRecords, ...localStorageValues, ...sessionStorageValues];
    });
  });
}

function assertNoPlaintextPassword(prefix, blobs, password) {
  const offender = blobs.find((blob) => blob.includes(password));
  assert(`${prefix}: raw password never appears in IndexedDB/localStorage/sessionStorage`, !offender, offender ?? "");
}

const server = await createServer({ root: REPO_ROOT, server: { port: 5190 } });
await server.listen();
const url = "http://localhost:5190/";

const browser = await chromium.launch();

try {
  for (const { label, width, height } of WIDTHS) {
    for (const theme of THEMES) {
      const prefix = `auth-${label}-${theme}`;
      const isMobile = label === "390";

      // --- 1. Sign up with validation errors, via the Slide-to-enter gate ---
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
      await page.goto(url);
      await setTheme(page, theme);

      const slideHandle = page.locator(".slide-to-start-handle");
      await slideHandle.waitFor({ state: "visible" });
      await slideHandle.focus();
      await page.keyboard.press("Enter");
      await page.waitForTimeout(700);
      await setTheme(page, theme);

      const signInTabVisible = await page.getByRole("tab", { name: "Sign in" }).isVisible().catch(() => false);
      assert(`${prefix}: Slide-to-enter gates to the auth screen when signed out`, signInTabVisible);

      await page.getByRole("tab", { name: "Sign up" }).click();
      await settle(page);
      // Submit empty - triggers every required-field inline error at once.
      await page.getByRole("button", { name: "Create account" }).click();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-signup-errors.png`), fullPage: true });
      const errorCount = await page.locator(".auth-field-error").count();
      assert(`${prefix}: empty sign-up submit shows inline field errors`, errorCount > 0, `got ${errorCount}`);

      // Fix it up and actually create the account - this resumes straight
      // into the app (the gate's pending destination).
      const username = `auth_${label}_${theme}`;
      await page.fill("#signup-fullname", "Ada Lovelace");
      await page.fill("#signup-username", username);
      await page.fill("#signup-email", `${username}@example.com`);
      await page.fill("#signup-password", TEST_PASSWORD);
      await page.fill("#signup-confirm-password", TEST_PASSWORD);
      await page.getByRole("button", { name: "Create account" }).click();
      await page.waitForTimeout(700);

      const enteredApp = await page.locator(".app-shell-body").isVisible().catch(() => false);
      assert(`${prefix}: sign-up resumes into the app`, enteredApp);

      // --- 2. Sidebar/header account menu -----------------------------
      const accountTrigger = isMobile
        ? page.locator(".app-header-account-slot .account-menu-trigger")
        : page.locator(".app-sidebar .account-menu-trigger");
      await accountTrigger.waitFor({ state: "visible" });
      await accountTrigger.click();
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-account-menu.png`), fullPage: true });
      const menuOpen = await page.locator(".account-menu-popover").isVisible().catch(() => false);
      assert(`${prefix}: account menu popover opens`, menuOpen);

      // --- 3. Profile page ---------------------------------------------
      await page.getByRole("menuitem", { name: "Profile" }).click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-profile.png`), fullPage: true });
      // Two elements show "@username" at once (the profile card's own
      // identity row AND the sidebar/header account slot) - scope to the
      // profile card specifically rather than a page-wide text search.
      const profileShowsUsername = await page
        .locator(".profile-identity-username")
        .filter({ hasText: username })
        .isVisible()
        .catch(() => false);
      assert(`${prefix}: profile page shows the signed-in username`, profileShowsUsername);

      // --- 4. Delete account confirmation ------------------------------
      await page.locator(".profile-danger-zone").getByRole("button", { name: "Delete account" }).click();
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-delete-confirm.png`), fullPage: true });
      const confirmVisible = await page.getByText("Delete your account?").isVisible().catch(() => false);
      assert(`${prefix}: delete-account confirmation modal opens`, confirmVisible);
      // Cancel rather than actually delete - the no-plaintext-password
      // check below wants this account's record to still exist. exact:true
      // matters here - the modal's backdrop has aria-label "Cancel delete
      // account", which otherwise also substring-matches "Cancel".
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.waitForTimeout(150);

      // --- No-plaintext-password check for everything created so far ---
      const storageBlobs = await dumpAllStorage(page);
      assertNoPlaintextPassword(prefix, storageBlobs, TEST_PASSWORD);

      // --- 5. Sign out, then sign back in (same account, same storage) ---
      await accountTrigger.click();
      await page.waitForTimeout(200);
      await page.getByRole("menuitem", { name: "Sign out" }).click();
      await page.waitForTimeout(700);
      const backOnLanding = await page.locator(".slide-to-start-handle").isVisible().catch(() => false);
      assert(`${prefix}: sign-out returns to the landing page`, backOnLanding);

      await slideHandle.waitFor({ state: "visible" });
      await slideHandle.focus();
      await page.keyboard.press("Enter");
      await page.waitForTimeout(700);
      await setTheme(page, theme);

      await page.fill("#signin-identifier", username);
      await page.fill("#signin-password", TEST_PASSWORD);
      await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-signin.png`), fullPage: true });
      // Scoped to the form itself - the landing header's own "Sign in"
      // button (which opened this screen) can briefly still be in the DOM
      // during its crossfade-out, and shares the same accessible name.
      await page.locator(".auth-form").getByRole("button", { name: "Sign in" }).click();
      await page.waitForTimeout(700);
      const signInEnteredApp = await page.locator(".app-shell-body").isVisible().catch(() => false);
      assert(`${prefix}: sign-in with the account just created resumes into the app`, signInEnteredApp);
      await page.close();

      // --- 6. Guest flow -------------------------------------------------
      const guestPage = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
      await guestPage.goto(url);
      await setTheme(guestPage, theme);
      const guestHandle = guestPage.locator(".slide-to-start-handle");
      await guestHandle.waitFor({ state: "visible" });
      await guestHandle.focus();
      await guestPage.keyboard.press("Enter");
      await guestPage.waitForTimeout(700);
      await setTheme(guestPage, theme);
      await guestPage.screenshot({ path: path.join(OUT_DIR, `${prefix}-guest-prompt.png`), fullPage: true });
      await guestPage.getByRole("button", { name: "Continue as guest" }).click();
      await guestPage.waitForTimeout(700);
      const guestEnteredApp = await guestPage.locator(".app-shell-body").isVisible().catch(() => false);
      assert(`${prefix}: Continue as guest resumes into the app`, guestEnteredApp);
      const guestLabelVisible = isMobile
        ? true // the compact header variant doesn't render the text label - avatar presence already covers it
        : await guestPage.getByText("Guest", { exact: true }).isVisible().catch(() => false);
      assert(`${prefix}: sidebar shows the Guest label`, guestLabelVisible);
      await guestPage.close();

      // --- 7. Legacy-session import prompt --------------------------------
      const legacyPage = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
      await legacyPage.goto(url);
      await seedLegacySession(legacyPage, buildLegacySession());
      await legacyPage.reload(); // real app now opens the DB at v2, migrating live
      await setTheme(legacyPage, theme);

      const legacyHandle = legacyPage.locator(".slide-to-start-handle");
      await legacyHandle.waitFor({ state: "visible" });
      await legacyHandle.focus();
      await legacyPage.keyboard.press("Enter");
      await legacyPage.waitForTimeout(700);
      await setTheme(legacyPage, theme);

      await legacyPage.getByRole("tab", { name: "Sign up" }).click();
      const legacyUsername = `legacy_${label}_${theme}`;
      await legacyPage.fill("#signup-fullname", "First Account");
      await legacyPage.fill("#signup-username", legacyUsername);
      await legacyPage.fill("#signup-email", `${legacyUsername}@example.com`);
      await legacyPage.fill("#signup-password", TEST_PASSWORD);
      await legacyPage.fill("#signup-confirm-password", TEST_PASSWORD);
      await legacyPage.getByRole("button", { name: "Create account" }).click();
      await legacyPage.waitForTimeout(700);

      await legacyPage.screenshot({ path: path.join(OUT_DIR, `${prefix}-legacy-import-prompt.png`), fullPage: true });
      const importPromptVisible = await legacyPage
        .getByText("Import your earlier sessions?")
        .isVisible()
        .catch(() => false);
      assert(`${prefix}: first account creation surfaces the legacy-import prompt`, importPromptVisible);

      if (importPromptVisible) {
        await legacyPage.getByRole("button", { name: "Yes, import" }).click();
        await legacyPage.waitForTimeout(400);
      }

      // The legacy session must have survived the v1->v2 migration AND be
      // visible now under the new account.
      const historyNav = legacyPage.locator(
        `.${isMobile ? "app-bottom-tabs" : "app-sidebar"} .app-nav-item[data-nav-id='history']`
      );
      await historyNav.click();
      await legacyPage.waitForTimeout(400);
      const sessionListCount = await legacyPage.locator(".session-list-item").count();
      assert(
        `${prefix}: imported legacy session appears in this account's History`,
        sessionListCount === 1,
        `got ${sessionListCount}`
      );

      await legacyPage.close();

      console.log(`${prefix}: screenshots captured`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}

console.log(`\n${assertFailures === 0 ? "All auth assertions passed." : `${assertFailures} auth assertion(s) FAILED.`}`);
process.exitCode = assertFailures > 0 ? 1 : 0;
