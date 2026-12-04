import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('upgrade screen presents the approved three-step payment and activation flow', async () => {
  const screen = await readFile(new URL('../src/features/access/UpgradeScreen.jsx', import.meta.url), 'utf8');
const upgradeCss = await readFile(new URL('../src/styles/access-upgrade.css', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../src/styles/access-upgrade.css', import.meta.url), 'utf8');
  assert.match(screen, /aria-label="خروج از صفحه ارتقای محصول"/);
  assert.doesNotMatch(screen, /accessUpgradeSteps|معرفی امکانات/);
  assert.doesNotMatch(screen, /<h3[^>]*>پرداخت و ثبت درخواست|<h3[^>]*>فعال‌سازی دسترسی/);
  assert.match(screen, /شناسه نصب این گوشی/);
  assert.match(screen, /normalizeActivationCodeInput\(event\.target\.value\)/);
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
  assert.match(screen, /کلید عمومی دستگاه: \$\{deviceContentPublicKey/);
  assert.doesNotMatch(screen, /کپی شناسه|copyId|aria-label="شناسه نصب"/);
  assert.match(screen, /ارسال پیامک درخواست ارتقا/);
  assert.match(screen, /accessUpgradeSmsDivider/);
  assert.match(screen, /کد فعال سازی بدون تاریخ انقضا صادر می‌شود/);
  assert.match(screen, /name="message"/);
  assert.match(screen, /accessUpgradeStepPanel/);
  assert.doesNotMatch(screen, /scrollIntoView|stepDirection|stepPanelRef|previousStepRef/);
  assert.match(styles, /animation: m28SoftPageEnter 280ms cubic-bezier\(\.22,\.72,\.24,1\) both/);
  assert.doesNotMatch(styles, /path28UpgradeStepForward|path28UpgradeStepBackward|translateX/);
  assert.match(styles, /accessUpgradeStepPanel \{ scroll-margin-top: 16px; \}/);
  assert.match(screen, /className="iconButton accessUpgradeClose"/);
  assert.match(screen, /<section key=\{step\} className="accessUpgradeStepPanel"/);
  assert.match(upgradeCss, /\.accessUpgradeStepPanel\s*\{[^}]*animation:\s*m28SoftPageEnter 260ms cubic-bezier\(\.22,\.72,\.24,1\) both/s);
  assert.match(screen, /کد فعال‌سازی/);
  assert.match(screen, /ذخیره رمزنگاری‌شده محتوا/);
  assert.doesNotMatch(screen, /انتقال یک‌باره|انتقال به گوشی دیگر/);
  assert.doesNotMatch(screen, /کپی شناسه/);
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


test('upgrade page and SMS action follow the shared rounded turquoise/lapis visual system', async () => {
  const styles = await readFile(new URL('../src/styles/access-upgrade.css', import.meta.url), 'utf8');
  assert.match(styles, /\.accessUpgradeCard[\s\S]*border-radius: 21px/);
  assert.match(styles, /linear-gradient\(155deg, #FFFFFF 0%, #FCFEFF 72%, #F7FBFD 100%\)/);
  assert.match(styles, /\.accessUpgradeStepPanel[\s\S]*border-radius: 16px/);
  assert.match(styles, /\.accessUpgradeCard a\.accessUpgradeSms[\s\S]*border-radius: 14px !important/);
  assert.match(styles, /margin-top: 18px !important/);
  assert.match(styles, /\.accessUpgradeCard \.accessStatus[\s\S]*background: #EAF8F8/);
});
