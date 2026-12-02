import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('upgrade screen presents the approved three-step payment and activation flow', async () => {
  const screen = await readFile(new URL('../src/features/access/UpgradeScreen.jsx', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../src/styles/access-upgrade.css', import.meta.url), 'utf8');
  assert.match(screen, /aria-label="خروج از صفحه ارتقای محصول"/);
  assert.doesNotMatch(screen, /accessUpgradeSteps|معرفی امکانات/);
  assert.match(screen, /پرداخت و ثبت درخواست/);
  assert.match(screen, /فعال‌سازی دسترسی/);
  assert.match(screen, /۳۴ موضوع تخصصی/);
  assert.match(screen, /پنج کتاب اختصاصی/);
  assert.match(screen, /۲٬۰۰۰٬۰۰۰ تومان/);
  assert.match(screen, /بدون تاریخ انقضا صادر می‌شود/);
  assert.match(screen, /دسترسی روی همین گوشی دائمی است/);
  assert.match(screen, /۶۲۱۹ ۸۶۱۰ ۹۰۵۲ ۰۱۳۰/);
  assert.match(screen, /IR۱۱۰۵۶۰۲۱۳۷۸۰۰۰۵۱۹۳۵۰۴۰۰۱/);
  assert.match(screen, /حسن عابدی برنجستانکی/);
  assert.match(screen, /09190889062/);
  assert.match(screen, /چهار رقم آخر کارت مبدأ/);
  assert.match(screen, /شماره پیگیری/);
  assert.match(screen, /encodeURIComponent\(smsBody\)/);
  assert.match(screen, /ارسال پیامک با تأیید خودت انجام می‌شود/);
  assert.match(screen, /شناسه نصب: \$\{access\.installationId/);
  assert.doesNotMatch(screen, /کپی شناسه|copyId|aria-label="شناسه نصب"/);
  assert.match(screen, /ارسال پیامک درخواست ارتقا/);\n  assert.match(screen, /accessUpgradeSmsDivider/);\n  assert.match(screen, /کد فعال سازی بدون تاریخ انقضا صادر می‌شود/);
  assert.match(screen, /name="message"/);
  assert.match(screen, /accessUpgradeStepPanel/);
  assert.match(styles, /accessUpgradeSlideForward/);\n  assert.match(styles, /accessUpgradeSlideBackward/);
  assert.match(screen, /کد فعال‌سازی/);
  assert.match(screen, /ذخیره رمزنگاری‌شده محتوا/);
  assert.doesNotMatch(screen, /انتقال یک‌باره|انتقال به گوشی دیگر/);
  assert.doesNotMatch(screen, /شناسه نصب این گوشی|کپی شناسه/);
  assert.doesNotMatch(screen, /فرایند ارتقا در این نسخه/);
});

test('upgrade screen does not ask for full card number or banking credentials by SMS', async () => {
  const screen = await readFile(new URL('../src/features/access/UpgradeScreen.jsx', import.meta.url), 'utf8');
  assert.match(screen, /شماره کامل کارت، رمز، CVV2 یا رمز یک‌بارمصرف را پیامک نکن/);
  assert.match(screen, /replace\(\/\\D\/g/);
});

test('upgrade entry notice is concise and no longer names the blocked resource', async () => {
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /در حال حاضر از نسخه رایگان استفاده می‌کنی/);
  assert.match(app, /برای دسترسی به تمامی امکانات اپلیکیشن، درخواست ارتقا ثبت کن/);
  assert.doesNotMatch(app, /در سهمیه رایگان ۱۰ درصدی قرار ندارد/);
});
