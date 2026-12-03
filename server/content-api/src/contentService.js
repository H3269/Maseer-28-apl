import fs from 'node:fs';
import path from 'node:path';
import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { mergeDailyTextOverrides } from '../../../src/features/content/dailyTextOverrides.js';
import { routeAssistantTurn } from '../../../src/features/assistant/assistantTurnEngine.js';
import { makeDailyAssistantTurn } from '../../../src/features/assistant/dailyAssistantTurn.js';
import { getDailyAssistantQuestionById } from '../../../src/features/assistant/dailyAssistantQuestions.js';
import { getRelationshipSafetyGate } from '../../../src/features/journey/relationshipSafetyGate.js';
import { getDailySafetyMode } from '../../../src/features/content/dailySafety.js';
import { contextualDailyAction } from '../../../src/features/content/dailyContentPresentation.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const PRODUCT_ID = 'maseer28';
const LEGACY_CODE_PREFIX = 'p28a1';
const CURRENT_CODE_PREFIX = 'p28a2';
const FREE_PERCENT = 10;
const FREE_TOPIC_DAYS = 3;
const MAX_CODE_LENGTH = 4096;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function fail(code, status = 400) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  throw error;
}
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
function decodeBase32(value) {
  if (typeof value !== 'string' || !/^[A-Z2-7]+$/i.test(value)) return null;
  const source = value.toUpperCase();
  let bits = 0;
  let buffer = 0;
  const bytes = [];
  for (const character of source) {
    buffer = (buffer << 5) | BASE32.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
      buffer &= (1 << bits) - 1;
    }
  }
  if (bits && buffer !== 0) return null;
  return Buffer.from(bytes);
}

function canonicalPayload(payload) {
  return JSON.stringify({
    version: 1,
    productId: PRODUCT_ID,
    level: 'full',
    targetId: payload.targetId,
    codeId: payload.codeId,
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt ?? null,
  });
}
function loadJson(rootDir, relativePath) {
  return JSON.parse(fs.readFileSync(path.join(rootDir, relativePath), 'utf8'));
}
function contentRevision(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function toFreeTopicPreview(category) {
  return {
    ...category,
    days: category.days.map((day, index) => index < FREE_TOPIC_DAYS
      ? day
      : { day: index + 1, id: day.id, locked: true }),
  };
}
function toFreeBookPreview(book) {
  const totalPages = book.pages.length;
  const accessiblePages = Math.max(1, Math.min(totalPages, Math.ceil(totalPages * FREE_PERCENT / 100)));
  return {
    ...book,
    pages: book.pages.slice(0, accessiblePages),
    chapters: (book.chapters || []).filter((chapter) => Number(chapter.page) <= accessiblePages),
    access: { tier: 'free-preview', freePercent: FREE_PERCENT, totalPages, accessiblePages },
  };
}

export function createContentService({
  rootDir = ROOT,
  publicKeyBase64Url = process.env.ACTIVATION_PUBLIC_KEY || '',
  revokedCodeIds = process.env.REVOKED_ACTIVATION_CODE_IDS || '',
  now = () => Date.now(),
  testMode = process.env.NODE_ENV === 'test' && process.env.CONTENT_API_TEST_MODE === 'true',
} = {}) {
  const revoked = new Set(String(revokedCodeIds).split(',').map((x) => x.trim()).filter(Boolean));
  const content = loadJson(rootDir, 'public/content/path-content.json');
  const overrides = loadJson(rootDir, 'public/content/daily-text-overrides.v1.json');
  const mergedContent = mergeDailyTextOverrides(content, overrides);
  // Premium examples stay server-side and are included only in an authorized
  // full-topic response. The client receives them inside its encrypted topic
  // vault record rather than in the JavaScript application bundle.
  const exampleCatalog = loadJson(rootDir, 'src/features/assistant/sharedDailyAssistantExamples.v1.json');
  const examplesByDay = new Map((exampleCatalog.records || []).map((record) => [
    record.topicId + ':' + record.day,
    record,
  ]));
  const attachDailyExamples = (category) => ({
    ...category,
    days: category.days.map((day) => {
      const topic = (topicsRegistry.topics || []).find((item) => item.name === category.name);
      const record = topic && examplesByDay.get(topic.topic_id + ':' + day.day);
      if (!record || record.exerciseSource !== day.exercise || record.actionSource !== day.actionText) return day;
      return { ...day, exerciseExample: record.exerciseExample, actionExample: record.actionExample };
    }),
  });
  const topicsRegistry = loadJson(rootDir, 'public/assistant/knowledge/topics.v1.json');
  const libraryManifest = loadJson(rootDir, 'public/content/library.seed.json');
  const books = new Map([1, 2, 3, 4, 5].map((id) => [
    id,
    loadJson(rootDir, `public/content/books/book${id}.json`),
  ]));
  const topicKeys = new Set((topicsRegistry.topics || []).map((topic) => topic.name));

  function verifyEntitlementCode(code, installationId) {
    if (typeof code !== 'string' || !code || code.length > MAX_CODE_LENGTH) return { valid: false, reason: 'invalid_code' };
    if (typeof installationId !== 'string' || !/^(?:[a-f0-9-]{36}|[a-f0-9]{64})$/i.test(installationId)) {
      return { valid: false, reason: 'invalid_installation_id' };
    }
    const parts = code.trim().split('.');
    if (parts.length !== 3) return { valid: false, reason: 'invalid_code_format' };
    const prefix = parts[0].toLowerCase();
    const isCurrent = prefix === CURRENT_CODE_PREFIX;
    if (!isCurrent && prefix !== LEGACY_CODE_PREFIX) return { valid: false, reason: 'invalid_code_format' };
    const payloadBytes = isCurrent ? decodeBase32(parts[1]) : decodeBase64Url(parts[1]);
    const signatureBytes = isCurrent ? decodeBase32(parts[2]) : decodeBase64Url(parts[2]);
    const publicKeyBytes = decodeBase64Url(publicKeyBase64Url);
    if (!payloadBytes || !signatureBytes || signatureBytes.length !== 64
      || !publicKeyBytes || publicKeyBytes.length !== 32) return { valid: false, reason: 'activation_not_configured_or_malformed' };
    let payload;
    let payloadText;
    try {
      payloadText = payloadBytes.toString('utf8');
      payload = JSON.parse(payloadText);
    } catch {
      return { valid: false, reason: 'invalid_code_payload' };
    }
    if (canonicalPayload(payload) !== payloadText
      || payload.version !== 1 || payload.productId !== PRODUCT_ID || payload.level !== 'full') {
      return { valid: false, reason: 'invalid_code_payload' };
    }
    if (payload.targetId !== installationId) return { valid: false, reason: 'wrong_installation' };
    if (typeof payload.codeId !== 'string' || !/^[a-f0-9-]{16,64}$/i.test(payload.codeId)) {
      return { valid: false, reason: 'invalid_code_id' };
    }
    if (revoked.has(payload.codeId)) return { valid: false, reason: 'code_revoked' };
    const issuedAt = Date.parse(payload.issuedAt);
    const nowMs = now();
    if (!Number.isFinite(issuedAt) || issuedAt > nowMs + 5 * 60 * 1000) {
      return { valid: false, reason: 'invalid_issued_at' };
    }
    if (payload.expiresAt !== null) {
      const expiresAt = Date.parse(payload.expiresAt);
      if (!Number.isFinite(expiresAt) || expiresAt <= issuedAt || expiresAt <= nowMs) {
        return { valid: false, reason: 'code_expired' };
      }
    }
    try {
      const key = createPublicKey({
        key: Buffer.concat([ED25519_SPKI_PREFIX, publicKeyBytes]),
        format: 'der',
        type: 'spki',
      });
      if (!verifySignature(null, payloadBytes, key, signatureBytes)) {
        return { valid: false, reason: 'invalid_signature' };
      }
    } catch {
      return { valid: false, reason: 'activation_verification_unavailable' };
    }
    return { valid: true, codeId: payload.codeId, targetId: payload.targetId, expiresAt: payload.expiresAt };
  }

  function authorize(headers = {}) {
    const testHeader = headers['x-test-full-access'] || headers['X-Test-Full-Access'];
    if (testMode && testHeader === 'true') return { premium: true, codeId: 'ci-test-only' };
    const authorization = headers.authorization || headers.Authorization || '';
    if (!authorization) return { premium: false, reason: 'free_access' };
    const match = /^Bearer\s+(.+)$/i.exec(String(authorization));
    if (!match) return { premium: false, invalid: true, reason: 'invalid_authorization' };
    const installationId = headers['x-installation-id'] || headers['X-Installation-ID'] || '';
    const result = verifyEntitlementCode(match[1], installationId);
    return result.valid
      ? { premium: true, codeId: result.codeId }
      : { premium: false, invalid: true, reason: result.reason };
  }

  function getCatalog() {
    return {
      schemaVersion: 1,
      contentVersion: String(content.version || 'legacy'),
      freePercent: FREE_PERCENT,
      freeDaysPerTopic: FREE_TOPIC_DAYS,
      topics: (topicsRegistry.topics || []).map((topic) => ({
        topicId: topic.topic_id,
        key: topic.name,
        name: topic.name,
        dayCount: 28,
      })),
      books: (libraryManifest.books || []).map((book) => ({
        id: Number(book.legacyId),
        title: book.title,
        subtitle: book.subtitle || '',
        author: book.author || '',
        description: book.description || '',
        cover: book.cover,
        libraryCover: book.libraryCover,
      })),
    };
  }

  function getTopic(topicKey, headers = {}) {
    if (!topicKeys.has(topicKey)) fail('topic_not_found', 404);
    const sourceCategory = mergedContent.categories?.[topicKey];
    if (!sourceCategory || !Array.isArray(sourceCategory.days) || sourceCategory.days.length !== 28) fail('topic_content_unavailable', 503);
    const access = authorize(headers);
    if (access.invalid) fail(access.reason, 401);
    return {
      topicKey,
      contentRevision: contentRevision(attachDailyExamples(sourceCategory)),
      access: { tier: access.premium ? 'full' : 'free-preview', freePercent: FREE_PERCENT, freeDays: FREE_TOPIC_DAYS },
      category: access.premium
        ? attachDailyExamples(sourceCategory)
        : toFreeTopicPreview(attachDailyExamples(sourceCategory)),
    };
  }

  function answerDailyAssistant({ topicKey, day, questionId, relationshipSafetyResponse = '', headers = {} } = {}) {
    if (!topicKeys.has(topicKey)) fail('topic_not_found', 404);
    const dayNumber = Number(day);
    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 28) fail('invalid_day', 400);
    const category = mergedContent.categories?.[topicKey];
    const source = category?.days?.[dayNumber - 1];
    if (!source || Number(source.day) !== dayNumber || !source.id) fail('daily_content_unavailable', 503);

    const access = authorize(headers);
    if (access.invalid) fail(access.reason, 401);
    if (dayNumber > FREE_TOPIC_DAYS && !access.premium) fail('premium_access_required', 403);

    if (relationshipSafetyResponse !== '' && !['safe', 'unsafe'].includes(relationshipSafetyResponse)) {
      fail('invalid_relationship_safety_response', 400);
    }
    const relationshipGate = getRelationshipSafetyGate(source);
    if (relationshipGate && getDailySafetyMode(source) !== 'blocked') {
      if (relationshipSafetyResponse === 'unsafe') {
        return {
          topicKey, day: dayNumber, questionId,
          status: 'relationship_safety_blocked',
          message: relationshipGate.blockedMessage,
          access: { tier: access.premium ? 'full' : 'free-preview', freeDays: FREE_TOPIC_DAYS },
        };
      }
      if (relationshipSafetyResponse !== 'safe') {
        return {
          topicKey, day: dayNumber, questionId,
          status: 'relationship_safety_confirmation_required',
          message: relationshipGate.question + '\n\n' + relationshipGate.disclaimer,
          access: { tier: access.premium ? 'full' : 'free-preview', freeDays: FREE_TOPIC_DAYS },
        };
      }
    }
    const topic = (topicsRegistry.topics || []).find((item) => item.name === topicKey);
    const question = getDailyAssistantQuestionById(topic?.topic_id, questionId);
    if (!question) fail('prepared_question_not_found', 400);

    const dailyContext = {
      day: dayNumber,
      problem: topicKey,
      // Mirror the exact user-visible action presentation. The server still
      // resolves all source text from canonical content; no client text is trusted.
      data: { ...source, actionText: contextualDailyAction(source.actionText, topicKey) },
      relationshipSafetyConfirmed: relationshipSafetyResponse === 'safe',
      relationshipSafetyResponse,
    };
    const inputProbe = routeAssistantTurn({ text: question.value });
    const turn = makeDailyAssistantTurn({
      message: question.value,
      dailyContext,
      conversationState: null,
      inputProbe,
    });
    return {
      topicKey,
      day: dayNumber,
      questionId: question.id,
      status: turn.status,
      message: turn.message,
      access: { tier: access.premium ? 'full' : 'free-preview', freeDays: FREE_TOPIC_DAYS },
    };
  }

  function getBook(bookId, headers = {}) {
    const id = Number(bookId);
    const book = books.get(id);
    if (!book) fail('book_not_found', 404);
    const access = authorize(headers);
    if (access.invalid) fail(access.reason, 401);
    const result = access.premium ? {
      ...book,
      access: { tier: 'full', freePercent: FREE_PERCENT, totalPages: book.pages.length, accessiblePages: book.pages.length },
    } : toFreeBookPreview(book);
    return { bookId: id, contentRevision: contentRevision(book), access: result.access, content: result };
  }

  return Object.freeze({ getCatalog, getTopic, getBook, answerDailyAssistant, verifyEntitlementCode });
}
