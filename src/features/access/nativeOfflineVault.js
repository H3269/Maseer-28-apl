import { getOrCreateInstallationId } from './activationCode.js';

function nativePlatform() {
  return globalThis.Capacitor?.isNativePlatform?.() === true;
}

export function getNativeOfflineVaultPlugin() {
  if (!nativePlatform()) return null;
  const plugin = globalThis.Capacitor?.Plugins?.Path28OfflineVault;
  if (!plugin) throw new Error('android_keystore_plugin_unavailable');
  return plugin;
}

export async function getInstallationIdentity({ storage = globalThis.localStorage, cryptoProvider = globalThis.crypto } = {}) {
  const plugin = getNativeOfflineVaultPlugin();
  if (!plugin) {
    return {
      installationId: getOrCreateInstallationId(storage, cryptoProvider),
      publicKey: null,
      contentPublicKey: null,
      hardwareBacked: false,
    };
  }
  const identity = await plugin.getInstallationIdentity();
  if (!/^[a-f0-9]{64}$/i.test(identity?.installationId || '')
    || typeof identity?.publicKey !== 'string' || !identity.publicKey
    || typeof identity?.contentPublicKey !== 'string' || !identity.contentPublicKey
    || typeof identity?.contentAgreementPublicKey !== 'string' || !/^[A-Za-z0-9_-]{44}$/.test(identity.contentAgreementPublicKey)) {
    throw new Error('android_installation_identity_invalid');
  }
  return {
    installationId: identity.installationId.toLowerCase(),
    publicKey: identity.publicKey,
    contentPublicKey: identity.contentPublicKey,
    contentAgreementPublicKey: identity.contentAgreementPublicKey,
    secureHardware: identity.secureHardware === true,
  };
}

export async function signWithInstallationKey(message) {
  const plugin = getNativeOfflineVaultPlugin();
  if (!plugin) throw new Error('hardware_installation_key_required');
  if (typeof message !== 'string' || message.length > 8192) throw new TypeError('invalid_signing_message');
  return plugin.signMessage({ message });
}

export async function storeEncryptedOfflineRecord({ contentId, revision, plaintext } = {}) {
  const plugin = getNativeOfflineVaultPlugin();
  if (!plugin) throw new Error('android_keystore_plugin_required');
  return plugin.putEncryptedRecord({ contentId, revision, plaintext });
}

export async function readEncryptedOfflineRecord({ contentId, revision = null } = {}) {
  const plugin = getNativeOfflineVaultPlugin();
  if (!plugin) throw new Error('android_keystore_plugin_required');
  return plugin.getDecryptedRecord({ contentId, revision });
}

export async function deleteEncryptedOfflineRecord(contentId) {
  const plugin = getNativeOfflineVaultPlugin();
  if (!plugin) throw new Error('android_keystore_plugin_required');
  return plugin.deleteRecord({ contentId });
}

export async function clearEncryptedOfflineVault() {
  const plugin = getNativeOfflineVaultPlugin();
  if (!plugin) return { cleared: false, reason: 'not_native' };
  return plugin.clearVault();
}

export async function storeEncryptedBundleRecord({ contentId, revision, wrappedContentKey = null, contentKeyEnvelope = null, iv, ciphertext } = {}) {
  const plugin = getNativeOfflineVaultPlugin();
  if (!plugin) throw new Error('android_keystore_plugin_required');
  return plugin.decryptAndStoreEncryptedRecord({ contentId, revision, wrappedContentKey, contentKeyEnvelope, iv, ciphertext });
}
