import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { buildInstallationProofMessage, verifyInstallationProof } from '../server/content-api/src/installationProof.js';

test('installation proof binds the Android Keystore public key to the exact API request', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicBytes = publicKey.export({ type: 'spki', format: 'der' });
  const installationId = createHash('sha256').update(publicBytes).digest('hex');
  const timestamp = String(Date.now());
  const request = {
    method: 'POST',
    path: '/v1/assistant/daily-turn',
    timestamp,
    installationId,
    body: JSON.stringify({ topicKey: 'اضطراب', day: 4, questionId: 'q06', relationshipSafetyResponse: '' }),
  };
  const message = buildInstallationProofMessage(request);
  const signature = sign('sha256', Buffer.from(message, 'utf8'), privateKey).toString('base64url');
  const proof = {
    ...request,
    publicKey: publicBytes.toString('base64url'),
    signature,
  };
  assert.deepEqual(verifyInstallationProof(proof), { valid: true, reason: null });
  assert.equal(verifyInstallationProof({ ...proof, path: '/v1/topics/اضطراب' }).valid, false);
  assert.equal(verifyInstallationProof({ ...proof, body: proof.body + ' ' }).valid, false);
  assert.equal(verifyInstallationProof({ ...proof, installationId: 'b'.repeat(64) }).valid, false);
  assert.equal(verifyInstallationProof({ ...proof, timestamp: String(Date.now() - 10 * 60 * 1000) }).reason,
    'installation_proof_expired');
});
