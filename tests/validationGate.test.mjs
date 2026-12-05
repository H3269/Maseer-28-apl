import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const browserWorkflow = await fs.readFile(
  new URL('../.github/workflows/browser-regression.yml', import.meta.url),
  'utf8',
);

test('Android CI validates pull requests from a portable app root without publishing', () => {
  assert.match(browserWorkflow, /pull_request:/);
  assert.match(browserWorkflow, /npm run validate:content/);
  assert.match(browserWorkflow, /npm run validate:assistant-topics/);
  assert.match(browserWorkflow, /npm test/);
  assert.match(browserWorkflow, /npm run build/);
  assert.match(browserWorkflow, /PATH28_BASE_URL=http:\/\/127\.0\.0\.1:4173\//);
  assert.doesNotMatch(browserWorkflow, /Maseer28-V1|Maseer28\//);
  assert.doesNotMatch(browserWorkflow, /deploy-pages|github-pages|telegram-site|TELEGRAM_BOT_TOKEN/);
});

test('legacy GitHub Pages and Telegram publication workflows are absent from the Android repository', async () => {
  await assert.rejects(
    fs.access(new URL('../.github/workflows/deploy.yml', import.meta.url)),
    { code: 'ENOENT' },
  );
  await assert.rejects(
    fs.access(new URL('../.github/workflows/publish-tested-version.yml', import.meta.url)),
    { code: 'ENOENT' },
  );
});
