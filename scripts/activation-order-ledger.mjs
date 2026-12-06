#!/usr/bin/env node
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const LEDGER_DIRECTORY = 'support/private/orders';

function decodeKey(value, name) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error(name + '_must_be_base64url');
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== value) throw new Error(name + '_must_be_32_bytes_base64url');
  return bytes;
}

export function createOrderFingerprints({ amount, paidAt, cardLast4, trackingCode = '', installationId }, hmacKey) {
  if ([amount, paidAt, cardLast4, installationId].some((value) => typeof value !== 'string' || !value)) {
    throw new TypeError('order_fingerprint_fields_required');
  }
  if (!/^\d{7}$/.test(amount) || !/^\d{12}$/.test(paidAt) || !/^\d{4}$/.test(cardLast4)) {
    throw new TypeError('order_fingerprint_fields_invalid');
  }
  if (!trackingCode) throw new TypeError('payment_tracking_code_required_for_duplicate_protection');
  if (!/^[A-Za-z0-9_-]{1,24}$/.test(trackingCode)) throw new TypeError('order_tracking_code_invalid');
  const legacyIdentity = { version: 1, amount, trackingCode: trackingCode.toUpperCase() };
  const identity = { version: 2, amount, paidAt, cardLast4, trackingCode: trackingCode.toUpperCase() };
  return {
    paymentFingerprint: createHmac('sha256', hmacKey).update(JSON.stringify(identity)).digest('base64url'),
    legacyPaymentFingerprint: createHmac('sha256', hmacKey).update(JSON.stringify(legacyIdentity)).digest('base64url'),
    installationFingerprint: createHmac('sha256', hmacKey).update('installation:' + installationId).digest('base64url'),
  };
}

export function sealOrderLedger(ledger, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('path28-order-ledger-v1'));
  const body = Buffer.concat([cipher.update(JSON.stringify(ledger), 'utf8'), cipher.final()]);
  return ['P28OL1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}

export function openOrderLedger(serialized, key) {
  if (typeof serialized !== 'string') throw new TypeError('order_ledger_ciphertext_required');
  const [version, encodedIv, encodedTag, encodedBody, extra] = serialized.trim().split('.');
  if (version !== 'P28OL1' || !encodedIv || !encodedTag || !encodedBody || extra !== undefined) {
    throw new Error('order_ledger_format_invalid');
  }
  const iv = Buffer.from(encodedIv, 'base64url');
  const tag = Buffer.from(encodedTag, 'base64url');
  const body = Buffer.from(encodedBody, 'base64url');
  if (iv.length !== 12 || tag.length !== 16 || body.length > 1_000_000) throw new Error('order_ledger_format_invalid');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from('path28-order-ledger-v1'));
  decipher.setAuthTag(tag);
  const ledger = JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8'));
  if (ledger?.version !== 1 || !Array.isArray(ledger.orders)) throw new Error('order_ledger_schema_invalid');
  return ledger;
}

function decode32(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let buffer = 0;
  const output = [];
  for (const character of value.toUpperCase()) {
    const digit = alphabet.indexOf(character);
    if (digit < 0) throw new Error('activation_code_base32_invalid');
    buffer = (buffer << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function getCodeId(code) {
  const parts = String(code).split('.');
  if (parts.length !== 3 || !['p28a3', 'p28a4'].includes(parts[0].toLowerCase())) return '';
  const bytes = decode32(parts[1]);
  if (parts[0].toLowerCase() === 'p28a4' && bytes.length === 118) return bytes.subarray(17, 25).toString('hex');
  try {
    const payload = JSON.parse(bytes.toString('utf8'));
    return typeof payload.codeId === 'string' ? payload.codeId : '';
  } catch {
    return '';
  }
}

async function githubRequest(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  return { response, body: await response.json().catch(() => ({})) };
}

async function readLedger(repo, token, key, path) {
  const { response, body } = await githubRequest(
    'https://api.github.com/repos/' + repo + '/contents/' + path + '?ref=main',
    token,
  );
  if (response.status === 404) return { ledger: { version: 1, orders: [] }, sha: null };
  if (!response.ok) throw new Error('order_ledger_read_failed_http_' + response.status);
  if (body.encoding !== 'base64' || typeof body.content !== 'string' || typeof body.sha !== 'string') {
    throw new Error('order_ledger_remote_file_invalid');
  }
  return {
    ledger: openOrderLedger(Buffer.from(body.content.replace(/\s/g, ''), 'base64').toString('utf8'), key),
    sha: body.sha,
  };
}

function resolveExistingOrder({ existing, activationCode, installationFingerprint, transferConfirmed, now }) {
  if (existing.installationFingerprint === installationFingerprint) {
    if (typeof existing.activationCode !== 'string' || !existing.activationCode) {
      throw new Error('existing_order_has_no_recoverable_activation_code');
    }
    return { kind: 'reuse', record: existing };
  }
  if (!transferConfirmed) throw new Error('payment_already_used_for_different_installation');
  const transferCount = Number.isSafeInteger(existing.transferCount) && existing.transferCount >= 0
    ? existing.transferCount
    : 0;
  if (transferCount >= 1) throw new Error('payment_transfer_limit_reached');
  if (existing.status !== 'issued' || typeof existing.activationCode !== 'string' || !existing.activationCode) {
    throw new Error('existing_order_not_eligible_for_transfer');
  }
  return {
    kind: 'transfer',
    record: {
      ...existing,
      previousInstallationFingerprint: existing.installationFingerprint,
      installationFingerprint,
      activationCode: activationCode.trim(),
      codeId: getCodeId(activationCode),
      transferCount: transferCount + 1,
      transferredAt: now,
    },
  };
}

async function writeLedger({ repo, token, encryptionKey, path, current, orders }) {
  const data = {
    message: 'Record encrypted Path28 activation order',
    content: Buffer.from(sealOrderLedger({ version: 1, orders }, encryptionKey), 'utf8').toString('base64'),
    branch: 'main',
    ...(current.sha ? { sha: current.sha } : {}),
  };
  return githubRequest('https://api.github.com/repos/' + repo + '/contents/' + path, token, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function recordOrReuseOrder({
  activationCode,
  order,
  encryptionKey,
  hmacKey,
  repo,
  token,
  transferConfirmed = false,
  now = new Date().toISOString(),
}) {
  if (typeof activationCode !== 'string' || !activationCode.trim()) throw new TypeError('activation_code_required');
  if (!/^[^/]+\/[^/]+$/.test(repo || '') || !token) throw new Error('github_order_ledger_credentials_missing');
  if (typeof transferConfirmed !== 'boolean') throw new TypeError('transfer_confirmation_must_be_boolean');

  const fingerprints = createOrderFingerprints(order, hmacKey);
  const shard = createHash('sha256').update(fingerprints.paymentFingerprint).digest('hex').slice(0, 2);
  const path = LEDGER_DIRECTORY + '/' + shard + '.enc';
  const legacyShard = createHash('sha256').update(fingerprints.legacyPaymentFingerprint).digest('hex').slice(0, 2);
  const legacyPath = LEDGER_DIRECTORY + '/' + legacyShard + '.enc';

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const legacy = await readLedger(repo, token, encryptionKey, legacyPath);
    const legacyIndex = legacy.ledger.orders.findIndex((item) => item.paymentFingerprint === fingerprints.legacyPaymentFingerprint);
    if (legacyIndex >= 0) {
      const existing = legacy.ledger.orders[legacyIndex];
      const decision = resolveExistingOrder({
        existing, activationCode, installationFingerprint: fingerprints.installationFingerprint, transferConfirmed, now,
      });
      if (decision.kind === 'reuse') {
        return { created: false, transferred: false, orderId: existing.orderId, codeId: existing.codeId || '', activationCode: existing.activationCode };
      }
      const orders = legacy.ledger.orders.slice();
      orders[legacyIndex] = decision.record;
      const { response } = await writeLedger({ repo, token, encryptionKey, path: legacyPath, current: legacy, orders });
      if (response.ok) {
        return { created: false, transferred: true, orderId: decision.record.orderId, codeId: decision.record.codeId || '', activationCode: decision.record.activationCode };
      }
      if (response.status === 409 || response.status === 422) continue;
      throw new Error('order_ledger_write_failed_http_' + response.status);
    }

    const current = legacyPath === path ? legacy : await readLedger(repo, token, encryptionKey, path);
    const currentIndex = current.ledger.orders.findIndex((item) => item.paymentFingerprint === fingerprints.paymentFingerprint);
    if (currentIndex >= 0) {
      const existing = current.ledger.orders[currentIndex];
      const decision = resolveExistingOrder({
        existing, activationCode, installationFingerprint: fingerprints.installationFingerprint, transferConfirmed, now,
      });
      if (decision.kind === 'reuse') {
        return { created: false, transferred: false, orderId: existing.orderId, codeId: existing.codeId || '', activationCode: existing.activationCode };
      }
      const orders = current.ledger.orders.slice();
      orders[currentIndex] = decision.record;
      const { response } = await writeLedger({ repo, token, encryptionKey, path, current, orders });
      if (response.ok) {
        return { created: false, transferred: true, orderId: decision.record.orderId, codeId: decision.record.codeId || '', activationCode: decision.record.activationCode };
      }
      if (response.status === 409 || response.status === 422) continue;
      throw new Error('order_ledger_write_failed_http_' + response.status);
    }

    if (transferConfirmed) throw new Error('transfer_requested_but_existing_order_not_found');

    const record = {
      orderId: randomUUID(),
      paymentFingerprint: fingerprints.paymentFingerprint,
      installationFingerprint: fingerprints.installationFingerprint,
      status: 'issued',
      codeId: getCodeId(activationCode),
      activationCode: activationCode.trim(),
      transferCount: 0,
      createdAt: now,
    };
    const { response } = await writeLedger({
      repo, token, encryptionKey, path, current,
      orders: [...current.ledger.orders, record],
    });
    if (response.ok) {
      return { created: true, transferred: false, orderId: record.orderId, codeId: record.codeId, activationCode: record.activationCode };
    }
    if (response.status === 409 || response.status === 422) {
      if (attempt < 11) await new Promise((resolve) => setTimeout(resolve, Math.min(25 * 2 ** attempt, 800) + (randomBytes(1)[0] % 40)));
      continue;
    }
    throw new Error('order_ledger_write_failed_http_' + response.status);
  }
  throw new Error('order_ledger_concurrent_update_retry_exhausted');
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((value) => {
    const match = value.match(/^--([^=]+)=(.*)$/u);
    return match ? [match[1], match[2]] : [value.replace(/^--/u, ''), true];
  }));
  if (!args.candidate || !args.output) throw new Error('usage_candidate_and_output_paths_required');
  const encryptionKey = decodeKey(process.env.ORDER_LEDGER_ENCRYPTION_KEY, 'ORDER_LEDGER_ENCRYPTION_KEY');
  const hmacKey = decodeKey(process.env.ORDER_LEDGER_HMAC_KEY, 'ORDER_LEDGER_HMAC_KEY');
  const candidate = readFileSync(args.candidate, 'utf8').trim();
  const result = await recordOrReuseOrder({
    activationCode: candidate,
    order: {
      installationId: process.env.ORDER_INSTALLATION_ID || '',
      amount: process.env.ORDER_PAYMENT_AMOUNT || '',
      paidAt: process.env.ORDER_PAYMENT_DATETIME || '',
      cardLast4: process.env.ORDER_CARD_LAST4 || '',
      trackingCode: process.env.ORDER_TRACKING_CODE || '',
    },
    encryptionKey,
    hmacKey,
    repo: process.env.GITHUB_REPOSITORY || '',
    token: process.env.GITHUB_TOKEN || '',
    transferConfirmed: process.env.ORDER_TRANSFER_CONFIRMED === 'true',
  });
  writeFileSync(args.output, result.activationCode + '\n', { mode: 0o600 });
  process.stdout.write(JSON.stringify({
    created: result.created,
    transferred: result.transferred,
    orderId: result.orderId,
    codeId: result.codeId || 'unavailable',
  }) + '\n');
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  main().catch((error) => {
    process.stderr.write(String(error?.message || 'order_ledger_failed') + '\n');
    process.exitCode = 1;
  });
}
