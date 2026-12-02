import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('upgrade screen uses the shared back-button label and approved access instructions', async () => {
  const screen = await readFile(new URL('../src/features/access/UpgradeScreen.jsx', import.meta.url), 'utf8');
  assert.match(screen, /buttonLabel\('بازگشت'\)/);
  assert.match(screen, /روش درخواست ارتقای دسترسی/);
  assert.match(screen, /درخواست ارتقای مسیر ۲۸/);
  assert.match(screen, /تأیید پرداخت/);
  assert.match(screen, /کد فعال‌سازی مخصوص همین نصب/);
  assert.doesNotMatch(screen, /فرایند ارتقا در این نسخه/);
});

test('upgrade entry notice is concise and no longer names the blocked resource', async () => {
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /در حال حاضر از نسخه رایگان استفاده می‌کنی/);
  assert.match(app, /برای دسترسی به تمامی امکانات اپلیکیشن، درخواست ارتقا ثبت کن/);
  assert.doesNotMatch(app, /در سهمیه رایگان ۱۰ درصدی قرار ندارد/);
});
