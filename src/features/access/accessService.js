import { normalizeActivationCodeInput, verifyActivationCode } from './activationCode.js';
import { getInstallationIdentity } from './nativeOfflineVault.js';

export const ACTIVATION_STORAGE_KEY = 'maseer28_signed_activation_v1';
const ACTIVE_PUBLIC_KEY = import.meta.env?.VITE_ACTIVATION_PUBLIC_KEY || '';
const PUBLIC_KEYRING = [
  ...(import.meta.env?.VITE_ACTIVATION_PUBLIC_KEYS || '').split(/[;,\\s]+/u).filter(Boolean),
  ACTIVE_PUBLIC_KEY,
].filter((value, index, values) => value && values.indexOf(value) === index);

let snapshot = { status: 'checking', installationId: '', contentAgreementPublicKey: '', entitlement: null, reason: null };
const listeners = new Set();

function publish(next) {
  snapshot = next;
  for (const listener of listeners) listener(snapshot);
  return snapshot;
}

export function getStoredActivationCode(storage = globalThis.localStorage) {
  try { return storage?.getItem(ACTIVATION_STORAGE_KEY) || ''; }
  catch { return ''; }
}

export function getAccessSnapshot() {
  return snapshot;
}

export function subscribeAccessState(listener) {
  if (typeof listener !== 'function') throw new TypeError('listener_required');
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function refreshAccessState({
  storage = globalThis.localStorage,
  cryptoProvider = globalThis.crypto,
  publicKey = PUBLIC_KEYRING,
  now = Date.now(),
} = {}) {
  let installationId = '';
  try {
    const identity = await getInstallationIdentity({ storage, cryptoProvider });
    installationId = identity.installationId;
    const contentAgreementPublicKey = identity.contentAgreementPublicKey || '';
    const code = normalizeActivationCodeInput(storage.getItem(ACTIVATION_STORAGE_KEY) || '');
    if (!code) {
      return publish({ status: 'free', installationId, contentAgreementPublicKey, entitlement: null, reason: null });
    }
    const result = await verifyActivationCode(code, publicKey, {
      targetId: installationId, now, cryptoProvider,
    });
    if (result.valid) {
      if (globalThis.Capacitor?.isNativePlatform?.() === true && !result.entitlement?.wrappedContentKey && !result.entitlement?.contentKeyEnvelope) {
        return publish({ status: 'unverified', installationId, contentAgreementPublicKey, entitlement: null, reason: 'activation_requires_update' });
      }
      return publish({ status: 'verified', installationId, contentAgreementPublicKey, entitlement: result.entitlement, reason: null });
    }
    // A missing build key or unavailable WebCrypto is a configuration problem,
    // not proof that the stored signed code is invalid. Preserve it for retry.
    if (['activation_not_configured', 'crypto_unavailable'].includes(result.reason)) {
      return publish({ status: 'unverified', installationId, contentAgreementPublicKey, entitlement: null, reason: result.reason });
    }
    try { storage.removeItem(ACTIVATION_STORAGE_KEY); } catch { /* fail closed */ }
    return publish({ status: 'free', installationId, contentAgreementPublicKey, entitlement: null, reason: result.reason });
  } catch (error) {
    const message = typeof error?.message === 'string' ? error.message : '';
    const knownReason = [
      'android_installation_identity_timeout',
      'android_installation_identity_invalid',
      'android_keystore_plugin_unavailable',
    ].includes(message);
    const nativeStageFailure = /^android_installation_identity_(installation_key|legacy_content_key|content_agreement_key)_[A-Za-z0-9_]+$/u.test(message);
    return publish({
      status: 'error',
      installationId,
      contentAgreementPublicKey: '',
      entitlement: null,
      // Preserve the native stage and exception class so a device-specific
      // Keystore failure is diagnosable instead of being hidden by a generic label.
      reason: knownReason || nativeStageFailure ? message : 'installation_identity_unavailable',
    });
  }
}

export async function activateAccessCode(code, {
  storage = globalThis.localStorage,
  cryptoProvider = globalThis.crypto,
  publicKey = PUBLIC_KEYRING,
} = {}) {
  let installationId = '';
  try {
    const identity = await getInstallationIdentity({ storage, cryptoProvider });
    installationId = identity.installationId;
    const contentAgreementPublicKey = identity.contentAgreementPublicKey || '';
    const normalizedCode=normalizeActivationCodeInput(code);
    const result = await verifyActivationCode(normalizedCode, publicKey, {
      targetId: installationId, cryptoProvider,
    });
    if (!result.valid) return result;
    if (globalThis.Capacitor?.isNativePlatform?.() === true && !result.entitlement?.wrappedContentKey && !result.entitlement?.contentKeyEnvelope) {
      return { valid: false, reason: 'activation_requires_update', entitlement: null };
    }
    storage.setItem(ACTIVATION_STORAGE_KEY, normalizedCode);
    publish({ status: 'verified', installationId, contentAgreementPublicKey, entitlement: result.entitlement, reason: null });
    return result;
  } catch {
    publish({ status: 'error', installationId, contentAgreementPublicKey: '', entitlement: null, reason: 'activation_storage_failed' });
    return { valid: false, reason: 'activation_storage_failed', entitlement: null };
  }
}

// Importing the access service from the app entry graph triggers a fresh
// verification on every page/app launch. It never trusts a cached boolean.
export const accessStateReady = typeof window !== 'undefined'
  ? refreshAccessState()
  : Promise.resolve(snapshot);
