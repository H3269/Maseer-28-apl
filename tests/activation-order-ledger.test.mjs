import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createOrderFingerprints, sealOrderLedger, openOrderLedger, recordOrReuseOrder } from '../scripts/activation-order-ledger.mjs';

const enc = randomBytes(32);
const mac = randomBytes(32);
const order = {
  installationId: 'a'.repeat(64),
  amount: '3000000',
  paidAt: '140509142356',
  cardLast4: '1234',
  trackingCode: 'TXN_ABC123',
};

function installFetchMock() {
  const previousFetch = globalThis.fetch;
  const stored = new Map();
  let sequence = 0;
  globalThis.fetch = async (url, options = {}) => {
    const key = String(url).split('?')[0];
    if (options.method === 'PUT') {
      const payload = JSON.parse(options.body);
      const current = stored.get(key);
      if (current && payload.sha !== current.sha) return new Response('{}', { status: 409 });
      if (!current && payload.sha) return new Response('{}', { status: 409 });
      sequence += 1;
      const sha = 'blob-' + sequence;
      stored.set(key, { content: payload.content, sha });
      return new Response(JSON.stringify({ content: { sha } }), { status: 201 });
    }
    const current = stored.get(key);
    if (!current) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify({
      encoding: 'base64',
      content: current.content,
      sha: current.sha,
    }), { status: 200 });
  };
  return {
    stored,
    restore() { globalThis.fetch = previousFetch; },
  };
}

test('encrypted order ledger round-trips without exposing its contents', () => {
  const value = { version: 1, orders: [{ orderId: 'x', activationCode: 'p28a4.secret' }] };
  const serialized = sealOrderLedger(value, enc);
  assert.match(serialized, /^P28OL1\./u);
  assert.equal(serialized.includes('secret'), false);
  assert.deepEqual(openOrderLedger(serialized, enc), value);
});

test('tampering and wrong encryption key are rejected', () => {
  const parts = sealOrderLedger({ version: 1, orders: [] }, enc).split('.');
  parts[3] = (parts[3][0] === 'A' ? 'B' : 'A') + parts[3].slice(1);
  assert.throws(() => openOrderLedger(parts.join('.'), enc));
  assert.throws(() => openOrderLedger(sealOrderLedger({ version: 1, orders: [] }, enc), randomBytes(32)));
});

test('payment fingerprint includes amount, payment time, card suffix and tracking reference', () => {
  const base = createOrderFingerprints(order, mac);
  assert.equal(base.paymentFingerprint, createOrderFingerprints({ ...order }, mac).paymentFingerprint);
  for (const change of [
    { paidAt: '140509142357' },
    { cardLast4: '9876' },
    { amount: '2000000' },
    { trackingCode: 'TXN_OTHER' },
  ]) {
    assert.notEqual(base.paymentFingerprint, createOrderFingerprints({ ...order, ...change }, mac).paymentFingerprint);
  }
});

test('bank tracking reference is optional while payment time and card suffix still distinguish orders', () => {
  const withoutReference = { ...order, trackingCode: '' };
  const base = createOrderFingerprints(withoutReference, mac);
  assert.equal(base.paymentFingerprint, createOrderFingerprints({ ...withoutReference }, mac).paymentFingerprint);
  assert.notEqual(base.paymentFingerprint, createOrderFingerprints({ ...withoutReference, paidAt: '140509142357' }, mac).paymentFingerprint);
  assert.notEqual(base.paymentFingerprint, createOrderFingerprints({ ...withoutReference, cardLast4: '9876' }, mac).paymentFingerprint);
});


test('existing version-1 order records are reused after fingerprint hardening', async () => {
  const mock = installFetchMock();
  try {
    const fingerprints = createOrderFingerprints(order, mac);
    const legacyIdentity = { version: 1, amount: order.amount, trackingCode: order.trackingCode.toUpperCase() };
    const legacyFingerprint = (await import('node:crypto')).createHmac('sha256', mac)
      .update(JSON.stringify(legacyIdentity)).digest('base64url');
    const shard = createHash('sha256').update(legacyFingerprint).digest('hex').slice(0, 2);
    const path = 'https://api.github.com/repos/owner/repo/contents/support/private/orders/' + shard + '.enc';
    const serialized = sealOrderLedger({
      version: 1,
      orders: [{
        orderId: 'legacy-order',
        paymentFingerprint: legacyFingerprint,
        installationFingerprint: fingerprints.installationFingerprint,
        status: 'issued',
        codeId: 'legacy-code-id',
        activationCode: 'p28a4.LEGACY.CODE',
        createdAt: '2026-12-01T10:00:00.000Z',
      }],
    }, enc);
    mock.stored.set(path, {
      content: Buffer.from(serialized, 'utf8').toString('base64'),
      sha: 'legacy-blob',
    });
    const result = await recordOrReuseOrder({
      activationCode: 'p28a4.NEW.CANDIDATE',
      order,
      encryptionKey: enc,
      hmacKey: mac,
      repo: 'owner/repo',
      token: 'test-token',
    });
    assert.equal(result.created, false);
    assert.equal(result.orderId, 'legacy-order');
    assert.equal(result.activationCode, 'p28a4.LEGACY.CODE');
  } finally {
    mock.restore();
  }
});

test('simultaneous duplicate submissions for the same installation reuse one committed code', async () => {
  const mock = installFetchMock();
  try {
    const common = { order, encryptionKey: enc, hmacKey: mac, repo: 'owner/repo', token: 'test-token' };
    const [first, second] = await Promise.all([
      recordOrReuseOrder({ ...common, activationCode: 'p28a4.A.A' }),
      recordOrReuseOrder({ ...common, activationCode: 'p28a4.B.B' }),
    ]);
    assert.equal(first.activationCode, second.activationCode);
    assert.equal(mock.stored.size, 1);
    const serialized = Buffer.from([...mock.stored.values()][0].content, 'base64').toString('utf8');
    assert.equal(openOrderLedger(serialized, enc).orders.length, 1);
  } finally {
    mock.restore();
  }
});

test('the same payment cannot be committed concurrently for two different installations', async () => {
  const mock = installFetchMock();
  try {
    const common = { encryptionKey: enc, hmacKey: mac, repo: 'owner/repo', token: 'test-token' };
    const results = await Promise.allSettled([
      recordOrReuseOrder({ ...common, order, activationCode: 'p28a4.A.A' }),
      recordOrReuseOrder({
        ...common,
        order: { ...order, installationId: 'b'.repeat(64) },
        activationCode: 'p28a4.B.B',
      }),
    ]);
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
    const rejected = results.find(x => x.status === 'rejected');
    assert.match(String(rejected.reason), /payment_already_used_for_different_installation/u);
    const serialized = Buffer.from([...mock.stored.values()][0].content, 'base64').toString('utf8');
    assert.equal(openOrderLedger(serialized, enc).orders.length, 1);
  } finally {
    mock.restore();
  }
});

test('concurrent distinct payments colliding into one shard do not overwrite each other', async () => {
  const mock = installFetchMock();
  try {
    const first = { ...order, trackingCode: 'TXN_SHARD_A' };
    const firstFp = createOrderFingerprints(first, mac).paymentFingerprint;
    const firstShard = createHash('sha256').update(firstFp).digest('hex').slice(0, 2);
    let second;
    for (let i = 0; i < 20000; i += 1) {
      const candidate = { ...order, trackingCode: 'TXN_SHARD_' + i };
      const fp = createOrderFingerprints(candidate, mac).paymentFingerprint;
      if (createHash('sha256').update(fp).digest('hex').slice(0, 2) === firstShard) {
        second = candidate;
        break;
      }
    }
    assert.ok(second, 'a second payment should be found in the same shard');
    const common = { encryptionKey: enc, hmacKey: mac, repo: 'owner/repo', token: 'test-token' };
    await Promise.all([
      recordOrReuseOrder({ ...common, order: first, activationCode: 'p28a4.A.A' }),
      recordOrReuseOrder({ ...common, order: second, activationCode: 'p28a4.B.B' }),
    ]);
    assert.equal(mock.stored.size, 1);
    const serialized = Buffer.from([...mock.stored.values()][0].content, 'base64').toString('utf8');
    assert.equal(openOrderLedger(serialized, enc).orders.length, 2);
  } finally {
    mock.restore();
  }
});

test('activation issuer logs never include the expanded installation identifier', () => {
  const source = readFileSync(new URL('../scripts/issue-activation-code.mjs', import.meta.url), 'utf8');
  assert.match(source, /Issued full-access activation code/u);
  assert.doesNotMatch(source, /installation \$\{targetId\}/u);
});


test('a different installation cannot reuse a paid order without support transfer approval', async () => {
  const mock = installFetchMock();
  try {
    const common = { encryptionKey: enc, hmacKey: mac, repo: 'owner/repo', token: 'test-token' };
    await recordOrReuseOrder({ ...common, order, activationCode: 'p28a4.A.A' });
    await assert.rejects(
      recordOrReuseOrder({
        ...common,
        order: { ...order, installationId: 'c'.repeat(64) },
        activationCode: 'p28a4.B.B',
      }),
      /payment_already_used_for_different_installation/u,
    );
  } finally {
    mock.restore();
  }
});

test('one support-authorized transfer rebinds the existing paid order and is idempotent', async () => {
  const mock = installFetchMock();
  try {
    const common = { encryptionKey: enc, hmacKey: mac, repo: 'owner/repo', token: 'test-token' };
    const first = await recordOrReuseOrder({ ...common, order, activationCode: 'p28a4.A.A' });
    const newOrder = { ...order, installationId: 'd'.repeat(64) };
    const transferred = await recordOrReuseOrder({
      ...common,
      order: newOrder,
      activationCode: 'p28a4.B.B',
      transferConfirmed: true,
      now: '2026-12-07T10:00:00.000Z',
    });
    assert.equal(transferred.created, false);
    assert.equal(transferred.transferred, true);
    assert.equal(transferred.orderId, first.orderId);
    assert.equal(transferred.activationCode, 'p28a4.B.B');

    const retry = await recordOrReuseOrder({
      ...common,
      order: newOrder,
      activationCode: 'p28a4.C.C',
      transferConfirmed: true,
    });
    assert.equal(retry.transferred, false);
    assert.equal(retry.activationCode, 'p28a4.B.B');

    const serialized = Buffer.from([...mock.stored.values()][0].content, 'base64').toString('utf8');
    const ledger = openOrderLedger(serialized, enc);
    assert.equal(ledger.orders.length, 1);
    assert.equal(ledger.orders[0].transferCount, 1);
    assert.equal(ledger.orders[0].previousInstallationFingerprint,
      createOrderFingerprints(order, mac).installationFingerprint);
    assert.equal(ledger.orders[0].installationFingerprint,
      createOrderFingerprints(newOrder, mac).installationFingerprint);
  } finally {
    mock.restore();
  }
});

test('a paid order cannot be transferred a second time', async () => {
  const mock = installFetchMock();
  try {
    const common = { encryptionKey: enc, hmacKey: mac, repo: 'owner/repo', token: 'test-token' };
    await recordOrReuseOrder({ ...common, order, activationCode: 'p28a4.A.A' });
    await recordOrReuseOrder({
      ...common,
      order: { ...order, installationId: 'e'.repeat(64) },
      activationCode: 'p28a4.B.B',
      transferConfirmed: true,
    });
    await assert.rejects(
      recordOrReuseOrder({
        ...common,
        order: { ...order, installationId: 'f'.repeat(64) },
        activationCode: 'p28a4.C.C',
        transferConfirmed: true,
      }),
      /payment_transfer_limit_reached/u,
    );
  } finally {
    mock.restore();
  }
});

test('concurrent transfer attempts to different new installations allow only one transfer', async () => {
  const mock = installFetchMock();
  try {
    const common = { encryptionKey: enc, hmacKey: mac, repo: 'owner/repo', token: 'test-token' };
    await recordOrReuseOrder({ ...common, order, activationCode: 'p28a4.A.A' });
    const attempts = await Promise.allSettled([
      recordOrReuseOrder({
        ...common,
        order: { ...order, installationId: '1'.repeat(64) },
        activationCode: 'p28a4.B.B',
        transferConfirmed: true,
      }),
      recordOrReuseOrder({
        ...common,
        order: { ...order, installationId: '2'.repeat(64) },
        activationCode: 'p28a4.C.C',
        transferConfirmed: true,
      }),
    ]);
    assert.equal(attempts.filter((item) => item.status === 'fulfilled').length, 1);
    assert.equal(attempts.filter((item) => item.status === 'rejected').length, 1);
    const rejected = attempts.find((item) => item.status === 'rejected');
    assert.match(String(rejected.reason), /payment_transfer_limit_reached/u);
    const serialized = Buffer.from([...mock.stored.values()][0].content, 'base64').toString('utf8');
    assert.equal(openOrderLedger(serialized, enc).orders[0].transferCount, 1);
  } finally {
    mock.restore();
  }
});


test('transfer approval cannot silently create a new order when no matching prior payment exists', async () => {
  const mock = installFetchMock();
  try {
    await assert.rejects(
      recordOrReuseOrder({
        activationCode: 'p28a4.A.A',
        order,
        encryptionKey: enc,
        hmacKey: mac,
        repo: 'owner/repo',
        token: 'test-token',
        transferConfirmed: true,
      }),
      /transfer_requested_but_existing_order_not_found/u,
    );
    assert.equal(mock.stored.size, 0);
  } finally {
    mock.restore();
  }
});
