import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewReleaseMetadata } from '../scripts/preview-release-metadata.mjs';

const sha = (digit) => digit.repeat(40);

test('preview metadata increments the version and derives notes from changes since the prior APK', () => {
  const metadata = createPreviewReleaseMetadata({
    packageVersion: '1.2.16',
    previousMetadata: {
      version: '1.2.16',
      sourceCommit: sha('a'),
      comparisonCommit: sha('b'),
      channel: 'preview',
      releaseNotes: ['متن قدیمی'],
    },
    buildAt: '2026-12-05T10:00:00.000Z',
    sourceCommit: sha('c'),
    comparisonCommit: sha('d'),
    changedFiles: [
      { status: 'M', path: 'src/styles/access-upgrade.css' },
      { status: 'M', path: 'src/features/assistant/Guide.jsx' },
    ],
  });
  assert.equal(metadata.version, '1.2.17');
  assert.equal(metadata.sourceCommit, sha('c'));
  assert.equal(metadata.comparisonCommit, sha('d'));
  assert.equal(metadata.buildAt, '2026-12-05T10:00:00.000Z');
  assert.equal(metadata.publishedAt, null);
  assert.deepEqual(metadata.releaseNotes, [
    'بهبود عملکرد رابط کاربری',
    'بهبود عملکرد دستیار راهنما',
  ]);
});

test('rebuilding the same source does not invent a new version or replace its change list', () => {
  const previous = {
    version: '1.2.17',
    sourceCommit: sha('c'),
    comparisonCommit: sha('d'),
    channel: 'preview',
    releaseNotes: ['بهبود عملکرد رابط کاربری'],
  };
  const metadata = createPreviewReleaseMetadata({
    packageVersion: '1.2.16',
    previousMetadata: previous,
    buildAt: '2026-12-05T11:00:00.000Z',
    sourceCommit: sha('e'),
    comparisonCommit: sha('d'),
    changedFiles: [],
  });
  assert.equal(metadata.version, '1.2.17');
  assert.deepEqual(metadata.releaseNotes, previous.releaseNotes);
  assert.equal(metadata.buildAt, '2026-12-05T11:00:00.000Z');
});

test('new internal-only changes increment version without inventing user-facing notes', () => {
  const metadata = createPreviewReleaseMetadata({
    packageVersion: '1.2.16',
    previousMetadata: { version: '1.2.17', sourceCommit: sha('a'), comparisonCommit: sha('b') },
    sourceCommit: sha('c'),
    comparisonCommit: sha('d'),
    changedFiles: [{ status: 'M', path: 'tests/internal.test.mjs' }],
  });
  assert.equal(metadata.version, '1.2.18');
  assert.deepEqual(metadata.releaseNotes, []);
});
