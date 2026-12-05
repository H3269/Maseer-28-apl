import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RELEASE_ACKNOWLEDGEMENT_KEY,
  acknowledgeReleaseAnnouncement,
  canRenderReleaseAnnouncement,
  getReleaseAnnouncementId,
  shouldShowReleaseAnnouncement,
  shouldAllowPreviewReleaseAnnouncements,
} from '../src/shared/releaseAcknowledgement.js';

const firstRelease = {
  version: '1.2.17',
  channel: 'production',
  publishedAt: '2026-11-29T10:00:00.000Z',
  sourceCommit: 'a'.repeat(40),
  releaseNotes: ['بهبود نمایش تغییرات نسخه', 'اصلاح خوانایی بخش‌های اطلاع‌رسانی'],
};

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
  };
}

test('Android preview announcements remain enabled when live access rules disable test mode', () => {
  assert.equal(shouldAllowPreviewReleaseAnnouncements({ testMode: true, androidBuild: false }), true);
  assert.equal(shouldAllowPreviewReleaseAnnouncements({ testMode: false, androidBuild: true }), true);
  assert.equal(shouldAllowPreviewReleaseAnnouncements({ testMode: false, androidBuild: false }), false);
});

test('only a production release with a commit identity and user-facing notes can open the announcement', () => {
  assert.equal(shouldShowReleaseAnnouncement(firstRelease, memoryStorage()), true);
  assert.equal(shouldShowReleaseAnnouncement({ ...firstRelease, channel: 'preview' }, memoryStorage()), false);
  assert.equal(shouldShowReleaseAnnouncement({ ...firstRelease, releaseNotes: [] }, memoryStorage()), false);
  assert.equal(shouldShowReleaseAnnouncement({ ...firstRelease, sourceCommit: '' }, memoryStorage()), false);
  const preview = { ...firstRelease, channel: 'preview' };
  assert.equal(shouldShowReleaseAnnouncement(preview, memoryStorage()), false);
  assert.equal(shouldShowReleaseAnnouncement(preview, memoryStorage(), { allowPreview: true }), true);
});

test('acknowledgement is persisted against the exact published release identity', () => {
  const storage = memoryStorage();
  const releaseId = getReleaseAnnouncementId(firstRelease);
  assert.equal(acknowledgeReleaseAnnouncement(firstRelease, storage), true);
  assert.equal(storage.getItem(RELEASE_ACKNOWLEDGEMENT_KEY), releaseId);
  assert.equal(shouldShowReleaseAnnouncement(firstRelease, storage), false);
});

test('a later production release is shown again after an earlier release was acknowledged', () => {
  const storage = memoryStorage();
  acknowledgeReleaseAnnouncement(firstRelease, storage);
  const nextRelease = {
    ...firstRelease,
    version: '1.2.18',
    sourceCommit: 'b'.repeat(40),
    releaseNotes: ['یک اصلاح تازه'],
  };
  assert.notEqual(getReleaseAnnouncementId(firstRelease), getReleaseAnnouncementId(nextRelease));
  assert.equal(shouldShowReleaseAnnouncement(nextRelease, storage), true);
});

test('a storage failure does not suppress the notice and is reported when acknowledgement cannot be saved', () => {
  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.equal(shouldShowReleaseAnnouncement(firstRelease, blocked), true);
  assert.equal(acknowledgeReleaseAnnouncement(firstRelease, blocked), false);
});

test('release notice waits for the copyright gate and appears only on the first app screen', () => {
  assert.equal(canRenderReleaseAnnouncement({
    metadata: firstRelease, copyrightOpen: true, validation: null, screen: 'home',
  }), false);
  assert.equal(canRenderReleaseAnnouncement({
    metadata: firstRelease, copyrightOpen: false, validation: null, screen: 'home',
  }), true);
  assert.equal(canRenderReleaseAnnouncement({
    metadata: firstRelease, copyrightOpen: false, validation: null, screen: 'dashboard',
  }), true);
  assert.equal(canRenderReleaseAnnouncement({
    metadata: firstRelease, copyrightOpen: false, validation: null, screen: 'profile',
  }), false);
  assert.equal(canRenderReleaseAnnouncement({
    metadata: firstRelease, copyrightOpen: false, validation: { title: 'test' }, screen: 'dashboard',
  }), false);
  assert.equal(canRenderReleaseAnnouncement({
    metadata: null, copyrightOpen: false, validation: null, screen: 'dashboard',
  }), false);
});


test('release announcement uses predefined user-facing notes and copyright-muted text color', async () => {
  const { readFile } = await import('node:fs/promises');
  const modal = await readFile(new URL('../src/shared/components/ReleaseNotesModal.jsx', import.meta.url), 'utf8');
  assert.match(modal, /<ul className="releaseNotesList">/);
  assert.match(modal, /metadata\.releaseNotes\.map\(\(note, index\) => <li className="muted"/);
  assert.doesNotMatch(modal, /DEFAULT_RELEASE_NOTES|بهبود تجربه کاربری و خوانایی بخش‌های برنامه/);
});


test('all eleven approved release-note headings fit the release announcement contract', () => {
  const elevenNotes = {
    ...firstRelease,
    releaseNotes: [
      'بهبود عملکرد رابط کاربری',
      'بهبود کیفیت روزانه مسیر ۲۸',
      'کتاب جدید منتشر شد',
      'به‌روزرسانی محتوای کتابخانه',
      'ارتقای امنیت و حفاظت از اطلاعات کاربران',
      'بهبود عملکرد دستیار راهنما',
      'بهبود کیفیت محتوای آموزشی و راهنمایی‌ها',
      'بهبود سرعت و عملکرد اپ',
      'بهبود دسترسی آفلاین برنامه',
      'رفع اشکالات و بهبود پایداری اپ',
      'بهبود عملکرد برنامه',
    ],
  };
  assert.ok(getReleaseAnnouncementId(elevenNotes),
    'all eleven approved headings must be eligible for display');
  assert.equal(getReleaseAnnouncementId({
    ...elevenNotes,
    releaseNotes: [...elevenNotes.releaseNotes, 'عنوان خارج از فهرست'],
  }), null, 'the announcement must reject more than eleven headings');
});
