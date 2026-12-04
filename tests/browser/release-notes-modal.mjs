// Focused browser regression for release announcements on first-run and returning-user home screens.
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

async function installMetadataRoute(page) {
  await page.route(/version\.json/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(metadata),
  }));
}

try {
  const errors = [];
  const firstRunContext = await browser.newContext({
    viewport: { width: 360, height: 640 },
    serviceWorkers: 'block',
  });
  const firstRunPage = await firstRunContext.newPage();
  firstRunPage.on('pageerror', (error) => errors.push(String(error)));
  firstRunPage.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await installMetadataRoute(firstRunPage);

  // A genuinely new installation must see the copyright notice first.
  await firstRunPage.goto(baseURL, { waitUntil: 'domcontentloaded' });
  const copyrightModal = firstRunPage.locator('#copyrightModal');
  await copyrightModal.waitFor({ state: 'visible' });
  assert.equal(await firstRunPage.locator('#releaseNotesModal').count(), 0,
    'release notes must remain hidden while the copyright notice is open');

  await copyrightModal.getByRole('button', { name: 'متوجه شدم و ورود به مسیر را ادامه می‌دهم' }).click();
  await firstRunPage.locator('#home').waitFor({ state: 'visible' });
  const modal = firstRunPage.locator('#releaseNotesModal');
  await modal.waitFor({ state: 'visible' });
  assert.equal(await modal.getAttribute('aria-modal'), 'true');
  assert.ok(await modal.getByRole('heading', { name: 'تغییرات نسخه جدید مسیر ۲۸' }).isVisible());
  assert.ok(await modal.getByText('به‌روزرسانی رابط کاربری').isVisible());
  assert.ok(await modal.getByText('بهبود تجربه کاربری و خوانایی بخش‌های برنامه').isVisible());
  assert.ok(await modal.getByText('بهینه‌سازی عملکرد و پایداری برنامه').isVisible());
  assert.equal(await modal.getByText('بهبود نمایش تغییرات نسخه جدید').count(), 0,
    'implementation-level or ad-hoc release notes must not be shown to users');

  // The acknowledgement control must use the same shared icon/divider and
  // primary-button styling as the rest of the app.
  const acknowledgeButton = modal.getByRole('button', { name: 'متوجه شدم' });
  const acknowledgementStyle = await acknowledgeButton.evaluate((button) => {
    const style = getComputedStyle(button);
    const icon = button.querySelector(':scope > svg');
    const iconStyle = icon ? getComputedStyle(icon) : null;
    return {
      hasIcon: Boolean(icon),
      dividerWidth: iconStyle?.borderInlineEndWidth || '0px',
      dividerPadding: iconStyle?.paddingInlineEnd || '0px',
      dividerMargin: iconStyle?.marginInlineEnd || '0px',
      radius: Number.parseFloat(style.borderTopLeftRadius),
      background: style.backgroundImage,
      color: style.color,
      shadow: style.boxShadow,
    };
  });
  assert.equal(acknowledgementStyle.hasIcon, true, 'acknowledgement button must show the shared check icon');
  assert.equal(acknowledgementStyle.dividerWidth, '2px', 'the shared vertical icon divider must be visible');
  assert.equal(acknowledgementStyle.dividerPadding, '10px');
  assert.equal(acknowledgementStyle.dividerMargin, '3px');
  assert.ok(acknowledgementStyle.radius > 0, 'button corners must match the app button shape');
  assert.match(acknowledgementStyle.background, /linear-gradient/i, 'button must use the app primary gradient');
  assert.notEqual(acknowledgementStyle.color, 'rgba(0, 0, 0, 0)', 'button text must have a visible primary color');
  assert.notEqual(acknowledgementStyle.shadow, 'none', 'button must retain the app primary shadow');

  await acknowledgeButton.click();
  await modal.waitFor({ state: 'hidden' });
  const savedId = await firstRunPage.evaluate(() => localStorage.getItem('maseer28_release_ack_v1'));
  assert.equal(savedId, `9.8.7:${'a'.repeat(40)}`);

  await firstRunPage.reload({ waitUntil: 'domcontentloaded' });
  await firstRunPage.locator('#home').waitFor({ state: 'visible' });
  await firstRunPage.waitForTimeout(400);
  assert.equal(await firstRunPage.locator('#releaseNotesModal').count(), 0,
    'an acknowledged release must not appear again on the same browser profile');

  // A later production release must be announced again.
  metadata = {
    ...metadata,
    version: '9.8.8',
    sourceCommit: 'b'.repeat(40),
    releaseNotes: ['نسخه تازه با تغییرات جدید'],
  };
  await firstRunPage.reload({ waitUntil: 'domcontentloaded' });
  await firstRunPage.locator('#home').waitFor({ state: 'visible' });
  await firstRunPage.locator('#releaseNotesModal').waitFor({ state: 'visible' });
  assert.ok(await firstRunPage.locator('#releaseNotesModal').getByText('به‌روزرسانی رابط کاربری').isVisible());
  assert.equal(await firstRunPage.locator('#releaseNotesModal').getByText('نسخه تازه با تغییرات جدید').count(), 0);

  // Existing users who already accepted the copyright notice must see the
  // announcement on their dashboard immediately after the published version loads.
  const returningContext = await browser.newContext({
    viewport: { width: 360, height: 640 },
    serviceWorkers: 'block',
  });
  await returningContext.addInitScript(() => {
    localStorage.setItem('maseer28_copyright_v60', '1');
    localStorage.setItem('maseer28_onboarding_complete_v1', '1');
    localStorage.setItem('maseer28_user_profile_v2', JSON.stringify({ name: 'کاربر' }));
    localStorage.setItem('maseer28_state', JSON.stringify({
      schema: 7,
      started: true,
      profile: true,
      assessment: true,
      completed: [],
      answers: {},
      daily: {},
      profileData: {
        problem: 'خشم',
        durationYears: 1,
        durationMonths: 0,
        goal: 'هدف آزمون نمایش نسخه',
      },
      assessmentData: { answers: [2, 2, 2, 2, 2], total: 8, score: 4, motivation: 2, scaleMax: 4, version: 2 },
      final: null,
      archive: [],
      pathId: 'release-announcement-returning-user',
      startedAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
      lastView: 'dashboard',
    }));
  });
  const returningPage = await returningContext.newPage();
  returningPage.on('pageerror', (error) => errors.push(String(error)));
  returningPage.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await installMetadataRoute(returningPage);
  await returningPage.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await returningPage.locator('#dashboard').waitFor({ state: 'visible' });
  await returningPage.locator('#releaseNotesModal').waitFor({ state: 'visible' });
  assert.ok(await returningPage.locator('#releaseNotesModal').getByText('به‌روزرسانی رابط کاربری').isVisible(),
    'returning users must see the predefined user-facing release notice on the dashboard');

  // Exercise the real version.json emitted by the Pages build, not a mocked
  // preview payload. Each deployment must carry its own commit-based identity.
  await firstRunPage.unroute(/version\.json/);
  const previewMetadataResponse = await firstRunPage.request.get(new URL('version.json', baseURL).toString());
  assert.equal(previewMetadataResponse.status(), 200, 'the deployed preview version.json must be available');
  const previewMetadata = await previewMetadataResponse.json();
  assert.equal(previewMetadata.channel, 'preview');
  assert.match(previewMetadata.sourceCommit, /^[a-f0-9]{40}$/i);
  if (process.env.GITHUB_SHA) {
    assert.equal(previewMetadata.sourceCommit, process.env.GITHUB_SHA.toLowerCase(),
      'the preview acknowledgement identity must match the deployed commit');
  }

  await firstRunPage.reload({ waitUntil: 'domcontentloaded' });
  await firstRunPage.locator('#home').waitFor({ state: 'visible' });
  const previewModal = firstRunPage.locator('#releaseNotesModal');
  await previewModal.waitFor({ state: 'visible' });
  assert.ok(await previewModal.getByText('پیش‌نمایش نسخه آزمایشی').isVisible());
  assert.ok(await previewModal.getByText('به‌روزرسانی رابط کاربری').isVisible(),
    'the preview announcement must use the predefined user-facing release copy');
  assert.equal(await previewModal.getByText(previewMetadata.releaseNotes[0]).count(), 0,
    'raw preview metadata must not expose implementation-level release notes');

  await previewModal.getByRole('button', { name: 'متوجه شدم' }).click();
  await previewModal.waitFor({ state: 'hidden' });
  await firstRunPage.reload({ waitUntil: 'domcontentloaded' });
  await firstRunPage.locator('#home').waitFor({ state: 'visible' });
  await firstRunPage.waitForTimeout(400);
  assert.equal(await firstRunPage.locator('#releaseNotesModal').count(), 0,
    'an acknowledged preview build must not be announced again on the same device');

  assert.deepEqual(errors, [], 'release announcement flow must not produce browser errors');
  console.log('PASS: first-run copyright-before-release sequence, returning-user production announcement, acknowledgement, next-release repeat, and automatic V1 preview announcement');
  await firstRunContext.close();
  await returningContext.close();
} finally {
  await browser.close();
}
