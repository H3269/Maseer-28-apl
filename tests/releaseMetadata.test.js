import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createReleaseMetadata,
  formatPublishedAtFa,
  isValidReleaseMetadata,
  nextReleaseVersion,
  toPersianDigits,
} from '../src/shared/releaseMetadata.js';

test('increments the package base patch for the first published release when no prior metadata exists', () => {
  assert.equal(nextReleaseVersion('1.2.2', null), '1.2.3');
});

test('increments patch version for each later publication', () => {
  assert.equal(nextReleaseVersion('1.0.0', '1.0.0'), '1.0.1');
  assert.equal(nextReleaseVersion('1.0.0', '1.0.9'), '1.0.10');
});

test('respects a newer package version without an extra patch bump', () => {
  assert.equal(nextReleaseVersion('1.2.0', '1.0.9'), '1.2.0');
});

test('increments the actual last published version 1.2.15 to 1.2.16', () => {
  assert.equal(nextReleaseVersion('1.2.16', '1.2.15'), '1.2.16');
});

test('rejects malformed version and timestamp values', () => {
  assert.throws(() => nextReleaseVersion('v1.0', null), /semver/);
  assert.throws(() => createReleaseMetadata({
    packageVersion: '1.0.0',
    previousMetadata: null,
    publishedAt: 'not-a-date',
  }), /published_at/);
});

test('creates production metadata with a normalized UTC timestamp', () => {
  const metadata = createReleaseMetadata({
    packageVersion: '1.2.2',
    previousMetadata: null,
    publishedAt: '2026-11-07T12:44:47Z',
    sourceCommit: 'abc123',
    releaseNotes: 'اصلاح خوانایی متن | بهبود نمایش نسخه',
  });
  assert.deepEqual(metadata, {
    version: '1.2.3',
    publishedAt: '2026-11-07T12:44:47.000Z',
    channel: 'production',
    sourceCommit: 'abc123',
    releaseNotes: ['اصلاح خوانایی متن', 'بهبود نمایش نسخه'],
  });
  assert.equal(isValidReleaseMetadata(metadata), true);
});

test('allows internal-only releases with no public notes and validates concise user-facing notes', () => {
  const internalOnly = createReleaseMetadata({
    packageVersion: '1.0.0', previousMetadata: null, publishedAt: '2026-11-07T12:44:47Z',
    sourceCommit: 'a'.repeat(40), releaseNotes: [],
  });
  assert.deepEqual(internalOnly.releaseNotes, []);
  assert.throws(() => createReleaseMetadata({
    packageVersion: '1.0.0', previousMetadata: null, publishedAt: '2026-11-07T12:44:47Z',
    sourceCommit: 'a'.repeat(40), releaseNotes: Array(12).fill('تغییر'),
  }), /release_notes/);
});


test('supports the complete eleven-item replacement list and rejects a twelfth item', () => {
  const notes = Array.from({ length: 11 }, (_, index) => `تغییر ${index + 1}`);
  const metadata = createReleaseMetadata({
    packageVersion: '1.0.0', previousMetadata: null, publishedAt: '2026-11-07T12:44:47Z',
    sourceCommit: 'a'.repeat(40), releaseNotes: notes,
  });
  assert.deepEqual(metadata.releaseNotes, notes);
  assert.throws(() => createReleaseMetadata({
    packageVersion: '1.0.0', previousMetadata: null, publishedAt: '2026-11-07T12:44:47Z',
    sourceCommit: 'a'.repeat(40), releaseNotes: [...notes, 'تغییر ۱۲'],
  }), /release_notes/);
});

test('accepts preview metadata without inventing a release date', () => {
  assert.equal(isValidReleaseMetadata({
    version: '1.0.0',
    publishedAt: null,
    channel: 'preview',
  }), true);
  assert.equal(isValidReleaseMetadata({
    version: '1.0.0',
    publishedAt: null,
    channel: 'production',
  }), false);
});

test('formats the publication date with the Persian calendar and Tehran timezone', () => {
  assert.equal(formatPublishedAtFa('2026-11-07T12:44:47Z'), '۱۶ آبان ۱۴۰۵');
  assert.equal(formatPublishedAtFa('invalid'), '');
});

test('converts version digits to Persian numerals', () => {
  assert.equal(toPersianDigits('1.20.3'), '۱.۲۰.۳');
});
