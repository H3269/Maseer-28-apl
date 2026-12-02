import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';

function decodeBase64Url(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const bytes = Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const canonical = bytes.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    return canonical === value ? bytes : null;
  } catch {
    return null;
  }
}

export function buildInstallationProofMessage({ method, path, timestamp, installationId, body = '' } = {}) {
  if (!['GET', 'POST'].includes(String(method || '').toUpperCase())
    || typeof path !== 'string' || !path.startsWith('/')
    || !/^\d{13}$/.test(String(timestamp))
    || !/^(?:[a-f0-9-]{36}|[a-f0-9]{64})$/i.test(String(installationId || ''))
    || typeof body !== 'string') {
    throw new TypeError('invalid_installation_proof_payload');
  }
  return [
    String(method).toUpperCase(),
    path,
    String(timestamp),
    String(installationId).toLowerCase(),
    body,
  ].join('\n');
}

export function verifyInstallationProof({
  method, path, timestamp, installationId, publicKey, signature, body = '', now = Date.now(),
} = {}) {
  try {
    const timestampNumber = Number(timestamp);
    if (!Number.isSafeInteger(timestampNumber) || Math.abs(now - timestampNumber) > 5 * 60 * 1000) {
      return { valid: false, reason: 'installation_proof_expired' };
    }
    const publicKeyBytes = decodeBase64Url(publicKey);
    const signatureBytes = decodeBase64Url(signature);
    if (!publicKeyBytes || publicKeyBytes.length < 64 || publicKeyBytes.length > 256
      || !signatureBytes || signatureBytes.length < 64 || signatureBytes.length > 80) {
      return { valid: false, reason: 'installation_proof_malformed' };
    }
    const derivedId = createHash('sha256').update(publicKeyBytes).digest('hex');
    if (derivedId !== String(installationId || '').toLowerCase()) {
      return { valid: false, reason: 'installation_public_key_mismatch' };
    }
    const key = createPublicKey({ key: publicKeyBytes, format: 'der', type: 'spki' });
    const message = buildInstallationProofMessage({ method, path, timestamp, installationId, body });
    const valid = verifySignature('sha256', Buffer.from(message, 'utf8'), key, signatureBytes);
    return valid
      ? { valid: true, reason: null }
      : { valid: false, reason: 'installation_signature_invalid' };
  } catch {
    return { valid: false, reason: 'installation_proof_invalid' };
  }
}
