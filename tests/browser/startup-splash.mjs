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

  // Hold the React entry module and verify the removed HTML preboot layer
  // is not rendered. React's own animated loading screen must take over.
  let releaseModule;
  const moduleGate = new Promise((resolve) => { releaseModule = resolve; });
  await page.route('**/src/main.jsx', async (route) => {
    await moduleGate;
    await route.continue();
  });

  await page.goto(baseURL, { waitUntil: 'commit' });
  assert.equal(await page.locator('#path28-preboot-splash').count(), 0,
    'the redundant HTML preboot splash must be completely absent');
  assert.equal(await page.locator('body > .loadingBrand').count(), 0,
    'HTML must not render a duplicate branded loading layer');
  assert.equal(await page.locator('#root .appLoading').count(), 0,
    'React must not mount before its entry module is released');

  releaseModule();
  const reactSplash = page.locator('#root .appLoading');
  await reactSplash.waitFor({ state: 'visible', timeout: 15000 });
  assert.ok(await reactSplash.locator('img').isVisible(),
    'React loading screen must retain the Path 28 logo');
  assert.ok(await reactSplash.getByRole('progressbar').isVisible(),
    'React loading screen must retain its animated progress bar');
  assert.match(await reactSplash.locator('img').getAttribute('src'), /assets\/splash-logo\.webp$/);
  await page.locator('#copyrightModal').waitFor({ state: 'visible', timeout: 45000 });
  assert.ok(await page.locator('#root .app').count() > 0,
    'React must take over and reach the copyright modal');
  assert.deepEqual(errors, [], 'startup splash handoff must not produce browser errors');
  console.log('PASS: the redundant HTML preboot splash is absent; the React logo/progress splash and copyright modal remain');
} finally {
  await browser.close();
}
