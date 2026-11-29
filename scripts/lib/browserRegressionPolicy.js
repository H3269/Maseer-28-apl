import path from 'node:path';

const RELEASE_MODAL_TESTS = new Set([
  'release-notes-modal.mjs',
  'copyright-modal.mjs',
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

  return Object.freeze({
    fileName,
    timeoutMs,
    preloadReleaseAcknowledgement: !RELEASE_MODAL_TESTS.has(fileName),
  });
}
