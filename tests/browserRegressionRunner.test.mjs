import test from 'node:test';
import assert from 'node:assert/strict';
import { getBrowserTestPolicy } from '../scripts/lib/browserRegressionPolicy.js';

test('the two announcement-specific browser tests exercise the real first-run modal', () => {
  assert.equal(getBrowserTestPolicy('release-notes-modal.mjs').preloadReleaseAcknowledgement, false);
  assert.equal(getBrowserTestPolicy('copyright-modal.mjs').preloadReleaseAcknowledgement, false);
});

test('only explicitly listed ordinary browser tests bypass the release announcement', () => {
  for (const file of [
    'archive-export.mjs',
    'daily-assistant-guidance.mjs',
    'daily-safety-gate.mjs',
    'emotional-dependency-assistant.mjs',
    'feedback-score-bubble.mjs',
    'global-assistant-launcher.mjs',
    'invalid-path-recovery.mjs',
    'offline-first-recovery.mjs',
    'privacy-migration.mjs',
    'reader-layout-parity.mjs',
    'reader-open-paths.mjs',
    'reader-open-recommendation.mjs',
    'reader-reopen-five-books.mjs',
    'startup-performance.mjs',
    't01-safety-card.mjs',
    't05-jealousy-package.mjs',
    't10-live-assistant.mjs',
    't10-sleep-package.mjs',
    't12-boundaries-package.mjs',
    't14-prepared-assistant.mjs',
  ]) {
    assert.equal(getBrowserTestPolicy(file).preloadReleaseAcknowledgement, true, file);
  }
});

test('new or unclassified browser tests keep the real first-use modal by default', () => {
  const policy = getBrowserTestPolicy('future-modal-regression.mjs');
  assert.equal(policy.preloadReleaseAcknowledgement, false);
  assert.equal(policy.classification, 'unclassified-real-modal-flow');
});

test('long-running browser suites receive explicit bounded timeouts', () => {
  assert.equal(getBrowserTestPolicy('daily-assistant-guidance.mjs').timeoutMs, 900_000);
  assert.equal(getBrowserTestPolicy('reader-open-paths.mjs').timeoutMs, 600_000);
  assert.equal(getBrowserTestPolicy('reader-reopen-five-books.mjs').timeoutMs, 600_000);
  assert.equal(getBrowserTestPolicy('archive-export.mjs').timeoutMs, 300_000);
});
