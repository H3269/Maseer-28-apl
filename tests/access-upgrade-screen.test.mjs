import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('upgrade screen presents the approved three-step payment and activation flow', async () => {
  const screen = await readFile(new URL('../src/features/access/UpgradeScreen.jsx', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../src/styles/access-upgrade.css', import.meta.url), 'utf8');
  const smsHelper = await readFile(new URL('../src/features/access/upgradeSms.js', import.meta.url), 'utf8');
  assert.match(screen, /aria-label="خروج از صفحه ارتقای محصول"/);
  assert.doesNotMatch(screen, /accessUpgradeSteps|معرفی امکانات/);
  assert.doesNotMatch(screen, /<h3[^>]*>پرداخت و ثبت درخواست|<h3[^>]*>فعال‌سازی دسترسی/);
  assert.match(screen, /شناسه نصب این گوشی/);
  assert.match(screen, /normalizeActivationCodeInput\(event\.target\.value\)/);
  assert.match(screen, /۳۴ موضوع تخصصی/);
  assert.match(screen, /پنج کتاب اختصاصی/);
  assert.match(screen, /۳٬۰۰۰٬۰۰۰ تومان/);
  assert.match(screen, /بدون تاریخ انقضا صادر می‌شود/);
  assert.match(screen, /دسترسی روی همین گوشی دائمی است/);
  assert.match(screen, /۶۲۱۹ ۸۶۱۰ ۹۰۵۲ ۰۱۳۰/);
  assert.match(screen, /IR۱۱۰۵۶۰۲۱۳۷۸۰۰۰۵۱۹۳۵۰۴۰۰۱/);
  assert.match(screen, /حسن عابدی برنجستانکی/);
  assert.match(screen, /09190889062/);
  assert.match(screen, /چهار رقم آخر کارت مبدأ/);
  assert.match(screen, /شماره پیگیری/);
  assert.match(screen, /setTrackingCode\(persianDigits\(asciiDigits\(event\.target\.value\)/);
  assert.match(screen, /encodeURIComponent\(smsBody\)/);
  assert.match(screen, /ارسال پیامک با تأیید خودت انجام می‌شود/);
  assert.match(screen, /buildUpgradeSmsBody/);
  assert.match(smsHelper, /P28R2/);
  assert.match(smsHelper, /countSmsSegments/);
  assert.doesNotMatch(screen, /deviceContentPublicKey/);
  assert.doesNotMatch(screen, /کپی شناسه|copyId|aria-label="شناسه نصب"/);
  assert.match(screen, /ارسال پیامک درخواست ارتقا/);
  assert.match(screen, /accessUpgradeSmsDivider/);
  assert.match(screen, /کد فعال سازی بدون تاریخ انقضا صادر می‌شود/);
  assert.match(screen, /name="message"/);
  assert.match(screen, /accessUpgradeStepPanel/);
  assert.match(screen, /stepPhase/);
  assert.match(screen, /pendingStep/);
  assert.match(screen, /handleStepAnimationEnd/);
  assert.match(screen, /scrollIntoView\(\{ block: 'start', behavior: 'auto' \}\)/);
  assert.match(styles, /animation: m28SoftPageEnter 280ms cubic-bezier\(\.22,\.72,\.24,1\) both/);
  assert.doesNotMatch(styles, /path28UpgradeStepForward|path28UpgradeStepBackward|translateX/);
  assert.match(styles, /scroll-margin-top:\s*16px;/);
  assert.match(styles, /animation:\s*m28SoftPageEnter 280ms cubic-bezier\(\.22,\.72,\.24,1\) both/);
  assert.match(screen, /className="iconButton accessUpgradeClose"/);
  assert.equal(screen.split('className={`accessUpgradeStepPanel').length - 1, 3);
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


test('upgrade close button matches the guide dialog close button dimensions, palette, shape and icon', async () => {
  const assistant = await readFile(new URL('../src/features/assistant/GlobalAssistantDialog.jsx', import.meta.url), 'utf8');
  const upgradeScreen = await readFile(new URL('../src/features/access/UpgradeScreen.jsx', import.meta.url), 'utf8');
  const assistantStyles = await readFile(new URL('../src/styles/iranian-turquoise-preview.css', import.meta.url), 'utf8');
  const upgradeStyles = await readFile(new URL('../src/styles/access-upgrade.css', import.meta.url), 'utf8');
  const assistantRule = assistantStyles.match(/\.app \.globalAssistantDialogTop \.iconButton\s*\{([^}]+)\}/s)?.[1];
  const upgradeRule = upgradeStyles.match(/\.accessUpgradeClose\s*\{([^}]+)\}/s)?.[1];
  assert.ok(assistantRule, 'the guide dialog close-button reference style must exist');
  assert.ok(upgradeRule, 'the upgrade close-button style must exist');
  for (const [property, value] of [
    ['flex', /flex:\s*0 0 38px/],
    ['width', /width:\s*38px/],
    ['height', /height:\s*38px/],
    ['min-width', /min-width:\s*38px/],
    ['min-height', /min-height:\s*38px/],
    ['display', /display:\s*inline-flex/],
    ['align-items', /align-items:\s*center/],
    ['justify-content', /justify-content:\s*center/],
    ['background', /background:\s*linear-gradient\(145deg,#40E0D0 0%,#E4F8F6 100%\)/],
    ['color', /color:\s*#245A9A/],
    ['border', /border:\s*1px solid #BFDDE5/],
    ['border-radius', /border-radius:\s*12px/],
    ['shadow', /box-shadow:\s*0 3px 10px rgba\(36,90,154,\.08\)/],
  ]) {
    assert.match(assistantRule, value, 'guide close button must define matching ' + property);
    assert.match(upgradeRule, value, 'upgrade close button must define matching ' + property);
  }
  assert.match(assistant, /<AppIcon name="x" size=\{18\} \/>/);
  assert.match(upgradeScreen, /<AppIcon name="x" size=\{18\} \/>/);
});

test('upgrade step transition exits upward, enters smoothly, and resets to the next panel top', async () => {
  const screen = await readFile(new URL('../src/features/access/UpgradeScreen.jsx', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../src/styles/access-upgrade.css', import.meta.url), 'utf8');
  assert.match(screen, /setStepPhase\('exit'\)/);
  assert.match(screen, /setStep\(pendingStep\)/);
  assert.match(screen, /setStepPhase\('enter'\)/);
  assert.match(screen, /scrollIntoView\(\{ block: 'start', behavior: 'auto' \}\)/);
  assert.match(styles, /@keyframes m28UpgradeStepExit[\s\S]*translate: 0 -18px/);
  assert.match(styles, /@keyframes m28UpgradeStepEnter[\s\S]*translate: 0 18px/);
  assert.match(styles, /\.accessUpgradeStepPanel\.is-exiting\s*\{\s*animation: m28UpgradeStepExit 260ms/);
  assert.match(styles, /\.accessUpgradeStepPanel\.is-entering\s*\{\s*animation: m28UpgradeStepEnter 320ms/);
});

test('release-note text uses the same muted color role as the copyright notice', async () => {
  const theme = await readFile(new URL('../src/styles/iranian-turquoise-preview.css', import.meta.url), 'utf8');
  const releaseModal = await readFile(new URL('../src/shared/components/ReleaseNotesModal.jsx', import.meta.url), 'utf8');
  const journeyScreens = await readFile(new URL('../src/features/journey/JourneyScreens.jsx', import.meta.url), 'utf8');
  assert.match(releaseModal, /<li className="muted"/);
  assert.match(journeyScreens, /<p className="muted">محتوای کتاب‌ها/);
  assert.match(theme, /\.app \.muted, \.app \.subtle, \.app \.footerNotice\s*\{\s*color:\s*#5B7187 !important;/);
  assert.doesNotMatch(theme, /#releaseNotesModal[^}]*color:\s*(?:red|#f00|#ff0000)/i);
});
