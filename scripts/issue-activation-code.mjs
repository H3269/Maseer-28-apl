#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createPrivateKey, randomUUID, sign } from 'node:crypto';
import { createActivationPayload, serializeActivationPayload } from '../src/features/access/activationCode.js';

function readArg(name) {
  const prefix = `--${name}=`;
  const item = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return item ? item.slice(prefix.length) : '';
}

const privateKeyPath = readArg('private-key');
const targetId = readArg('target-id');
const expiresAt = readArg('expires-at') || null;
if (!privateKeyPath || !targetId) {
  console.error('Usage: node scripts/issue-activation-code.mjs --private-key=/secure/path/private.pem --target-id=INSTALLATION_ID [--expires-at=ISO_DATE]');
  process.exit(2);
}

const privateKey = createPrivateKey(readFileSync(privateKeyPath));
if (privateKey.asymmetricKeyType !== 'ed25519') {
  throw new TypeError('activation_private_key_must_be_ed25519');
}
const payload = createActivationPayload({
  targetId,
  codeId: randomUUID(),
  issuedAt: new Date().toISOString(),
  expiresAt,
});
const message = Buffer.from(serializeActivationPayload(payload), 'utf8');
const signature = sign(null, message, privateKey);
const code = `p28a1.${message.toString('base64url')}.${signature.toString('base64url')}`;
console.log(code);
console.error(`Issued full-access code for installation ${payload.targetId}; code ID ${payload.codeId}`);
