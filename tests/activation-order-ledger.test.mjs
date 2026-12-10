import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import {
  createOrderFingerprints, sealOrderLedger, openOrderLedger, recordOrReuseOrder,
} from '../scripts/activation-order-ledger.mjs';

const encryptionKey = randomBytes(32);
const hmacKey = randomBytes(32);

function newDevice() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    installationId: randomBytes(32).toString('base64url'),
    contentAgreementPublicKey: ecdh.getPublicKey(null, 'compressed').toString('base64url'),
  };
}

function newOrder(device = newDevice(), overrides = {}) {
  return {
    ...device,
    amount: '3000000',
    paidAt: '140509142356',
    cardLast4: '1234',
    trackingCode: 'TXN_ABC123',
    ...overrides,
  };
}

function installFetchMock({ failDispatch = false, failCheck = false, failContext = false, failMerge = false, failGateCheck = false, delayedStatusVisibility = false } = {}) {
  const previousFetch = globalThis.fetch;
  const stored = new Map();
  const branchFiles = new Map();
  const branchCommits = new Map();
  const runs = [];
  const checkRuns = [];
  const statuses = [];
  let statusListReads = 0;
  let sequence = 0;
  let mainSha = 'main-base';
  let pullNumber = 0;
  const pullRequests = new Map();
  const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    const path = parsed.pathname.replace('/repos/owner/repo', '');
    const method = options.method || 'GET';
    const payload = options.body ? JSON.parse(options.body) : {};
    if (method === 'GET' && path === '/git/ref/heads/main') {
      return json({ object: { sha: mainSha } });
    }
    if (method === 'POST' && path === '/git/refs') {
      const branch = payload.ref.replace('refs/heads/', '');
      branchFiles.set(branch, new Map(stored));
      return json({ ref: payload.ref }, 201);
    }
    if (path.startsWith('/contents/')) {
      const filePath = path.slice('/contents/'.length);
      const ref = parsed.searchParams.get('ref') || 'main';
      const target = ref === 'main' ? stored : branchFiles.get(ref);
      if (filePath === 'support/private/orders' && method === 'GET') {
        const files = [...(target || new Map()).keys()]
          .filter((item) => item.startsWith(filePath + '/'))
          .map((item) => ({ type: 'file', name: item.slice((filePath + '/').length) }));
        return json(files);
      }
      if (method === 'GET') {
        const current = target?.get(filePath);
        if (!current) return json({}, 404);
        return json({ encoding: 'base64', content: current.content, sha: current.sha });
      }
      if (method === 'PUT') {
        const branch = payload.branch;
        const branchStore = branchFiles.get(branch);
        if (!branchStore) return json({}, 404);
        const current = branchStore.get(filePath);
        if ((current && payload.sha !== current.sha) || (!current && payload.sha)) {
          return json({}, 409);
        }
        sequence += 1;
        const blobSha = 'blob-' + sequence;
        const commitSha = 'commit-' + sequence;
        branchStore.set(filePath, { content: payload.content, sha: blobSha });
        branchCommits.set(branch, commitSha);
        return json({
          content: { sha: blobSha },
          commit: { sha: commitSha },
        }, current ? 200 : 201);
      }
    }
    if (method === 'POST' && path === '/pulls') {
      pullNumber += 1;
      const headSha = branchCommits.get(payload.head);
      pullRequests.set(pullNumber, {
        number: pullNumber, branch: payload.head, state: 'open', merged: false,
        head: { sha: headSha }, base: { ref: 'main', sha: mainSha },
        merge_commit_sha: 'a'.repeat(40),
      });
      // Reproduce a token-created PR run that has no executable jobs.
      runs.push({
        name: 'Full Browser Regression (No Deployment)',
        head_sha: headSha,
        event: 'pull_request',
        status: 'completed',
        conclusion: 'failure',
      });
      return json({ number: pullNumber }, 201);
    }
    if (method === 'POST' && path.startsWith('/actions/workflows/') && path.endsWith('/dispatches')) {
      if (failDispatch) return json({ message: 'workflow dispatch rejected' }, 403);
      const workflow = path.split('/').at(-2);
      const browser = workflow === 'browser-regression.yml';
      const headSha = branchCommits.get(payload.ref);
      if (!headSha) return json({ message: 'unknown dispatch ref' }, 404);
      runs.push({
        name: browser ? 'Full Browser Regression (No Deployment)' : 'Android Debug APK (No Deployment)',
        head_sha: headSha,
        event: 'workflow_dispatch',
        status: 'completed',
        conclusion: failCheck ? 'failure' : 'success',
      });
      checkRuns.push({
        name: browser ? 'browser-regression' : 'build-debug-apk',
        head_sha: headSha,
        status: 'completed',
        conclusion: failContext ? 'failure' : 'success',
      });
      return new Response(null, { status: 204 });
    }
    const pullIdText = path.startsWith('/pulls/') && !path.endsWith('/merge') ? path.slice(7) : '';
    if (/^\d+$/u.test(pullIdText) && method === 'GET') {
      const pull = pullRequests.get(Number(pullIdText));
      return pull ? json(pull) : json({}, 404);
    }
    if (method === 'POST' && path.startsWith('/statuses/')) {
      if (failGateCheck) return json({ message: 'status registration rejected' }, 403);
      const status = {
        sha: path.split('/')[2],
        state: payload.state,
        context: payload.context,
        description: payload.description,
        target_url: payload.target_url,
      };
      statuses.push(status);
      return json(status, 201);
    }
    if (method === 'GET' && path.startsWith('/commits/') && path.endsWith('/statuses')) {
      statusListReads += 1;
      const sha = path.split('/')[2];
      if (delayedStatusVisibility && statusListReads <= 2) return json([]);
      return json(statuses.filter((status) => status.sha === sha));
    }
    if (/^\d+$/u.test(pullIdText) && method === 'PATCH') {
      const pull = pullRequests.get(Number(pullIdText));
      if (!pull) return json({}, 404);
      pull.state = payload.state || pull.state;
      return json(pull);
    }
    if (method === 'GET' && path === '/actions/runs') {
      return json({ workflow_runs: runs });
    }
    if (method === 'GET' && /^\/commits\/[^/]+\/check-runs$/u.test(path)) {
      const sha = path.split('/')[2];
      return json({ check_runs: checkRuns.filter((check) => check.head_sha === sha) });
    }
    if (method === 'PUT' && /^\/pulls\/(\d+)\/merge$/u.test(path)) {
      const pullId = Number(path.match(/^\/pulls\/(\d+)\/merge$/u)[1]);
      const pull = pullRequests.get(pullId);
      if (!pull) return json({}, 404);
      const required = ['browser-regression', 'build-debug-apk'];
      if (required.some((name) => !statuses.some((status) =>
        status.sha === pull.head.sha && status.context === name && status.state === 'success'))) {
        return json({ message: '2 of 2 required status checks are expected' }, 405);
      }
      if (failMerge) return json({ message: 'protected branch rejected merge' }, 405);
      const branch = pull.branch;
      const next = branchFiles.get(branch);
      stored.clear();
      for (const [key, value] of next) stored.set(key, value);
      mainSha = 'merged-main-' + sequence;
      pull.state = 'closed';
      pull.merged = true;
      pull.merged_at = '2026-12-10T00:00:00Z';
      return json({ merged: true, sha: mainSha });
    }
    if (method === 'DELETE' && path.startsWith('/git/refs/heads/')) {
      const branch = path.slice('/git/refs/heads/'.length);
      branchFiles.delete(branch);
      branchCommits.delete(branch);
      return new Response(null, { status: 204 });
    }
    return json({}, 404);
  };
  return {
    stored, branchFiles, pullRequests, checkRuns, statuses,
    restore() { globalThis.fetch = previousFetch; },
  };
}

function common(order) {
  return {
    order, encryptionKey, hmacKey, repo: 'owner/repo', token: 'test-token',
  };
}

test('encrypted order ledger round-trips without exposing its contents', () => {
  const value = { version: 1, orders: [{ orderId: 'x', activationCode: 'p28a4.secret' }] };
  const serialized = sealOrderLedger(value, encryptionKey);
  assert.match(serialized, /^P28OL1\./u);
  assert.equal(serialized.includes('secret'), false);
  assert.deepEqual(openOrderLedger(serialized, encryptionKey), value);
});

test('payment and both device identifiers are fingerprinted', () => {
  const order = newOrder();
  const base = createOrderFingerprints(order, hmacKey);
  assert.notEqual(base.installationFingerprint,
    createOrderFingerprints({ ...order, installationId: newDevice().installationId }, hmacKey).installationFingerprint);
  assert.notEqual(base.devicePublicKeyFingerprint,
    createOrderFingerprints({ ...order, ...newDevice() }, hmacKey).devicePublicKeyFingerprint);
  assert.notEqual(base.paymentFingerprint,
    createOrderFingerprints({ ...order, paidAt: '140509142357' }, hmacKey).paymentFingerprint);
});

test('new payment creates a code even when transfer approval is checked', async () => {
  const mock = installFetchMock();
  try {
    let generated = 0;
    const result = await recordOrReuseOrder({
      ...common(newOrder()),
      transferConfirmed: true,
      createActivationCode: async () => { generated += 1; return 'p28a4.A.NEW'; },
    });
    assert.equal(result.created, true);
    assert.equal(result.transferred, false);
    assert.equal(generated, 1);
    assert.equal(mock.stored.size, 1);
    assert.deepEqual(
      mock.statuses.map((status) => status.context).sort(),
      ['browser-regression', 'build-debug-apk'],
    );
  } finally {
    mock.restore();
  }
});

test('an exact duplicate reuses the previous code without generating another code', async () => {
  const mock = installFetchMock();
  try {
    const order = newOrder();
    let generated = 0;
    const first = await recordOrReuseOrder({
      ...common(order),
      createActivationCode: async () => { generated += 1; return 'p28a4.A.FIRST'; },
    });
    const second = await recordOrReuseOrder({
      ...common(order),
      transferConfirmed: true,
      createActivationCode: async () => { generated += 1; return 'p28a4.B.SECOND'; },
    });
    assert.equal(first.activationCode, 'p28a4.A.FIRST');
    assert.equal(second.activationCode, first.activationCode);
    assert.equal(second.reused, true);
    assert.equal(generated, 1);
  } finally {
    mock.restore();
  }
});

test('transfer requires exact payment plus simultaneous installation and public-key changes', async () => {
  const mock = installFetchMock();
  try {
    const original = newOrder();
    await recordOrReuseOrder({
      ...common(original), createActivationCode: async () => 'p28a4.A.OLD',
    });
    const replacement = newOrder();
    replacement.amount = original.amount;
    replacement.paidAt = original.paidAt;
    replacement.cardLast4 = original.cardLast4;
    replacement.trackingCode = original.trackingCode;
    const moved = await recordOrReuseOrder({
      ...common(replacement),
      transferConfirmed: true,
      createActivationCode: async () => 'p28a4.B.NEW',
    });
    assert.equal(moved.transferred, true);
    assert.equal(moved.activationCode, 'p28a4.B.NEW');
    const retry = await recordOrReuseOrder({
      ...common(replacement),
      transferConfirmed: true,
      createActivationCode: async () => 'p28a4.C.UNUSED',
    });
    assert.equal(retry.reused, true);
    assert.equal(retry.activationCode, 'p28a4.B.NEW');
    await assert.rejects(recordOrReuseOrder({
      ...common(newOrder()),
      transferConfirmed: true,
      createActivationCode: async () => 'p28a4.D.THIRD',
    }), /payment_transfer_limit_reached/u);
  } finally {
    mock.restore();
  }
});

test('changing only one device identifier is rejected even with transfer approval', async () => {
  const mock = installFetchMock();
  try {
    const original = newOrder();
    await recordOrReuseOrder({
      ...common(original), createActivationCode: async () => 'p28a4.A.OLD',
    });
    const onlyInstallationChanged = { ...original, installationId: newDevice().installationId };
    await assert.rejects(recordOrReuseOrder({
      ...common(onlyInstallationChanged),
      transferConfirmed: true,
      createActivationCode: async () => 'p28a4.B.NO',
    }), /device_identity_partial_mismatch/u);
    const onlyPublicKeyChanged = { ...original, contentAgreementPublicKey: newDevice().contentAgreementPublicKey };
    await assert.rejects(recordOrReuseOrder({
      ...common(onlyPublicKeyChanged),
      transferConfirmed: true,
      createActivationCode: async () => 'p28a4.C.NO',
    }), /device_identity_partial_mismatch/u);
  } finally {
    mock.restore();
  }
});

test('same device cannot be registered against different payment details', async () => {
  const mock = installFetchMock();
  try {
    const original = newOrder();
    await recordOrReuseOrder({
      ...common(original), createActivationCode: async () => 'p28a4.A.OLD',
    });
    await assert.rejects(recordOrReuseOrder({
      ...common({ ...original, paidAt: '140509142357' }),
      createActivationCode: async () => 'p28a4.B.NO',
    }), /device_identity_already_registered_with_different_payment/u);
  } finally {
    mock.restore();
  }
});

test('same payment core with a different tracking code is treated as a conflict', async () => {
  const mock = installFetchMock();
  try {
    const original = newOrder();
    await recordOrReuseOrder({
      ...common(original), createActivationCode: async () => 'p28a4.A.OLD',
    });
    await assert.rejects(recordOrReuseOrder({
      ...common({ ...newOrder(), amount: original.amount, paidAt: original.paidAt,
        cardLast4: original.cardLast4, trackingCode: 'TXN_DIFFERENT' }),
      createActivationCode: async () => 'p28a4.B.NO',
    }), /payment_details_partially_match_existing_order/u);
  } finally {
    mock.restore();
  }
});

test('an exact duplicate does not overwrite the encrypted order ledger', async () => {
  const mock = installFetchMock();
  try {
    const order = newOrder();
    await recordOrReuseOrder({
      ...common(order), createActivationCode: async () => 'p28a4.A.OLD',
    });
    const before = [...mock.stored.values()][0].content;
    await recordOrReuseOrder({
      ...common(order), createActivationCode: async () => 'p28a4.B.UNUSED',
    });
    const after = [...mock.stored.values()][0].content;
    assert.equal(after, before);
  } finally {
    mock.restore();
  }
});


test('required commit statuses are published on the PR head after workflow_dispatch checks pass', async () => {
  const mock = installFetchMock();
  try {
    const result = await recordOrReuseOrder({
      ...common(newOrder()),
      createActivationCode: async () => 'p28a4.A.STATUS',
    });
    assert.equal(result.created, true);
    assert.equal(mock.stored.size, 1);
    assert.equal([...mock.pullRequests.values()][0].merged, true);
    assert.deepEqual(
      mock.statuses.map((status) => status.context).sort(),
      ['browser-regression', 'build-debug-apk'],
    );
    assert.ok(mock.statuses.every((status) =>
      status.sha === [...mock.pullRequests.values()][0].head.sha && status.state === 'success'));
  } finally {
    mock.restore();
  }
});

test('waits for GitHub commit statuses to become visible after successful publication', async () => {
  const mock = installFetchMock({ delayedStatusVisibility: true });
  try {
    const result = await recordOrReuseOrder({
      ...common(newOrder()),
      createActivationCode: async () => 'p28a4.A.EVENTUAL',
    });
    assert.equal(result.created, true);
    assert.equal(mock.stored.size, 1);
    assert.equal([...mock.pullRequests.values()][0].merged, true);
    assert.ok(mock.statuses.length === 2);
  } finally {
    mock.restore();
  }
});

test('failure to publish a required commit status prevents ledger merge', async () => {
  const mock = installFetchMock({ failGateCheck: true });
  try {
    await assert.rejects(recordOrReuseOrder({
      ...common(newOrder()),
      createActivationCode: async () => 'p28a4.A.NO_STATUS',
    }), /order_ledger_required_status_registration_failed_http_403/u);
    assert.equal(mock.stored.size, 0);
    assert.equal([...mock.pullRequests.values()][0].state, 'closed');
    assert.equal(mock.branchFiles.size, 0);
  } finally {
    mock.restore();
  }
});

test('a rejected required workflow dispatch closes its PR and deletes the temporary branch', async () => {
  const mock = installFetchMock({ failDispatch: true });
  try {
    await assert.rejects(recordOrReuseOrder({
      ...common(newOrder()),
      createActivationCode: async () => 'p28a4.A.FAIL',
    }), /order_ledger_required_check_dispatch_failed_http_403/u);
    assert.equal(mock.stored.size, 0);
    assert.equal(mock.pullRequests.size, 1);
    assert.equal([...mock.pullRequests.values()][0].state, 'closed');
    assert.equal(mock.branchFiles.size, 0);
  } finally {
    mock.restore();
  }
});

test('a rejected protected-main merge preserves GitHub diagnostics and the PR for inspection', async () => {
  const mock = installFetchMock({ failMerge: true });
  try {
    await assert.rejects(recordOrReuseOrder({
      ...common(newOrder()),
      createActivationCode: async () => 'p28a4.A.FAIL',
    }), /order_ledger_protected_main_merge_failed_http_405:protected branch rejected merge/u);
    assert.equal(mock.stored.size, 0);
    assert.equal(mock.pullRequests.size, 1);
    assert.equal([...mock.pullRequests.values()][0].state, 'open');
    assert.equal(mock.branchFiles.size, 1);
  } finally {
    mock.restore();
  }
});


test('a failed required check closes its PR and deletes the temporary branch', async () => {
  const mock = installFetchMock({ failCheck: true });
  try {
    await assert.rejects(recordOrReuseOrder({
      ...common(newOrder()),
      createActivationCode: async () => 'p28a4.A.FAIL',
    }), /order_ledger_required_checks_failed/u);
    assert.equal(mock.stored.size, 0);
    assert.equal(mock.pullRequests.size, 1);
    assert.equal([...mock.pullRequests.values()][0].state, 'closed');
    assert.equal(mock.branchFiles.size, 0);
  } finally {
    mock.restore();
  }
});


test('a failed protected-main check context prevents ledger merge and cleans up', async () => {
  const mock = installFetchMock({ failContext: true });
  try {
    await assert.rejects(recordOrReuseOrder({
      ...common(newOrder()),
      createActivationCode: async () => 'p28a4.A.FAIL',
    }), /order_ledger_required_contexts_failed/u);
    assert.equal(mock.stored.size, 0);
    assert.equal(mock.pullRequests.size, 1);
    assert.equal([...mock.pullRequests.values()][0].state, 'closed');
    assert.equal(mock.branchFiles.size, 0);
  } finally {
    mock.restore();
  }
});
