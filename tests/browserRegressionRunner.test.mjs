import test from 'node:test';
import assert from 'node:assert/strict';
import { getBrowserTestPolicy } from '../scripts/lib/browserRegressionPolicy.js';

test('the two announcement-specific browser tests exercise the real first-run modal', () => {
  assert.equal(getBrowserTestPolicy('release-notes-modal.mjs').preloadReleaseAcknowledgement, false);
  assert.equal(getBrowserTestPolicy('copyright-modal.mjs').preloadReleaseAcknowledgement, false);
});

test('ordinary browser regression tests start from an acknowledged preview state', () => {
  for (const file of [
    'archive-export.mjs',
    'daily-assistant-guidance.mjs',
    'privacy-migration.mjs',
    't14-prepared-assistant.mjs',
  ]) {
    assert.equal(getBrowserTestPolicy(file).preloadReleaseAcknowledgement, true, file);
  }
});

test('long-running browser suites receive explicit bounded timeouts', () => {
  assert.equal(getBrowserTestPolicy('daily-assistant-guidance.mjs').timeoutMs, 900_000);
  assert.equal(getBrowserTestPolicy('reader-open-paths.mjs').timeoutMs, 600_000);
  assert.equal(getBrowserTestPolicy('reader-reopen-five-books.mjs').timeoutMs, 600_000);
  assert.equal(getBrowserTestPolicy('archive-export.mjs').timeoutMs, 300_000);
});
