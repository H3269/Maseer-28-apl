import { ACCESS_PRODUCT_ID } from './accessPolicy.js';

const LEGACY_CODE_PREFIX='p28a1';
const CURRENT_CODE_PREFIX='p28a2';
const ENVELOPE_CODE_PREFIX='p28a3';
const COMPACT_CODE_PREFIX='p28a4';
const BASE32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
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

function b32e(bytes){let bits=0,v=0,o='';for(const b of bytes){v=(v<<8)|b;bits+=8;while(bits>=5){o+=BASE32[(v>>>(bits-5))&31];bits-=5;}}if(bits)o+=BASE32[(v<<(5-bits))&31];return o;}
function b32d(value){if(typeof value!=='string'||!/^[A-Z2-7]+$/i.test(value))throw new TypeError('invalid_base32');let bits=0,v=0,o=[];for(const c of value.toUpperCase()){v=(v<<5)|BASE32.indexOf(c);bits+=5;if(bits>=8){o.push((v>>>(bits-8))&255);bits-=8;}}if(bits&&(v&((1<<bits)-1))!==0)throw new TypeError('invalid_base32_padding');return Uint8Array.from(o);}
const KEYMAP=new Map(Array.from('ضصثقفغعهخحجچشسیبلاتنمکگظطزرذدئو').map((c,i)=>[c,"qwertyuiop[]asdfghjkl;'zxcvbnm,"[i]]));
export function normalizeActivationCodeInput(value){let t=String(value??'').trim().replace(/[۰-۹٠-٩]/g,d=>{const i='۰۱۲۳۴۵۶۷۸۹'.indexOf(d);return String(i>=0?i:'٠١٢٣٤٥٦٧٨٩'.indexOf(d));});t=Array.from(t,c=>KEYMAP.get(c)||c).join('');const a=t.split('.');if(a.length===3&&a[0].toLowerCase()===LEGACY_CODE_PREFIX)return[LEGACY_CODE_PREFIX,a[1],a[2]].join('.');if(a.length===3&&[CURRENT_CODE_PREFIX,ENVELOPE_CODE_PREFIX,COMPACT_CODE_PREFIX].includes(a[0].toLowerCase()))return[a[0].toLowerCase(),a[1].replace(/[\s-]/g,'').toUpperCase(),a[2].replace(/[\s-]/g,'').toUpperCase()].join('.');return t.replace(/\s+/g,'');}
export function encodeActivationCodeV2(payload,signature){return `${CURRENT_CODE_PREFIX}.${b32e(payload)}.${b32e(signature)}`;}
export function encodeActivationCodeV3(payload,signature){return `${ENVELOPE_CODE_PREFIX}.${b32e(payload)}.${b32e(signature)}`;}
export function encodeActivationCodeV4(payload,signature){return `${COMPACT_CODE_PREFIX}.${b32e(payload)}.${b32e(signature)}`;}

function normalizeVerificationKeyring(value) {
  const values = Array.isArray(value) ? value : [value];
  const keys = values.flatMap((item) => typeof item === 'string' ? item.split(/[;,\\s]+/u) : [])
    .map((item) => item.trim()).filter(Boolean);
  return [...new Set(keys)];
}

async function verifyEd25519WithKeyring(keyring, signature, message, cryptoProvider) {
  let importedKeyCount = 0;
  for (const encodedKey of keyring) {
    try {
      const keyBytes = base64UrlToBytes(encodedKey);
      if (keyBytes.length !== 32) continue;
      const key = await cryptoProvider.subtle.importKey('raw', keyBytes, { name: 'Ed25519' }, false, ['verify']);
      importedKeyCount += 1;
      if (await cryptoProvider.subtle.verify({ name: 'Ed25519' }, key, signature, message)) return 'valid';
    } catch { /* Continue through the remaining verification keys. */ }
  }
  return importedKeyCount ? 'invalid_signature' : 'invalid_public_key';
}
function stablePayload(payload) {
  // Fixed property order is part of the signing format. Do not alphabetise or
  // otherwise transform this JSON after the signature has been generated.
  const base = {
    version: payload.version === 2 ? 2 : 1,
    productId: ACCESS_PRODUCT_ID,
    level: 'full',
    targetId: payload.targetId,
    codeId: payload.codeId,
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt ?? null,
  };
  if (payload.version === 2) base.wrappedContentKey = payload.wrappedContentKey;
  return JSON.stringify(base);
}

export function createActivationPayload({ targetId, codeId, issuedAt, expiresAt = null, wrappedContentKey = null }) {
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
  if (wrappedContentKey !== null && (typeof wrappedContentKey !== 'string' || !/^[A-Za-z0-9_-]{342}$/.test(wrappedContentKey))) {
    throw new TypeError('invalid_wrapped_content_key');
  }
  return {
    version: wrappedContentKey ? 2 : 1,
    productId: ACCESS_PRODUCT_ID,
    level: 'full',
    targetId: targetId.trim(),
    codeId: codeId.toLowerCase(),
    issuedAt: issued.toISOString(),
    expiresAt: expiry,
    ...(wrappedContentKey ? { wrappedContentKey } : {}),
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
    const publicKeyring = normalizeVerificationKeyring(publicKeyBase64Url);
    if (!publicKeyring.length) return fail('activation_not_configured');
    if (typeof targetId !== 'string' || !targetId.trim()) return fail('missing_target_id');
    if (!cryptoProvider?.subtle) return fail('crypto_unavailable');

    const parts=normalizeActivationCodeInput(code).split('.');
    if(parts.length!==3)return fail('invalid_code_format');
    const isV2=parts[0]===CURRENT_CODE_PREFIX;
    const isV3=parts[0]===ENVELOPE_CODE_PREFIX;
    const isV4=parts[0]===COMPACT_CODE_PREFIX;
    if(!isV2&&!isV3&&!isV4&&parts[0]!==LEGACY_CODE_PREFIX)return fail('invalid_code_format');
    const payloadBytes=(isV2||isV3||isV4)?b32d(parts[1]):base64UrlToBytes(parts[1]);
    const signatureBytes=(isV2||isV3||isV4)?b32d(parts[2]):base64UrlToBytes(parts[2]);
    if (signatureBytes.length !== 64) return fail('invalid_signature');

    if (isV4) {
      // Compact binary envelope: v | 96-bit installation hash | issued seconds |
      // 64-bit code id | compressed P-256 ephemeral key | GCM nonce | wrapped AES key.
      if (payloadBytes.length !== 118 || payloadBytes[0] !== 4) return fail('invalid_compact_envelope');
      const signatureStatus = await verifyEd25519WithKeyring(publicKeyring, signatureBytes, payloadBytes, cryptoProvider);
      if (signatureStatus !== 'valid') return fail(signatureStatus);
      const targetDigest = new Uint8Array(await cryptoProvider.subtle.digest('SHA-256', new TextEncoder().encode(targetId.trim())));
      for (let i=0;i<12;i+=1) if (payloadBytes[1+i] !== targetDigest[i]) return fail('wrong_target');
      const issuedSeconds = new DataView(payloadBytes.buffer, payloadBytes.byteOffset, payloadBytes.byteLength).getUint32(13, false);
      const issuedAt = issuedSeconds * 1000;
      if (!Number.isFinite(issuedAt) || issuedAt > now + MAX_FUTURE_SKEW_MS) return fail('invalid_issued_at');
      const b64 = (bytes) => bytesToBase64Url(bytes);
      const codeId = Array.from(payloadBytes.subarray(17,25), (value) => value.toString(16).padStart(2,'0')).join('');
      return {
        valid: true,
        reason: null,
        entitlement: {
          productId: ACCESS_PRODUCT_ID,
          level: 'full',
          status: 'active',
          codeId,
          targetId: targetId.trim(),
          issuedAt: new Date(issuedAt).toISOString(),
          expiresAt: null,
          wrappedContentKey: null,
          contentKeyEnvelope: {
            ephemeralPublicKey: b64(payloadBytes.subarray(25,58)),
            iv: b64(payloadBytes.subarray(58,70)),
            ciphertext: b64(payloadBytes.subarray(70,118)),
            targetHash: b64(payloadBytes.subarray(1,13)),
            issuedSeconds,
            codeId,
            aad: b64(payloadBytes.subarray(0,58)),
          },
        },
      };
    }

    const payloadText = new TextDecoder().decode(payloadBytes);
    const payload = JSON.parse(payloadText);
    const canonical = stablePayload(payload);
    if (canonical !== payloadText) return fail('non_canonical_payload');

    if (payload.version !== (isV3 ? 2 : 1) || payload.productId !== ACCESS_PRODUCT_ID || payload.level !== 'full') {
      return fail('wrong_product_or_entitlement');
    }
    if (payload.targetId !== targetId.trim()) return fail('wrong_target');
    if (isV3 && (typeof payload.wrappedContentKey !== 'string' || !/^[A-Za-z0-9_-]{342}$/.test(payload.wrappedContentKey))) return fail('invalid_content_key_envelope');
    if (!isV3 && Object.hasOwn(payload, 'wrappedContentKey')) return fail('invalid_content_key_envelope');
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

    const signatureStatus = await verifyEd25519WithKeyring(publicKeyring, signatureBytes, payloadBytes, cryptoProvider);
    if (signatureStatus !== 'valid') return fail(signatureStatus);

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
        wrappedContentKey: isV3 ? payload.wrappedContentKey : null,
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
