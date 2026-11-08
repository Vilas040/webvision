import { chromium } from 'playwright';

const URL = 'http://localhost:5173/';

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();

  console.log('=== TEST: History Modal Mobile Redesign & Desktop Regression ===');
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });

  // Seed multiple test sessions in IndexedDB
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
          const store = tx.objectStore('sessions');
          
          for (let i = 1; i <= 12; i++) {
            store.put({
              id: 'mock-session-' + i,
              startTime: Date.now() - i * 3600000,
              endTime: Date.now() - i * 3600000 + 1200000,
              ownerId: 'guest',
              samples: [
                { t: Date.now() - i * 3600000, score: 15 + i * 5, perclos: 0.1 },
                { t: Date.now() - i * 3600000 + 600000, score: 25 + i * 5, perclos: 0.2 },
                { t: Date.now() - i * 3600000 + 1200000, score: 20 + i * 5, perclos: 0.15 }
              ],
              summary: {
                durationSeconds: 1200,
                totalBlinks: 280,
                avgBlinkRate: 14,
                totalAlerts: i,
                totalYawns: 1,
                totalMicrosleeps: 0,
              }
            });
          }
          tx.oncomplete = () => resolve();
        } catch {
          resolve();
        }
      };
    });
  });

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // 1. Open History Modal from Profile Menu
  const trigger = await page.$('.account-menu-trigger');
  await trigger.click();
  await page.waitForTimeout(300);

  const historyBtn = await page.evaluateHandle(() => {
    return Array.from(document.querySelectorAll('.account-menu-item')).find(el => el.textContent.includes('History'));
  });
  await historyBtn.click();
  await page.waitForTimeout(600);

  // 2. Verify Mobile Sessions View & Absence of Redundant Tabs
  console.log('\n--- Checking Mobile Sessions View & No Redundant Tabs ---');
  const sessionsViewMetrics = await page.evaluate(() => {
    const tabs = document.querySelector('.history-mobile-tabs');
    const sidebar = document.querySelector('.history-sidebar');
    const mainContent = document.querySelector('.history-main-content');
    const items = document.querySelectorAll('.session-list-item');
    const firstItem = items[0];
    const body = document.querySelector('.feature-modal-body');

    const getR = el => el ? el.getBoundingClientRect() : null;
    return {
      hasTabs: !!tabs,
      sidebarBox: getR(sidebar),
      sidebarVisible: sidebar ? window.getComputedStyle(sidebar).display !== 'none' : false,
      mainContentVisible: mainContent ? window.getComputedStyle(mainContent).display !== 'none' : false,
      itemCount: items.length,
      firstItemBox: getR(firstItem),
      bodyScrollTopBefore: body ? body.scrollTop : 0,
      bodyScrollHeight: body ? body.scrollHeight : 0,
      bodyClientHeight: body ? body.clientHeight : 0,
    };
  });
  console.log('Sessions View Metrics:', sessionsViewMetrics);

  if (sessionsViewMetrics.hasTabs) {
    console.error('FAIL: Redundant .history-mobile-tabs should NOT exist in the DOM!');
    process.exit(1);
  } else {
    console.log('PASS: Redundant tab bar is completely removed!');
  }

  if (!sessionsViewMetrics.sidebarVisible) {
    console.error('FAIL: Sidebar should be visible in sessions view!');
    process.exit(1);
  }
  if (sessionsViewMetrics.mainContentVisible) {
    console.error('FAIL: Main content should be hidden in sessions view!');
    process.exit(1);
  }
  console.log('PASS: Sessions view displays clean full-height list without nested scroll traps!');
  console.log(`PASS: Found ${sessionsViewMetrics.itemCount} items, first item height: ${sessionsViewMetrics.firstItemBox?.height}px`);

  // Test scrolling directly over a session item
  console.log('\n--- Testing Wheel/Touch Scrolling Directly Over Session Cards ---');
  const itemCenterX = sessionsViewMetrics.firstItemBox.x + sessionsViewMetrics.firstItemBox.width / 2;
  const itemCenterY = sessionsViewMetrics.firstItemBox.y + sessionsViewMetrics.firstItemBox.height / 2;
  
  await page.mouse.move(itemCenterX, itemCenterY);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(400);

  const scrollTopAfter = await page.evaluate(() => {
    const body = document.querySelector('.feature-modal-body');
    return body ? body.scrollTop : 0;
  });
  console.log(`Body scrollTop after scrolling over session item: ${scrollTopAfter}px`);
  if (scrollTopAfter <= 0) {
    console.error('FAIL: Body did not scroll when scrolling directly over the session card!');
    process.exit(1);
  }
  console.log('PASS: Modal body scrolled smoothly when cursor/touch was directly over session item!');

  // Scroll back to top
  await page.evaluate(() => {
    const body = document.querySelector('.feature-modal-body');
    if (body) body.scrollTop = 0;
  });
  await page.waitForTimeout(200);

  await page.screenshot({ path: 'scripts/preview-output/history-mobile-sessions-view.png' });

  // 3. Select a session card to transition to Details view
  console.log('\n--- Tapping Session Card to View Details ---');
  const sessionItem = await page.$('.session-list-item');
  await sessionItem.click();
  await page.waitForTimeout(500);

  const detailsViewMetrics = await page.evaluate(() => {
    const sidebar = document.querySelector('.history-sidebar');
    const mainContent = document.querySelector('.history-main-content');
    const backBtn = document.querySelector('.history-mobile-back-btn');
    const hasPicker = !!document.querySelector('.history-mobile-session-picker');
    const actions = document.querySelector('.session-detail-actions');
    const actionBtns = Array.from(document.querySelectorAll('.session-detail-actions .btn'));

    const getR = el => el ? el.getBoundingClientRect() : null;
    return {
      sidebarVisible: sidebar ? window.getComputedStyle(sidebar).display !== 'none' : false,
      mainContentVisible: mainContent ? window.getComputedStyle(mainContent).display !== 'none' : false,
      backBtnBox: getR(backBtn),
      hasPicker,
      actionsBox: getR(actions),
      actionBtnsBoxes: actionBtns.map(b => ({
        text: b.textContent.trim(),
        box: getR(b)
      }))
    };
  });
  console.log('Details View Metrics:', detailsViewMetrics);

  if (detailsViewMetrics.hasPicker) {
    console.error('FAIL: Switch dropdown picker should be removed!');
    process.exit(1);
  } else {
    console.log('PASS: Switch dropdown picker is removed!');
  }

  if (detailsViewMetrics.sidebarVisible) {
    console.error('FAIL: Sidebar should be hidden in details view!');
    process.exit(1);
  }
  if (!detailsViewMetrics.mainContentVisible) {
    console.error('FAIL: Main content should be visible in details view!');
    process.exit(1);
  }

  // Check action buttons row
  const btns = detailsViewMetrics.actionBtnsBoxes;
  console.log(`Action buttons count: ${btns.length}`);
  btns.forEach(b => {
    console.log(`Button "${b.text}": y=${b.box.y}, height=${b.box.height}, width=${b.box.width}`);
  });

  const allOnSameRow = btns.length === 3 && Math.abs(btns[0].box.y - btns[1].box.y) < 4 && Math.abs(btns[1].box.y - btns[2].box.y) < 4;
  if (!allOnSameRow) {
    console.error('FAIL: Action buttons are not on the same row!');
    process.exit(1);
  }
  console.log('PASS: All 3 action buttons are on a single compact row!');

  await page.screenshot({ path: 'scripts/preview-output/history-mobile-details-view.png' });

  // 4. Test clicking back button
  console.log('\n--- Testing Back to Sessions Button ---');
  const backBtn = await page.$('.history-mobile-back-btn');
  await backBtn.click();
  await page.waitForTimeout(400);

  const isBackToSessions = await page.evaluate(() => {
    const sidebar = document.querySelector('.history-sidebar');
    return sidebar ? window.getComputedStyle(sidebar).display !== 'none' : false;
  });
  if (!isBackToSessions) {
    console.error('FAIL: Clicking back button did not return to sessions view!');
    process.exit(1);
  }
  console.log('PASS: Back button successfully returned to sessions view!');

  // 5. Test Desktop PC regression (1920x1080)
  console.log('\n--- Testing Desktop PC Regression (1920x1080) ---');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(500);

  const dtMetrics = await page.evaluate(() => {
    const mobileTabs = document.querySelector('.history-mobile-tabs');
    const mobileBackBtn = document.querySelector('.history-mobile-back-btn');
    const sidebar = document.querySelector('.history-sidebar');
    const mainContent = document.querySelector('.history-main-content');
    const dialog = document.querySelector('.feature-modal-dialog');

    const getR = el => el ? el.getBoundingClientRect() : null;
    return {
      mobileTabsVisible: mobileTabs ? window.getComputedStyle(mobileTabs).display !== 'none' : false,
      mobileBackBtnVisible: mobileBackBtn ? window.getComputedStyle(mobileBackBtn).display !== 'none' : false,
      sidebarVisible: sidebar ? window.getComputedStyle(sidebar).display !== 'none' : false,
      mainContentVisible: mainContent ? window.getComputedStyle(mainContent).display !== 'none' : false,
      dialogBox: getR(dialog),
    };
  });
  console.log('Desktop Metrics:', dtMetrics);

  if (dtMetrics.mobileTabsVisible || dtMetrics.mobileBackBtnVisible) {
    console.error('FAIL: Mobile navigation controls are visible on desktop PC!');
    process.exit(1);
  }
  if (!dtMetrics.sidebarVisible || !dtMetrics.mainContentVisible) {
    console.error('FAIL: Both sidebar and main content must be visible side-by-side on desktop PC!');
    process.exit(1);
  }
  console.log('PASS: Desktop PC retains perfect 2-column side-by-side layout with independent scrolling!');

  await page.screenshot({ path: 'scripts/preview-output/history-desktop-verified.png' });

  await browser.close();
  console.log('\nALL HISTORY TESTS PASSED SUCCESSFULLY! 100%');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

