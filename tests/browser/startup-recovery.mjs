import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const baseURL = process.env.PATH28_BASE_URL || 'http://127.0.0.1:4173/Maseer28-V1/';
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'no-preference',
  });
  const page = await context.newPage();
  let blockEntryModule = true;
  let blockedModuleRequests = 0;
  let mainFrameNavigations = 0;

  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) mainFrameNavigations += 1;
  });
  await page.route((url) => /\/assets\/index-[^/]+\.js$/.test(url.pathname), async (route) => {
    if (blockEntryModule) {
      blockedModuleRequests += 1;
      await route.abort('failed');
      return;
    }
    await route.continue();
  });

  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await page.locator('#path28-boot-recovery').waitFor({ state: 'visible', timeout: 20000 });
  assert.ok(blockedModuleRequests > 0, 'The test must block the actual entry module request');
  const navigationCountBeforeReconnect = mainFrameNavigations;

  // Allow multiple passive probes and prove none of them reloads the document.
  await page.waitForTimeout(5500);
  assert.equal(mainFrameNavigations, navigationCountBeforeReconnect,
    'Passive reconnect probes must never reload the Telegram WebView');

  // Restore the network in the same page/session and use the visible retry action.
  blockEntryModule = false;
  await page.locator('#path28-boot-retry').click();
  await page.waitForFunction(() => !document.getElementById('path28-boot-recovery'), null, { timeout: 45000 });
  assert.ok(mainFrameNavigations > navigationCountBeforeReconnect,
    'The explicit retry should reload the same WebView after the entry module is reachable');

  await context.close();
  console.log('PASS: startup failure, passive reconnect probe, and explicit same-session recovery');
} finally {
  await browser.close();
}
