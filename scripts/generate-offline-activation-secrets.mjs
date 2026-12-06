#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPairSync, randomBytes } from 'node:crypto';

const outputDirectory = process.argv[2];
if (!outputDirectory) throw new Error('output_directory_required');
fs.mkdirSync(outputDirectory, { recursive: true });
for (const name of ['ACTIVATION_PRIVATE_KEY_PEM.txt', 'PAID_CONTENT_ENCRYPTION_KEY.txt', 'VITE_ACTIVATION_PUBLIC_KEY.txt', 'SETUP.txt']) {
  if (fs.existsSync(path.join(outputDirectory, name))) throw new Error('refusing_to_overwrite_existing_key_material');
}
const privatePath = path.join(outputDirectory, 'ACTIVATION_PRIVATE_KEY_PEM.txt');
const contentKeyPath = path.join(outputDirectory, 'PAID_CONTENT_ENCRYPTION_KEY.txt');
const publicPath = path.join(outputDirectory, 'VITE_ACTIVATION_PUBLIC_KEY.txt');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicDer = publicKey.export({ type: 'spki', format: 'der' });
const publicRaw = publicDer.subarray(publicDer.length - 32).toString('base64url');
const contentKey = randomBytes(32).toString('base64url');
fs.writeFileSync(privatePath, privatePem, { mode: 0o600, flag: 'wx' });
fs.writeFileSync(contentKeyPath, contentKey + '\n', { mode: 0o600, flag: 'wx' });
fs.writeFileSync(publicPath, publicRaw + '\n', { mode: 0o600, flag: 'wx' });
fs.writeFileSync(path.join(outputDirectory, 'SETUP.txt'), [
  'One-time Path28 Android offline activation key setup.',
  '',
  'Add ACTIVATION_PRIVATE_KEY_PEM.txt as repository Actions secret: ACTIVATION_PRIVATE_KEY_PEM.',
  'Add PAID_CONTENT_ENCRYPTION_KEY.txt as repository Actions secret: PAID_CONTENT_ENCRYPTION_KEY.',
  'Add VITE_ACTIVATION_PUBLIC_KEY.txt as repository Actions variable: VITE_ACTIVATION_PUBLIC_KEY.',
  '',
  'Do not commit these files. Keep the two secret values private. This is a separate new keypair; it does not replace or revoke any existing key. Add the public key to VITE_ACTIVATION_PUBLIC_KEYS and build/test an APK before switching the issuer to the new private key.',
  '',
].join('\n'), { mode: 0o600, flag: 'wx' });
process.stdout.write('Generated one Ed25519 signing keypair and one 256-bit paid-content key. Public verification key: ' + publicRaw + '\n');
