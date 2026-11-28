import test from 'node:test';
import assert from 'node:assert/strict';
import { generateReleaseNotes } from '../scripts/generate-release-notes.mjs';

test('classifies user-facing areas and deduplicates repeated file changes', () => {
  const notes = generateReleaseNotes({ changedFiles: [
    { status: 'M', path: 'src/styles/original-v72.css' },
    { status: 'M', path: 'src/styles/soft-motion.css' },
    { status: 'M', path: 'public/content/path-content.json' },
    { status: 'M', path: 'public/content/daily-text-overrides.v1.json' },
    { status: 'M', path: 'src/features/assistant/GlobalAssistantLauncher.jsx' },
    { status: 'M', path: 'public/assistant/knowledge/topics.v1.json' },
    { status: 'M', path: 'src/features/privacy/privacyBackup.js' },
  ] });
  assert.deepEqual(notes, ['بهبود عملکرد رابط کاربری', 'بهبود کیفیت روزانه مسیر ۲۸', 'ارتقای امنیت و حفاظت از اطلاعات کاربران', 'بهبود عملکرد دستیار راهنما']);
});

test('new books and edits to existing books receive different labels', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: [{ status: 'A', path: 'public/content/books/book6.json' }] }), ['کتاب جدید منتشر شد']);
  assert.deepEqual(generateReleaseNotes({ changedFiles: [{ status: 'M', path: 'public/content/books/book2.json' }] }), ['به‌روزرسانی محتوای کتابخانه']);
});

test('internal tests, workflows, scripts, and documentation are never announced', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: [
    { status: 'M', path: 'tests/releaseNotesGenerator.test.js' },
    { status: 'M', path: '.github/workflows/publish-tested-version.yml' },
    { status: 'M', path: 'scripts/generate-release-notes.mjs' },
    { status: 'M', path: 'README-FA.md' },
  ] }), []);
});

test('the active prepared-question assistant is named guide, never intelligent assistant', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: [{ status: 'M', path: 'src/features/assistant/pageAssistantPrompts.js' }] }), ['بهبود عملکرد دستیار راهنما']);
});

test('bug-fix labels require both a fix commit subject and a runtime change', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: [{ status: 'M', path: 'src/features/journey/JourneyScreens.jsx' }], commitSubjects: ['fix: correct day navigation'] }), ['بهبود عملکرد رابط کاربری', 'رفع اشکالات و بهبود پایداری اپ']);
  assert.deepEqual(generateReleaseNotes({ changedFiles: [{ status: 'M', path: 'tests/some-test.mjs' }], commitSubjects: ['fix: update test fixture'] }), []);
});

test('release metadata implementation files are not announced as product improvements', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: [
    { status: 'M', path: 'src/shared/releaseMetadata.js' },
    { status: 'M', path: 'src/shared/releaseAcknowledgement.js' },
  ] }), []);
});

test('internal-only releases produce no invented public notes', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: [{ status: 'M', path: 'tests/internal.test.js' }] }), []);
});
