import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { parseUpgradeSms } from '../scripts/parse-upgrade-sms.mjs';

function makeSms(overrides = {}) {
  const device = createECDH('prime256v1');
  device.generateKeys();
  const values = {
    compactInstallationId: Buffer.alloc(32, 7).toString('base64url'),
    contentAgreementPublicKey: device.getPublicKey(null, 'compressed').toString('base64url'),
    amount: '2000000',
    paidAt: '140509142356',
    cardLast4: '1234',
    trackingCode: '1234',
    ...overrides,
  };
  return ['P28R2', values.compactInstallationId, values.contentAgreementPublicKey,
    values.amount, values.paidAt, values.cardLast4, values.trackingCode].join(':');
}

test('parses all P28R2 SMS fields and preserves the compact installation ID', () => {
  const parsed = parseUpgradeSms(makeSms());
  assert.equal(parsed.protocol, 'P28R2');
  assert.equal(parsed.compactInstallationId, Buffer.alloc(32, 7).toString('base64url'));
  assert.equal(parsed.amount, '2000000');
  assert.equal(parsed.paidAt, '140509142356');
  assert.equal(parsed.cardLast4, '1234');
  assert.equal(parsed.trackingCode, '1234');
  assert.equal(parsed.contentAgreementPublicKey.length, 44);
});

test('accepts an empty tracking code', () => {
  assert.equal(parseUpgradeSms(makeSms({ trackingCode: '' })).trackingCode, '');
});

test('rejects unknown protocol, extra fields, and multiline input', () => {
  assert.throws(() => parseUpgradeSms(makeSms().replace('P28R2', 'P28R1')), /unsupported_upgrade_sms_format/);
  assert.throws(() => parseUpgradeSms(makeSms() + ':extra'), /unsupported_upgrade_sms_format/);
  assert.throws(() => parseUpgradeSms(makeSms() + String.fromCharCode(10)), /upgrade_sms_must_be_one_line/);
  assert.throws(() => parseUpgradeSms(String.fromCharCode(10) + makeSms()), /upgrade_sms_must_be_one_line/);
});

test('rejects malformed or non-canonical installation IDs and public keys', () => {
  assert.throws(() => parseUpgradeSms(makeSms({ compactInstallationId: 'A'.repeat(42) })), /invalid_compact_installation_id/);
  assert.throws(() => parseUpgradeSms(makeSms({ contentAgreementPublicKey: 'A'.repeat(44) })), /device_public_key/);
});

test('rejects wrong payment amount and malformed payment fields', () => {
  assert.throws(() => parseUpgradeSms(makeSms({ amount: '1999000' })), /upgrade_payment_amount_mismatch/);
  assert.throws(() => parseUpgradeSms(makeSms({ paidAt: '140513252399' })), /invalid_payment_datetime/);
  assert.throws(() => parseUpgradeSms(makeSms({ cardLast4: '12A4' })), /invalid_card_last4/);
  assert.throws(() => parseUpgradeSms(makeSms({ trackingCode: 'x'.repeat(25) })), /invalid_payment_tracking_code/);
});
