import test from 'node:test';
import assert from 'node:assert/strict';
import { generateReleaseNotes } from '../scripts/generate-release-notes.mjs';

const titles = [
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
];

test('the release-note generator retains the exact eleven V1 user-facing titles', () => {
  const cases = [
    ['src/styles/access-upgrade.css', titles[0]],
    ['public/content/path-content.json', titles[1]],
    [{ path: 'public/content/books/new-book.json', status: 'A' }, titles[2]],
    ['public/content/library.seed.json', titles[3]],
    ['src/features/privacy/PrivacyScreen.jsx', titles[4]],
    ['src/features/assistant/Guide.jsx', titles[5]],
    ['public/content/education/lesson.json', titles[6]],
    ['scripts/neutralize-android-system-splash.py', titles[7]],
    ['public/sw.js', titles[8]],
    [{ path: 'src/features/access/UpgradeScreen.jsx' }, titles[0]],
  ];
  for (const [file, expected] of cases) {
    assert.ok(generateReleaseNotes({ changedFiles: [file] }).includes(expected), String(file));
  }
  assert.ok(generateReleaseNotes({ changedFiles: ['src/App.jsx'], commitSubjects: ['fix: startup issue'] }).includes(titles[9]));
  assert.deepEqual(generateReleaseNotes({ changedFiles: ['README.md', 'tests/example.test.js'] }), []);
});

test('unclassified runtime application changes use the V1 general heading while test files stay hidden', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: ['src/features/newFeature/NewScreen.jsx'] }), [titles[10]]);
  assert.deepEqual(generateReleaseNotes({ changedFiles: ['src/features/newFeature/NewScreen.test.jsx', 'tests/new-feature.test.mjs'] }), []);
});

test('the actual Android PR feature paths are covered by the matching V1 headings', () => {
  const notes = generateReleaseNotes({ changedFiles: [
    'src/features/content/dailyContentPresentation.js',
    'src/features/content/dailySafety.js',
    'src/features/content/dailyTextOverrides.js',
    'src/features/journey/JourneyScreens.jsx',
    'src/features/content/contentApi.js',
    'src/features/content/runtimeContentRepository.js',
    'src/features/access/accessPolicy.js',
    'src/features/access/accessService.js',
    'src/features/access/activationCode.js',
    'src/features/access/nativeOfflineVault.js',
    'android-native/src/main/java/ir/maseer28/mobile/Path28OfflineVaultPlugin.java',
    'src/features/library/Reader.jsx',
    'src/features/assistant/GlobalAssistantDialog.jsx',
    'src/shared/releaseAcknowledgement.js',
    'src/styles/android-review-fixes.css',
  ] });
  assert.ok(notes.includes(titles[0]), 'reader, release-notice, and UI changes must map to the UI heading');
  assert.ok(notes.includes(titles[1]), 'daily content, safety, and journey changes must map to the daily heading');
  assert.ok(notes.includes(titles[5]), 'assistant changes must map to the guide heading');
  assert.ok(notes.includes(titles[8]), 'offline access and native vault changes must map to the offline heading');
});

test('the current Android startup and upgrade changes map to the matching V1 categories', () => {
  assert.deepEqual(generateReleaseNotes({
    changedFiles: [
      'src/features/access/UpgradeScreen.jsx',
      'src/styles/access-upgrade.css',
      'src/shared/components/ReleaseNotesModal.jsx',
      'scripts/neutralize-android-system-splash.py',
      '.github/workflows/android-debug-apk.yml',
      'tests/generate-release-notes.test.mjs',
    ],
  }), [titles[0], titles[7]]);
});
