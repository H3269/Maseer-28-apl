import path from 'node:path';

// Explicit opt-in: only these existing non-modal regression scripts may skip
// the first-use release announcement. New browser tests default to the real
// modal flow until their intended behavior is deliberately classified here.
const RELEASE_ACKNOWLEDGEMENT_PRELOAD_TESTS = new Set([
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
]);

const REAL_MODAL_FLOW_TESTS = new Set([
  'copyright-modal.mjs',
  'release-notes-modal.mjs',
]);

export function getBrowserTestPolicy(filePath) {
  const fileName = path.basename(filePath);
  let timeoutMs = 300_000;

  if (fileName === 'daily-assistant-guidance.mjs') {
    timeoutMs = 900_000;
  } else if (
    fileName === 'reader-open-paths.mjs'
    || fileName === 'reader-reopen-five-books.mjs'
  ) {
    timeoutMs = 600_000;
  }

  const preloadReleaseAcknowledgement = RELEASE_ACKNOWLEDGEMENT_PRELOAD_TESTS.has(fileName);
  const classification = REAL_MODAL_FLOW_TESTS.has(fileName)
    ? 'real-modal-flow'
    : preloadReleaseAcknowledgement
      ? 'release-announcement-preloaded'
      : 'unclassified-real-modal-flow';

  return Object.freeze({
    fileName,
    timeoutMs,
    preloadReleaseAcknowledgement,
    classification,
  });
}
