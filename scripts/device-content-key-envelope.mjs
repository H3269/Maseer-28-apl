import { constants, createCipheriv, createECDH, createHash, hkdfSync, publicEncrypt, randomBytes } from 'node:crypto';

function mgf1(seed, length, digest = 'sha1') {
  const blocks = [];
  let total = 0;
  for (let counter = 0; total < length; counter += 1) {
    const encodedCounter = Buffer.alloc(4);
    encodedCounter.writeUInt32BE(counter, 0);
    const block = createHash(digest).update(seed).update(encodedCounter).digest();
    blocks.push(block);
    total += block.length;
  }
  return Buffer.concat(blocks, total).subarray(0, length);
}

export function wrapContentKeyForDevice(publicKey, contentKey, randomBytesImpl = randomBytes) {
  const key = Buffer.from(contentKey);
  if (key.length !== 32) throw new TypeError('paid_content_key_must_be_32_bytes');
  const modulusLength = publicKey?.asymmetricKeyDetails?.modulusLength;
  if (publicKey?.asymmetricKeyType !== 'rsa' || modulusLength !== 2048) {
    throw new TypeError('device_content_public_key_must_be_rsa_2048');
  }
  const modulusBytes = modulusLength / 8;
  const hLen = 32;
  const dbLength = modulusBytes - hLen - 1;
  if (key.length > modulusBytes - 2 * hLen - 2) throw new RangeError('content_key_too_large_for_rsa_oaep');

  // Android Keystore on Android 13 and older uses SHA-1 for MGF1 even when
  // the primary OAEP digest is SHA-256. Encode that interoperable profile here.
  const labelHash = createHash('sha256').digest();
  const paddingLength = dbLength - labelHash.length - key.length - 1;
  const dataBlock = Buffer.concat([
    labelHash,
    Buffer.alloc(paddingLength),
    Buffer.from([1]),
    key,
  ]);
  const seed = randomBytesImpl(hLen);
  const maskedDataBlock = Buffer.alloc(dbLength);
  const dataMask = mgf1(seed, dbLength, 'sha1');
  for (let index = 0; index < dbLength; index += 1) maskedDataBlock[index] = dataBlock[index] ^ dataMask[index];
  const seedMask = mgf1(maskedDataBlock, hLen, 'sha1');
  const maskedSeed = Buffer.alloc(hLen);
  for (let index = 0; index < hLen; index += 1) maskedSeed[index] = seed[index] ^ seedMask[index];
  const encodedMessage = Buffer.concat([Buffer.from([0]), maskedSeed, maskedDataBlock]);
  return publicEncrypt({ key: publicKey, padding: constants.RSA_NO_PADDING }, encodedMessage).toString('base64url');
}


const COMPACT_ENVELOPE_INFO = Buffer.from('path28-activation-v4-content-key', 'utf8');

/**
 * Creates the compact v4 activation envelope. The device public key is a
 * compressed secp256r1 point (33 bytes); its private counterpart never leaves
 * the Android app. Only the ephemeral public point and AES-GCM ciphertext are
 * included in the signed activation code.
 */
export function wrapContentKeyForDeviceV4({
  targetId,
  contentAgreementPublicKey,
  contentKey,
  issuedAt = new Date(),
  randomBytesImpl = randomBytes,
} = {}) {
  const key = Buffer.from(contentKey || []);
  if (key.length !== 32) throw new TypeError('paid_content_key_must_be_32_bytes');
  if (typeof targetId !== 'string' || !/^[a-f0-9]{64}$/i.test(targetId)) {
    throw new TypeError('installation_id_must_be_64_hexadecimal_characters');
  }
  const devicePublic = Buffer.from(String(contentAgreementPublicKey || ''), 'base64url');
  if (devicePublic.length !== 33 || ![2, 3].includes(devicePublic[0])) {
    throw new TypeError('device_agreement_public_key_must_be_compressed_p256');
  }
  const timestamp = Math.floor(new Date(issuedAt).getTime() / 1000);
  if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp > 0xffffffff) {
    throw new TypeError('invalid_activation_issue_time');
  }

  const targetHash = createHash('sha256').update(targetId.toLowerCase(), 'utf8').digest().subarray(0, 12);
  const codeId = randomBytesImpl(8);
  if (!Buffer.isBuffer(codeId) || codeId.length !== 8) throw new TypeError('invalid_random_code_id');
  const ephemeral = createECDH('prime256v1');
  ephemeral.generateKeys();
  const ephemeralPublic = ephemeral.getPublicKey(undefined, 'compressed');
  const sharedSecret = ephemeral.computeSecret(devicePublic);
  const salt = targetHash;
  const contentKeyBytes = Buffer.from(hkdfSync('sha256', sharedSecret, salt, COMPACT_ENVELOPE_INFO, 32));
  const nonce = randomBytesImpl(12);
  if (!Buffer.isBuffer(nonce) || nonce.length !== 12) throw new TypeError('invalid_random_nonce');
  const header = Buffer.concat([
    Buffer.from([4]), targetHash,
    (() => { const out = Buffer.alloc(4); out.writeUInt32BE(timestamp); return out; })(),
    codeId, ephemeralPublic,
  ]);
  const cipher = createCipheriv('aes-256-gcm', contentKeyBytes, nonce);
  cipher.setAAD(header);
  const encrypted = Buffer.concat([cipher.update(key), cipher.final(), cipher.getAuthTag()]);
  sharedSecret.fill(0);
  contentKeyBytes.fill(0);
  return Buffer.concat([header, nonce, encrypted]);
}
