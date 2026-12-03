import { constants, createHash, publicEncrypt, randomBytes } from 'node:crypto';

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

