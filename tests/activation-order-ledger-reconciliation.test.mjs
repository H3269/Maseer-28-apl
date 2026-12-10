import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileOrderLedgers } from '../scripts/reconcile-activation-order-ledger.mjs';

function order(id, overrides = {}) {
  return {
    orderId: id,
    paymentFingerprint: 'payment-' + id,
    paymentCoreFingerprint: 'payment-core-' + id,
    trackingFingerprint: 'tracking-' + id,
    installationFingerprint: 'installation-' + id,
    devicePublicKeyFingerprint: 'device-' + id,
    activationCode: 'p28a4.' + id + '.CODE',
    transferCount: 0,
    status: 'issued',
    ...overrides,
  };
}

function snapshot(source, ...orders) {
  return { source, ledger: { version: 1, orders } };
}

test('reconciliation unions independent orders and collapses exact copies', () => {
  const first = order('one');
  const second = order('two');
  const result = reconcileOrderLedgers([
    snapshot('main', first),
    snapshot('PR-27', first, second),
    snapshot('PR-29', second),
  ]);
  assert.equal(result.uniqueOrders, 2);
  assert.equal(result.sourceRecords, 4);
  assert.equal(result.exactDuplicates, 2);
  assert.deepEqual(result.ledger.orders, [first, second]);
});

test('reconciliation stops when one order ID has divergent versions', () => {
  const first = order('one');
  const changed = order('one', { activationCode: 'p28a4.changed.CODE' });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', first), snapshot('PR-27', changed)]),
    /reconciliation_same_order_has_conflicting_versions/u,
  );
});

test('reconciliation stops when distinct records reuse a payment fingerprint', () => {
  const first = order('one');
  const second = order('two', { paymentFingerprint: first.paymentFingerprint });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', first), snapshot('PR-27', second)]),
    /reconciliation_payment_fingerprint_conflict/u,
  );
});

test('reconciliation stops when distinct records reuse a payment core', () => {
  const first = order('one');
  const second = order('two', { paymentCoreFingerprint: first.paymentCoreFingerprint });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', first), snapshot('PR-27', second)]),
    /reconciliation_payment_core_fingerprint_conflict/u,
  );
});

test('reconciliation stops when distinct records reuse a device identity', () => {
  const first = order('one');
  const second = order('two', { installationFingerprint: first.installationFingerprint });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', first), snapshot('PR-27', second)]),
    /reconciliation_device_installation_conflict/u,
  );
});

test('reconciliation reserves the previous device identities of transferred orders', () => {
  const transferred = order('one', {
    installationFingerprint: 'new-installation',
    devicePublicKeyFingerprint: 'new-device',
    previousInstallationFingerprint: 'old-installation',
    previousDevicePublicKeyFingerprint: 'old-device',
    transferCount: 1,
    transferredAt: '2026-12-10T00:00:00.000Z',
  });
  const other = order('two', { installationFingerprint: 'old-installation' });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', transferred), snapshot('PR-27', other)]),
    /reconciliation_device_installation_conflict/u,
  );
});

test('reconciliation rejects malformed ledger sources', () => {
  assert.throws(
    () => reconcileOrderLedgers([{ source: 'broken', ledger: { version: 2, orders: [] } }, snapshot('main')]),
    /reconciliation_source_ledger_schema_invalid/u,
  );
});


test('reconciliation rejects records without a payment fingerprint', () => {
  const broken = order('one', { paymentFingerprint: undefined });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', broken), snapshot('PR-27')]),
    /reconciliation_order_paymentFingerprint_missing/u,
  );
});

test('reconciliation rejects records without an installation fingerprint', () => {
  const broken = order('one', { installationFingerprint: '' });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', broken), snapshot('PR-27')]),
    /reconciliation_order_installationFingerprint_missing/u,
  );
});

test('reconciliation rejects records without a recoverable activation code', () => {
  const broken = order('one', { activationCode: '' });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', broken), snapshot('PR-27')]),
    /reconciliation_order_activationCode_missing/u,
  );
});

test('reconciliation rejects missing stable identity components for legacy records', () => {
  const broken = order('one', { orderId: undefined, installationFingerprint: '' });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', broken), snapshot('PR-27')]),
    /reconciliation_order_installationFingerprint_missing/u,
  );
});

test('reconciliation rejects negative, fractional, and repeated-transfer counters', () => {
  for (const transferCount of [-1, 0.5, 2, Number.MAX_SAFE_INTEGER + 1]) {
    const broken = order('one', { transferCount });
    assert.throws(
      () => reconcileOrderLedgers([snapshot('main', broken), snapshot('PR-27')]),
      /reconciliation_order_transfer_count_invalid/u,
    );
  }
});

test('reconciliation rejects one-sided or inconsistent transfer history', () => {
  const oneSided = order('one', {
    transferCount: 1,
    previousInstallationFingerprint: 'old-installation',
    transferredAt: '2026-12-10T00:00:00.000Z',
  });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', oneSided), snapshot('PR-27')]),
    /reconciliation_order_transfer_history_inconsistent/u,
  );
  const missingHistory = order('two', { transferCount: 1, transferredAt: '2026-12-10T00:00:00.000Z' });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', missingHistory), snapshot('PR-27')]),
    /reconciliation_order_transfer_history_inconsistent/u,
  );
});

test('reconciliation rejects transferred records missing their current key or timestamp', () => {
  const broken = order('one', {
    devicePublicKeyFingerprint: undefined,
    previousInstallationFingerprint: 'old-installation',
    previousDevicePublicKeyFingerprint: 'old-device',
    transferCount: 1,
    transferredAt: '2026-12-10T00:00:00.000Z',
  });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', broken), snapshot('PR-27')]),
    /reconciliation_order_transfer_record_incomplete/u,
  );
});

test('reconciliation rejects unsupported record status and malformed optional fields', () => {
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', order('one', { status: 'revoked' })), snapshot('PR-27')]),
    /reconciliation_order_status_invalid/u,
  );
  assert.throws(
    () => reconcileOrderLedgers([snapshot('main', order('two', { trackingFingerprint: 42 })), snapshot('PR-27')]),
    /reconciliation_order_trackingFingerprint_invalid/u,
  );
});

test('reconciliation accepts a structurally complete one-time transfer record', () => {
  const transferred = order('one', {
    installationFingerprint: 'new-installation',
    devicePublicKeyFingerprint: 'new-device',
    previousInstallationFingerprint: 'old-installation',
    previousDevicePublicKeyFingerprint: 'old-device',
    transferCount: 1,
    transferredAt: '2026-12-10T00:00:00.000Z',
  });
  const result = reconcileOrderLedgers([snapshot('main', transferred), snapshot('PR-27')]);
  assert.equal(result.uniqueOrders, 1);
  assert.equal(result.ledger.orders[0].transferCount, 1);
});


test('payment conflict diagnostics compare records without exposing sensitive values', () => {
  const first = order('one', {
    activationCode: 'SECRET-CODE-A',
    installationFingerprint: 'SECRET-INSTALL-A',
    devicePublicKeyFingerprint: 'SECRET-DEVICE-A',
    paymentCoreFingerprint: 'SECRET-PAYMENT-CORE',
    trackingFingerprint: 'SECRET-TRACKING',
  });
  const second = order('two', {
    paymentFingerprint: first.paymentFingerprint,
    activationCode: 'SECRET-CODE-B',
    installationFingerprint: 'SECRET-INSTALL-B',
    devicePublicKeyFingerprint: 'SECRET-DEVICE-B',
    paymentCoreFingerprint: 'SECRET-PAYMENT-CORE',
    trackingFingerprint: 'SECRET-TRACKING',
  });
  assert.throws(
    () => reconcileOrderLedgers([snapshot('PR-27', first), snapshot('PR-29', second)]),
    (error) => {
      assert.match(error.message, /conflict_between_PR-27_and_PR-29/u);
      assert.match(error.message, /orderId_different/u);
      assert.match(error.message, /activationCode_different/u);
      assert.match(error.message, /installationFingerprint_different/u);
      assert.match(error.message, /devicePublicKeyFingerprint_different/u);
      assert.match(error.message, /paymentCoreFingerprint_same/u);
      assert.match(error.message, /trackingFingerprint_same/u);
      assert.doesNotMatch(error.message, /SECRET-/u);
      return true;
    },
  );
});
