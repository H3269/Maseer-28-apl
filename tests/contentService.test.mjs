import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateKeyPairSync,
  randomUUID,
  sign,
} from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createContentService } from '../server/content-api/src/contentService.js';

const rootDir = process.cwd();
const now = Date.parse('2026-12-01T12:00:00.000Z');
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicDer = publicKey.export({ type: 'spki', format: 'der' });
const publicRaw = publicDer.subarray(publicDer.length - 32).toString('base64url');
const installationId = 'c0a80123-4567-489a-bcde-1234567890ab';

function issueCode({
  targetId = installationId,
  codeId = randomUUID(),
  issuedAt = new Date(now - 60_000).toISOString(),
  expiresAt = null,
  format = 'p28a2',
} = {}) {
  const payload = {
    version: 1,
    productId: 'maseer28',
    level: 'full',
    targetId,
    codeId,
    issuedAt,
    expiresAt,
  };
  const message = Buffer.from(JSON.stringify(payload), 'utf8');
  const signature = sign(null, message, privateKey);
  return {
    code: format === 'p28a2'
      ? `p28a2.${encodeBase32(message).toLowerCase()}.${encodeBase32(signature).toLowerCase()}`
      : `p28a1.${message.toString('base64url')}.${signature.toString('base64url')}`,
    codeId,
  };
}
function encodeBase32(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, buffer = 0, output = '';
  for (const byte of input) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
      buffer &= (1 << bits) - 1;
    }
  }
  if (bits) output += alphabet[(buffer << (5 - bits)) & 31];
  return output;
}

function makeService(overrides = {}) {
  return createContentService({
    rootDir,
    publicKeyBase64Url: publicRaw,
    now: () => now,
    ...overrides,
  });
}
function premiumHeaders(code, target = installationId) {
  return { authorization: `Bearer ${code}`, 'x-installation-id': target };
}

test('free topic endpoint exposes only three full days and non-readable placeholders for the remaining 25', () => {
  const service = makeService();
  const topicKey = service.getCatalog().topics[0].key;
  const result = service.getTopic(topicKey);
  assert.equal(result.access.tier, 'free-preview');
  assert.equal(result.category.days.length, 28);
  for (let index = 0; index < 3; index += 1) {
    assert.equal(result.category.days[index].locked, undefined);
    assert.ok(result.category.days[index].exercise || result.category.days[index].title);
  }
  for (let index = 3; index < 28; index += 1) {
    const day = result.category.days[index];
    assert.equal(day.locked, true);
    assert.equal(day.day, index + 1);
    for (const field of ['exercise', 'action', 'personalizedAction', 'text', 'title']) {
      assert.equal(Object.hasOwn(day, field), false);
    }
  }
});

test('daily examples are delivered in the bounded free preview and full premium topic payload only', () => {
  const service = makeService();
  const topicKey = 'عادت‌های تکراری';
  const free = service.getTopic(topicKey);
  assert.equal(free.access.tier, 'free-preview');
  for (let day = 1; day <= 3; day += 1) {
    const record = free.category.days[day - 1];
    assert.ok(record.exerciseExample, 'free day ' + day + ' exercise example');
    assert.ok(record.actionExample, 'free day ' + day + ' action example');
  }
  assert.equal(Object.hasOwn(free.category.days[3], 'exerciseExample'), false);
  assert.equal(Object.hasOwn(free.category.days[3], 'actionExample'), false);

  const { code } = issueCode();
  const premium = service.getTopic(topicKey, premiumHeaders(code));
  assert.equal(premium.access.tier, 'full');
  assert.equal(premium.category.days.length, 28);
  for (let day = 1; day <= 28; day += 1) {
    const record = premium.category.days[day - 1];
    assert.ok(record.exerciseExample, 'premium day ' + day + ' exercise example');
    assert.ok(record.actionExample, 'premium day ' + day + ' action example');
  }
});

test('daily assistant resolves canonical content on the server and enforces the three-day free boundary', () => {
  const service = makeService();
  const topicKey = service.getCatalog().topics[0].key;
  const freeTurn = service.answerDailyAssistant({ topicKey, day: 1, questionId: 'q01' });
  assert.equal(freeTurn.topicKey, topicKey);
  assert.equal(freeTurn.day, 1);
  assert.equal(freeTurn.questionId, 'q01');
  assert.equal(freeTurn.access.tier, 'free-preview');
  assert.equal(typeof freeTurn.message, 'string');
  assert.ok(freeTurn.message.length > 20);
  assert.throws(() => service.answerDailyAssistant({ topicKey, day: 4, questionId: 'q01' }),
    (error) => error.status === 403 && error.code === 'premium_access_required');
  assert.throws(() => service.answerDailyAssistant({ topicKey, day: 1, questionId: 'q99' }),
    (error) => error.status === 400 && error.code === 'prepared_question_not_found');
});

test('premium daily assistant access requires a valid installation-bound activation code', () => {
  const service = makeService();
  const topicKey = service.getCatalog().topics[0].key;
  const { code } = issueCode();
  const result = service.answerDailyAssistant({
    topicKey, day: 4, questionId: 'q01', headers: premiumHeaders(code),
  });
  assert.equal(result.access.tier, 'full');
  assert.equal(result.day, 4);
  assert.equal(result.status, 'daily_guidance_available');
});

test('a valid signed activation code bound to the installation unlocks all topic days', () => {
  const service = makeService();
  const topicKey = service.getCatalog().topics[0].key;
  const { code } = issueCode();
  const result = service.getTopic(topicKey, premiumHeaders(code));
  assert.equal(result.access.tier, 'full');
  assert.equal(result.category.days.length, 28);
  assert.equal(result.category.days[27].locked, undefined);
  assert.ok(result.category.days[27].exercise || result.category.days[27].title);
});

test('legacy p28a1 activation codes remain valid during migration', () => {
  const service = makeService();
  const topicKey = service.getCatalog().topics[0].key;
  const { code } = issueCode({ format: 'p28a1' });
  assert.equal(service.getTopic(topicKey, premiumHeaders(code)).access.tier, 'full');
});

test('tampered, wrong-device, expired and revoked codes fail closed', () => {
  const service = makeService();
  const topicKey = service.getCatalog().topics[0].key;
  const issued = issueCode();
  assert.throws(() => service.getTopic(topicKey, premiumHeaders(issued.code, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')),
    (error) => error.status === 401 && error.code === 'wrong_installation');
  const codeParts = issued.code.split('.');
  const changedSignature = (codeParts[2][0].toUpperCase() === 'A' ? 'B' : 'A') + codeParts[2].slice(1);
  assert.throws(() => service.getTopic(topicKey, premiumHeaders(codeParts[0] + '.' + codeParts[1] + '.' + changedSignature)),
    (error) => error.status === 401);
  const expired = issueCode({ expiresAt: new Date(now - 1).toISOString() });
  assert.throws(() => service.getTopic(topicKey, premiumHeaders(expired.code)),
    (error) => error.status === 401 && error.code === 'code_expired');
  const revoked = issueCode();
  const revokedService = makeService({ revokedCodeIds: revoked.codeId });
  assert.throws(() => revokedService.getTopic(topicKey, premiumHeaders(revoked.code)),
    (error) => error.status === 401 && error.code === 'code_revoked');
});

test('each of the five books is independently limited to its first 10 percent of pages for free access', async () => {
  const service = makeService();
  for (let id = 1; id <= 5; id += 1) {
    const source = JSON.parse(await readFile(path.join(rootDir, `public/content/books/book${id}.json`), 'utf8'));
    const result = service.getBook(id);
    const expected = Math.max(1, Math.ceil(source.pages.length * 0.1));
    assert.equal(result.access.tier, 'free-preview');
    assert.equal(result.content.pages.length, expected);
    assert.equal(result.content.access.totalPages, source.pages.length);
    assert.deepEqual(result.content.pages, source.pages.slice(0, expected));
  }
});

test('valid activation code unlocks the complete requested book without storing it in the client database', async () => {
  const service = makeService();
  const { code } = issueCode();
  for (let id = 1; id <= 5; id += 1) {
    const source = JSON.parse(await readFile(path.join(rootDir, `public/content/books/book${id}.json`), 'utf8'));
    const result = service.getBook(id, premiumHeaders(code));
    assert.equal(result.access.tier, 'full');
    assert.equal(result.content.pages.length, source.pages.length);
    assert.equal(result.content.access.accessiblePages, source.pages.length);
  }
});

test('catalog endpoint returns metadata only and unknown resources are rejected', () => {
  const service = makeService();
  const catalog = service.getCatalog();
  assert.equal(catalog.topics.length, 34);
  assert.equal(catalog.books.length, 5);
  assert.equal(Object.hasOwn(catalog, 'categories'), false);
  assert.equal(Object.hasOwn(catalog.books[0], 'pages'), false);
  assert.throws(() => service.getTopic('موضوع ساختگی'), (error) => error.status === 404);
  assert.throws(() => service.getBook(6), (error) => error.status === 404);
});

test('CI full-access header is accepted only when the server is explicitly in test mode', () => {
  const topicKey = makeService().getCatalog().topics[0].key;
  assert.equal(makeService({ testMode: true }).getTopic(topicKey, { 'x-test-full-access': 'true' }).access.tier, 'full');
  assert.equal(makeService({ testMode: false }).getTopic(topicKey, { 'x-test-full-access': 'true' }).access.tier, 'free-preview');
});

test('missing server public key never grants full content', () => {
  const service = makeService({ publicKeyBase64Url: '' });
  const topicKey = service.getCatalog().topics[0].key;
  const { code } = issueCode();
  assert.throws(() => service.getTopic(topicKey, premiumHeaders(code)),
    (error) => error.status === 401);
  assert.equal(service.getTopic(topicKey).access.tier, 'free-preview');
});

test('Keystore-derived 64-character installation identifiers are accepted by the signed entitlement', () => {
  const service = makeService();
  const hardwareInstallationId = 'a'.repeat(64);
  const { code } = issueCode({ targetId: hardwareInstallationId });
  const result = service.getTopic('اضطراب', premiumHeaders(code, hardwareInstallationId));
  assert.equal(result.access.tier, 'full');
  assert.match(result.contentRevision, /^[a-f0-9]{64}$/u);
});

test('premium topic and book responses expose content fingerprints for encrypted offline records', () => {
  const service = makeService();
  const { code } = issueCode();
  const headers = premiumHeaders(code);
  const topic = service.getTopic('اضطراب', headers);
  const book = service.getBook(1, headers);
  assert.match(topic.contentRevision, /^[a-f0-9]{64}$/u);
  assert.match(book.contentRevision, /^[a-f0-9]{64}$/u);
  assert.equal(service.getTopic('اضطراب', headers).contentRevision, topic.contentRevision);
  assert.equal(service.getBook(1, headers).contentRevision, book.contentRevision);
});
