#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';

const outputPath = process.argv[2];
if (!outputPath) {
  console.error('Usage: node scripts/generate-activation-keypair.mjs /secure/offline/path/activation-private.pem');
  process.exit(2);
}
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicDer = publicKey.export({ type: 'spki', format: 'der' });
const publicRaw = publicDer.subarray(publicDer.length - 32);
writeFileSync(outputPath, privatePem, { mode: 0o600, flag: 'wx' });
console.log(`Public key (VITE_ACTIVATION_PUBLIC_KEY): ${publicRaw.toString('base64url')}`);
console.error(`Private key written to ${outputPath}. Keep it offline; never commit or upload it.`);
