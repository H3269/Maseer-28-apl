#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';

const outputDirectory = process.argv[2];
if (!outputDirectory) throw new Error('output_directory_required');
fs.mkdirSync(outputDirectory, { recursive: true });
const privatePath = path.join(outputDirectory, 'ACTIVATION_PRIVATE_KEY_PEM.txt');
const publicPath = path.join(outputDirectory, 'VITE_ACTIVATION_PUBLIC_KEY.txt');
const setupPath = path.join(outputDirectory, 'SETUP.txt');
for (const file of [privatePath, publicPath, setupPath]) {
  if (fs.existsSync(file)) throw new Error('refusing_to_overwrite_existing_key_material');
}
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicDer = publicKey.export({ type: 'spki', format: 'der' });
const publicRaw = publicDer.subarray(publicDer.length - 32).toString('base64url');
fs.writeFileSync(privatePath, privatePem, { mode: 0o600, flag: 'wx' });
fs.writeFileSync(publicPath, publicRaw + '\n', { mode: 0o600, flag: 'wx' });
fs.writeFileSync(setupPath, [
  'New Path28 Ed25519 signing keypair only. Existing signing keys and the paid-content encryption key are unchanged.',
  '',
  'Store ACTIVATION_PRIVATE_KEY_PEM.txt as the new repository Actions secret ACTIVATION_PRIVATE_KEY_PEM only at the planned issuer-switch stage.',
  'Add VITE_ACTIVATION_PUBLIC_KEY.txt to the comma-separated repository Actions variable VITE_ACTIVATION_PUBLIC_KEYS before building the replacement APK.',
  'Do not change PAID_CONTENT_ENCRYPTION_KEY during signing-key rotation.',
  'Keep the old public key in VITE_ACTIVATION_PUBLIC_KEYS for as long as old permanent activation codes exist.',
  'Never commit or expose the private key.',
  '',
].join('\n'), { mode: 0o600, flag: 'wx' });
process.stdout.write('Generated a separate Ed25519 signing keypair. Public verification key: ' + publicRaw + '\n');
