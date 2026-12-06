import { createECDH } from 'node:crypto';

export const EXPECTED_UPGRADE_AMOUNT = '3000000';

function decodeCanonicalBase64Url(value, expectedLength, fieldName) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new TypeError(`invalid_${fieldName}`);
  }
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== expectedLength || bytes.toString('base64url') !== value) {
    throw new TypeError(`invalid_${fieldName}`);
  }
  return bytes;
}

/**
 * Parse and validate the exact P28R2 SMS emitted by the Android upgrade flow.
 * This validates structure and device-key encoding; it does not verify payment.
 */
export function parseUpgradeSms(rawMessage) {
  if (typeof rawMessage !== 'string') throw new TypeError('upgrade_sms_must_be_text');
  if (/[\r\n]/.test(rawMessage)) throw new TypeError('upgrade_sms_must_be_one_line');
  const message = rawMessage.trim();
  if (!message) throw new TypeError('upgrade_sms_must_be_one_line');

  const fields = message.split(':');
  if (fields.length !== 7 || fields[0] !== 'P28R2') {
    throw new TypeError('unsupported_upgrade_sms_format');
  }

  const [, compactInstallationId, contentAgreementPublicKey, amount, paidAt, cardLast4, trackingCode] = fields;
  decodeCanonicalBase64Url(compactInstallationId, 32, 'compact_installation_id');

  const publicKeyBytes = decodeCanonicalBase64Url(contentAgreementPublicKey, 33, 'device_public_key');
  if (publicKeyBytes[0] !== 2 && publicKeyBytes[0] !== 3) {
    throw new TypeError('device_public_key_must_be_compressed_p256');
  }
  try {
    const curve = createECDH('prime256v1');
    curve.setPublicKey(publicKeyBytes);
  } catch {
    throw new TypeError('device_public_key_is_not_a_valid_p256_point');
  }

  if (amount !== EXPECTED_UPGRADE_AMOUNT) throw new TypeError('upgrade_payment_amount_mismatch');
  if (!/^\d{12}$/.test(paidAt)) throw new TypeError('invalid_payment_datetime');
  const year = Number(paidAt.slice(0, 4));
  const month = Number(paidAt.slice(4, 6));
  const day = Number(paidAt.slice(6, 8));
  const hour = Number(paidAt.slice(8, 10));
  const minute = Number(paidAt.slice(10, 12));
  if (year < 1300 || year > 1600 || month < 1 || month > 12
    || day < 1 || day > 31 || hour > 23 || minute > 59) {
    throw new TypeError('invalid_payment_datetime');
  }
  if (!/^\d{4}$/.test(cardLast4)) throw new TypeError('invalid_card_last4');
  if (!/^[A-Za-z0-9_-]{0,24}$/.test(trackingCode)) throw new TypeError('invalid_payment_tracking_code');

  return Object.freeze({
    protocol: 'P28R2',
    compactInstallationId,
    contentAgreementPublicKey,
    amount,
    paidAt,
    cardLast4,
    trackingCode,
  });
}
