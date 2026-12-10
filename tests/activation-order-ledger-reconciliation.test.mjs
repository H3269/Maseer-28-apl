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
