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

  // Hold the React entry module so the first HTML frame can be inspected
  // before React or any application-level loading screen is mounted.
  let releaseModule;
  const moduleGate = new Promise((resolve) => { releaseModule = resolve; });
  await page.route('**/src/main.jsx', async (route) => {
    await moduleGate;
    await route.continue();
  });

  await page.goto(baseURL, { waitUntil: 'commit' });
  const preboot = page.locator('#path28-preboot-splash');
  await preboot.waitFor({ state: 'visible' });
  assert.ok(await preboot.locator('img').isVisible(), 'the first visible screen must show the Path 28 logo');
  assert.ok(await preboot.getByRole('progressbar').isVisible(),
    'the first visible screen must show the loading progress bar');
  assert.match(await preboot.locator('img').getAttribute('src'), /assets\/splash-logo\.webp$/);
  const firstPaintMotion = await preboot.evaluate((element) => ({
    logo: getComputedStyle(element.querySelector('img')).animationName,
    progress: getComputedStyle(element.querySelector('.loadingProgressFill')).animationName,
  }));
  assert.equal(firstPaintMotion.logo, 'path28PrebootLogoBloom');
  assert.equal(firstPaintMotion.progress, 'path28PrebootProgress');
  assert.equal(await page.locator('#root .app').count(), 0,
    'no app or extra blank screen may precede the branded first screen');

  releaseModule();
  await page.locator('#root .app').first().waitFor({ state: 'attached', timeout: 15000 });
  await preboot.waitFor({ state: 'detached', timeout: 10000 });
  assert.ok(await page.locator('#root .app').count() > 0,
    'React must take over after the branded preboot splash is removed');
  assert.deepEqual(errors, [], 'startup splash handoff must not produce browser errors');
  console.log('PASS: the first visible HTML screen is the animated Path 28 logo and progress bar, then React takes over cleanly');
} finally {
  await browser.close();
}
