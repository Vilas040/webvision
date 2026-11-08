import { chromium } from 'playwright';

const URL = 'http://localhost:5173/#app';

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();

  console.log('--- Testing Desktop (1920x1080) ---');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const desktopSizes = await page.evaluate(() => {
    function getFs(selector) {
      const el = document.querySelector(selector);
      return el ? window.getComputedStyle(el).fontSize : 'NOT FOUND';
    }
    return {
      navLabel: getFs('.app-nav-label'),
      navBadge: getFs('.app-nav-item-badge'),
      welcomeBadge: getFs('.idle-camera-badge'),
      welcomeTitle: getFs('.idle-welcome-title'),
      welcomeDesc: getFs('.idle-welcome-desc'),
      ctaBtn: getFs('.camera-turn-on-btn'),
      privacyNote: getFs('.camera-privacy-note'),
      metricsTitle: getFs('.idle-metrics-title'),
      metricsStatusBadge: getFs('.idle-metrics-status-badge'),
      metricsDesc: getFs('.idle-metrics-desc'),
      scoreValue: getFs('.idle-score-value'),
      scoreLabel: getFs('.idle-score-label'),
      scoreCaption: getFs('.idle-score-caption'),
      metricName: getFs('.idle-metric-name'),
      metricValue: getFs('.idle-metric-value'),
      metricUnit: getFs('.idle-metric-unit'),
      footerNote: getFs('.idle-metrics-footer-note'),
      bodyScrollWidth: document.body.scrollWidth,
      bodyClientWidth: document.body.clientWidth,
    };
  });

  console.log('Desktop Font Sizes & Dimensions:', desktopSizes);

  console.log('\n--- Testing Mobile Phone (393x852) ---');
  await page.setViewportSize({ width: 393, height: 852 });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const mobileSizes = await page.evaluate(() => {
    function getFs(selector) {
      const el = document.querySelector(selector);
      return el ? window.getComputedStyle(el).fontSize : 'NOT FOUND';
    }
    return {
      bottomTabLabel: getFs('.app-bottom-tabs .app-nav-label'),
      welcomeBadge: getFs('.idle-camera-badge'),
      welcomeTitle: getFs('.idle-welcome-title'),
      welcomeDesc: getFs('.idle-welcome-desc'),
      ctaBtn: getFs('.camera-turn-on-btn'),
      privacyNote: getFs('.camera-privacy-note'),
      metricsTitle: getFs('.idle-metrics-title'),
      metricsStatusBadge: getFs('.idle-metrics-status-badge'),
      metricsDesc: getFs('.idle-metrics-desc'),
      scoreValue: getFs('.idle-score-value'),
      scoreLabel: getFs('.idle-score-label'),
      scoreCaption: getFs('.idle-score-caption'),
      metricName: getFs('.idle-metric-name'),
      metricValue: getFs('.idle-metric-value'),
      metricUnit: getFs('.idle-metric-unit'),
      footerNote: getFs('.idle-metrics-footer-note'),
      bodyScrollWidth: document.body.scrollWidth,
      bodyClientWidth: document.body.clientWidth,
    };
  });

  console.log('Mobile Font Sizes & Dimensions:', mobileSizes);

  // Check drawer font sizes
  const hamburger = await page.$('.app-header-hamburger');
  if (hamburger) {
    await hamburger.click();
    await page.waitForTimeout(500);
    const drawerSizes = await page.evaluate(() => {
      function getFs(selector) {
        const el = document.querySelector(selector);
        return el ? window.getComputedStyle(el).fontSize : 'NOT FOUND';
      }
      return {
        drawerItem: getFs('.mobile-nav-drawer-item'),
        drawerBadge: getFs('.mobile-nav-drawer-badge'),
      };
    });
    console.log('Drawer Font Sizes:', drawerSizes);
  }

  // Check horizontal overflow across various screen widths
  const viewports = [320, 360, 375, 393, 414, 768, 1024, 1280, 1440, 1920];
  let overflowFail = false;
  for (const w of viewports) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(200);
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    if (hasOverflow) {
      console.error(`FAIL: Horizontal overflow detected at width ${w}px!`);
      overflowFail = true;
    }
  }

  if (!overflowFail) {
    console.log('\nPASS: Zero horizontal overflow across all tested viewports (320px to 1920px)!');
  }

  // Take screenshots for visual confirmation
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'scripts/preview-output/font-size-desktop.png' });

  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'scripts/preview-output/font-size-mobile.png' });

  await browser.close();
  if (overflowFail) {
    process.exit(1);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

