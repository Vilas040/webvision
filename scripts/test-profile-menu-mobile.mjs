import { chromium } from 'playwright';

const URL = 'http://localhost:5173/';

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();

  console.log('=== TEST 1: Mobile Phone (393x852) on Landing Page ===');
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    sessionStorage.setItem('webvision.guestActive', 'true');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // 1. Popover
  const trigger = await page.$('.account-menu-trigger');
  await trigger.click();
  await page.waitForTimeout(300);

  // 2. History Modal
  const historyBtn = await page.evaluateHandle(() => {
    return Array.from(document.querySelectorAll('.account-menu-item')).find(el => el.textContent.includes('History'));
  });
  await historyBtn.click();
  await page.waitForTimeout(500);

  const historyBox = await page.evaluate(() => {
    const el = document.querySelector('.feature-modal-dialog');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  });
  console.log('Mobile History Modal Box:', historyBox);
  if (historyBox.top !== 0 || historyBox.left !== 0 || historyBox.width !== 393 || historyBox.height !== 852) {
    console.error('FAIL: Mobile History Modal is not positioned at 0,0, 393x852!');
    process.exit(1);
  }
  await page.screenshot({ path: 'scripts/preview-output/fix-mobile-history.png' });

  // Close History modal
  const closeBtn1 = await page.$('.feature-modal-close-btn');
  await closeBtn1.click();
  await page.waitForSelector('.feature-modal-backdrop', { state: 'detached' });
  await page.waitForTimeout(300);

  // 3. Settings Drawer
  await trigger.click();
  await page.waitForTimeout(300);
  const settingsBtn = await page.evaluateHandle(() => {
    return Array.from(document.querySelectorAll('.account-menu-item')).find(el => el.textContent.includes('Settings'));
  });
  await settingsBtn.click();
  await page.waitForTimeout(500);

  const settingsBox = await page.evaluate(() => {
    const el = document.querySelector('.settings-drawer');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  });
  console.log('Mobile Settings Drawer Box:', settingsBox);
  if (settingsBox.top !== 0 || settingsBox.width > 393) {
    console.error('FAIL: Mobile Settings Drawer misaligned!');
    process.exit(1);
  }
  await page.screenshot({ path: 'scripts/preview-output/fix-mobile-settings.png' });

  const closeBtn3 = await page.$('.settings-drawer-close');
  await closeBtn3.click();
  await page.waitForTimeout(300);

  console.log('\n=== TEST 2: Mobile Phone (393x852) on #app (App Shell) ===');
  await page.goto('http://localhost:5173/#app', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // In #app on mobile, the top header has .app-header-account-slot
  const appHeaderTrigger = await page.$('.app-header-account-slot .account-menu-trigger');
  if (appHeaderTrigger) {
    await appHeaderTrigger.click();
    await page.waitForTimeout(300);
    const popover = await page.$('.account-menu-popover');
    console.log('App Shell Header Popover found?', Boolean(popover));
    // Click Settings
    const sBtn = await page.evaluateHandle(() => {
      return Array.from(document.querySelectorAll('.account-menu-item')).find(el => el.textContent.includes('Settings'));
    });
    await sBtn.click();
    await page.waitForTimeout(400);
    const drawerOpen = await page.$('.settings-drawer');
    console.log('Settings drawer opened from header in #app?', Boolean(drawerOpen));
    const sClose = await page.$('.settings-drawer-close');
    if (sClose) await sClose.click();
    await page.waitForTimeout(300);
  }

  // Also test drawer footer account menu in #app
  const hamburger = await page.$('.site-header-nav-toggle');
  if (hamburger) {
    await hamburger.click();
    await page.waitForTimeout(400);
    const drawerAccountTrigger = await page.$('.mobile-nav-drawer-footer .account-menu-trigger');
    if (drawerAccountTrigger) {
      console.log('Clicking account menu inside mobile drawer footer...');
      await drawerAccountTrigger.click();
      await page.waitForTimeout(300);
      const drawerPopover = await page.$('.mobile-nav-drawer-footer .account-menu-popover');
      console.log('Drawer Popover opened upward?', Boolean(drawerPopover));
      // Click settings inside drawer
      const sBtn2 = await page.evaluateHandle(() => {
        return Array.from(document.querySelectorAll('.mobile-nav-drawer-footer .account-menu-item')).find(el => el.textContent.includes('Settings'));
      });
      if (sBtn2) {
        await sBtn2.click();
        await page.waitForTimeout(400);
        const sDrawer = await page.$('.settings-drawer');
        console.log('Settings drawer opened from mobile drawer?', Boolean(sDrawer));
        const sClose2 = await page.$('.settings-drawer-close');
        if (sClose2) await sClose2.click();
      }
    }
  }

  console.log('\n=== TEST 3: Desktop PC (1920x1080) ===');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);

  const triggerDesktop = await page.$('.account-menu-trigger');
  await triggerDesktop.click();
  await page.waitForTimeout(300);

  const historyBtnDesktop = await page.evaluateHandle(() => {
    return Array.from(document.querySelectorAll('.account-menu-item')).find(el => el.textContent.includes('History'));
  });
  await historyBtnDesktop.click();
  await page.waitForTimeout(500);

  const desktopHistoryBox = await page.evaluate(() => {
    const el = document.querySelector('.feature-modal-dialog');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
      centerX: r.left + r.width / 2,
      centerY: r.top + r.height / 2,
    };
  });
  console.log('Desktop History Modal Box:', desktopHistoryBox);
  const isCenteredX = Math.abs(desktopHistoryBox.centerX - 960) < 5;
  const isCenteredY = Math.abs(desktopHistoryBox.centerY - 540) < 5;
  if (!isCenteredX || !isCenteredY) {
    console.error('FAIL: Desktop Modal is NOT centered!');
    process.exit(1);
  }
  console.log('PASS: Desktop Modal is perfectly centered at (960, 540)!');
  await page.screenshot({ path: 'scripts/preview-output/fix-desktop-history.png' });

  await browser.close();
  console.log('\nALL PROFILE SECTION & MODAL TESTS PASSED ON BOTH PHONE AND PC!');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
