import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const baseURL = process.env.PATH28_BASE_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 360, height: 640 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.addInitScript(() => {
    localStorage.setItem('maseer28_onboarding_complete_v1', '1');
  });
  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });

  const modal = page.locator('#copyrightModal');
  await modal.waitFor({ state: 'visible' });
  const card = modal.locator('.copyrightCard');
  const paragraphTexts = await card.locator('p').evaluateAll((nodes) =>
    nodes.map((node) => (node.textContent || '').replace(/\\s+/g, ' ').normalize('NFKC').trim())
  );
  const noticeText = paragraphTexts.join(' ');
  assert.ok(noticeText.includes('طبق قانون جبران و احترام به حقوق صاحب اثر؛'),
    `the legal notice paragraph must exist in the rendered card; paragraphs: ${JSON.stringify(paragraphTexts)}`);
  const contactInstruction = card.locator('p').filter({ hasText: /ارسال\\s+کد\\s+M28\\s+به\\s+شماره/ });
  await contactInstruction.waitFor({ state: 'visible' });
  assert.ok(await contactInstruction.isVisible(),
    'the mobile contact instruction must be visible');
  assert.ok(noticeText.includes('۰۹۱۹۰۸۸۹۰۶۲') || noticeText.includes('09190889062'),
    `the contact phone number must exist in the rendered card; paragraphs: ${JSON.stringify(paragraphTexts)}`);
  assert.ok(noticeText.includes('ارسال کد M28 به آدرس تلگرام'),
    `the Telegram instruction must exist in the rendered card; paragraphs: ${JSON.stringify(paragraphTexts)}`);

  const telegram = modal.getByRole('link', { name: 'http://t.me/Hypnotherapy_admin' });
  assert.equal(await telegram.getAttribute('href'), 'http://t.me/Hypnotherapy_admin');
  const card = modal.locator('.copyrightCard');
  assert.ok(await card.evaluate((el) => el.scrollHeight > el.clientHeight),
    'the copyright card must scroll when its content is taller than a small viewport');

  const accept = modal.getByRole('button', { name: /متوجه شدم و ورود به مسیر را ادامه می‌دهم/ });
  await accept.click();
  await modal.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, [], 'copyright modal must not produce browser errors');

  console.log('PASS: copyright notice text, Telegram link, mobile scrolling, and accept action');
  await context.close();
} finally {
  await browser.close();
}
