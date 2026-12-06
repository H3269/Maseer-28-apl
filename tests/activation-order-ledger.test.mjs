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

test('missing payment reference is rejected because duplicate prevention would be ambiguous', () => {
  assert.throws(
    () => createOrderFingerprints({ ...order, trackingCode: '' }, mac),
    /payment_tracking_code_required_for_duplicate_protection/u,
  );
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
