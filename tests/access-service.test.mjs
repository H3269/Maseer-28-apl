import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, randomUUID, webcrypto } from 'node:crypto';
import {
  ACTIVATION_STORAGE_KEY,
  activateAccessCode,
  refreshAccessState,
} from '../src/features/access/accessService.js';
import { createActivationPayload, serializeActivationPayload } from '../src/features/access/activationCode.js';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const der = publicKey.export({ type: 'spki', format: 'der' });
const publicKeyBase64Url = der.subarray(der.length - 32).toString('base64url');
const targetId = '12345678-1234-4234-8234-123456789abc';

function makeStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    values,
  };
}

function issueCode({ target = targetId, expiresAt = null } = {}) {
  const payload = createActivationPayload({
    targetId: target, codeId: randomUUID(),
    issuedAt: new Date().toISOString(), expiresAt,
  });
  const bytes = Buffer.from(serializeActivationPayload(payload));
  return `p28a1.${bytes.toString('base64url')}.${sign(null, bytes, privateKey).toString('base64url')}`;
}

test('startup verification restores entitlement from signed code, not a boolean flag', async () => {
  const storage = makeStorage({
    maseer28_installation_id_v1: targetId,
    [ACTIVATION_STORAGE_KEY]: issueCode(),
    isPremium: 'true',
  });
  const state = await refreshAccessState({ storage, cryptoProvider: webcrypto, publicKey: publicKeyBase64Url });
  assert.equal(state.status, 'verified');
  assert.equal(state.entitlement.targetId, targetId);
  assert.equal(storage.getItem('isPremium'), 'true');
});

test('missing public key preserves the signed code but grants no entitlement', async () => {
  const code = issueCode();
  const storage = makeStorage({
    maseer28_installation_id_v1: targetId,
    [ACTIVATION_STORAGE_KEY]: code,
  });
  const state = await refreshAccessState({ storage, cryptoProvider: webcrypto, publicKey: '' });
  assert.equal(state.status, 'unverified');
  assert.equal(state.reason, 'activation_not_configured');
  assert.equal(storage.getItem(ACTIVATION_STORAGE_KEY), code);
  assert.equal(state.entitlement, null);
});

test('tampered or wrong-installation stored code is rejected and removed', async () => {
  const storage = makeStorage({
    maseer28_installation_id_v1: targetId,
    [ACTIVATION_STORAGE_KEY]: issueCode({ target: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }),
  });
  const state = await refreshAccessState({ storage, cryptoProvider: webcrypto, publicKey: publicKeyBase64Url });
  assert.equal(state.status, 'free');
  assert.equal(state.reason, 'wrong_target');
  assert.equal(storage.getItem(ACTIVATION_STORAGE_KEY), null);
});

test('activation stores only a verified signed code', async () => {
  const storage = makeStorage({ maseer28_installation_id_v1: targetId });
  const goodCode = issueCode();
  const good = await activateAccessCode(goodCode, { storage, cryptoProvider: webcrypto, publicKey: publicKeyBase64Url });
  assert.equal(good.valid, true);
  assert.equal(storage.getItem(ACTIVATION_STORAGE_KEY), goodCode);
  const bad = await activateAccessCode('not-a-valid-code', { storage, cryptoProvider: webcrypto, publicKey: publicKeyBase64Url });
  assert.equal(bad.valid, false);
  assert.equal(storage.getItem(ACTIVATION_STORAGE_KEY), goodCode);
});
