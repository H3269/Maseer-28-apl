import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const read = async (path) => fs.readFile(new URL(path, import.meta.url), 'utf8');
const [deployWorkflow, browserWorkflow, publishWorkflow, packageJson, integrityRunner] = await Promise.all([
  read('../.github/workflows/deploy.yml'),
  read('../.github/workflows/browser-regression.yml'),
  read('../.github/workflows/publish-tested-version.yml'),
  read('../package.json'),
  read('../scripts/run-integrity-gates.mjs'),
]);
const pkg = JSON.parse(packageJson);

test('all existing release paths use the same canonical integrity and browser gates', () => {
  for (const [name, workflow] of [
    ['Pages test deployment', deployWorkflow],
    ['PR browser regression', browserWorkflow],
    ['Telegram/Bale release preflight', publishWorkflow],
  ]) {
    assert.match(workflow, /npm run verify:integrity/, name);
    assert.match(workflow, /npm run test:browser/, name);
    assert.doesNotMatch(workflow, /xargs|printf '%s\\0'/, name);
  }
  assert.equal(pkg.scripts['verify:integrity'], 'node scripts/run-integrity-gates.mjs');
  assert.equal(pkg.scripts['test:browser'], 'node scripts/run-browser-regression.mjs');
  assert.equal(pkg.scripts['test:workers'], 'node --test --test-concurrency=1 tests/workers/assistantBootstrap.integration.mjs tests/workers/replayMarker.integration.mjs tests/workers/semanticConversation.integration.mjs');
  assert.match(integrityRunner, /args: \['run', 'test:workers'\]/);
});

test('test deployment cannot bypass the full integrity gate with a quick-test switch', () => {
  assert.match(deployWorkflow, /branches: \[main\]/);
  assert.doesNotMatch(deployWorkflow, /quick_test_deploy|\[quick-test\]/);
  assert.match(deployWorkflow, /Run canonical integrity gates/);
  assert.match(deployWorkflow, /Run canonical browser regression/);
});

test('Telegram publication validates the exact checked-out source before accessing destination credentials', () => {
  assert.match(publishWorkflow, /ref: \$\{\{ github\.sha \}\}/);
  const validationPosition = publishWorkflow.indexOf('Run canonical integrity gates on the exact release source');
  const destinationPosition = publishWorkflow.indexOf('Checkout Telegram repository');
  assert.ok(validationPosition >= 0 && destinationPosition > validationPosition);
  assert.match(publishWorkflow, /persist-credentials: false/);
  assert.match(publishWorkflow, /group: publish-path28-telegram-\\$\\{\\{ github\\.event_name == 'pull_request' && github\\.event\\.pull_request\\.number \\|\\| github\\.ref \\}\\}/);
  assert.match(publishWorkflow, /cancel-in-progress: \\$\\{\\{ github\\.event_name == 'pull_request' \\}\\}/);
  assert.match(publishWorkflow, /if: \$\{\{ needs\.validate-and-test\.result == 'success' && github\.event_name == 'workflow_dispatch' && inputs\.publish == 'publish' && github\.ref == 'refs\/heads\/main' \}\}/);
});

test('release browser runner is installed as a pinned, headless-only dependency', () => {
  assert.match(publishWorkflow, /playwright@1\.65\.1/);
  assert.match(publishWorkflow, /playwright install-deps chromium/);
  assert.match(publishWorkflow, /playwright install --only-shell chromium/);
  assert.match(publishWorkflow, /npm run test:browser/);
});

test('production artifact is checked against an explicit allowlist before publication', () => {
  assert.match(publishWorkflow, /Verify build output allowlist/);
  assert.match(publishWorkflow, /Unexpected build output entries/);
  assert.match(publishWorkflow, /Required build output entries missing/);
  assert.match(publishWorkflow, /dist\/sw\.js telegram-site\/sw\.js/);
  assert.match(publishWorkflow, /version\.json sw\.js/);
});
