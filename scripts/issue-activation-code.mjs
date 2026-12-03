#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { constants, createPrivateKey, createPublicKey, publicEncrypt, randomUUID, sign } from 'node:crypto';
import { createActivationPayload, serializeActivationPayload, encodeActivationCodeV3 } from '../src/features/access/activationCode.js';

function readArg(name) {
  const prefix = `--${name}=`;
  const item = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return item ? item.slice(prefix.length) : '';
}

const privateKeyPath = readArg('private-key');
const targetId = readArg('target-id');
const expiresAt = readArg('expires-at') || null;
const contentPublicKey = readArg('content-public-key');
const contentKeyEncoded = process.env.PAID_CONTENT_ENCRYPTION_KEY || '';
if (!privateKeyPath || !targetId || !contentPublicKey || !contentKeyEncoded) {
  console.error('Usage: PAID_CONTENT_ENCRYPTION_KEY=<base64url-32-byte-key> node scripts/issue-activation-code.mjs --private-key=/secure/path/private.pem --target-id=INSTALLATION_ID --content-public-key=BASE64URL_SPKI [--expires-at=ISO_DATE]');
  process.exit(2);
}

const privateKey = createPrivateKey(readFileSync(privateKeyPath));
if (privateKey.asymmetricKeyType !== 'ed25519') {
  throw new TypeError('activation_private_key_must_be_ed25519');
}
const contentKey = Buffer.from(contentKeyEncoded, 'base64url');
if (contentKey.length !== 32) throw new TypeError('paid_content_encryption_key_must_be_32_bytes_base64url');
const devicePublicKey = createPublicKey({
  key: Buffer.from(contentPublicKey, 'base64url'),
  format: 'der',
  type: 'spki',
});
if (devicePublicKey.asymmetricKeyType !== 'rsa' || devicePublicKey.asymmetricKeyDetails?.modulusLength !== 2048) {
  throw new TypeError('device_content_public_key_must_be_rsa_2048');
}
const wrappedContentKey = publicEncrypt({
  key: devicePublicKey,
  padding: constants.RSA_PKCS1_OAEP_PADDING,
  oaepHash: 'sha256',
}, contentKey).toString('base64url');
const payload = createActivationPayload({
  targetId,
  codeId: randomUUID(),
  issuedAt: new Date().toISOString(),
  expiresAt,
  wrappedContentKey,
});
const message = Buffer.from(serializeActivationPayload(payload), 'utf8');
const signature = sign(null, message, privateKey);
const code = encodeActivationCodeV3(message, signature);
console.log(code);
console.error(`Issued full-access code for installation ${payload.targetId}; code ID ${payload.codeId}`);
