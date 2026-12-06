import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const env = process.env;
const required = [
  'ANDROID_RELEASE_KEYSTORE_BASE64',
  'ANDROID_RELEASE_STORE_PASSWORD',
  'ANDROID_RELEASE_KEY_ALIAS',
  'ANDROID_RELEASE_KEY_PASSWORD',
  'ANDROID_RELEASE_CERT_SHA256',
];
for (const name of required) {
  if (!env[name]) throw new Error(`${name} is required for production signing.`);
}

const encoded = env.ANDROID_RELEASE_KEYSTORE_BASE64.replace(/\s+/g, '');
if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
  throw new Error('ANDROID_RELEASE_KEYSTORE_BASE64 must be standard base64.');
}
const keystore = Buffer.from(encoded, 'base64');
if (keystore.length < 1024) throw new Error('Decoded Android release keystore is unexpectedly small.');

const keystorePath = path.join(root, 'android/app/path28-release.p12');
const gradlePath = path.join(root, 'android/app/build.gradle');
const packagePath = path.join(root, 'package.json');
if (!fs.existsSync(gradlePath)) throw new Error('Generated Android app/build.gradle is missing.');
fs.writeFileSync(keystorePath, keystore, { mode: 0o600 });

const listed = spawnSync('keytool', [
  '-list', '-v', '-keystore', keystorePath,
  '-storepass:env', 'ANDROID_RELEASE_STORE_PASSWORD',
  '-alias', env.ANDROID_RELEASE_KEY_ALIAS,
], { cwd: root, env, encoding: 'utf8' });
if (listed.status !== 0 || !/Entry type:\s*PrivateKeyEntry/i.test(listed.stdout)) {
  fs.rmSync(keystorePath, { force: true });
  throw new Error('Release keystore, store password, or alias is invalid; a PrivateKeyEntry is required.');
}
const actualFingerprint = listed.stdout.match(/^\s*SHA256:\s*([A-F0-9:]+)$/im)?.[1]?.replace(/:/g, '').toLowerCase();
const expectedFingerprint = env.ANDROID_RELEASE_CERT_SHA256.replace(/[^a-fA-F0-9]/g, '').toLowerCase();
if (!actualFingerprint || !/^[a-f0-9]{64}$/.test(expectedFingerprint) || actualFingerprint !== expectedFingerprint) {
  fs.rmSync(keystorePath, { force: true });
  throw new Error('Release certificate fingerprint does not match ANDROID_RELEASE_CERT_SHA256.');
}

const runNumber = Number(env.GITHUB_RUN_NUMBER || '0');
if (!Number.isSafeInteger(runNumber) || runNumber < 1) {
  throw new Error('GITHUB_RUN_NUMBER must be a positive integer.');
}
const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
let gradle = fs.readFileSync(gradlePath, 'utf8');
if (!/android\s*\{/.test(gradle)) throw new Error('Android Gradle configuration block was not found.');
if (!/versionCode\s+\d+/.test(gradle)) throw new Error('Android versionCode setting was not found.');
gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${runNumber}`);
if (/versionName\s+["'][^"']*["']/.test(gradle)) {
  gradle = gradle.replace(/versionName\s+["'][^"']*["']/, `versionName "${packageJson.version}"`);
}
if (/signingConfigs\s*\{[\s\S]*?release\s*\{/.test(gradle)) {
  throw new Error('A release signing configuration already exists; refusing to overwrite it.');
}
const signing = `    signingConfigs {
        release {
            storeFile file("path28-release.p12")
            storePassword System.getenv("ANDROID_RELEASE_STORE_PASSWORD")
            keyAlias System.getenv("ANDROID_RELEASE_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_RELEASE_KEY_PASSWORD")
            storeType "PKCS12"
        }
    }

`;
gradle = gradle.replace(/android\s*\{/, (match) => match + '\n' + signing);
const buildTypesMatch = /buildTypes\s*\{/.exec(gradle);
if (!buildTypesMatch) throw new Error('Android buildTypes block was not found.');
const afterBuildTypes = buildTypesMatch.index + buildTypesMatch[0].length;
const releaseMatch = /release\s*\{/.exec(gradle.slice(afterBuildTypes));
if (releaseMatch) {
  const insertAt = afterBuildTypes + releaseMatch.index + releaseMatch[0].length;
  gradle = gradle.slice(0, insertAt) + '\n            signingConfig signingConfigs.release' + gradle.slice(insertAt);
} else {
  gradle = gradle.slice(0, afterBuildTypes)
    + '\n        release { signingConfig signingConfigs.release }'
    + gradle.slice(afterBuildTypes);
}
if (!/release\s*\{[\s\S]*?signingConfig\s+signingConfigs\.release/.test(gradle)) {
  throw new Error('Could not bind the release build type to the production signing key.');
}
fs.writeFileSync(gradlePath, gradle, 'utf8');
console.log(`Configured production release signing; certificate SHA-256 ${actualFingerprint}; versionCode ${runNumber}.`);
