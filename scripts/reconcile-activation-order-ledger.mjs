#!/usr/bin/env node
// Audit only: never write, replace, or delete repository ledger records.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openOrderLedger, sealOrderLedger } from './activation-order-ledger.mjs';

const LEDGER_PATH = 'support/private/orders/ledger.enc';
const SOURCE_PRS = [27, 29, 31, 33, 36, 38, 40];

function decodeEncryptionKey(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error('reconciliation_encryption_key_missing_or_invalid');
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== value) throw new Error('reconciliation_encryption_key_must_be_32_bytes_base64url');
  return bytes;
}

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  return JSON.stringify(value);
}

function conflictComparison(previous, current) {
  const fields = [
    'orderId', 'activationCode', 'installationFingerprint',
    'devicePublicKeyFingerprint', 'paymentCoreFingerprint',
    'trackingFingerprint', 'transferCount',
    'previousInstallationFingerprint', 'previousDevicePublicKeyFingerprint',
    'transferredAt', 'status', 'createdAt',
  ];
  return fields.map((field) => field + '_' + (
    previous[field] === current[field] ? 'same' : 'different'
  )).join('_');
}

function addUnique(index, value, orderId, label, source, order) {
  if (typeof value !== 'string' || !value) return;
  const previous = index.get(value);
  if (previous && previous.identity !== orderId) {
    const comparison = conflictComparison(previous.order, order);
    throw new Error(
      'reconciliation_' + label + '_conflict_between_' + previous.source + '_and_' + source
      + '__record_comparison__' + comparison,
    );
  }
  index.set(value, { identity: orderId, source, order });
}

function validateOrderRecord(order) {
  if (!order || typeof order !== 'object' || Array.isArray(order)) {
    throw new Error('reconciliation_order_record_invalid');
  }
  for (const field of ['paymentFingerprint', 'installationFingerprint', 'activationCode']) {
    if (typeof order[field] !== 'string' || !order[field].trim()) {
      throw new Error('reconciliation_order_' + field + '_missing');
    }
  }
  if (order.orderId !== undefined
    && (typeof order.orderId !== 'string' || !order.orderId.trim())) {
    throw new Error('reconciliation_order_id_invalid');
  }
  for (const field of [
    'paymentCoreFingerprint', 'trackingFingerprint', 'devicePublicKeyFingerprint',
    'previousInstallationFingerprint', 'previousDevicePublicKeyFingerprint',
    'codeId', 'status', 'createdAt', 'transferredAt',
  ]) {
    if (order[field] !== undefined && (typeof order[field] !== 'string' || !order[field].trim())) {
      throw new Error('reconciliation_order_' + field + '_invalid');
    }
  }
  const transferCount = order.transferCount === undefined ? 0 : order.transferCount;
  if (!Number.isSafeInteger(transferCount) || transferCount < 0 || transferCount > 1) {
    throw new Error('reconciliation_order_transfer_count_invalid');
  }
  const hasPreviousInstallation = order.previousInstallationFingerprint !== undefined;
  const hasPreviousPublicKey = order.previousDevicePublicKeyFingerprint !== undefined;
  if (hasPreviousInstallation !== hasPreviousPublicKey
    || (transferCount === 1) !== hasPreviousInstallation) {
    throw new Error('reconciliation_order_transfer_history_inconsistent');
  }
  if (transferCount === 1 && (!order.devicePublicKeyFingerprint || !order.transferredAt)) {
    throw new Error('reconciliation_order_transfer_record_incomplete');
  }
  if (order.status !== undefined && !['issued'].includes(order.status)) {
    throw new Error('reconciliation_order_status_invalid');
  }
  return order.orderId || order.paymentFingerprint + ':' + order.installationFingerprint;
}

export function reconcileOrderLedgers(snapshots) {
  if (!Array.isArray(snapshots) || snapshots.length < 2) throw new TypeError('reconciliation_snapshots_required');
  const byId = new Map();
  const sourceByIdentity = new Map();
  let exactDuplicates = 0;
  let sourceRecords = 0;
  for (const snapshot of snapshots) {
    if (!snapshot || snapshot.ledger?.version !== 1 || !Array.isArray(snapshot.ledger.orders)) throw new Error('reconciliation_source_ledger_schema_invalid');
    sourceRecords += snapshot.ledger.orders.length;
    for (const order of snapshot.ledger.orders) {
      const identity = validateOrderRecord(order);
      const previous = byId.get(identity);
      if (previous) {
        if (canonical(previous) !== canonical(order)) throw new Error('reconciliation_same_order_has_conflicting_versions');
        exactDuplicates += 1;
      } else {
        byId.set(identity, order);
        sourceByIdentity.set(identity, snapshot.source || 'unknown');
      }
    }
  }

  const indexes = {
    paymentFingerprint: new Map(),
    paymentCoreFingerprint: new Map(),
    trackingFingerprint: new Map(),
    installationFingerprint: new Map(),
    devicePublicKeyFingerprint: new Map(),
  };
  for (const [identity, order] of byId) {
    const source = sourceByIdentity.get(identity) || 'unknown';
    addUnique(indexes.paymentFingerprint, order.paymentFingerprint, identity, 'payment_fingerprint', source, order);
    addUnique(indexes.paymentCoreFingerprint, order.paymentCoreFingerprint, identity, 'payment_core_fingerprint', source, order);
    addUnique(indexes.trackingFingerprint, order.trackingFingerprint, identity, 'tracking_fingerprint', source, order);
    addUnique(indexes.installationFingerprint, order.installationFingerprint, identity, 'device_installation', source, order);
    addUnique(indexes.installationFingerprint, order.previousInstallationFingerprint, identity, 'device_installation', source, order);
    addUnique(indexes.devicePublicKeyFingerprint, order.devicePublicKeyFingerprint, identity, 'device_public_key', source, order);
    addUnique(indexes.devicePublicKeyFingerprint, order.previousDevicePublicKeyFingerprint, identity, 'device_public_key', source, order);
  }
  return {
    ledger: { version: 1, orders: [...byId.values()] },
    sourceRecords,
    uniqueOrders: byId.size,
    exactDuplicates,
  };
}

async function githubJson(repo, token, path) {
  const response = await fetch('https://api.github.com/repos/' + repo + path, {
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28' },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error('reconciliation_github_api_failed_http_' + response.status);
  return body;
}

function decodeContents(body) {
  if (body?.encoding !== 'base64' || typeof body.content !== 'string') throw new Error('reconciliation_encrypted_source_unavailable');
  return Buffer.from(body.content.replace(/\s/gu, ''), 'base64').toString('utf8');
}

async function readLedgerAt(repo, token, key, ref) {
  const encodedPath = LEDGER_PATH.split('/').map(encodeURIComponent).join('/');
  const body = await githubJson(repo, token, '/contents/' + encodedPath + '?ref=' + encodeURIComponent(ref));
  return openOrderLedger(decodeContents(body), key);
}

async function collectSnapshots(repo, token, key) {
  const mainRef = await githubJson(repo, token, '/git/ref/heads/main');
  const mainSha = mainRef?.object?.sha;
  if (!/^[a-f0-9]{40}$/u.test(mainSha || '')) throw new Error('reconciliation_main_ref_invalid');
  const snapshots = [{ source: 'main', ledger: await readLedgerAt(repo, token, key, mainSha) }];

  for (const number of SOURCE_PRS) {
    const pr = await githubJson(repo, token, '/pulls/' + number);
    if (pr.merged_at || pr.base?.ref !== 'main' || pr.base?.repo?.full_name !== repo
      || pr.head?.repo?.full_name !== repo || !/^[a-f0-9]{40}$/u.test(pr.head?.sha || '')) {
      throw new Error('reconciliation_source_pr_metadata_invalid_' + number);
    }
    const files = await githubJson(repo, token, '/pulls/' + number + '/files?per_page=100');
    if (!Array.isArray(files) || files.length !== 1 || files[0]?.filename !== LEDGER_PATH || files[0]?.status !== 'modified') {
      throw new Error('reconciliation_source_pr_changed_files_invalid_' + number);
    }
    snapshots.push({ source: 'PR-' + number, headSha: pr.head.sha, ledger: await readLedgerAt(repo, token, key, pr.head.sha) });
  }

  for (let index = 0; index < SOURCE_PRS.length; index += 1) {
    const number = SOURCE_PRS[index];
    const expectedHead = snapshots[index + 1]?.headSha;
    const latestPr = await githubJson(repo, token, '/pulls/' + number);
    if (latestPr?.head?.sha !== expectedHead || latestPr?.base?.ref !== 'main'
      || latestPr?.merged_at || latestPr?.head?.repo?.full_name !== repo) {
      throw new Error('reconciliation_source_pr_changed_during_audit_' + number);
    }
  }
  const latestMainRef = await githubJson(repo, token, '/git/ref/heads/main');
  if (latestMainRef?.object?.sha !== mainSha) throw new Error('reconciliation_main_changed_during_audit');
  return { snapshots, mainSha };
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY || '';
  const token = process.env.GITHUB_TOKEN || '';
  const key = decodeEncryptionKey(process.env.ORDER_LEDGER_ENCRYPTION_KEY);
  if (!/^[^/]+\/[^/]+$/u.test(repo) || !token) throw new Error('reconciliation_github_credentials_missing');
  const { snapshots, mainSha } = await collectSnapshots(repo, token, key);
  const result = reconcileOrderLedgers(snapshots);
  const encrypted = sealOrderLedger(result.ledger, key);
  const reopened = openOrderLedger(encrypted, key);
  if (canonical(reopened) !== canonical(result.ledger)
    || reopened.orders.length !== result.uniqueOrders) {
    throw new Error('reconciliation_output_round_trip_verification_failed');
  }
  const outputDirectory = process.env.RECONCILIATION_OUTPUT_DIR || join(process.env.RUNNER_TEMP || '.', 'path28-ledger-reconciliation');
  mkdirSync(outputDirectory, { recursive: true });
  const outputPath = join(outputDirectory, 'ledger.enc');
  writeFileSync(outputPath, encrypted + '\n', { mode: 0o600 });
  const persistedCiphertext = readFileSync(outputPath, 'utf8').trim();
  const persistedLedger = openOrderLedger(persistedCiphertext, key);
  if (canonical(persistedLedger) !== canonical(result.ledger)
    || persistedLedger.orders.length !== result.uniqueOrders) {
    throw new Error('reconciliation_persisted_output_verification_failed');
  }

  const report = [
    '## ممیزی امن دفتر سفارش‌های مسیر۲۸',
    '',
    '- وضعیت: تطبیق رمزگشایی‌شده بدون تعارض انجام شد.',
    '- نسخه main ممیزی‌شده: ' + mainSha,
    '- تعداد منابع: ' + snapshots.length,
    '- تعداد کل رکوردهای مشاهده‌شده با احتساب تکرارها: ' + result.sourceRecords,
    '- تعداد سفارش‌های یکتا: ' + result.uniqueOrders,
    '- نسخه‌های کاملاً یکسان و تکراری که فقط یک‌بار نگه داشته شدند: ' + result.exactDuplicates,
    '- خروجی: فایل رمزگذاری‌شده تجمیع‌شده؛ هنوز در main نوشته نشده است.',
    '',
    'هیچ شناسهٔ پرداخت، شناسهٔ دستگاه یا کد فعال‌سازی در گزارش منتشر نشده است.',
  ].join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
  process.stdout.write(JSON.stringify({ mainSha, sourceCount: snapshots.length, sourceRecords: result.sourceRecords, uniqueOrders: result.uniqueOrders, exactDuplicates: result.exactDuplicates, outputPath }) + '\n');
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  main().catch((error) => {
    const code = String(error?.message || 'reconciliation_failed');
    const report = '## ممیزی امن دفتر سفارش‌های مسیر۲۸: متوقف شد\n\nهیچ فایلی در مخزن تغییر نکرد. علت فنی: ' + code + '.';
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
    process.stderr.write('::error::' + report.replace(/\n/gu, '%0A') + '\n');
    process.exitCode = 1;
  });
}
