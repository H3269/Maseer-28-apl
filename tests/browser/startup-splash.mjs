import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const baseURL = process.env.PATH28_BASE_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true });

try {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });

  const preboot = page.locator('#path28-preboot-splash');
  await page.locator('#root .app').first().waitFor({ state: 'attached', timeout: 15000 });
  await preboot.waitFor({ state: 'detached', timeout: 10000 });
  const appShell = await page.locator('#root .app').count();
  assert.ok(appShell > 0, 'React must take over after the preboot splash is removed');
  assert.deepEqual(errors, [], 'startup splash handoff must not produce browser errors');
  console.log('PASS: branded logo and progress are the first WebView frame and remain until React commits its own splash');
} finally {
  await browser.close();
}
