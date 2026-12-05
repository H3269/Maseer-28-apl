import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUpgradeSmsBody, compactInstallationIdForSms, countSmsSegments } from '../src/features/access/upgradeSms.js';

test('installation ID is losslessly compacted from 64 hex to 43 Base64URL chars', () => {
  const original = '0123456789abcdef'.repeat(4);
  const compact = compactInstallationIdForSms(original);
  assert.equal(compact.length, 43);
  assert.equal(Buffer.from(compact, 'base64url').toString('hex'), original);
  assert.equal(compactInstallationIdForSms('invalid'), '');
});

test('upgrade request SMS contains all public/payment fields in one GSM-7 part', () => {
  const body = buildUpgradeSmsBody({
    installationId: 'a'.repeat(64),
    contentAgreementPublicKey: 'A'.repeat(44),
    amount: '۲۰۰۰۰۰۰',
    paidAt: '۱۴۰۵/۰۹/۱۱ - ۱۴:۳۰',
    payerCardLast4: '۱۲۳۴',
    trackingCode: 'TXN-012345678901234567890123',
  });
  assert.match(body, /^P28R2:[A-Za-z0-9_-]{43}:[A-Za-z0-9_-]{44}:2000000:140509111430:1234:/u);
  assert.equal(body.length, 145);
  assert.equal(countSmsSegments(body), 1);
  assert.ok(!body.toLowerCase().includes('private'));
});

test('upgrade request SMS rejects missing or malformed device data and payment fields', () => {
  const common = {
    installationId: 'a'.repeat(64),
    contentAgreementPublicKey: 'A'.repeat(44),
    amount: '2000000',
    paidAt: '1405/09/11-14:30',
    payerCardLast4: '1234',
  };
  assert.equal(buildUpgradeSmsBody({ ...common, contentAgreementPublicKey: 'short' }), '');
  assert.equal(buildUpgradeSmsBody({ ...common, installationId: 'bad' }), '');
  assert.equal(buildUpgradeSmsBody({ ...common, paidAt: '۱۴۰۵/۰۹/۱۱' }), '');
  assert.equal(buildUpgradeSmsBody({ ...common, payerCardLast4: '12' }), '');
});

test('SMS segment counter accounts for GSM extension characters and Unicode', () => {
  assert.equal(countSmsSegments('A'.repeat(160)), 1);
  assert.equal(countSmsSegments('A'.repeat(161)), 2);
  assert.equal(countSmsSegments('^'.repeat(81)), 2);
  assert.equal(countSmsSegments('سلام'.repeat(18)), 2);
});
