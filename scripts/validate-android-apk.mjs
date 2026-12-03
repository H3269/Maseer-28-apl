import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const apk = path.join(root, 'android/app/build/outputs/apk/debug/app-debug.apk');
const config = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
const expectedApplicationId = config.appId;
const expectedFingerprint = '19:AB:81:29:93:04:00:7F:55:64:4E:42:F1:73:35:55:FE:23:A1:23:38:02:CB:FE:27:45:17:C6:1E:6D:FE:09';
const expectedVersionCode = Number(process.env.GITHUB_RUN_NUMBER);
const minimumSupportedApi = 30; // Android 11 device compatibility baseline.

if (!fs.existsSync(apk)) throw new Error('Installable APK was not produced.');
if (!Number.isSafeInteger(expectedVersionCode) || expectedVersionCode < 256) {
  throw new Error('Android versionCode must be the current workflow run number and exceed the legacy baseline.');
}

execFileSync('unzip', ['-t', apk], { stdio: 'ignore' });

const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!sdkRoot) throw new Error('Android SDK path is unavailable; cannot inspect APK install metadata.');
const buildToolsRoot = path.join(sdkRoot, 'build-tools');
const versions = fs.readdirSync(buildToolsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
const aapt = versions.map((version) => path.join(buildToolsRoot, version, 'aapt'))
  .find((candidate) => fs.existsSync(candidate));
if (!aapt) throw new Error('Android build-tools aapt executable was not found.');

const badging = execFileSync(aapt, ['dump', 'badging', apk], { encoding: 'utf8' });
const packageInfo = badging.match(/^package: name='([^']+)' versionCode='(\\d+)' versionName='([^']*)'/m);
const minSdk = badging.match(/^sdkVersion:'(\\d+)'/m);
if (!packageInfo || !minSdk) throw new Error('APK manifest metadata could not be read.');
const [, applicationId, versionCodeText] = packageInfo;
const versionCode = Number(versionCodeText);
if (applicationId !== expectedApplicationId) {
  throw new Error(`APK applicationId mismatch: expected ${expectedApplicationId}, received ${applicationId}.`);
}
if (versionCode !== expectedVersionCode || versionCode <= 255) {
  throw new Error(`APK versionCode ${versionCode} is not a valid forward update for this workflow run (${expectedVersionCode}).`);
}
if (Number(minSdk[1]) > minimumSupportedApi) {
  throw new Error(`APK minSdkVersion ${minSdk[1]} excludes the Android 11/API 30 test device.`);
}

const certificate = execFileSync('keytool', ['-printcert', '-jarfile', apk], { encoding: 'utf8' });
const fingerprint = certificate.match(/^\\s*SHA256: ([A-F0-9:]+)$/m)?.[1];
if (fingerprint !== expectedFingerprint) {
  throw new Error(`APK signing certificate mismatch. Expected stable Path28 test certificate; received ${fingerprint || 'no SHA-256 signer'}.`);
}

console.log(JSON.stringify({
  apk,
  applicationId,
  versionCode,
  minSdkVersion: Number(minSdk[1]),
  signingCertificateSha256: fingerprint,
  archiveIntegrity: 'passed',
  updateMetadata: 'passed',
}, null, 2));
