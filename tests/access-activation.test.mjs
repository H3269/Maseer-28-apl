import test from 'node:test';
import assert from 'node:assert/strict';
import { constants, createDecipheriv, createECDH, createHash, generateKeyPairSync, privateDecrypt, sign, randomUUID, webcrypto, hkdfSync } from 'node:crypto';
import {
  createActivationPayload,
  serializeActivationPayload,
  verifyActivationCode,
  normalizeActivationCodeInput,
  encodeActivationCodeV2,
  encodeActivationCodeV3,
  encodeActivationCodeV4,
  getOrCreateInstallationId,
} from '../src/features/access/activationCode.js';
import { wrapContentKeyForDevice, wrapContentKeyForDeviceV4 } from '../scripts/device-content-key-envelope.mjs';
import {
  canAccessResource,
  validateAccessPolicy,
} from '../src/features/access/accessPolicy.js';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicDer = publicKey.export({ type: 'spki', format: 'der' });
const publicKeyBase64Url = publicDer.subarray(publicDer.length - 32).toString('base64url');

function issueCode({ targetId, issuedAt = new Date().toISOString(), expiresAt = null } = {}) {
  const payload = createActivationPayload({
    targetId,
    codeId: randomUUID(),
    issuedAt,
    expiresAt,
  });
  const bytes = Buffer.from(serializeActivationPayload(payload), 'utf8');
  return `p28a1.${bytes.toString('base64url')}.${sign(null, bytes, privateKey).toString('base64url')}`;
}

test('valid signed code activates full access for its exact installation', async () => {
  const targetId = '12345678-1234-4234-8234-123456789abc';
  const code = issueCode({ targetId });
  const result = await verifyActivationCode(code, publicKeyBase64Url, {
    targetId,
    cryptoProvider: webcrypto,
  });
  assert.equal(result.valid, true);
  assert.equal(result.entitlement.level, 'full');
  assert.equal(result.entitlement.targetId, targetId);
});

test('legacy p28a1 prefix is case-insensitive without changing signed Base64URL segments', async () => {
  const targetId = '12345678-1234-4234-8234-123456789abc';
  const code = issueCode({ targetId });
  const parts = code.split('.');
  const mixedPrefix = 'P28A1.' + parts[1] + '.' + parts[2];
  const result = await verifyActivationCode(mixedPrefix, publicKeyBase64Url, {
    targetId,
    cryptoProvider: webcrypto,
  });
  assert.equal(result.valid, true);
  assert.equal(normalizeActivationCodeInput(mixedPrefix), code);
});

test('signed code cannot be transferred to another installation identifier', async () => {
  const code = issueCode({ targetId: '12345678-1234-4234-8234-123456789abc' });
  const result = await verifyActivationCode(code, publicKeyBase64Url, {
    targetId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    cryptoProvider: webcrypto,
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'wrong_target');
});

test('tampered payload and invalid signature are rejected', async () => {
  const code = issueCode({ targetId: '12345678-1234-4234-8234-123456789abc' });
  const parts = code.split('.');
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  payload.level = 'full-plus';
  parts[1] = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const result = await verifyActivationCode(parts.join('.'), publicKeyBase64Url, {
    targetId: payload.targetId,
    cryptoProvider: webcrypto,
  });
  assert.equal(result.valid, false);
});

test('expired activation code is rejected', async () => {
  const issuedAt = '2026-01-01T00:00:00.000Z';
  const code = issueCode({
    targetId: '12345678-1234-4234-8234-123456789abc',
    issuedAt,
    expiresAt: '2026-01-02T00:00:00.000Z',
  });
  const result = await verifyActivationCode(code, publicKeyBase64Url, {
    targetId: '12345678-1234-4234-8234-123456789abc',
    now: Date.parse('2026-01-03T00:00:00.000Z'),
    cryptoProvider: webcrypto,
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'code_expired');
});

test('missing public key fails closed instead of granting access', async () => {
  const result = await verifyActivationCode('anything', '', {
    targetId: '12345678-1234-4234-8234-123456789abc',
    cryptoProvider: webcrypto,
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'activation_not_configured');
});

test('free-access decisions are centralized and full entitlement unlocks all supported resources', () => {
  const policy = {
    version: 2,
    free: {
      topicDays: { anxiety: [1, 2, 3] },
      assistantDays: { anxiety: [1, 2, 3] },
      readingRecommendationDays: { anxiety: [1, 2, 3] },
      bookIds: [1, 2, 3, 4, 5],
      bookPageLimits: { 1: 9, 2: 24, 3: 25, 4: 11, 5: 10 },
    },
  };
  assert.equal(validateAccessPolicy(policy).valid, true);
  assert.deepEqual(canAccessResource({
    policy, resource: { type: 'topic-day', topicKey: 'anxiety', day: 2 },
  }), { allowed: true, reason: 'free_policy' });
  assert.deepEqual(canAccessResource({
    policy, resource: { type: 'topic-day', topicKey: 'anxiety', day: 4 },
  }), { allowed: false, reason: 'upgrade_required' });
  assert.deepEqual(canAccessResource({
    policy, resource: { type: 'book-page', bookId: 5, pageNumber: 11, pageCount: 100 },
  }), { allowed: false, reason: 'upgrade_required' });
  assert.deepEqual(canAccessResource({
    policy,
    entitlement: { productId: 'maseer28', level: 'full', status: 'active' },
    resource: { type: 'book-page', bookId: 5, pageNumber: 100, pageCount: 100 },
  }), { allowed: true, reason: 'full_access' });
});

test('installation identifier persists and is generated only once', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const first = getOrCreateInstallationId(storage, webcrypto);
  const second = getOrCreateInstallationId(storage, webcrypto);
  assert.match(first, /^[a-f0-9-]{36}$/i);
  assert.equal(second, first);
});

test('p28a2 accepts mixed-case Base32 and rejects signature tampering',async()=>{
 const targetId='12345678-1234-4234-8234-123456789abc';
 const payload=createActivationPayload({targetId,codeId:randomUUID(),issuedAt:new Date().toISOString()});
 const bytes=Buffer.from(serializeActivationPayload(payload),'utf8'),sig=sign(null,bytes,privateKey);
 const code=encodeActivationCodeV2(bytes,sig);
 const lower=code.replace(/\.([A-Z2-7]+)\.([A-Z2-7]+)/,(_,a,b)=>'.'+a.toLowerCase()+'.'+b.toLowerCase());
 assert.equal((await verifyActivationCode(lower,publicKeyBase64Url,{targetId,cryptoProvider:webcrypto})).valid,true);
 assert.equal(normalizeActivationCodeInput('p28a2.۱۲۳۴.ABCD'),'p28a2.1234.ABCD');
 const parts=code.split('.');parts[2]=parts[2].slice(0,-1)+(parts[2].endsWith('A')?'B':'A');
 assert.equal((await verifyActivationCode(parts.join('.'),publicKeyBase64Url,{targetId,cryptoProvider:webcrypto})).valid,false);
});

test('p28a3 signed entitlement carries a valid-size device-wrapped content key', async () => {
  const targetId = 'a'.repeat(64);
  const device = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rawContentKey = Buffer.alloc(32, 7);
  const wrappedContentKey = wrapContentKeyForDevice(device.publicKey, rawContentKey);
  const payload = createActivationPayload({
    targetId, codeId: randomUUID(), issuedAt: new Date().toISOString(), wrappedContentKey,
  });
  const bytes = Buffer.from(serializeActivationPayload(payload), 'utf8');
  const code = encodeActivationCodeV3(bytes, sign(null, bytes, privateKey));
  const result = await verifyActivationCode(code, publicKeyBase64Url, {
    targetId, cryptoProvider: webcrypto,
  });
  assert.equal(result.valid, true);
  assert.equal(result.entitlement.wrappedContentKey, wrappedContentKey);
  const encodedMessage = privateDecrypt({
    key: device.privateKey,
    padding: constants.RSA_NO_PADDING,
  }, Buffer.from(result.entitlement.wrappedContentKey, 'base64url'));
  assert.equal(encodedMessage[0], 0);
  const maskedSeed = encodedMessage.subarray(1, 33);
  const maskedDb = encodedMessage.subarray(33);
  const mgf1 = (seed, length) => {
    const blocks = [];
    for (let counter = 0; Buffer.concat(blocks).length < length; counter += 1) {
      const c = Buffer.alloc(4); c.writeUInt32BE(counter);
      blocks.push(createHash('sha1').update(seed).update(c).digest());
    }
    return Buffer.concat(blocks).subarray(0, length);
  };
  const seedMask = mgf1(maskedDb, 32);
  const seed = Buffer.from(maskedSeed.map((value, index) => value ^ seedMask[index]));
  const dbMask = mgf1(seed, maskedDb.length);
  const db = Buffer.from(maskedDb.map((value, index) => value ^ dbMask[index]));
  assert.deepEqual(db.subarray(0, 32), createHash('sha256').digest());
  const delimiter = db.indexOf(1, 32);
  assert.ok(delimiter > 32);
  assert.deepEqual(db.subarray(delimiter + 1), rawContentKey);
  assert.equal(normalizeActivationCodeInput(code.toUpperCase()).startsWith('p28a3.'), true);
});

test('p28a3 rejects missing or malformed wrapped content keys', async () => {
  const targetId = 'a'.repeat(64);
  assert.throws(() => createActivationPayload({
    targetId, codeId: randomUUID(), issuedAt: new Date().toISOString(), wrappedContentKey: 'short',
  }), /invalid_wrapped_content_key/u);
});

test('p28a4 compact P-256 activation code fits two GSM-7 SMS parts and decrypts only for its device', async () => {
  const targetId = 'a'.repeat(64);
  const device = createECDH('prime256v1');
  device.generateKeys();
  const rawContentKey = Buffer.alloc(32, 91);
  const issuedAt = new Date();
  const payload = wrapContentKeyForDeviceV4({
    targetId,
    contentAgreementPublicKey: device.getPublicKey(undefined, 'compressed').toString('base64url'),
    contentKey: rawContentKey,
    issuedAt,
  });
  const code = encodeActivationCodeV4(payload, sign(null, payload, privateKey));
  assert.equal(payload.length, 118);
  assert.ok(code.length <= 306, 'compact activation code must fit within two concatenated GSM-7 SMS parts');
  assert.match(code, /^p28a4\.[A-Z2-7]+\.[A-Z2-7]+$/u);
  const result = await verifyActivationCode(code.toLowerCase(), publicKeyBase64Url, {
    targetId, cryptoProvider: webcrypto,
  });
  assert.equal(result.valid, true);
  assert.equal(result.entitlement.contentKeyEnvelope.codeId.length, 16);

  const envelope = result.entitlement.contentKeyEnvelope;
  const shared = device.computeSecret(Buffer.from(envelope.ephemeralPublicKey, 'base64url'));
  const derived = Buffer.from(hkdfSync('sha256', shared, Buffer.from(envelope.targetHash, 'base64url'),
    Buffer.from('path28-activation-v4-content-key'), 32));
  const decipher = createDecipheriv('aes-256-gcm', derived, Buffer.from(envelope.iv, 'base64url'));
  decipher.setAAD(Buffer.from(envelope.aad, 'base64url'));
  const encrypted = Buffer.from(envelope.ciphertext, 'base64url');
  decipher.setAuthTag(encrypted.subarray(-16));
  const decrypted = Buffer.concat([decipher.update(encrypted.subarray(0, -16)), decipher.final()]);
  assert.deepEqual(decrypted, rawContentKey);

  const wrongTarget = await verifyActivationCode(code, publicKeyBase64Url, {
    targetId: 'b'.repeat(64), cryptoProvider: webcrypto,
  });
  assert.equal(wrongTarget.valid, false);
  assert.equal(wrongTarget.reason, 'wrong_target');
});



test('activation verification keyring preserves old codes and accepts codes signed by a rotated key', async () => {
  const targetId = '12345678-1234-4234-8234-123456789abc';
  const next = generateKeyPairSync('ed25519');
  const nextPublicDer = next.publicKey.export({ type: 'spki', format: 'der' });
  const nextPublic = nextPublicDer.subarray(nextPublicDer.length - 32).toString('base64url');
  const keyring = [nextPublic, publicKeyBase64Url];

  const oldCode = issueCode({ targetId });
  const oldResult = await verifyActivationCode(oldCode, keyring, { targetId, cryptoProvider: webcrypto });
  assert.equal(oldResult.valid, true);

  const payload = createActivationPayload({ targetId, codeId: randomUUID(), issuedAt: new Date().toISOString() });
  const bytes = Buffer.from(serializeActivationPayload(payload), 'utf8');
  const newCode = 'p28a1.' + bytes.toString('base64url') + '.' + sign(null, bytes, next.privateKey).toString('base64url');
  const newResult = await verifyActivationCode(newCode, keyring, { targetId, cryptoProvider: webcrypto });
  assert.equal(newResult.valid, true);

  const invalid = await verifyActivationCode(newCode, [publicKeyBase64Url], { targetId, cryptoProvider: webcrypto });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.reason, 'invalid_signature');
});
