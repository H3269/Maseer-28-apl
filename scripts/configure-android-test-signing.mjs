import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const password = process.env.ANDROID_TEST_SIGNING_PASSWORD;
if (!password) throw new Error('ANDROID_TEST_SIGNING_PASSWORD repository secret is required.');

const encodedPath = path.join(root, 'android-native/path28-test-signing.p12.enc.b64');
const encryptedPath = path.join(root, 'android-native/path28-test-signing.p12.enc');
const keystorePath = path.join(root, 'android/app/path28-test-signing.p12');
const gradlePath = path.join(root, 'android/app/build.gradle');
if (!fs.existsSync(encodedPath) || !fs.existsSync(gradlePath)) {
  throw new Error('Expected encrypted test keystore or generated Android Gradle project is missing.');
}
const encoded = fs.readFileSync(encodedPath, 'utf8').trim();
if (!encoded || !/^[A-Za-z0-9+/=]+$/.test(encoded)) {
  throw new Error('Encrypted Android test keystore is not valid base64.');
}
fs.writeFileSync(encryptedPath, Buffer.from(encoded, 'base64'), { mode: 0o600 });
const decrypt = spawnSync('openssl', [
  'enc', '-d', '-aes-256-cbc', '-pbkdf2', '-iter', '200000',
  '-in', encryptedPath, '-out', keystorePath,
  '-pass', 'env:ANDROID_TEST_SIGNING_PASSWORD',
], { cwd: root, env: process.env, encoding: 'utf8' });
fs.rmSync(encryptedPath, { force: true });
if (decrypt.status !== 0) {
  fs.rmSync(keystorePath, { force: true });
  throw new Error('Could not decrypt the Android test signing key. Check ANDROID_TEST_SIGNING_PASSWORD.');
}
fs.chmodSync(keystorePath, 0o600);
const certificate = spawnSync('keytool', [
  '-list', '-v', '-keystore', keystorePath, '-storepass', password,
], { cwd: root, env: process.env, encoding: 'utf8' });
const expectedFingerprint = '19:AB:81:29:93:04:00:7F:55:64:4E:42:F1:73:35:55:FE:23:A1:23:38:02:CB:FE:27:45:17:C6:1E:6D:FE:09';
if (certificate.status !== 0 || !certificate.stdout.includes(expectedFingerprint)) {
  throw new Error('The decrypted Android test keystore does not match the pinned Path28 test certificate.');
}

const runNumber = Number(process.env.GITHUB_RUN_NUMBER || '1');
if (!Number.isSafeInteger(runNumber) || runNumber < 1) {
  throw new Error('GITHUB_RUN_NUMBER must be a positive integer.');
}
let gradle = fs.readFileSync(gradlePath, 'utf8');
if (!/versionCode\s+\d+/.test(gradle)) {
  throw new Error('Could not locate Android versionCode in generated app/build.gradle.');
}
gradle = gradle.replace(/versionCode\s+\d+/, 'versionCode ' + runNumber);
if (!/android\s*\{/.test(gradle)) {
  throw new Error('Could not locate the Android Gradle configuration block.');
}
const signing = '    signingConfigs {\n' +
  '        debug {\n' +
  '            storeFile file("path28-test-signing.p12")\n' +
  '            storePassword System.getenv("ANDROID_TEST_SIGNING_PASSWORD")\n' +
  '            keyAlias "path28-test"\n' +
  '            keyPassword System.getenv("ANDROID_TEST_SIGNING_PASSWORD")\n' +
  '        }\n' +
  '    }\n\n';
gradle = gradle.replace(/android\s*\{/, (match) => match + '\n' + signing);
if (/buildTypes\s*\{/.test(gradle)) {
  gradle = gradle.replace(/buildTypes\s*\{/, (match) => match +
    '\n        debug {\n            signingConfig signingConfigs.debug\n        }');
} else {
  gradle = gradle.replace(/android\s*\{/, (match) => match +
    '\n    buildTypes {\n        debug {\n            signingConfig signingConfigs.debug\n        }\n    }');
}
fs.writeFileSync(gradlePath, gradle);
console.log('Configured stable Path28 test signing and Android versionCode ' + runNumber + '.');
