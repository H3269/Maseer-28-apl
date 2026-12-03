import { getAccessSnapshot } from '../access/accessService.js';
import { storeEncryptedOfflineRecord, storeEncryptedBundleRecord, readEncryptedOfflineRecord, getInstallationIdentity, signWithInstallationKey } from '../access/nativeOfflineVault.js';
import { makeDailyAssistantTurn } from '../assistant/dailyAssistantTurn.js';
import { getDailyAssistantQuestionById } from '../assistant/dailyAssistantQuestions.js';
import { getCanonicalTopicIdForCategory } from '../journey/relationshipSafetyGate.js';

const DEFAULT_API_BASE = import.meta.env?.VITE_CONTENT_API_URL || '/api';

function buildAuthorizationHeaders({ installationId, activationCode }, testFullAccess = false) {
  if (testFullAccess) {
    return { 'X-Test-Full-Access': 'true', Accept: 'application/json', 'Cache-Control': 'no-store' };
  }
  if (typeof installationId !== 'string' || !installationId.trim()
    || typeof activationCode !== 'string' || !activationCode.trim()) {
    throw new Error('برای دریافت محتوای کامل، کد فعال‌سازی معتبر و شناسه نصب لازم است.');
  }
  return {
    Authorization: `Bearer ${activationCode.trim()}`,
    'X-Installation-ID': installationId.trim(),
    Accept: 'application/json',
    'Cache-Control': 'no-store',
  };
}


async function addInstallationProof(headers, { method, path, body = '', installationId } = {}) {
  if (globalThis.Capacitor?.isNativePlatform?.() !== true || !headers.Authorization) return headers;
  const identity = await getInstallationIdentity();
  if (!installationId || identity.installationId !== installationId) {
    throw new Error('installation_identity_mismatch');
  }
  const timestamp = String(Date.now());
  const message = [String(method).toUpperCase(), path, timestamp, installationId.toLowerCase(), body].join('\n');
  const proof = await signWithInstallationKey(message);
  if (proof.installationId !== installationId) throw new Error('installation_signature_identity_mismatch');
  headers['X-Installation-Public-Key'] = identity.publicKey;
  headers['X-Installation-Timestamp'] = timestamp;
  headers['X-Installation-Signature'] = proof.signature;
  return headers;
}

async function requestJson(path, credentials, {
  fetchImpl = globalThis.fetch,
  apiBaseUrl = DEFAULT_API_BASE,
  testFullAccess = false,
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('اتصال به سرویس محتوای امن در دسترس نیست.');
  let base = String(apiBaseUrl || '/api');
  while (base.endsWith('/')) base = base.slice(0, -1);
  const headers = buildAuthorizationHeaders(credentials, testFullAccess);
  await addInstallationProof(headers, {
    method: 'GET',
    path,
    installationId: credentials?.installationId,
  });
  const response = await fetchImpl(`${base}${path}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const error = new Error(response.status === 401
      ? 'مجوز دسترسی کامل در سرور تأیید نشد؛ اتصال و کد فعال‌سازی را بررسی کن.'
      : response.status === 404
        ? 'محتوای درخواستی در سرویس امن پیدا نشد.'
        : 'دریافت محتوای کامل از سرور ناموفق بود. اتصال را بررسی کن و دوباره تلاش کن.');
    error.status = response.status;
    error.code = errorBody?.error || 'content_api_failed';
    throw error;
  }
  return response.json();
}

async function requestPremiumWithOfflineFallback(path, credentials, options, contentId) {
  const native = globalThis.Capacitor?.isNativePlatform?.() === true;
  try {
    const payload = await requestJson(path, credentials, options);
    if (native && payload?.access?.tier === 'full' && typeof payload.contentRevision === 'string') {
      try {
        await storeEncryptedOfflineRecord({
          contentId,
          revision: payload.contentRevision,
          plaintext: JSON.stringify(payload),
        });
        payload.offlineCacheStatus = 'stored';
      } catch {
        // Online access remains available, but the UI must not claim offline readiness.
        payload.offlineCacheStatus = 'not_stored';
      }
    }
    return payload;
  } catch (error) {
    // Never use a cached entitlement after an explicit authorization/HTTP failure.
    if (!native || error?.status || getAccessSnapshot().status !== 'verified') throw error;
    try {
      const record = await readEncryptedOfflineRecord({ contentId });
      const payload = JSON.parse(record.plaintext);
      if (payload?.access?.tier !== 'full' || typeof payload.contentRevision !== 'string') throw new Error('invalid_offline_entitlement');
      return { ...payload, offlineCacheStatus: 'available' };
    } catch {
      throw error;
    }
  }
}

function paidBundleBaseUrl() {
  const base = globalThis.document?.baseURI || globalThis.location?.href || 'http://localhost/';
  return new URL('content/paid-v1/', base).toString();
}

async function loadPaidBundleManifest(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('paid_bundle_fetch_unavailable');
  const response = await fetchImpl(new URL('manifest.json', paidBundleBaseUrl()).toString(), {
    method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
  });
  if (!response.ok) throw new Error('paid_bundle_manifest_unavailable');
  const manifest = await response.json();
  if (manifest?.schema !== 1 || manifest?.productId !== 'maseer28'
    || !Array.isArray(manifest.records) || manifest.records.length !== 39) {
    throw new Error('paid_bundle_manifest_invalid');
  }
  const ids = new Set();
  for (const item of manifest.records) {
    if (!item || typeof item.contentId !== 'string' || ids.has(item.contentId)
      || typeof item.revision !== 'string' || !/^[a-f0-9]{64}$/u.test(item.revision)
      || typeof item.file !== 'string'
      || !/^(?:topics\/T(?:0[1-9]|[12][0-9]|3[0-4])\.json\.enc|books\/book[1-5]\.json\.enc)$/u.test(item.file)) {
      throw new Error('paid_bundle_manifest_record_invalid');
    }
    ids.add(item.contentId);
  }
  if (manifest.records.filter((item) => item.type === 'topic').length !== 34
    || manifest.records.filter((item) => item.type === 'book').length !== 5) {
    throw new Error('paid_bundle_manifest_inventory_invalid');
  }
  return manifest;
}

async function loadOfflinePremiumRecord(contentId, {
  fetchImpl = globalThis.fetch,
  entitlement = getAccessSnapshot().entitlement,
  forceBundleRead = false,
} = {}) {
  if (globalThis.Capacitor?.isNativePlatform?.() !== true
    || getAccessSnapshot().status !== 'verified') {
    throw new Error('verified_android_entitlement_required');
  }
  if (typeof entitlement?.wrappedContentKey !== 'string' || !entitlement.wrappedContentKey) {
    throw new Error('activation_code_requires_reissue_with_device_content_key');
  }
  const manifest = await loadPaidBundleManifest(fetchImpl);
  const item = manifest.records.find((record) => record.contentId === contentId);
  if (!item) throw new Error('paid_bundle_content_not_found');
  if (!forceBundleRead) {
    try {
      const existing = await readEncryptedOfflineRecord({ contentId });
      if (existing?.revision === item.revision) {
        const payload = JSON.parse(existing.plaintext);
        if (payload?.access?.tier === 'full') {
          return { ...payload, contentRevision: item.revision, offlineCacheStatus: 'available' };
        }
      }
    } catch { /* missing, stale or corrupt local record is restored from bundled ciphertext */ }
  }
  const fileResponse = await fetchImpl(new URL(item.file, paidBundleBaseUrl()).toString(), {
    method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
  });
  if (!fileResponse.ok) throw new Error('paid_bundle_record_unavailable:' + contentId);
  const encrypted = await fileResponse.json();
  if (encrypted?.schema !== 1 || encrypted.contentId !== contentId
    || encrypted.revision !== item.revision || typeof encrypted.iv !== 'string'
    || typeof encrypted.ciphertext !== 'string') {
    throw new Error('paid_bundle_record_invalid:' + contentId);
  }
  await storeEncryptedBundleRecord({
    contentId,
    revision: item.revision,
    wrappedContentKey: entitlement.wrappedContentKey,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
  });
  const stored = await readEncryptedOfflineRecord({ contentId, revision: item.revision });
  const payload = JSON.parse(stored.plaintext);
  if (payload?.access?.tier !== 'full') throw new Error('paid_bundle_entitlement_payload_invalid');
  return { ...payload, contentRevision: item.revision, offlineCacheStatus: 'stored' };
}

export function fetchPremiumTopicContent(topicKey, credentials, options = {}) {
  if (typeof topicKey !== 'string' || !topicKey.trim()) return Promise.reject(new TypeError('topic_key_required'));
  const contentId = 'topic:' + topicKey.trim();
  if (globalThis.Capacitor?.isNativePlatform?.() === true && getAccessSnapshot().status === 'verified') {
    return loadOfflinePremiumRecord(contentId, options);
  }
  return requestPremiumWithOfflineFallback(`/v1/topics/${encodeURIComponent(topicKey)}`, credentials, options, contentId);
}

export function buildOfflineDailyAssistantTurn({
  topicKey,
  day,
  questionId,
  relationshipSafetyResponse = '',
  topicPayload,
} = {}) {
  const dayNumber = Number(day);
  const source = topicPayload?.category?.days?.find((item) => Number(item?.day) === dayNumber);
  const topicId = source?.topic_id || getCanonicalTopicIdForCategory(topicKey);
  const question = getDailyAssistantQuestionById(topicId, questionId);
  if (!topicPayload || topicPayload.access?.tier !== 'full' || !source || source.locked || !question) {
    throw new Error('offline_daily_assistant_content_unavailable');
  }
  const turn = makeDailyAssistantTurn({
    message: question.value,
    dailyContext: {
      problem: topicKey,
      day: dayNumber,
      data: source,
      guidanceData: source,
      relationshipSafetyResponse,
      relationshipSafetyConfirmed: relationshipSafetyResponse === 'safe',
    },
    conversationState: { dailyState: { safetyStatus: 'none' } },
    inputProbe: { intake: { safety_handoff: { handoff_required: false } } },
  });
  if (!turn || typeof turn.message !== 'string' || !turn.message.trim()) {
    throw new Error('offline_daily_assistant_answer_unavailable');
  }
  return {
    topicKey,
    day: dayNumber,
    questionId,
    status: turn.status,
    message: turn.message,
    access: { tier: 'full' },
    offline: true,
  };
}

export async function postDailyAssistantTurn({
  topicKey,
  day,
  questionId,
  relationshipSafetyResponse = '',
  credentials = null,
} = {}, {
  fetchImpl = globalThis.fetch,
  apiBaseUrl = DEFAULT_API_BASE,
  testFullAccess = false,
} = {}) {
  if (typeof topicKey !== 'string' || !topicKey.trim()
    || !Number.isInteger(Number(day)) || Number(day) < 1 || Number(day) > 28
    || typeof questionId !== 'string' || !/^q(?:0[1-9]|1[0-4])$/u.test(questionId)
    || !['', 'safe', 'unsafe'].includes(relationshipSafetyResponse)) {
    throw new TypeError('invalid_daily_assistant_request');
  }
  if (globalThis.Capacitor?.isNativePlatform?.() === true && getAccessSnapshot().status === 'verified') {
    const topicPayload = await fetchPremiumTopicContent(topicKey, credentials, { fetchImpl });
    return buildOfflineDailyAssistantTurn({
      topicKey: topicKey.trim(), day: Number(day), questionId, relationshipSafetyResponse, topicPayload,
    });
  }
  if (typeof fetchImpl !== 'function') throw new Error('اتصال به سرویس امن دستیار در دسترس نیست.');
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };
  if (testFullAccess) {
    headers['X-Test-Full-Access'] = 'true';
  } else if (credentials?.installationId && credentials?.activationCode) {
    headers.Authorization = `Bearer ${String(credentials.activationCode).trim()}`;
    headers['X-Installation-ID'] = String(credentials.installationId).trim();
  }
  let base = String(apiBaseUrl || '/api');
  while (base.endsWith('/')) base = base.slice(0, -1);
  const requestPath = '/v1/assistant/daily-turn';
  const requestBody = JSON.stringify({
    topicKey: topicKey.trim(),
    day: Number(day),
    questionId,
    relationshipSafetyResponse,
  });
  await addInstallationProof(headers, {
    method: 'POST',
    path: requestPath,
    body: requestBody,
    installationId: credentials?.installationId,
  });
  let response;
  try {
    response = await fetchImpl(`${base}${requestPath}`, {
      method: 'POST',
      headers,
      body: requestBody,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
  } catch (error) {
    const native = globalThis.Capacitor?.isNativePlatform?.() === true;
    if (!native || getAccessSnapshot().status !== 'verified') throw error;
    const record = await readEncryptedOfflineRecord({ contentId: 'topic:' + topicKey.trim() });
    const topicPayload = JSON.parse(record.plaintext);
    return buildOfflineDailyAssistantTurn({
      topicKey: topicKey.trim(),
      day: Number(day),
      questionId,
      relationshipSafetyResponse,
      topicPayload,
    });
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(response.status === 403
      ? 'این روز از سهمیه رایگان این موضوع خارج است؛ برای ادامه دسترسی کامل لازم است.'
      : response.status === 401
        ? 'کد فعال‌سازی در سرور تأیید نشد.'
        : 'پاسخ دستیار از سرویس امن دریافت نشد.');
    error.status = response.status;
    error.code = body?.error || 'daily_assistant_api_failed';
    throw error;
  }
  if (body?.topicKey !== topicKey || Number(body?.day) !== Number(day)
    || body?.questionId !== questionId || typeof body?.message !== 'string') {
    throw new Error('پاسخ سرویس دستیار با درخواست روز جاری تطبیق ندارد.');
  }
  return body;
}

export function fetchPremiumBookContent(bookId, credentials, options = {}) {
  const id = Number(bookId);
  if (!Number.isInteger(id) || id < 1 || id > 5) return Promise.reject(new TypeError('invalid_book_id'));
  const contentId = 'book:' + id;
  if (globalThis.Capacitor?.isNativePlatform?.() === true && getAccessSnapshot().status === 'verified') {
    return loadOfflinePremiumRecord(contentId, options);
  }
  return requestPremiumWithOfflineFallback(`/v1/books/${id}`, credentials, options, contentId);
}


export async function syncPremiumCatalogOffline({
  credentials,
  onProgress = () => {},
  fetchImpl = globalThis.fetch,
} = {}) {
  if (globalThis.Capacitor?.isNativePlatform?.() !== true) throw new Error('android_offline_vault_required');
  if (getAccessSnapshot().status !== 'verified') throw new Error('verified_full_access_required');
  if (typeof getAccessSnapshot().entitlement?.wrappedContentKey !== 'string') {
    throw new Error('activation_code_requires_reissue_with_device_content_key');
  }
  const manifest = await loadPaidBundleManifest(fetchImpl);
  let completed = 0;
  const failures = [];
  for (const item of manifest.records) {
    try {
      await loadOfflinePremiumRecord(item.contentId, { fetchImpl });
    } catch (error) {
      failures.push({ label: item.name || item.title || item.contentId, reason: error?.code || error?.message || 'sync_failed' });
    } finally {
      completed += 1;
      try { onProgress({ completed, total: manifest.records.length, label: item.name || item.title || item.contentId, failed: failures.length }); } catch { /* optional UI */ }
    }
  }
  if (failures.length) {
    const error = new Error('offline_catalog_sync_incomplete');
    error.failures = failures;
    throw error;
  }
  return { completed, total: manifest.records.length };
} = {}) {
  if (globalThis.Capacitor?.isNativePlatform?.() !== true) {
    throw new Error('android_offline_vault_required');
  }
  if (getAccessSnapshot().status !== 'verified') {
    throw new Error('verified_full_access_required');
  }
  if (typeof fetchImpl !== 'function') throw new Error('content_api_unavailable');
  let base = String(apiBaseUrl || '/api');
  while (base.endsWith('/')) base = base.slice(0, -1);
  const response = await fetchImpl(`${base}/v1/catalog`, {
    method: 'GET',
    headers: { Accept: 'application/json', 'Cache-Control': 'no-store' },
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new Error('offline_catalog_download_failed');
  const catalog = await response.json();
  if (!Array.isArray(catalog?.topics) || catalog.topics.length !== 34
    || !Array.isArray(catalog?.books) || catalog.books.length !== 5
    || new Set(catalog.topics.map((topic) => topic.key)).size !== 34
    || new Set(catalog.books.map((book) => Number(book.id))).size !== 5) {
    throw new Error('offline_catalog_inventory_invalid');
  }
  const tasks = [
    ...catalog.topics.map((topic) => ({
      label: topic.name || topic.key,
      run: () => fetchPremiumTopicContent(topic.key, credentials, { fetchImpl, apiBaseUrl }),
    })),
    ...catalog.books.map((book) => ({
      label: book.title || ('کتاب ' + book.id),
      run: () => fetchPremiumBookContent(Number(book.id), credentials, { fetchImpl, apiBaseUrl }),
    })),
  ];
  let cursor = 0;
  let completed = 0;
  const failures = [];
  const worker = async () => {
    while (cursor < tasks.length) {
      const index = cursor++;
      const task = tasks[index];
      try {
        const result = await task.run();
        if (!['stored', 'available'].includes(result?.offlineCacheStatus)) throw new Error('offline_record_not_stored');
      } catch (error) {
        failures.push({ label: task.label, reason: error?.code || error?.message || 'sync_failed' });
      } finally {
        completed += 1;
        try { onProgress({ completed, total: tasks.length, label: task.label, failed: failures.length }); } catch { /* progress UI is optional */ }
      }
    }
  };
  await Promise.all([worker(), worker()]);
  if (failures.length) {
    const error = new Error('offline_catalog_sync_incomplete');
    error.failures = failures;
    throw error;
  }
  return { completed, total: tasks.length };
}
