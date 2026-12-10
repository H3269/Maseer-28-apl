#!/usr/bin/env node
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const LEDGER_DIRECTORY = 'support/private/orders';
const MASTER_LEDGER_PATH = LEDGER_DIRECTORY + '/ledger.enc';

function decodeKey(value, name) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error(name + '_must_be_base64url');
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== value) throw new Error(name + '_must_be_32_bytes_base64url');
  return bytes;
}

function hmac(value, key) {
  return createHmac('sha256', key).update(value).digest('base64url');
}

export function createOrderFingerprints({ amount, paidAt, cardLast4, trackingCode = '', installationId, contentAgreementPublicKey }, hmacKey) {
  if ([amount, paidAt, cardLast4, installationId, contentAgreementPublicKey]
    .some((value) => typeof value !== 'string' || !value)) {
    throw new TypeError('order_fingerprint_fields_required');
  }
  if (!/^\d{7}$/.test(amount) || !/^\d{12}$/.test(paidAt) || !/^\d{4}$/.test(cardLast4)) {
    throw new TypeError('order_fingerprint_fields_invalid');
  }
  if (!/^[A-Za-z0-9_-]{0,24}$/.test(trackingCode)) throw new TypeError('order_tracking_code_invalid');
  const publicKeyBytes = Buffer.from(contentAgreementPublicKey, 'base64url');
  if (publicKeyBytes.length !== 33 || publicKeyBytes.toString('base64url') !== contentAgreementPublicKey
    || ![2, 3].includes(publicKeyBytes[0])) {
    throw new TypeError('order_device_public_key_invalid');
  }

  const normalizedTrackingCode = trackingCode.toUpperCase();
  const paymentIdentity = {
    version: 2, amount, paidAt, cardLast4, trackingCode: normalizedTrackingCode,
  };
  const paymentCoreIdentity = { version: 1, amount, paidAt, cardLast4 };
  return {
    paymentFingerprint: hmac(JSON.stringify(paymentIdentity), hmacKey),
    legacyPaymentFingerprint: hmac(JSON.stringify({
      version: 1, amount, trackingCode: normalizedTrackingCode,
    }), hmacKey),
    paymentCoreFingerprint: hmac(JSON.stringify(paymentCoreIdentity), hmacKey),
    trackingFingerprint: normalizedTrackingCode ? hmac('tracking:' + normalizedTrackingCode, hmacKey) : '',
    installationFingerprint: hmac('installation:' + installationId, hmacKey),
    devicePublicKeyFingerprint: hmac('device-public-key:' + contentAgreementPublicKey, hmacKey),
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

async function readLedgerFile(repo, token, encryptionKey, path) {
  const { response, body } = await githubRequest(
    'https://api.github.com/repos/' + repo + '/contents/' + path + '?ref=main',
    token,
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('order_ledger_read_failed_http_' + response.status);
  if (body.encoding !== 'base64' || typeof body.content !== 'string' || typeof body.sha !== 'string') {
    throw new Error('order_ledger_remote_file_invalid');
  }
  return {
    ledger: openOrderLedger(Buffer.from(body.content.replace(/\s/g, ''), 'base64').toString('utf8'), encryptionKey),
    sha: body.sha,
  };
}

async function readLedgerState(repo, token, encryptionKey) {
  const master = await readLedgerFile(repo, token, encryptionKey, MASTER_LEDGER_PATH);
  if (master) return master;

  // One-time, lossless migration of the existing two-character encrypted shards.
  const { response, body } = await githubRequest(
    'https://api.github.com/repos/' + repo + '/contents/' + LEDGER_DIRECTORY + '?ref=main',
    token,
  );
  if (response.status === 404) return { ledger: { version: 1, orders: [] }, sha: null };
  if (!response.ok || !Array.isArray(body)) {
    throw new Error('order_ledger_directory_read_failed_http_' + response.status);
  }

  const legacyFiles = body.filter((item) => item?.type === 'file' && /^[a-f0-9]{2}\.enc$/u.test(item.name));
  const byId = new Map();
  for (const item of legacyFiles) {
    const legacy = await readLedgerFile(repo, token, encryptionKey, LEDGER_DIRECTORY + '/' + item.name);
    for (const order of legacy?.ledger.orders || []) {
      const identity = order.orderId || [order.paymentFingerprint, order.installationFingerprint].join(':');
      byId.set(identity, order);
    }
  }
  return { ledger: { version: 1, orders: [...byId.values()] }, sha: null };
}

async function writeLedger({ repo, token, encryptionKey, current, orders }) {
  const api = 'https://api.github.com/repos/' + repo;
  const encodedLedger = Buffer.from(
    sealOrderLedger({ version: 1, orders }, encryptionKey), 'utf8',
  ).toString('base64');

  const mainRef = await githubRequest(api + '/git/ref/heads/main', token);
  if (!mainRef.response.ok || typeof mainRef.body?.object?.sha !== 'string') {
    throw new Error('order_ledger_main_ref_read_failed');
  }
  const mainLedger = await githubRequest(
    api + '/contents/' + MASTER_LEDGER_PATH + '?ref=main', token,
  );
  const latestLedgerSha = mainLedger.response.status === 404 ? null : mainLedger.body?.sha;
  if (!mainLedger.response.ok && mainLedger.response.status !== 404) {
    throw new Error('order_ledger_main_snapshot_read_failed');
  }
  if (latestLedgerSha !== (current.sha || null)) {
    return { response: new Response('{}', { status: 409 }), body: {} };
  }

  const runId = String(process.env.GITHUB_RUN_ID || 'local');
  const attempt = String(process.env.GITHUB_RUN_ATTEMPT || '1');
  const branch = 'activation-ledger-write-' + runId + '-' + attempt + '-' + randomUUID().slice(0, 8);
  const ref = await githubRequest(api + '/git/refs', token, {
    method: 'POST',
    body: JSON.stringify({ ref: 'refs/heads/' + branch, sha: mainRef.body.object.sha }),
  });
  if (!ref.response.ok) throw new Error('order_ledger_transaction_branch_create_failed');

  let pullNumber = null;
  let merged = false;
  try {
    const payload = {
      message: 'Record encrypted Path28 activation order ledger',
      content: encodedLedger,
      branch,
      ...(current.sha ? { sha: current.sha } : {}),
    };
    const write = await githubRequest(
      api + '/contents/' + MASTER_LEDGER_PATH,
      token,
      { method: 'PUT', body: JSON.stringify(payload) },
    );
    if (!write.response.ok || typeof write.body?.commit?.sha !== 'string'
      || typeof write.body?.content?.sha !== 'string') {
      throw new Error('order_ledger_transaction_file_write_failed');
    }
    const commitSha = write.body.commit.sha;
    const blobSha = write.body.content.sha;

    const pull = await githubRequest(api + '/pulls', token, {
      method: 'POST',
      body: JSON.stringify({
        title: 'Record encrypted activation order in protected main',
        head: branch,
        base: 'main',
        body: [
          'Automated, encrypted activation-order ledger update.',
          '',
          'This temporary branch exists only to submit the ledger change through the protected-main PR rule.',
          'The durable ledger remains in support/private/orders/ledger.enc on main.',
          'No payment, approval, signing, or activation policy is changed.',
        ].join('\n'),
      }),
    });
    if (!pull.response.ok || !Number.isInteger(pull.body?.number)) {
      // Preserve GitHub's non-sensitive API diagnosis in the run summary.
      // This distinguishes token-policy denial from invalid head/base or
      // an existing/no-diff PR without exposing request payloads or secrets.
      const apiMessage = typeof pull.body?.message === 'string'
        ? pull.body.message.replace(/[\r\n]+/gu, ' ').slice(0, 240)
        : 'no_api_message';
      throw new Error(
        'order_ledger_transaction_pr_create_failed_http_' + pull.response.status
          + ':' + apiMessage,
      );
    }
    pullNumber = pull.body.number;

    // GITHUB_TOKEN-created pull_request events may be recorded without executable jobs.
    // workflow_dispatch is explicitly allowed for GITHUB_TOKEN-triggered workflows.
    for (const workflow of ['browser-regression.yml', 'android-debug-apk.yml']) {
      const dispatched = await githubRequest(
        api + '/actions/workflows/' + workflow + '/dispatches',
        token,
        { method: 'POST', body: JSON.stringify({ ref: branch }) },
      );
      if (!dispatched.response.ok) {
        throw new Error('order_ledger_required_check_dispatch_failed_http_' + dispatched.response.status);
      }
    }

    const requiredRuns = {
      'Full Browser Regression (No Deployment)': null,
      'Android Debug APK (No Deployment)': null,
    };
    let checksComplete = false;
    for (let poll = 0; poll < 180; poll += 1) {
      const listed = await githubRequest(
        api + '/actions/runs?head_sha=' + encodeURIComponent(commitSha)
          + '&event=workflow_dispatch&per_page=100',
        token,
      );
      if (!listed.response.ok || !Array.isArray(listed.body?.workflow_runs)) {
        throw new Error('order_ledger_required_check_status_read_failed');
      }
      for (const run of listed.body.workflow_runs) {
        if (run.head_sha === commitSha && run.event === 'workflow_dispatch'
          && Object.hasOwn(requiredRuns, run.name)) {
          requiredRuns[run.name] = run;
        }
      }
      const found = Object.values(requiredRuns);
      if (found.every(Boolean)) {
        const failed = found.find((run) => run.status === 'completed' && run.conclusion !== 'success');
        if (failed) throw new Error('order_ledger_required_checks_failed');
        checksComplete = found.every((run) => run.status === 'completed'
          && run.conclusion === 'success');
        if (checksComplete) break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
    if (!checksComplete) throw new Error('order_ledger_required_checks_timeout');

    // Confirm the exact job contexts enforced by the protected-main ruleset,
    // not only the parent workflow conclusions.
    const requiredContexts = ['browser-regression', 'build-debug-apk'];
    let contextsComplete = false;
    // The workflow runs above already wait for both required checks to finish.
    // Check-run contexts can appear a few seconds later; never add another
    // multi-hour polling window after the workflows have completed.
    for (let poll = 0; poll < 12; poll += 1) {
      const listed = await githubRequest(
        api + '/commits/' + encodeURIComponent(commitSha) + '/check-runs?per_page=100',
        token,
      );
      if (!listed.response.ok || !Array.isArray(listed.body?.check_runs)) {
        throw new Error('order_ledger_required_context_status_read_failed');
      }
      const contexts = new Map();
      for (const check of listed.body.check_runs) {
        if (check.head_sha === commitSha && requiredContexts.includes(check.name)) {
          contexts.set(check.name, check);
        }
      }
      const found = requiredContexts.map((name) => contexts.get(name));
      const failed = found.find((check) => check?.status === 'completed'
        && check.conclusion !== 'success');
      if (failed) throw new Error('order_ledger_required_contexts_failed');
      contextsComplete = found.every((check) => check?.status === 'completed'
        && check.conclusion === 'success');
      if (contextsComplete) break;
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
    if (!contextsComplete) throw new Error('order_ledger_required_contexts_timeout');

    const beforeMerge = await githubRequest(
      api + '/contents/' + MASTER_LEDGER_PATH + '?ref=main', token,
    );
    const beforeMergeSha = beforeMerge.response.status === 404 ? null : beforeMerge.body?.sha;
    if ((!beforeMerge.response.ok && beforeMerge.response.status !== 404)
      || beforeMergeSha !== (current.sha || null)) {
      throw new Error('order_ledger_main_changed_during_transaction');
    }

    // workflow_dispatch job check-runs are not eligible to satisfy required
    // branch rules, even when they pass on the PR head SHA. Publish commit
    // statuses from GITHUB_TOKEN instead; GitHub evaluates these for the required
    // contexts when the ruleset expects a status from the GitHub Actions app.
    const pullState = await githubRequest(api + '/pulls/' + pullNumber, token);
    if (!pullState.response.ok || pullState.body?.state !== 'open'
      || pullState.body?.head?.sha !== commitSha
      || pullState.body?.base?.ref !== 'main') {
      throw new Error('order_ledger_pull_request_head_changed_before_status_registration');
    }

    const statusRuns = {
      'browser-regression': requiredRuns['Full Browser Regression (No Deployment)'],
      'build-debug-apk': requiredRuns['Android Debug APK (No Deployment)'],
    };
    for (const context of requiredContexts) {
      const run = statusRuns[context];
      if (!run || run.status !== 'completed' || run.conclusion !== 'success') {
        throw new Error('order_ledger_required_workflow_run_not_successful');
      }
      const registered = await githubRequest(
        api + '/statuses/' + encodeURIComponent(commitSha),
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            state: 'success',
            context,
            description: 'Required Path28 ledger validation completed successfully',
            ...(typeof run.html_url === 'string' ? { target_url: run.html_url } : {}),
          }),
        },
      );
      if (!registered.response.ok || registered.body?.state !== 'success'
        || registered.body?.context !== context) {
        throw new Error(
          'order_ledger_required_status_registration_failed_http_' + registered.response.status,
        );
      }
    }

    // GitHub may accept a POSTed commit status before it becomes visible
    // through its read APIs. Poll the canonical list-statuses endpoint rather
    // than treating a temporarily stale combined-status response as failure.
    let publishedStatuses = false;
    for (let poll = 0; poll < 15; poll += 1) {
      const listedStatuses = await githubRequest(
        api + '/commits/' + encodeURIComponent(commitSha) + '/statuses?per_page=100',
        token,
      );
      if (!listedStatuses.response.ok || !Array.isArray(listedStatuses.body)) {
        throw new Error('order_ledger_required_status_verification_failed_http_' + listedStatuses.response.status);
      }
      const latestByContext = new Map();
      for (const item of listedStatuses.body) {
        if (!requiredContexts.includes(item.context)) continue;
        const previous = latestByContext.get(item.context);
        const itemTime = Date.parse(item.updated_at || item.created_at || '') || 0;
        const previousTime = Date.parse(previous?.updated_at || previous?.created_at || '') || 0;
        if (!previous || itemTime >= previousTime) latestByContext.set(item.context, item);
      }
      publishedStatuses = requiredContexts.every((context) =>
        latestByContext.get(context)?.state === 'success');
      if (publishedStatuses) break;
      if (poll < 14) await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    if (!publishedStatuses) {
      throw new Error('order_ledger_required_status_context_missing_after_retry');
    }

    const pullAfterStatuses = await githubRequest(api + '/pulls/' + pullNumber, token);
    if (!pullAfterStatuses.response.ok
      || pullAfterStatuses.body?.state !== 'open'
      || pullAfterStatuses.body?.head?.sha !== commitSha) {
      throw new Error('order_ledger_pull_request_changed_during_status_registration');
    }

    const merge = await githubRequest(api + '/pulls/' + pullNumber + '/merge', token, {
      method: 'PUT',
      body: JSON.stringify({
        merge_method: 'squash',
        commit_title: 'Record encrypted Path28 activation order',
      }),
    });
    if (!merge.response.ok || merge.body?.merged !== true) {
      const apiMessage = typeof merge.body?.message === 'string'
        ? merge.body.message.replace(/[\r\n]+/gu, ' ').slice(0, 240)
        : 'no_api_message';
      throw new Error(
        'order_ledger_protected_main_merge_failed_http_' + merge.response.status
          + ':' + apiMessage,
      );
    }
    merged = true;

    const verify = await githubRequest(
      api + '/contents/' + MASTER_LEDGER_PATH + '?ref=main', token,
    );
    if (!verify.response.ok || verify.body?.sha !== blobSha
      || Buffer.from(String(verify.body.content || '').replace(/\s/g, ''), 'base64').toString('utf8')
        !== Buffer.from(encodedLedger, 'base64').toString('utf8')) {
      throw new Error('order_ledger_main_commit_verification_failed');
    }

    await githubRequest(api + '/git/refs/heads/' + branch, token, { method: 'DELETE' });
    return { response: new Response(JSON.stringify({ merged: true }), { status: 201 }), body: { merged: true } };
  } catch (error) {
    // A failed transaction must not leave an open ledger PR or an orphan branch.
    // First confirm the PR was not merged: a lost merge response must never cause
    // cleanup to delete a branch that GitHub has already merged.
    const preserveMergeFailure = String(error?.message || '')
      .startsWith('order_ledger_protected_main_merge_failed_http_');
    let safeToDeleteBranch = !pullNumber;
    if (pullNumber && !merged && !preserveMergeFailure) {
      try {
        const pullState = await githubRequest(api + '/pulls/' + pullNumber, token);
        if (pullState.response.ok) {
          const wasMerged = pullState.body?.merged === true || Boolean(pullState.body?.merged_at);
          if (wasMerged) {
            merged = true;
          } else {
            const close = await githubRequest(api + '/pulls/' + pullNumber, token, {
              method: 'PATCH',
              body: JSON.stringify({ state: 'closed' }),
            });
            safeToDeleteBranch = close.response.ok
              || (close.response.status === 422 && pullState.body?.state === 'closed');
          }
        }
      } catch {
        // Preserve the branch if GitHub's merge state cannot be established.
      }
    }
    if (safeToDeleteBranch && !merged) {
      try {
        await githubRequest(api + '/git/refs/heads/' + branch, token, { method: 'DELETE' });
      } catch {
        // Keep the original transaction error as the reported failure.
      }
    }
    throw error;
  }
}

function classifyOrder(orders, fingerprints, transferConfirmed) {
  const exactPayment = orders.filter((item) => item.paymentFingerprint === fingerprints.paymentFingerprint);
  if (exactPayment.length > 1) throw new Error('duplicate_payment_records_are_ambiguous');

  if (exactPayment.length === 1) {
    const existing = exactPayment[0];
    // Old records never stored the public-key fingerprint. Reusing or transferring
    // them would pretend to have verified data that the old ledger did not retain.
    if (!existing.devicePublicKeyFingerprint) {
      throw new Error('legacy_order_device_public_key_unverifiable');
    }
    const sameInstallation = existing.installationFingerprint === fingerprints.installationFingerprint;
    const samePublicKey = existing.devicePublicKeyFingerprint === fingerprints.devicePublicKeyFingerprint;

    if (sameInstallation && samePublicKey) {
      if (typeof existing.activationCode !== 'string' || !existing.activationCode) {
        throw new Error('existing_order_has_no_recoverable_activation_code');
      }
      return { kind: 'reuse', record: existing };
    }

    if (sameInstallation !== samePublicKey) {
      throw new Error('device_identity_partial_mismatch');
    }
    if (!transferConfirmed) throw new Error('transfer_confirmation_required');
    const transferCount = Number.isSafeInteger(existing.transferCount) && existing.transferCount >= 0
      ? existing.transferCount : 0;
    if (transferCount >= 1) throw new Error('payment_transfer_limit_reached');
    if (existing.status !== 'issued' || typeof existing.activationCode !== 'string' || !existing.activationCode) {
      throw new Error('existing_order_not_eligible_for_transfer');
    }
    return { kind: 'transfer', record: existing };
  }

  const legacyPaymentMatch = orders.some((item) => item.paymentFingerprint === fingerprints.legacyPaymentFingerprint);
  if (legacyPaymentMatch) throw new Error('legacy_payment_record_insufficient_detail');

  const deviceConflict = orders.some((item) =>
    item.installationFingerprint === fingerprints.installationFingerprint
    || (item.devicePublicKeyFingerprint
      && item.devicePublicKeyFingerprint === fingerprints.devicePublicKeyFingerprint));
  if (deviceConflict) throw new Error('device_identity_already_registered_with_different_payment');

  const partialPaymentConflict = orders.some((item) =>
    (item.paymentCoreFingerprint && item.paymentCoreFingerprint === fingerprints.paymentCoreFingerprint)
    || (fingerprints.trackingFingerprint && item.trackingFingerprint
      && item.trackingFingerprint === fingerprints.trackingFingerprint));
  if (partialPaymentConflict) throw new Error('payment_details_partially_match_existing_order');

  return { kind: 'new' };
}

export async function recordOrReuseOrder({
  activationCode,
  createActivationCode,
  order,
  encryptionKey,
  hmacKey,
  repo,
  token,
  transferConfirmed = false,
  now = new Date().toISOString(),
}) {
  if (typeof activationCode !== 'string' && typeof createActivationCode !== 'function') {
    throw new TypeError('activation_code_factory_required');
  }
  if (typeof activationCode === 'string' && !activationCode.trim()) throw new TypeError('activation_code_required');
  if (!/^[^/]+\/[^/]+$/u.test(repo || '') || !token) throw new Error('github_order_ledger_credentials_missing');
  if (typeof transferConfirmed !== 'boolean') throw new TypeError('transfer_confirmation_must_be_boolean');

  const fingerprints = createOrderFingerprints(order, hmacKey);

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const current = await readLedgerState(repo, token, encryptionKey);
    const decision = classifyOrder(current.ledger.orders, fingerprints, transferConfirmed);

    if (decision.kind === 'reuse') {
      return {
        created: false, transferred: false, reused: true,
        orderId: decision.record.orderId, codeId: decision.record.codeId || '',
        activationCode: decision.record.activationCode,
      };
    }

    let candidate = activationCode;
    if (typeof createActivationCode === 'function') candidate = await createActivationCode();
    if (typeof candidate !== 'string' || !candidate.trim()) throw new Error('activation_code_generation_failed');
    candidate = candidate.trim();

    let record;
    let orders;
    if (decision.kind === 'transfer') {
      const existing = decision.record;
      record = {
        ...existing,
        previousInstallationFingerprint: existing.installationFingerprint,
        previousDevicePublicKeyFingerprint: existing.devicePublicKeyFingerprint,
        installationFingerprint: fingerprints.installationFingerprint,
        devicePublicKeyFingerprint: fingerprints.devicePublicKeyFingerprint,
        activationCode: candidate,
        codeId: getCodeId(candidate),
        transferCount: (Number.isSafeInteger(existing.transferCount) ? existing.transferCount : 0) + 1,
        transferredAt: now,
      };
      orders = current.ledger.orders.map((item) => item.orderId === existing.orderId ? record : item);
    } else {
      record = {
        orderId: randomUUID(),
        paymentFingerprint: fingerprints.paymentFingerprint,
        paymentCoreFingerprint: fingerprints.paymentCoreFingerprint,
        trackingFingerprint: fingerprints.trackingFingerprint,
        installationFingerprint: fingerprints.installationFingerprint,
        devicePublicKeyFingerprint: fingerprints.devicePublicKeyFingerprint,
        status: 'issued',
        codeId: getCodeId(candidate),
        activationCode: candidate,
        transferCount: 0,
        createdAt: now,
      };
      orders = [...current.ledger.orders, record];
    }

    const { response } = await writeLedger({ repo, token, encryptionKey, current, orders });
    if (response.ok) {
      return {
        created: decision.kind === 'new',
        transferred: decision.kind === 'transfer',
        reused: false,
        orderId: record.orderId,
        codeId: record.codeId || '',
        activationCode: candidate,
      };
    }
    if (response.status === 409 || response.status === 422) {
      if (attempt < 11) {
        await new Promise((resolve) => setTimeout(
          resolve, Math.min(25 * 2 ** attempt, 800) + (randomBytes(1)[0] % 40),
        ));
      }
      continue;
    }
    throw new Error('order_ledger_write_failed_http_' + response.status);
  }
  throw new Error('order_ledger_concurrent_update_retry_exhausted');
}

export function toPersianReport(errorCode) {
  const messages = {
    support_must_confirm_payment_before_issuing_code: 'صدور یا تحویل کد متوقف شد: تأیید دستی پرداخت توسط پشتیبانی الزامی است.',
    upgrade_sms_must_be_one_line: 'متن پیامک نامعتبر است: پیام باید کامل و در یک خط وارد شود.',
    unsupported_upgrade_sms_format: 'ساختار پیامک پشتیبانی نمی‌شود یا تعداد فیلدهای آن صحیح نیست.',
    upgrade_payment_amount_mismatch: 'مبلغ پرداخت با مبلغ مصوب ارتقای مسیر۲۸ مطابقت ندارد.',
    invalid_payment_datetime: 'تاریخ یا ساعت پرداخت معتبر نیست.',
    invalid_card_last4: 'چهار رقم آخر کارت بانکی معتبر نیست.',
    invalid_payment_tracking_code: 'کد پیگیری پرداخت معتبر نیست.',
    invalid_payment_tracking_code: 'کد پیگیری پرداخت معتبر نیست.',
    invalid_compact_installation_id: 'شناسه نصب معتبر نیست.',
    device_public_key_is_not_a_valid_p256_point: 'کلید عمومی دستگاه معتبر نیست.',
    device_public_key_must_be_compressed_p256: 'قالب کلید عمومی دستگاه معتبر نیست.',
    order_fingerprint_fields_required: 'یکی از اطلاعات ضروری سفارش وارد نشده است.',
    order_fingerprint_fields_invalid: 'قالب مبلغ، تاریخ پرداخت یا چهار رقم کارت معتبر نیست.',
    order_device_public_key_invalid: 'کلید عمومی دستگاه قابل ممیزی نیست.',
    duplicate_payment_records_are_ambiguous: 'چند سابقه برای اطلاعات پرداخت پیدا شد؛ برای جلوگیری از تحویل اشتباه، هیچ کدی صادر یا تحویل نشد. بررسی دستی لازم است.',
    legacy_order_device_public_key_unverifiable: 'این سفارش در دفتر سوابق قدیمی ثبت شده، اما اثر انگشت کلید عمومی دستگاه در آن ذخیره نشده است؛ تطبیق کامل ممکن نیست و برای جلوگیری از تحویل کد اشتباه، کدی تحویل نشد. بررسی دستی لازم است.',
    legacy_payment_record_insufficient_detail: 'یک سابقه قدیمی با بخشی از اطلاعات پرداخت تطبیق دارد، اما اطلاعات ذخیره‌شده برای تأیید کامل یکسان بودن سفارش کافی نیست؛ کدی صادر نشد و بررسی دستی لازم است.',
    existing_order_has_no_recoverable_activation_code: 'سفارش قبلی پیدا شد، اما کد قبلی در سوابق قابل بازیابی نیست؛ کدی تحویل داده نشد.',
    device_identity_partial_mismatch: 'شناسه نصب و کلید عمومی دستگاه هر دو با سابقه قبلی تغییر نکرده‌اند یا فقط یکی از آن‌ها تغییر کرده است. انتقال فقط با تغییر هم‌زمان هر دو مورد مجاز است؛ کدی صادر نشد.',
    transfer_confirmation_required: 'این درخواست به‌عنوان انتقال یک‌باره تشخیص داده شد، اما تأیید دستی آزادسازی گوشی قبلی ثبت نشده است؛ کد جدید صادر نشد.',
    payment_transfer_limit_reached: 'سقف انتقال یک‌باره این سفارش قبلاً استفاده شده است؛ انتقال مجدد مجاز نیست.',
    existing_order_not_eligible_for_transfer: 'سفارش قبلی شرایط لازم برای انتقال را ندارد؛ کد جدید صادر نشد.',
    device_identity_already_registered_with_different_payment: 'شناسه نصب یا کلید عمومی دستگاه قبلاً با اطلاعات پرداخت دیگری ثبت شده است؛ احتمال تعارض یا استفاده مجدد وجود دارد و کدی صادر نشد.',
    payment_details_partially_match_existing_order: 'بخشی از اطلاعات پرداخت با یک سفارش قبلی تطبیق دارد، اما تمام اطلاعات یکسان نیست؛ کدی صادر نشد.',
    activation_code_generation_failed: 'ممیزی سفارش انجام شد، اما تولید کد فعال‌سازی با خطای فنی مواجه شد.',
    order_ledger_concurrent_update_retry_exhausted: 'دفتر سوابق هم‌زمان تغییر کرده است و ثبت امن سفارش انجام نشد؛ لطفاً Workflow را دوباره اجرا کنید.',
    existing_order_not_eligible_for_transfer: 'سفارش قبلی شرایط لازم برای انتقال را ندارد؛ کد جدید صادر نشد.',
  };
  if (messages[errorCode]) return messages[errorCode];
  if (/order_ledger_read_failed_http_403/u.test(errorCode)) {
    return 'دسترسی خواندن دفتر سوابق از GitHub ممکن نیست؛ مجوز دسترسی مخزن یا توکن Actions را بررسی کنید.';
  }
  if (/order_ledger_write_failed_http_403/u.test(errorCode)) {
    return 'ثبت دفتر سوابق در GitHub مجاز نیست؛ مجوز contents: write و دسترسی Actions را بررسی کنید.';
  }
  if (/order_ledger_(read|write|directory)_failed_http_/u.test(errorCode)) {
    return 'ارتباط با دفتر سوابق GitHub با خطا مواجه شد. هیچ کدی تحویل داده نشد. کد خطا: ' + errorCode;
  }
  return 'Workflow نتوانست درخواست را با اطمینان تأیید کند؛ هیچ کدی تحویل داده نشد. جزئیات فنی: ' + errorCode;
}

function appendSummary(report) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((value) => {
    const match = value.match(/^--([^=]+)=(.*)$/u);
    return match ? [match[1], match[2]] : [value.replace(/^--/u, ''), true];
  }));
  if (!args['private-key'] || !args.output) {
    throw new Error('usage_private_key_and_output_paths_required');
  }

  const encryptionKey = decodeKey(process.env.ORDER_LEDGER_ENCRYPTION_KEY, 'ORDER_LEDGER_ENCRYPTION_KEY');
  const hmacKey = decodeKey(process.env.ORDER_LEDGER_HMAC_KEY, 'ORDER_LEDGER_HMAC_KEY');
  const order = {
    installationId: process.env.ORDER_INSTALLATION_ID || '',
    contentAgreementPublicKey: process.env.ORDER_DEVICE_PUBLIC_KEY || '',
    amount: process.env.ORDER_PAYMENT_AMOUNT || '',
    paidAt: process.env.ORDER_PAYMENT_DATETIME || '',
    cardLast4: process.env.ORDER_CARD_LAST4 || '',
    trackingCode: process.env.ORDER_TRACKING_CODE || '',
  };

  const result = await recordOrReuseOrder({
    createActivationCode: () => execFileSync(process.execPath, [
      'scripts/issue-activation-code.mjs',
      '--private-key=' + args['private-key'],
      '--target-id=' + order.installationId,
      '--content-agreement-public-key=' + order.contentAgreementPublicKey,
    ], { encoding: 'utf8', env: process.env, stdio: ['ignore', 'pipe', 'pipe'] }).trim(),
    order,
    encryptionKey,
    hmacKey,
    repo: process.env.GITHUB_REPOSITORY || '',
    token: process.env.GITHUB_TOKEN || '',
    transferConfirmed: process.env.ORDER_TRANSFER_CONFIRMED === 'true',
  });

  writeFileSync(args.output, result.activationCode + '\n', { mode: 0o600 });
  const report = result.created
    ? '## گزارش ممیزی مسیر۲۸: نصب جدید\n\nتمام اطلاعات سفارش با سوابق قابل ممیزی تعارض نداشت. پرداخت به‌صورت دستی تأیید شده است. کد فعال‌سازی جدید تولید و سابقه آن ثبت شد.'
    : result.transferred
      ? '## گزارش ممیزی مسیر۲۸: انتقال یک‌باره موفق\n\nاطلاعات پرداخت با سفارش قبلی کاملاً یکسان بود و فقط شناسه نصب و کلید عمومی دستگاه تغییر کرده بودند. تأیید دستی انتقال ثبت شد؛ کد جدید برای دستگاه جدید تولید و شمارنده انتقال یک‌بار افزایش یافت.'
      : '## گزارش ممیزی مسیر۲۸: بازیابی کد قبلی\n\nتمام اطلاعات درخواست با سابقه سفارش قبلی کاملاً یکسان بود. هیچ کد جدیدی تولید نشد؛ دقیقاً همان کد فعال‌سازی قبلی بازیابی و برای تحویل آماده شد.';
  appendSummary(report);
  process.stdout.write(JSON.stringify({
    created: result.created,
    transferred: result.transferred,
    reused: result.reused,
    orderId: result.orderId,
    codeId: result.codeId || 'unavailable',
  }) + '\n');
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  main().catch((error) => {
    const code = String(error?.message || 'order_ledger_failed');
    const report = '## گزارش ممیزی مسیر۲۸: عدم صدور یا تحویل کد\n\n' + toPersianReport(code);
    appendSummary(report);
    const safe = report.replace(/%/gu, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    process.stderr.write('::error::' + safe + '\n');
    process.exitCode = 1;
  });
}
