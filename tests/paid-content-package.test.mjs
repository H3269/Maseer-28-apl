import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildPaidContentPackage } from '../scripts/build-paid-content-package.mjs';
import assistantExamples from '../src/features/assistant/sharedDailyAssistantExamples.v1.json' with { type: 'json' };

const readJson = async (path) => JSON.parse(await readFile(new URL('../' + path, import.meta.url), 'utf8'));
const decode = (value) => Buffer.from(value, 'base64url');

test('paid package contains encrypted full records for 34 topics and five books', async () => {
  const library = await readJson('public/content/library.seed.json');
  const books = await Promise.all([1, 2, 3, 4, 5].map(async (id) => ({
    id,
    title: library.books.find((item) => Number(item.legacyId) === id)?.title || ('Book ' + id),
    content: await readJson('public/content/books/book' + id + '.json'),
  })));
  const contentKey = Buffer.alloc(32, 19);
  const built = buildPaidContentPackage({
    content: await readJson('public/content/path-content.json'),
    overrides: await readJson('public/content/daily-text-overrides.v1.json'),
    topicsRegistry: await readJson('public/assistant/knowledge/topics.v1.json'),
    assistantExamples,
    books,
    contentKey,
  });
  assert.equal(built.manifest.records.length, 39);
  assert.equal(built.manifest.contentKeyFingerprint, createHash('sha256').update(contentKey).digest('hex'));
  assert.equal(built.manifest.records.filter((item) => item.type === 'topic').length, 34);
  assert.equal(built.manifest.records.filter((item) => item.type === 'book').length, 5);

  const decryptPayload = (record) => {
    const decipher = createDecipheriv('aes-256-gcm', contentKey, decode(record.encrypted.iv));
    decipher.setAAD(Buffer.from('maseer28|paid-bundle|' + record.contentId + '|' + record.revision));
    const ciphertext = decode(record.encrypted.ciphertext);
    decipher.setAuthTag(ciphertext.subarray(-16));
    return JSON.parse(Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]).toString('utf8'));
  };
  const fullTopicExamples = decryptPayload(built.records.find((record) => record.contentId === 'topic:T11'));
  assert.ok(fullTopicExamples.category.days[3].exerciseExample?.trim(),
    'paid topic package must include the day-four exercise example inside ciphertext');
  assert.ok(fullTopicExamples.category.days[3].actionExample?.trim(),
    'paid topic package must include the day-four action example inside ciphertext');
  assert.equal(fullTopicExamples.category.days[3].exerciseExample,
    assistantExamples.records.find((record) => record.topicId === 'T11' && record.day === 4).exerciseExample);
  for (const record of [built.records[0], built.records[34]]) {
    const decipher = createDecipheriv('aes-256-gcm', contentKey, decode(record.encrypted.iv));
    decipher.setAAD(Buffer.from('maseer28|paid-bundle|' + record.contentId + '|' + record.revision));
    const ciphertext = decode(record.encrypted.ciphertext);
    const body = ciphertext.subarray(0, -16);
    const tag = ciphertext.subarray(-16);
    decipher.setAuthTag(tag);
    const payload = JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8'));
    assert.equal(payload.access.tier, 'full');
    if (record.type === 'topic') {
      assert.equal(payload.topicKey, record.key);
      assert.equal(payload.category.days.length, 28);
      assert.equal(payload.category.days[27].locked, undefined);
    } else {
      assert.equal(payload.bookId, record.id);
      assert.ok(payload.content.pages.length > 1);
      assert.equal(payload.content.access.accessiblePages, payload.content.pages.length);
    }
  }
});

test('encrypted paid bundle ciphertext does not contain readable source text', async () => {
  const library = await readJson('public/content/library.seed.json');
  const books = await Promise.all([1, 2, 3, 4, 5].map(async (id) => ({
    id, title: 'Book ' + id, content: await readJson('public/content/books/book' + id + '.json'),
  })));
  const built = buildPaidContentPackage({
    content: await readJson('public/content/path-content.json'),
    overrides: await readJson('public/content/daily-text-overrides.v1.json'),
    topicsRegistry: await readJson('public/assistant/knowledge/topics.v1.json'),
    assistantExamples,
    books,
    contentKey: Buffer.alloc(32, 23),
  });
  const ciphertext = built.records[0].encrypted.ciphertext;
  assert.equal(ciphertext.includes('exercise'), false);
  assert.equal(ciphertext.includes('action'), false);
  assert.equal(built.manifest.records.length, 39);
  assert.equal(library.books.length, 5);
});
