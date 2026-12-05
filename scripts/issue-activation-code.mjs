#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createPrivateKey, createPublicKey, randomUUID, sign } from 'node:crypto';
import { wrapContentKeyForDevice, wrapContentKeyForDeviceV4 } from './device-content-key-envelope.mjs';
import { createActivationPayload, serializeActivationPayload, encodeActivationCodeV3, encodeActivationCodeV4 } from '../src/features/access/activationCode.js';

function readArg(name) {
  const prefix = `--${name}=`;
  const item = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return item ? item.slice(prefix.length) : '';
}

const privateKeyPath = readArg('private-key');
const rawTargetId = readArg('target-id');
function expandSmsInstallationId(value) {
  if (/^[a-f0-9]{64}$/i.test(value)) return value.toLowerCase(); // legacy full form
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) {
    throw new TypeError('target_id_must_be_64_hex_or_43_char_base64url');
  }
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== value) {
    throw new TypeError('invalid_compact_installation_id');
  }
  return bytes.toString('hex');
}
const targetId = rawTargetId ? expandSmsInstallationId(rawTargetId) : '';
const expiresAt = readArg('expires-at') || null;
const contentPublicKey = readArg('content-public-key');
const contentAgreementPublicKey = readArg('content-agreement-public-key');
const contentKeyEncoded = process.env.PAID_CONTENT_ENCRYPTION_KEY || '';
if (!privateKeyPath || !targetId || (!contentPublicKey && !contentAgreementPublicKey) || (contentPublicKey && contentAgreementPublicKey) || !contentKeyEncoded) {
  console.error('Usage: PAID_CONTENT_ENCRYPTION_KEY=<base64url-32-byte-key> node scripts/issue-activation-code.mjs --private-key=/secure/path/private.pem --target-id=INSTALLATION_ID_OR_SMS_COMPACT_ID (--content-agreement-public-key=BASE64URL_COMPRESSED_P256 | --content-public-key=BASE64URL_RSA_SPKI) [--expires-at=ISO_DATE]');
  process.exit(2);
}

const privateKey = createPrivateKey(readFileSync(privateKeyPath));
if (privateKey.asymmetricKeyType !== 'ed25519') {
  throw new TypeError('activation_private_key_must_be_ed25519');
}
const contentKey = Buffer.from(contentKeyEncoded, 'base64url');
if (contentKey.length !== 32) throw new TypeError('paid_content_encryption_key_must_be_32_bytes_base64url');
let code;
if (contentAgreementPublicKey) {
  const issuedAt = new Date();
  const payloadBytes = wrapContentKeyForDeviceV4({
    targetId,
    contentAgreementPublicKey,
    contentKey,
    issuedAt,
  });
  code = encodeActivationCodeV4(payloadBytes, sign(null, payloadBytes, privateKey));
} else {
  const devicePublicKey = createPublicKey({
    key: Buffer.from(contentPublicKey, 'base64url'),
    format: 'der',
    type: 'spki',
  });
  if (devicePublicKey.asymmetricKeyType !== 'rsa' || devicePublicKey.asymmetricKeyDetails?.modulusLength !== 2048) {
    throw new TypeError('device_content_public_key_must_be_rsa_2048');
  }
  const wrappedContentKey = wrapContentKeyForDevice(devicePublicKey, contentKey);
  const payload = createActivationPayload({
    targetId,
    codeId: randomUUID(),
    issuedAt: new Date().toISOString(),
    expiresAt,
    wrappedContentKey,
  });
  const message = Buffer.from(serializeActivationPayload(payload), 'utf8');
  code = encodeActivationCodeV3(message, sign(null, message, privateKey));
}
if (contentAgreementPublicKey && code.length > 306) throw new RangeError('compact_activation_code_exceeds_two_gsm7_parts');
console.log(code);
console.error(`Issued full-access code for installation ${targetId}; format ${contentAgreementPublicKey ? 'p28a4 compact P-256' : 'p28a3 legacy RSA'}; length ${code.length}`);
