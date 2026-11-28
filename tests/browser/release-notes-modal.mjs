// Focused browser regression for production release announcements on the app's home screen.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const baseURL = process.env.PATH28_BASE_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true });

let metadata = {
  version: '9.8.7',
  channel: 'production',
  publishedAt: '2026-11-29T10:00:00.000Z',
  sourceCommit: 'a'.repeat(40),
  releaseNotes: ['بهبود نمایش تغییرات نسخه جدید', 'اصلاح خوانایی پیام‌های اطلاع‌رسانی'],
};

try {
  const context = await browser.newContext({ viewport: { width: 360, height: 640 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route(/version\.json/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(metadata),
  }));
  await page.addInitScript(() => {
    localStorage.setItem('maseer28_copyright_v60', '1');
  });

  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await page.locator('#home').waitFor({ state: 'visible' });
  const modal = page.locator('#releaseNotesModal');
  await modal.waitFor({ state: 'visible' });
  assert.equal(await modal.getAttribute('aria-modal'), 'true');
  assert.ok(await modal.getByRole('heading', { name: 'تغییرات نسخه جدید مسیر ۲۸' }).isVisible());
  assert.ok(await modal.getByText('بهبود نمایش تغییرات نسخه جدید').isVisible());
  assert.ok(await modal.getByText('اصلاح خوانایی پیام‌های اطلاع‌رسانی').isVisible());

  await modal.getByRole('button', { name: 'متوجه شدم' }).click();
  await modal.waitFor({ state: 'hidden' });
  const savedId = await page.evaluate(() => localStorage.getItem('maseer28_release_ack_v1'));
  assert.equal(savedId, `9.8.7:${'a'.repeat(40)}`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#home').waitFor({ state: 'visible' });
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#releaseNotesModal').count(), 0,
    'an acknowledged release must not appear again on the same browser profile');

  metadata = {
    ...metadata,
    version: '9.8.8',
    sourceCommit: 'b'.repeat(40),
    releaseNotes: ['نسخه تازه با تغییرات جدید'],
  };
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#home').waitFor({ state: 'visible' });
  await page.locator('#releaseNotesModal').waitFor({ state: 'visible' });
  assert.ok(await page.locator('#releaseNotesModal').getByText('نسخه تازه با تغییرات جدید').isVisible());

  metadata = {
    version: '9.8.8', channel: 'preview', publishedAt: null,
    sourceCommit: 'c'.repeat(40), releaseNotes: ['پیش‌نمایش کادر تغییرات برای بررسی کاربر'],
  };
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#home').waitFor({ state: 'visible' });
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#releaseNotesModal').count(), 0,
    'a preview build must not display the announcement without the explicit test-only URL flag');

  await page.goto(`${baseURL}?release-notice-preview=1`, { waitUntil: 'domcontentloaded' });
  await page.locator('#home').waitFor({ state: 'visible' });
  await page.locator('#releaseNotesModal').waitFor({ state: 'visible' });
  assert.ok(await page.locator('#releaseNotesModal').getByText('پیش‌نمایش کادر تغییرات برای بررسی کاربر').isVisible(),
    'the test-only URL flag must make the preview announcement available for manual browser review');

  assert.deepEqual(errors, [], 'release announcement flow must not produce browser errors');
  console.log('PASS: production-only announcement, home-screen display, per-browser acknowledgement, repeat on next release, and preview suppression');
  await context.close();
} finally {
  await browser.close();
}
