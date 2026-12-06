import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const configureScript = fileURLToPath(new URL('../scripts/configure-android-release-signing.mjs', import.meta.url));
const keytoolAvailable = spawnSync('keytool', ['-help'], { stdio: 'ignore' }).status === 0;

test('production signing config validates a dedicated PKCS12 key and binds only the release build type', {
  skip: !keytoolAvailable && 'keytool is unavailable in this test environment',
}, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'path28-release-signing-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'android/app'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '1.2.16' }));
  fs.writeFileSync(path.join(root, 'android/app/build.gradle'), `android {
    defaultConfig {
        versionCode 1
        versionName "1.0"
    }
    buildTypes {
        release {
            minifyEnabled false
        }
        debug {
        }
    }
}
`);

  const password = 'Test-Only-Path28-Password-7391';
  const keystorePath = path.join(root, 'test-release.p12');
  execFileSync('keytool', [
    '-genkeypair', '-noprompt', '-alias', 'path28-test-release',
    '-keyalg', 'RSA', '-keysize', '2048', '-validity', '3650',
    '-storetype', 'PKCS12', '-keystore', keystorePath,
    '-storepass', password, '-keypass', password,
    '-dname', 'CN=Path28 Test Release',
  ], { stdio: 'ignore' });
  const certificate = execFileSync('keytool', [
    '-list', '-v', '-keystore', keystorePath,
    '-storepass', password, '-alias', 'path28-test-release',
  ], { encoding: 'utf8' });
  const fingerprint = certificate.match(/^\s*SHA256:\s*([A-F0-9:]+)$/im)?.[1];
  assert.ok(fingerprint, 'test keystore must expose a SHA-256 certificate fingerprint');

  const result = spawnSync(process.execPath, [configureScript], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      ANDROID_RELEASE_KEYSTORE_BASE64: fs.readFileSync(keystorePath).toString('base64'),
      ANDROID_RELEASE_STORE_PASSWORD: password,
      ANDROID_RELEASE_KEY_ALIAS: 'path28-test-release',
      ANDROID_RELEASE_KEY_PASSWORD: password,
      ANDROID_RELEASE_CERT_SHA256: fingerprint,
      GITHUB_RUN_NUMBER: '321',
    },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
  assert.match(gradle, /versionCode\s+321/);
  assert.match(gradle, /versionName\s+"1\.2\.16"/);
  assert.match(gradle, /signingConfigs\s*\{[\s\S]*?release\s*\{/);
  assert.match(gradle, /release\s*\{[\s\S]*?signingConfig\s+signingConfigs\.release/);
  assert.match(gradle, /storeType\s+"PKCS12"/);
  assert.equal(fs.existsSync(path.join(root, 'android/app/path28-release.p12')), true);
});
