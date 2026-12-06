import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const apk = path.join(root, 'android/app/build/outputs/apk/release/app-release.apk');
const config = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
const expectedApplicationId = config.appId;
const expectedVersionCode = Number(process.env.GITHUB_RUN_NUMBER);
const expectedFingerprint = String(process.env.ANDROID_RELEASE_CERT_SHA256 || '')
  .replace(/[^a-fA-F0-9]/g, '').toLowerCase();
const minimumSupportedApi = 30;

if (!fs.existsSync(apk)) throw new Error('Production release APK was not produced.');
if (!Number.isSafeInteger(expectedVersionCode) || expectedVersionCode < 1) {
  throw new Error('A positive Android release versionCode is required.');
}
if (!/^[a-f0-9]{64}$/.test(expectedFingerprint)) {
  throw new Error('ANDROID_RELEASE_CERT_SHA256 must contain a SHA-256 certificate fingerprint.');
}

execFileSync('unzip', ['-t', apk], { stdio: 'ignore' });
const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!sdkRoot) throw new Error('Android SDK path is unavailable.');
const buildToolsRoot = path.join(sdkRoot, 'build-tools');
const versions = fs.readdirSync(buildToolsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
const aapt = versions.map((version) => path.join(buildToolsRoot, version, 'aapt'))
  .find((candidate) => fs.existsSync(candidate));
const apksigner = versions.map((version) => path.join(buildToolsRoot, version, 'apksigner'))
  .find((candidate) => fs.existsSync(candidate));
if (!aapt || !apksigner) throw new Error('Android build-tools aapt/apksigner executables were not found.');

const badging = execFileSync(aapt, ['dump', 'badging', apk], { encoding: 'utf8' });
const packageInfo = badging.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']*)'/m);
const minSdk = badging.match(/^sdkVersion:'(\d+)'/m);
if (!packageInfo || !minSdk) throw new Error('APK manifest metadata could not be read.');
const [, applicationId, versionCodeText] = packageInfo;
const versionCode = Number(versionCodeText);
if (applicationId !== expectedApplicationId) throw new Error('Production APK applicationId mismatch.');
if (versionCode !== expectedVersionCode) throw new Error('Production APK versionCode mismatch.');
if (Number(minSdk[1]) > minimumSupportedApi) throw new Error('Production APK excludes Android 11/API 30.');

const signature = execFileSync(apksigner, ['verify', '--verbose', '--print-certs', apk], { encoding: 'utf8' });
const actualFingerprint = signature.match(/certificate SHA-256 digest:\s*([a-f0-9]{64})/i)?.[1]?.toLowerCase();
if (!actualFingerprint || actualFingerprint !== expectedFingerprint) {
  throw new Error('Production APK signing certificate does not match the pinned release certificate.');
}
console.log(JSON.stringify({
  apk,
  applicationId,
  versionCode,
  minSdkVersion: Number(minSdk[1]),
  signingCertificateSha256: actualFingerprint,
  archiveIntegrity: 'passed',
  signatureVerification: 'passed',
  releaseIdentity: 'passed',
}, null, 2));
