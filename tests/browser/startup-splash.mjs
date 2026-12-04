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
  await preboot.waitFor({ state: 'visible' });
  const initialFrame = await preboot.evaluate((element) => {
    const logo = element.querySelector('img');
    const progress = element.querySelector('[role="progressbar"]');
    const style = getComputedStyle(element);
    return {
      position: style.position,
      logoSource: logo?.getAttribute('src') || '',
      logoLoaded: Boolean(logo?.complete && logo.naturalWidth > 0),
      progressVisible: Boolean(progress && progress.getBoundingClientRect().width > 0),
      topmost: document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)?.closest('#path28-preboot-splash') === element,
    };
  });
  assert.equal(initialFrame.position, 'fixed', 'preboot splash must cover the WebView immediately');
  assert.equal(initialFrame.logoSource, './assets/splash-logo.webp');
  assert.equal(initialFrame.logoLoaded, true, 'the exact Path 28 splash logo must be ready');
  assert.equal(initialFrame.progressVisible, true, 'the progress bar must be visible in the first HTML frame');
  assert.equal(initialFrame.topmost, true, 'the branded splash must cover any blank WebView paint');

  await preboot.waitFor({ state: 'detached', timeout: 15000 });
  await page.locator('#root .app').first().waitFor({ state: 'attached', timeout: 10000 });
  assert.deepEqual(errors, [], 'startup splash handoff must not produce browser errors');
  console.log('PASS: branded logo and progress are the first WebView frame and remain until React commits its own splash');
} finally {
  await browser.close();
}
