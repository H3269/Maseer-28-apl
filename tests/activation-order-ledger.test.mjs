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

function installFetchMock() {
  const previousFetch = globalThis.fetch;
  const stored = new Map();
  let sequence = 0;
  globalThis.fetch = async (url, options = {}) => {
    const parsedUrl = new URL(String(url));
    const payload = options.method === 'PUT' ? JSON.parse(options.body) : null;
    const ref = payload?.branch || parsedUrl.searchParams.get('ref') || 'main';
    const key = parsedUrl.pathname + '?ref=' + ref;
    if (parsedUrl.pathname.endsWith('/contents/support/private/orders') && options.method !== 'PUT') {
      const prefix = parsedUrl.pathname + '/';
      const files = [...stored.keys()]
        .filter((item) => item.startsWith(prefix) && item.endsWith('?ref=' + ref))
        .map((item) => ({ type: 'file', name: item.slice(prefix.length, item.lastIndexOf('?ref=')) }));
      return new Response(JSON.stringify(files), { status: 200 });
    }
    if (options.method === 'PUT') {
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
      encoding: 'base64', content: current.content, sha: current.sha,
    }), { status: 200 });
  };
  return {
    stored,
    restore() { globalThis.fetch = previousFetch; },
  };
}

function common(order) {
  return {
    order, encryptionKey, hmacKey, repo: 'owner/repo', token: 'test-token',
  };
}


test('durable ledger reads and writes use the dedicated branch, not protected main', async () => {
  const mock = installFetchMock();
  try {
    await recordOrReuseOrder({
      ...common(newOrder()),
      createActivationCode: async () => 'p28a4.A.BRANCH',
    });
    const keys = [...mock.stored.keys()];
    assert.ok(keys.some((key) => key.endsWith('/support/private/orders/ledger.enc?ref=activation-ledger')));
    assert.equal(keys.some((key) => key.endsWith('/support/private/orders/ledger.enc?ref=main')), false);
  } finally {
    mock.restore();
  }
});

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
