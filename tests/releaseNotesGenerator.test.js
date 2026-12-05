import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

test('offline recovery and UI maintenance are not mislabeled as new features', () => {
  const notes = generateReleaseNotes({ changedFiles: [
    { status: 'M', path: 'src/App.jsx' },
    { status: 'M', path: 'src/features/content/runtimeContentRepository.js' },
    { status: 'M', path: 'src/features/journey/JourneyScreens.jsx' },
    { status: 'M', path: 'src/features/library/LibraryPage.jsx' },
    { status: 'M', path: 'src/shared/buttonLabel.jsx' },
    { status: 'A', path: 'public/sw.js' },
  ] });
  assert.deepEqual(notes, ['بهبود عملکرد رابط کاربری', 'بهبود کیفیت روزانه مسیر ۲۸', 'بهبود دسترسی آفلاین برنامه']);
});

test('unclassified internal feature modules do not create a generic new-features announcement', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: [
    { status: 'M', path: 'src/features/content/runtimeContentRepository.js' },
  ] }), ['بهبود دسترسی آفلاین برنامه']);
});

test('the current release window produces exactly the three verified public headings', () => {
  const notes = generateReleaseNotes({
    changedFiles: [
      { status: 'M', path: 'src/App.jsx' },
      { status: 'M', path: 'src/styles/original-v72.css' },
      { status: 'M', path: 'src/features/content/runtimeContentRepository.js' },
      { status: 'A', path: 'public/sw.js' },
    ],
    commitSubjects: [
      'fix: correct offline recovery and release announcement behavior',
    ],
  });
  assert.deepEqual(notes, [
    'بهبود عملکرد رابط کاربری',
    'بهبود دسترسی آفلاین برنامه',
    'رفع اشکالات و بهبود پایداری اپ',
  ]);
  assert.equal(notes.some((note) => /امکانات جدید/.test(note)), false,
    'technical feature-folder changes must not create a generic new-features heading');
});

test('bug-fix labels require both a fix commit subject and a runtime change', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: [{ status: 'M', path: 'src/features/journey/JourneyScreens.jsx' }], commitSubjects: ['fix: correct day navigation'] }), ['بهبود کیفیت روزانه مسیر ۲۸', 'رفع اشکالات و بهبود پایداری اپ']);
  assert.deepEqual(generateReleaseNotes({ changedFiles: [{ status: 'M', path: 'tests/some-test.mjs' }], commitSubjects: ['fix: update test fixture'] }), []);
});

test('release metadata implementation files are not announced as product improvements', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: [
    { status: 'M', path: 'src/shared/releaseMetadata.js' },
  ] }), []);
  assert.deepEqual(generateReleaseNotes({ changedFiles: [
    { status: 'M', path: 'src/shared/releaseAcknowledgement.js' },
  ] }), ['بهبود عملکرد رابط کاربری']);
});

test('internal-only releases produce no invented public notes', () => {
  assert.deepEqual(generateReleaseNotes({ changedFiles: [{ status: 'M', path: 'tests/internal.test.js' }] }), []);
});


test('publication metadata recovers the last source commit from the previous publication date', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'path28-release-baseline-'));
  const git = (args, env = {}) => execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  }).trim();
  try {
    git(['init', '-b', 'main']);
    git(['config', 'user.name', 'Release Test']);
    git(['config', 'user.email', 'release-test@example.invalid']);
    writeFileSync(path.join(root, 'source.txt'), 'previous published source\n');
    git(['add', 'source.txt']);
    git(['commit', '-m', 'previous release source'], {
      GIT_AUTHOR_DATE: '2026-11-26T14:33:23Z',
      GIT_COMMITTER_DATE: '2026-11-26T14:33:23Z',
    });
    const previousSource = git(['rev-parse', 'HEAD']);
    mkdirSync(path.join(root, 'src'), { recursive: true });
    writeFileSync(path.join(root, 'src', 'App.jsx'), 'export default function App() {}\n');
    git(['add', 'src/App.jsx']);
    git(['commit', '-m', 'change app appearance'], {
      GIT_AUTHOR_DATE: '2026-11-28T22:00:00Z',
      GIT_COMMITTER_DATE: '2026-11-28T22:00:00Z',
    });
    const currentSource = git(['rev-parse', 'HEAD']);
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '1.2.16' }));
    writeFileSync(path.join(root, 'previous-version.json'), JSON.stringify({
      version: '1.2.20',
      publishedAt: '2026-11-26T14:46:16.553Z',
      channel: 'production',
    }));
    const writerPath = fileURLToPath(new URL('../scripts/write-release-metadata.mjs', import.meta.url));
    execFileSync(process.execPath, [
      writerPath,
      path.join(root, 'package.json'),
      path.join(root, 'previous-version.json'),
      path.join(root, 'dist', 'version.json'),
      root,
    ], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_SHA: currentSource },
    });
    const metadata = JSON.parse(readFileSync(path.join(root, 'dist', 'version.json'), 'utf8'));
    assert.equal(metadata.sourceCommit, currentSource);
    assert.equal(metadata.version, '1.2.21');
    assert.deepEqual(metadata.releaseNotes, ['بهبود عملکرد رابط کاربری']);
    assert.notEqual(previousSource, currentSource);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
