import { getAccessSnapshot } from '../access/accessService.js';
import { storeEncryptedOfflineRecord, storeEncryptedBundleRecord, readEncryptedOfflineRecord, getInstallationIdentity, signWithInstallationKey, validateOfflineContentKeyEnvelope } from '../access/nativeOfflineVault.js';
import { makeDailyAssistantTurn } from '../assistant/dailyAssistantTurn.js';
import { getDailyAssistantQuestionById } from '../assistant/dailyAssistantQuestions.js';
import { getCanonicalTopicIdForCategory } from '../journey/relationshipSafetyGate.js';
import { getDailyAssistantAccess } from '../assistant/dailyAssistantAccess.js';
import { buildFreeDailyAssistantAnswer } from '../assistant/freeDailyAssistantAnswer.js';
import { SHARED_DAILY_ASSISTANT_TOPIC_NAMES } from '../assistant/sharedDailyAssistantEngine.js';
import { createRuntimeContentRepository } from './runtimeContentRepository.js';

const DEFAULT_API_BASE = import.meta.env?.VITE_CONTENT_API_URL || '/api';

let activePremiumCatalogSync = null;
const activePremiumRecordLoads = new Map();
const OFFLINE_SYNC_RETRY_KEY_PREFIX = 'maseer28_offline_sync_retry_after_v1:';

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
    || typeof manifest.contentKeyFingerprint !== 'string'
    || !/^[a-f0-9]{64}$/u.test(manifest.contentKeyFingerprint)
    || !Array.isArray(manifest.records) || manifest.records.length !== 39) {
    throw new Error('paid_bundle_manifest_invalid');
  }
  const ids = new Set();
  const files = new Set();
  for (const item of manifest.records) {
    const topicMatch = typeof item?.contentId === 'string' && /^topic:(T(?:0[1-9]|[12][0-9]|3[0-4]))$/u.exec(item.contentId);
    const bookMatch = typeof item?.contentId === 'string' && /^book:([1-5])$/u.exec(item.contentId);
    const expectedFile = topicMatch
      ? 'topics/' + topicMatch[1] + '.json.enc'
      : bookMatch ? 'books/book' + bookMatch[1] + '.json.enc' : null;
    const expectedType = topicMatch ? 'topic' : bookMatch ? 'book' : null;
    if (!item || !expectedFile || item.type !== expectedType || item.file !== expectedFile
      || typeof item.revision !== 'string' || !/^[a-f0-9]{64}$/u.test(item.revision)
      || ids.has(item.contentId) || files.has(item.file)) {
      throw new Error('paid_bundle_manifest_record_invalid');
    }
    ids.add(item.contentId);
    files.add(item.file);
  }
  const expectedIds = [
    ...Array.from({ length: 34 }, (_, index) => 'topic:T' + String(index + 1).padStart(2, '0')),
    ...Array.from({ length: 5 }, (_, index) => 'book:' + (index + 1)),
  ];
  if (ids.size !== 39 || expectedIds.some((id) => !ids.has(id))) {
    throw new Error('paid_bundle_manifest_inventory_invalid');
  }
  return manifest;
}

async function loadOfflinePremiumRecord(contentId, options = {}) {
  const installationId = getAccessSnapshot().installationId || 'unknown';
  const key = installationId + ':' + contentId;
  const active = activePremiumRecordLoads.get(key);
  if (active) return active;

  // A background catalogue sync and an on-demand reader/topic request can ask
  // for the same record at once. Share one decrypt/write operation so Android
  // never races two writes to the same temporary vault file.
  const pending = loadOfflinePremiumRecordOnce(contentId, options).finally(() => {
    if (activePremiumRecordLoads.get(key) === pending) activePremiumRecordLoads.delete(key);
  });
  activePremiumRecordLoads.set(key, pending);
  return pending;
}

function assertCompletePaidContentPayload(payload, item) {
  const contentId = item?.contentId;
  if (payload?.access?.tier !== 'full') throw new Error('paid_bundle_entitlement_payload_invalid');
  const topicMatch = /^topic:(T(?:0[1-9]|[12][0-9]|3[0-4]))$/u.exec(String(contentId || ''));
  if (topicMatch) {
    const days = payload?.category?.days;
    if (payload?.topicKey !== item.key || payload?.category?.topic_id !== topicMatch[1]
      || !Array.isArray(days) || days.length !== 28
      || days.some((day, index) => Number(day?.day) !== index + 1 || day?.locked === true
        || typeof day?.exerciseExample !== 'string' || !day.exerciseExample.trim()
        || typeof day?.actionExample !== 'string' || !day.actionExample.trim())) {
      throw new Error('paid_topic_record_or_daily_assistant_guide_incomplete:' + contentId);
    }
    return;
  }
  const bookMatch = /^book:([1-5])$/u.exec(String(contentId || ''));
  if (bookMatch) {
    const book = payload?.content;
    const pages = book?.pages;
    if (Number(payload?.bookId) !== Number(bookMatch[1]) || !Array.isArray(pages) || pages.length < 1
      || book?.access?.tier !== 'full'
      || Number(book.access.totalPages) !== pages.length
      || Number(book.access.accessiblePages) !== pages.length) {
      throw new Error('paid_book_record_incomplete:' + contentId);
    }
    return;
  }
  throw new Error('paid_bundle_content_id_invalid');
}

export async function inspectPremiumCatalogOfflineReadiness({ fetchImpl = globalThis.fetch } = {}) {
  const snapshot = getAccessSnapshot();
  const total = 39;
  if (globalThis.Capacitor?.isNativePlatform?.() !== true) {
    return { ready: false, reason: 'android_offline_vault_required', completed: 0, total, failures: [] };
  }
  if (snapshot.status !== 'verified' || !snapshot.installationId) {
    return { ready: false, reason: 'verified_full_access_required', completed: 0, total, failures: [] };
  }
  try {
    const entitlement = snapshot.entitlement;
    if (!(typeof entitlement?.wrappedContentKey === 'string' && entitlement.wrappedContentKey)
      && !entitlement?.contentKeyEnvelope) {
      return { ready: false, reason: 'offline_content_key_unavailable', completed: 0, total, failures: [] };
    }
    const manifest = await loadPaidBundleManifest(fetchImpl);
    const preflight = await validateOfflineContentKeyEnvelope({
      contentKeyEnvelope: entitlement.contentKeyEnvelope,
      expectedContentKeyFingerprint: manifest.contentKeyFingerprint,
    });
    if (preflight?.valid !== true) {
      return { ready: false, reason: 'offline_content_key_preflight_failed', completed: 0, total, failures: [] };
    }
    let completed = 0;
    const failures = [];
    for (const item of manifest.records) {
      try {
        const stored = await readEncryptedOfflineRecord({ contentId: item.contentId, revision: item.revision });
        if (!stored || stored.revision !== item.revision || typeof stored.plaintext !== 'string') {
          throw new Error('offline_record_revision_or_payload_mismatch');
        }
        const payload = JSON.parse(stored.plaintext);
        assertCompletePaidContentPayload(payload, item);
        completed += 1;
      } catch (error) {
        failures.push({
          contentId: item.contentId,
          reason: String(error?.message || error?.code || 'offline_record_unavailable').slice(0, 240),
        });
      }
    }
    return {
      ready: failures.length === 0 && completed === total,
      reason: failures.length ? 'offline_catalog_incomplete' : null,
      completed,
      total,
      failures,
    };
  } catch (error) {
    return {
      ready: false,
      reason: String(error?.message || error?.code || 'offline_catalog_verification_failed').slice(0, 240),
      completed: 0,
      total,
      failures: [],
    };
  }
}

async function loadOfflinePremiumRecordOnce(contentId, {
  fetchImpl = globalThis.fetch,
  entitlement = getAccessSnapshot().entitlement,
  manifest: suppliedManifest = null,
  allowDuringSync = false,
} = {}) {
  if (globalThis.Capacitor?.isNativePlatform?.() !== true
    || getAccessSnapshot().status !== 'verified') {
    throw new Error('verified_android_entitlement_required');
  }
  if (!(typeof entitlement?.wrappedContentKey === 'string' && entitlement.wrappedContentKey)
    && !entitlement?.contentKeyEnvelope) {
    throw new Error('activation_code_requires_reissue_with_device_content_key');
  }
  // Do not gate paid access on completion of the whole-catalog background sync.
  // A verified user can decrypt the requested bundled record immediately; the
  // 39-record sync only prepares the remaining records for later offline use.
  const manifest = suppliedManifest || await loadPaidBundleManifest(fetchImpl);
  const item = manifest.records.find((record) => record.contentId === contentId);
  if (!item) throw new Error('paid_bundle_content_not_found');
  {
    try {
      const existing = await readEncryptedOfflineRecord({ contentId });
      if (existing?.revision === item.revision) {
        const payload = JSON.parse(existing.plaintext);
        assertCompletePaidContentPayload(payload, item);
        return { ...payload, contentRevision: item.revision, offlineCacheStatus: 'available' };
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
    wrappedContentKey: entitlement.wrappedContentKey || null,
    contentKeyEnvelope: entitlement.contentKeyEnvelope || null,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
  });
  const stored = await readEncryptedOfflineRecord({ contentId, revision: item.revision });
  const payload = JSON.parse(stored.plaintext);
  assertCompletePaidContentPayload(payload, item);
  return { ...payload, contentRevision: item.revision, offlineCacheStatus: 'stored' };
}

export function fetchFreeTopicPreviewContent(topicKey, { fetchImpl = globalThis.fetch } = {}) {
  if (typeof topicKey !== 'string' || !topicKey.trim()) {
    return Promise.reject(new TypeError('topic_key_required'));
  }
  return loadFreeTopicPreview(topicKey.trim(), fetchImpl);
}

export function fetchFreeBookPreviewContent(bookId, { fetchImpl = globalThis.fetch } = {}) {
  const id = Number(bookId);
  if (!Number.isInteger(id) || id < 1 || id > 5) {
    return Promise.reject(new TypeError('invalid_book_id'));
  }
  return loadFreeBookPreview(id, fetchImpl);
}

async function loadFreeTopicPreview(topicKey, fetchImpl = globalThis.fetch) {
  const repository = createRuntimeContentRepository({ baseUrl: '/', fetchImpl });
  const category = await repository.loadTopicContent(topicKey);
  return { topicKey, category, access: { tier: 'free-preview' }, offline: true };
}

async function loadFreeBookPreview(bookId, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('free_book_preview_fetch_unavailable');
  const base = globalThis.document?.baseURI || globalThis.location?.href || 'http://localhost/';
  const url = new URL('content/free-preview/books/book' + bookId + '.json', base).toString();
  const response = await fetchImpl(url, {
    method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
  });
  if (!response.ok) throw new Error('free_book_preview_unavailable');
  const content = await response.json();
  if (content?.access?.tier !== 'free-preview' || !Array.isArray(content.pages)) {
    throw new Error('free_book_preview_invalid');
  }
  return { bookId, access: { tier: 'free-preview' }, content, offline: true };
}

export function fetchPremiumTopicContent(topicKey, credentials, options = {}) {
  if (typeof topicKey !== 'string' || !topicKey.trim()) return Promise.reject(new TypeError('topic_key_required'));
  if (globalThis.Capacitor?.isNativePlatform?.() === true) {
    if (getAccessSnapshot().status === 'verified') {
      const topicId = getCanonicalTopicIdForCategory(topicKey.trim());
      if (!topicId) return Promise.reject(new Error('canonical_topic_id_unavailable'));
      return loadOfflinePremiumRecord('topic:' + topicId, options);
    }
    return loadFreeTopicPreview(topicKey.trim(), options?.fetchImpl);
  }
  return requestPremiumWithOfflineFallback(`/v1/topics/${encodeURIComponent(topicKey)}`, credentials, options, 'topic:' + topicKey.trim());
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

async function buildOfflineFreeDailyAssistantTurn({
  topicKey, day, questionId, relationshipSafetyResponse = '', fetchImpl = globalThis.fetch,
} = {}) {
  const topicId = getCanonicalTopicIdForCategory(topicKey);
  const topicName = SHARED_DAILY_ASSISTANT_TOPIC_NAMES[topicId];
  if (!topicId || !topicName || Number(day) < 1 || Number(day) > 3) {
    throw new Error('free_daily_assistant_content_unavailable');
  }
  const repository = createRuntimeContentRepository({ baseUrl: '/', fetchImpl });
  const loaded = await repository.loadTopicsContent([topicKey]);
  const category = loaded.categories?.[topicKey];
  const dailyContent = category?.days?.find((item) => Number(item?.day) === Number(day));
  const access = getDailyAssistantAccess({
    day: dailyContent,
    problem: topicKey,
    relationshipSafetyConfirmed: relationshipSafetyResponse === 'safe',
  });
  if (!access.available) {
    const error = new Error(access.reason || 'free_daily_assistant_safety_blocked');
    error.code = access.reason || 'free_daily_assistant_safety_blocked';
    throw error;
  }
  const message = buildFreeDailyAssistantAnswer({
    topicId, topicName, day: Number(day), questionId, relationshipSafetyResponse, dailyContent,
  });
  if (typeof message !== 'string' || !message.trim()) throw new Error('free_daily_assistant_answer_unavailable');
  return {
    topicKey, day: Number(day), questionId,
    status: 'daily_guidance_available',
    message,
    access: { tier: 'free-preview' },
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
  if (globalThis.Capacitor?.isNativePlatform?.() === true) {
    if (getAccessSnapshot().status === 'verified') {
      const topicPayload = await fetchPremiumTopicContent(topicKey, credentials, { fetchImpl });
      return buildOfflineDailyAssistantTurn({
        topicKey: topicKey.trim(), day: Number(day), questionId, relationshipSafetyResponse, topicPayload,
      });
    }
    if (Number(day) <= 3) {
      return buildOfflineFreeDailyAssistantTurn({
        topicKey: topicKey.trim(), day: Number(day), questionId, relationshipSafetyResponse, fetchImpl,
      });
    }
    const error = new Error('برای استفاده از راهنمای این روز، دسترسی کامل لازم است.');
    error.status = 403;
    error.code = 'premium_access_required';
    throw error;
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
  if (globalThis.Capacitor?.isNativePlatform?.() === true) {
    if (getAccessSnapshot().status === 'verified') return loadOfflinePremiumRecord(contentId, options);
    return loadFreeBookPreview(id, options?.fetchImpl);
  }
  return requestPremiumWithOfflineFallback(`/v1/books/${id}`, credentials, options, contentId);
}

export function isPremiumCatalogSyncRunning() {
  return activePremiumCatalogSync !== null;
}

export function syncPremiumCatalogOffline(options = {}) {
  const {
    credentials,
    onProgress = () => {},
    fetchImpl = globalThis.fetch,
    force = false,
  } = options;

  if (activePremiumCatalogSync) {
    const active = activePremiumCatalogSync;
    if (typeof onProgress === 'function') active.listeners.add(onProgress);
    return active.promise.finally(() => active.listeners.delete(onProgress));
  }

  const state = { listeners: new Set() };
  if (typeof onProgress === 'function') state.listeners.add(onProgress);
  const notifyProgress = (progress) => {
    for (const listener of state.listeners) {
      try { listener(progress); } catch { /* progress UI is optional */ }
    }
  };

  state.promise = (async () => {
    if (globalThis.Capacitor?.isNativePlatform?.() !== true) throw new Error('android_offline_vault_required');
    if (getAccessSnapshot().status !== 'verified') throw new Error('verified_full_access_required');
    const currentInstallationId = getAccessSnapshot().installationId;
    const retryKey = OFFLINE_SYNC_RETRY_KEY_PREFIX + currentInstallationId;
    if (!force) {
      const retryAfter = Number(globalThis.localStorage?.getItem(retryKey) || 0);
      if (Number.isFinite(retryAfter) && retryAfter > Date.now()) {
        const deferred = new Error('offline_sync_retry_deferred');
        deferred.code = 'offline_sync_retry_deferred';
        throw deferred;
      }
    }
    const entitlement = getAccessSnapshot().entitlement;
    if (!(typeof entitlement?.wrappedContentKey === 'string' && entitlement.wrappedContentKey)
      && !entitlement?.contentKeyEnvelope) {
      throw new Error('activation_code_requires_reissue_with_device_content_key');
    }
    const manifest = await loadPaidBundleManifest(fetchImpl);
    // Verify that this activation code unwraps the exact content key used to
    // encrypt this APK's package before attempting any of the 39 records.
    await validateOfflineContentKeyEnvelope({
      contentKeyEnvelope: entitlement.contentKeyEnvelope,
      expectedContentKeyFingerprint: manifest.contentKeyFingerprint,
    });
    let completed = 0;
    const failures = [];
    for (const item of manifest.records) {
      try {
        await loadOfflinePremiumRecord(item.contentId, { fetchImpl, manifest, allowDuringSync: true });
      } catch (error) {
        const errorMessage = String(error?.message || '').trim();
        const errorCode = String(error?.code || '').trim();
        const diagnostic = errorMessage && errorCode && errorMessage !== errorCode
          ? errorMessage + ' [code: ' + errorCode + ']'
          : errorMessage || errorCode || 'sync_failed';
        failures.push({
          label: item.name || item.title || item.contentId,
          reason: diagnostic.slice(0, 360),
        });
      } finally {
        completed += 1;
        notifyProgress({
          completed,
          total: manifest.records.length,
          label: item.name || item.title || item.contentId,
          failed: failures.length,
        });
        // Yield between native decrypt/write operations so Android can render,
        // dispatch bridge work, and reclaim temporary buffers on lower-memory devices.
        await new Promise((resolve) => setTimeout(resolve, 35));
      }
    }
    if (failures.length) {
      const error = new Error('offline_catalog_sync_incomplete');
      error.failures = failures;
      throw error;
    }
    const readyKey = 'maseer28_offline_catalog_ready_v2:' + getAccessSnapshot().installationId;
    if (!globalThis.localStorage?.setItem) throw new Error('offline_catalog_readiness_storage_unavailable');
    globalThis.localStorage.setItem(readyKey, String(manifest.records.length));
    if (globalThis.localStorage.getItem(readyKey) !== String(manifest.records.length)) {
      throw new Error('offline_catalog_readiness_persist_failed');
    }
    try { globalThis.localStorage?.removeItem(retryKey); } catch { /* readiness is already committed */ }
    try { globalThis.dispatchEvent?.(new Event('path28-offline-catalog-ready')); } catch { /* UI refresh is best effort */ }
    return { completed, total: manifest.records.length };
  })().catch((error) => {
    const failedRetryKey = OFFLINE_SYNC_RETRY_KEY_PREFIX + (getAccessSnapshot().installationId || 'unknown');
    try { globalThis.localStorage?.setItem(failedRetryKey, String(Date.now() + 15 * 60 * 1000)); } catch { /* retry throttling is best effort */ }
    throw error;
  }).finally(() => {
    state.listeners.clear();
    if (activePremiumCatalogSync === state) activePremiumCatalogSync = null;
  });

  activePremiumCatalogSync = state;
  return state.promise;
}
