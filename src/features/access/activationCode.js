import { ACCESS_PRODUCT_ID } from './accessPolicy.js';

const CODE_PREFIX = 'p28a1';
const MAX_CODE_LENGTH = 4096;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlToBytes(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new TypeError('invalid_base64url');
  }
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function stablePayload(payload) {
  // Fixed property order is part of the signing format. Do not alphabetise or
  // otherwise transform this JSON after the signature has been generated.
  return JSON.stringify({
    version: 1,
    productId: ACCESS_PRODUCT_ID,
    level: 'full',
    targetId: payload.targetId,
    codeId: payload.codeId,
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt ?? null,
  });
}

export function createActivationPayload({ targetId, codeId, issuedAt, expiresAt = null }) {
  if (typeof targetId !== 'string' || targetId.trim().length < 8 || targetId.length > 128) {
    throw new TypeError('invalid_target_id');
  }
  if (typeof codeId !== 'string' || !/^[a-f0-9-]{16,64}$/i.test(codeId)) {
    throw new TypeError('invalid_code_id');
  }
  const issued = new Date(issuedAt);
  if (!Number.isFinite(issued.getTime())) throw new TypeError('invalid_issued_at');
  let expiry = null;
  if (expiresAt !== null && expiresAt !== undefined) {
    const parsed = new Date(expiresAt);
    if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= issued.getTime()) {
      throw new TypeError('invalid_expires_at');
    }
    expiry = parsed.toISOString();
  }
  return {
    version: 1,
    productId: ACCESS_PRODUCT_ID,
    level: 'full',
    targetId: targetId.trim(),
    codeId: codeId.toLowerCase(),
    issuedAt: issued.toISOString(),
    expiresAt: expiry,
  };
}

export function serializeActivationPayload(payload) {
  return stablePayload(payload);
}

export async function verifyActivationCode(code, publicKeyBase64Url, {
  targetId,
  now = Date.now(),
  cryptoProvider = globalThis.crypto,
} = {}) {
  const fail = (reason) => ({ valid: false, reason, entitlement: null });
  try {
    if (typeof code !== 'string' || code.length > MAX_CODE_LENGTH) return fail('invalid_code');
    if (typeof publicKeyBase64Url !== 'string' || !publicKeyBase64Url) return fail('activation_not_configured');
    if (typeof targetId !== 'string' || !targetId.trim()) return fail('missing_target_id');
    if (!cryptoProvider?.subtle) return fail('crypto_unavailable');

    const parts = code.trim().split('.');
    if (parts.length !== 3 || parts[0] !== CODE_PREFIX) return fail('invalid_code_format');

    const payloadBytes = base64UrlToBytes(parts[1]);
    const signatureBytes = base64UrlToBytes(parts[2]);
    if (signatureBytes.length !== 64) return fail('invalid_signature');
    const payloadText = new TextDecoder().decode(payloadBytes);
    const payload = JSON.parse(payloadText);
    const canonical = stablePayload(payload);
    if (canonical !== payloadText) return fail('non_canonical_payload');

    if (payload.version !== 1 || payload.productId !== ACCESS_PRODUCT_ID || payload.level !== 'full') {
      return fail('wrong_product_or_entitlement');
    }
    if (payload.targetId !== targetId.trim()) return fail('wrong_target');
    if (typeof payload.codeId !== 'string' || !/^[a-f0-9-]{16,64}$/i.test(payload.codeId)) {
      return fail('invalid_code_id');
    }
    const issuedAt = Date.parse(payload.issuedAt);
    if (!Number.isFinite(issuedAt) || issuedAt > now + MAX_FUTURE_SKEW_MS) return fail('invalid_issued_at');
    if (payload.expiresAt !== null) {
      const expiresAt = Date.parse(payload.expiresAt);
      if (!Number.isFinite(expiresAt) || expiresAt <= issuedAt) return fail('invalid_expiry');
      if (expiresAt <= now) return fail('code_expired');
    }

    const publicKeyBytes = base64UrlToBytes(publicKeyBase64Url);
    if (publicKeyBytes.length !== 32) return fail('invalid_public_key');
    const publicKey = await cryptoProvider.subtle.importKey(
      'raw', publicKeyBytes, { name: 'Ed25519' }, false, ['verify'],
    );
    const verified = await cryptoProvider.subtle.verify(
      { name: 'Ed25519' }, publicKey, signatureBytes, payloadBytes,
    );
    if (!verified) return fail('invalid_signature');

    return {
      valid: true,
      reason: null,
      entitlement: {
        productId: ACCESS_PRODUCT_ID,
        level: 'full',
        status: 'active',
        codeId: payload.codeId,
        targetId: payload.targetId,
        issuedAt: payload.issuedAt,
        expiresAt: payload.expiresAt,
      },
    };
  } catch {
    return fail('invalid_code');
  }
}

export function getOrCreateInstallationId(storage = globalThis.localStorage, cryptoProvider = globalThis.crypto) {
  const key = 'maseer28_installation_id_v1';
  if (!storage || !cryptoProvider?.getRandomValues) throw new Error('installation_identity_unavailable');
  try {
    const existing = storage.getItem(key);
    if (typeof existing === 'string' && /^[a-f0-9-]{36}$/i.test(existing)) return existing;
    const bytes = new Uint8Array(16);
    cryptoProvider.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
    const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    storage.setItem(key, id);
    return id;
  } catch {
    throw new Error('installation_identity_storage_failed');
  }
}
