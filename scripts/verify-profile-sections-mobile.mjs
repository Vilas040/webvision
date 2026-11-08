import { chromium } from 'playwright';

const URL = 'http://localhost:5173/';

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();

  console.log('=== TEST: Profile Section on Mobile (393x852) with Saved Sessions ===');
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });

  // Set guest mode and seed a session in IndexedDB
  await page.evaluate(async () => {
    sessionStorage.setItem('webvision.guestActive', 'true');
    const req = indexedDB.open('webvision', 2);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('sessions')) {
        const store = db.createObjectStore('sessions', { keyPath: 'id' });
        store.createIndex('ownerId', 'ownerId', { unique: false });
      }
    };
    await new Promise((resolve) => {
      req.onsuccess = (e) => {
        const db = e.target.result;
        try {
          const tx = db.transaction('sessions', 'readwrite');
          tx.objectStore('sessions').put({
            id: 'mock-session-test-1',
            startTime: Date.now() - 1800000,
            endTime: Date.now(),
            ownerId: 'guest',
            samples: [
              { t: Date.now() - 1800000, score: 20, perclos: 0.1 },
              { t: Date.now() - 900000, score: 55, perclos: 0.3 },
              { t: Date.now(), score: 35, perclos: 0.2 }
            ],
            summary: {
              durationSeconds: 1800,
              totalBlinks: 350,
              avgBlinkRate: 14,
              totalAlerts: 2,
              totalYawns: 1,
              totalMicrosleeps: 0,
            }
          });
          tx.oncomplete = () => resolve();
        } catch {
          resolve();
        }
      };
    });
  });

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  // 1. Click Profile trigger
  const trigger = await page.$('.account-menu-trigger');
  await trigger.click();
  await page.waitForTimeout(300);

  // 2. Test Session Analytics with real session loaded!
  console.log('\n--- Testing Session Analytics Modal with actions visible ---');
  const analyticsBtn = await page.evaluateHandle(() => {
    return Array.from(document.querySelectorAll('.account-menu-item')).find(el => el.textContent.includes('Session analytics'));
  });
  await analyticsBtn.click();
  await page.waitForTimeout(600);

  // Measure title width and action buttons
  const analyticsMetrics = await page.evaluate(() => {
    const dialog = document.querySelector('.feature-modal-dialog');
    const header = document.querySelector('.feature-modal-header');
    const title = document.querySelector('#session-analytics-title');
    const closeBtn = document.querySelector('.feature-modal-close-btn');
    const actions = document.querySelector('.feature-modal-actions');
    const body = document.querySelector('.feature-modal-body');

    const getR = el => el ? el.getBoundingClientRect() : null;

    return {
      dialog: getR(dialog),
      header: getR(header),
      title: getR(title),
      titleText: title ? title.textContent.trim() : null,
      closeBtn: getR(closeBtn),
      actions: getR(actions),
      body: getR(body),
    };
  });

  console.log('Analytics Metrics on Mobile:', analyticsMetrics);

  if (analyticsMetrics.title.width < 100) {
    console.error('FAIL: Title is squished! Width is only ' + analyticsMetrics.title.width);
    process.exit(1);
  } else {
    console.log('PASS: Title has healthy width (' + analyticsMetrics.title.width + 'px).');
  }

  if (analyticsMetrics.closeBtn.right > 393 || analyticsMetrics.closeBtn.left < 0) {
    console.error('FAIL: Close button is offscreen!');
    process.exit(1);
  } else {
    console.log('PASS: Close button is visible at right edge (' + analyticsMetrics.closeBtn.right + 'px).');
  }

  await page.screenshot({ path: 'scripts/preview-output/verify-analytics-with-session-mobile.png' });

  // Click close button
  const closeBtn1 = await page.$('.feature-modal-close-btn');
  await closeBtn1.click();
  await page.waitForTimeout(400);

  // 3. Test History Modal with real session loaded!
  console.log('\n--- Testing History Modal with session loaded ---');
  await trigger.click();
  await page.waitForTimeout(300);
  const historyBtn = await page.evaluateHandle(() => {
    return Array.from(document.querySelectorAll('.account-menu-item')).find(el => el.textContent.includes('History'));
  });
  await historyBtn.click();
  await page.waitForTimeout(600);

  const historyMetrics = await page.evaluate(() => {
    const dialog = document.querySelector('.feature-modal-dialog');
    const title = document.querySelector('#history-modal-title');
    const closeBtn = document.querySelector('.feature-modal-close-btn');
    const sessionItem = document.querySelector('.session-list-item');
    const getR = el => el ? el.getBoundingClientRect() : null;
    return {
      dialog: getR(dialog),
      title: getR(title),
      closeBtn: getR(closeBtn),
      sessionItem: getR(sessionItem),
    };
  });
  console.log('History Metrics on Mobile:', historyMetrics);

  if (historyMetrics.dialog.top !== 0 || historyMetrics.dialog.left !== 0) {
    console.error('FAIL: History dialog is shifted offscreen!');
    process.exit(1);
  } else {
    console.log('PASS: History dialog fills phone screen starting at (0, 0)!');
  }
  await page.screenshot({ path: 'scripts/preview-output/verify-history-with-session-mobile.png' });

  const closeBtn2 = await page.$('.feature-modal-close-btn');
  await closeBtn2.click();
  await page.waitForTimeout(400);

  // 4. Test Settings Drawer
  console.log('\n--- Testing Settings Drawer ---');
  await trigger.click();
  await page.waitForTimeout(300);
  const settingsBtn = await page.evaluateHandle(() => {
    return Array.from(document.querySelectorAll('.account-menu-item')).find(el => el.textContent.includes('Settings'));
  });
  await settingsBtn.click();
  await page.waitForTimeout(500);

  const drawerBox = await page.evaluate(() => {
    const drawer = document.querySelector('.settings-drawer');
    return drawer ? drawer.getBoundingClientRect() : null;
  });
  console.log('Settings Drawer Box:', drawerBox);
  if (!drawerBox || drawerBox.top !== 0) {
    console.error('FAIL: Settings drawer not opening properly!');
    process.exit(1);
  } else {
    console.log('PASS: Settings drawer opens cleanly!');
  }
  await page.screenshot({ path: 'scripts/preview-output/verify-settings-mobile.png' });

  console.log('\n=== Testing Desktop PC (1920x1080) for regression check ===');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const dtTrigger = await page.$('.account-menu-trigger');
  await dtTrigger.click();
  await page.waitForTimeout(300);

  const dtAnalyticsBtn = await page.evaluateHandle(() => {
    return Array.from(document.querySelectorAll('.account-menu-item')).find(el => el.textContent.includes('Session analytics'));
  });
  await dtAnalyticsBtn.click();
  await page.waitForTimeout(500);

  const dtMetrics = await page.evaluate(() => {
    const dialog = document.querySelector('.feature-modal-dialog');
    const r = dialog.getBoundingClientRect();
    return {
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
      centerX: r.left + r.width / 2,
      centerY: r.top + r.height / 2,
    };
  });
  console.log('Desktop Analytics Dialog Box:', dtMetrics);
  const isCenteredX = Math.abs(dtMetrics.centerX - 960) < 5;
  const isCenteredY = Math.abs(dtMetrics.centerY - 540) < 5;
  if (!isCenteredX || !isCenteredY) {
    console.error('FAIL: Desktop dialog not centered!');
    process.exit(1);
  } else {
    console.log('PASS: Desktop dialog is perfectly centered at (960, 540)!');
  }
  await page.screenshot({ path: 'scripts/preview-output/verify-analytics-desktop.png' });

  await browser.close();
  console.log('\nALL VERIFICATIONS PASSED 100%!');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
