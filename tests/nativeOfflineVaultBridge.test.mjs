import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getInstallationIdentity,
  getNativeOfflineVaultPlugin,
  storeEncryptedOfflineRecord,
  readEncryptedOfflineRecord,
  storeEncryptedBundleRecord,
  validateOfflineContentKeyEnvelope,
} from '../src/features/access/nativeOfflineVault.js';

const previous = globalThis.Capacitor;

test('native Android identity comes from the registered Keystore plugin', async () => {
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Path28OfflineVault: {
        async getInstallationIdentity() {
          return {
            installationId: 'a'.repeat(64),
            publicKey: 'encoded-public-key',
            contentPublicKey: 'encoded-rsa-content-public-key',
            contentAgreementPublicKey: 'A'.repeat(44),
            secureHardware: false,
          };
        },
      },
    },
  };
  const identity = await getInstallationIdentity();
  assert.equal(identity.installationId, 'a'.repeat(64));
  assert.equal(identity.publicKey, 'encoded-public-key');
  assert.equal(identity.contentPublicKey, 'encoded-rsa-content-public-key');
  assert.equal(identity.contentPublicKey, 'encoded-rsa-content-public-key');
  assert.equal(identity.contentAgreementPublicKey, 'A'.repeat(44));
  assert.equal(identity.secureHardware, false);
});

test('native Android fails closed when the Keystore plugin is absent', async () => {
  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: {} };
  assert.throws(() => getNativeOfflineVaultPlugin(), /android_keystore_plugin_unavailable/u);
  await assert.rejects(getInstallationIdentity(), /android_keystore_plugin_unavailable/u);
});

test('native vault bridge passes encrypted record metadata without a web-storage fallback', async () => {
  const calls = [];
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Path28OfflineVault: {
        async putEncryptedRecord(value) { calls.push(['put', value]); return { stored: true }; },
        async getDecryptedRecord(value) { calls.push(['get', value]); return { plaintext: '{"ok":true}' }; },
      },
    },
  };
  assert.deepEqual(await storeEncryptedOfflineRecord({
    contentId: 'topic:T02',
    revision: 'r1',
    plaintext: '{"secret":"content"}',
  }), { stored: true });
  assert.deepEqual(await readEncryptedOfflineRecord({
    contentId: 'topic:T02',
    revision: 'r1',
  }), { plaintext: '{"ok":true}' });
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1].plaintext, '{"secret":"content"}');
});

test('non-native browser keeps its separate local installation identity', async () => {
  globalThis.Capacitor = undefined;
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  };
  const cryptoProvider = {
    getRandomValues(bytes) { bytes.fill(7); return bytes; },
  };
  const identity = await getInstallationIdentity({ storage, cryptoProvider });
  assert.equal(identity.hardwareBacked, false);
  assert.match(identity.installationId, /^[a-f0-9-]{36}$/u);
});


test('concurrent native identity reads share one Keystore initialization request', async () => {
  let calls = 0;
  let resolveIdentity;
  const response = new Promise((resolve) => { resolveIdentity = resolve; });
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Path28OfflineVault: {
        getInstallationIdentity() { calls += 1; return response; },
      },
    },
  };
  const first = getInstallationIdentity({ timeoutMs: 1000 });
  const second = getInstallationIdentity({ timeoutMs: 1000 });
  resolveIdentity({
    installationId: 'b'.repeat(64),
    publicKey: 'encoded-public-key',
    contentPublicKey: 'encoded-rsa-content-public-key',
    contentAgreementPublicKey: 'A'.repeat(44),
  });
  const [a, b] = await Promise.all([first, second]);
  assert.equal(calls, 1);
  assert.equal(a.installationId, b.installationId);
});

test('native identity bridge fails visibly instead of waiting forever', async () => {
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: { Path28OfflineVault: { getInstallationIdentity: () => new Promise(() => {}) } },
  };
  await assert.rejects(
    getInstallationIdentity({ timeoutMs: 5 }),
    /android_installation_identity_timeout/u,
  );
});

test.after(() => {
  if (previous === undefined) delete globalThis.Capacitor;
  else globalThis.Capacitor = previous;
});

test('native vault bridge imports device-wrapped encrypted bundle records', async () => {
  const calls = [];
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Path28OfflineVault: {
        async decryptAndStoreEncryptedRecord(value) {
          calls.push(value);
          return { stored: true, contentId: value.contentId };
        },
        async validateContentKeyEnvelope(value) {
          calls.push(['preflight', value]);
          return { valid: true };
        },
      },
    },
  };
  const result = await storeEncryptedBundleRecord({
    contentId: 'topic:T02',
    revision: 'a'.repeat(64),
    wrappedContentKey: null,
    contentKeyEnvelope: { ephemeralPublicKey: 'eph', iv: 'iv', ciphertext: 'ct', targetHash: 'hash', aad: 'aad' },
    iv: 'initialization-vector',
    ciphertext: 'encrypted-payload',
  });
  assert.equal(result.stored, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].wrappedContentKey, null);
  assert.equal(calls[0].contentKeyEnvelope.ephemeralPublicKey, 'eph');
  const preflight = await validateOfflineContentKeyEnvelope({ contentKeyEnvelope: { ephemeralPublicKey: 'eph' }, expectedContentKeyFingerprint: 'a'.repeat(64) });
  assert.equal(preflight.valid, true);
  assert.equal(calls[1][0], 'preflight');
  assert.equal(calls[1][1].expectedContentKeyFingerprint, 'a'.repeat(64));
});

