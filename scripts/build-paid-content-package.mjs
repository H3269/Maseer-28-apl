#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { mergeDailyTextOverrides } from '../src/features/content/dailyTextOverrides.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const b64url = (value) => Buffer.from(value).toString('base64url');
const readJson = (relative) => JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8'));
const writeJson = (relative, value) => {
  const absolute = path.join(root, relative);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, JSON.stringify(value) + '\n', 'utf8');
};
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function encryptPaidContentRecord({ contentId, plaintext, contentKey }) {
  if (typeof contentId !== 'string' || !/^[A-Za-z0-9._:-]{1,160}$/.test(contentId)) {
    throw new TypeError('invalid_paid_content_id');
  }
  const bytes = Buffer.from(typeof plaintext === 'string' ? plaintext : JSON.stringify(plaintext), 'utf8');
  if (bytes.length > 2 * 1024 * 1024) throw new RangeError('paid_content_record_too_large');
  const key = Buffer.from(contentKey);
  if (key.length !== 32) throw new TypeError('paid_content_key_must_be_32_bytes');
  const revision = sha256(bytes);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('maseer28|paid-bundle|' + contentId + '|' + revision, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
  return {
    contentId,
    revision,
    iv: b64url(iv),
    ciphertext: b64url(ciphertext),
  };
}

export function buildPaidContentPackage({ content, overrides, topicsRegistry, books, contentKey }) {
  if (!content?.categories || !overrides?.categories || !Array.isArray(topicsRegistry?.topics)
    || !Array.isArray(books) || books.length !== 5) {
    throw new Error('paid_content_package_inputs_invalid');
  }
  const merged = mergeDailyTextOverrides(content, overrides);
  const topicMap = new Map(topicsRegistry.topics.map((topic) => [topic.name, topic]));
  const records = [];
  const seenTopicIds = new Set();
  for (const [key, category] of Object.entries(merged.categories)) {
    const topic = topicMap.get(key);
    if (!topic?.topic_id || seenTopicIds.has(topic.topic_id) || !Array.isArray(category?.days) || category.days.length !== 28) {
      throw new Error('paid_topic_inventory_invalid:' + key);
    }
    seenTopicIds.add(topic.topic_id);
    category.days.forEach((day, index) => {
      if (Number(day?.day) !== index + 1 || day.locked === true) {
        throw new Error('paid_topic_day_invalid:' + key + ':' + (index + 1));
      }
    });
    const contentId = 'topic:' + topic.topic_id;
    const payload = {
      topicKey: key,
      access: { tier: 'full' },
      category: { ...category, topic_id: topic.topic_id },
    };
    const encrypted = encryptPaidContentRecord({ contentId, plaintext: payload, contentKey });
    records.push({
      type: 'topic', key, name: topic.name, contentId, revision: encrypted.revision,
      file: 'topics/' + topic.topic_id + '.json.enc', encrypted,
    });
  }
  if (Object.keys(merged.categories).length !== 34 || seenTopicIds.size !== 34) {
    throw new Error('paid_topic_inventory_must_contain_34');
  }
  const seenBooks = new Set();
  for (const book of books) {
    const id = Number(book?.id);
    if (!Number.isInteger(id) || id < 1 || id > 5 || seenBooks.has(id)
      || !book?.content || !Array.isArray(book.content.pages) || book.content.pages.length < 1) {
      throw new Error('paid_book_inventory_invalid');
    }
    seenBooks.add(id);
    const contentId = 'book:' + id;
    const fullBook = {
      ...book.content,
      access: {
        tier: 'full',
        totalPages: book.content.pages.length,
        accessiblePages: book.content.pages.length,
      },
    };
    const payload = { bookId: id, access: { tier: 'full' }, content: fullBook };
    const encrypted = encryptPaidContentRecord({ contentId, plaintext: payload, contentKey });
    records.push({
      type: 'book', id, title: book.title || ('کتاب ' + id), contentId, revision: encrypted.revision,
      file: 'books/book' + id + '.json.enc', encrypted,
    });
  }
  if (seenBooks.size !== 5 || records.length !== 39) throw new Error('paid_content_inventory_must_contain_39_records');
  return {
    manifest: {
      schema: 1,
      productId: 'maseer28',
      contentVersion: String(merged.version || 'legacy'),
      encryption: 'AES-256-GCM',
      keyEnvelope: 'RSA-2048-OAEP-SHA256-MGF1-SHA1',
      contentKeyFingerprint: sha256(contentKey),
      records: records.map(({ type, key, name, id, title, contentId, revision, file }) => ({
        type, ...(key ? { key, name } : {}), ...(id ? { id, title } : {}),
        contentId, revision, file,
      })),
    },
    records,
  };
}

export function writePaidContentPackage(packageData, outputDirectory = 'public/content/paid-v1') {
  const absolute = path.join(root, outputDirectory);
  fs.rmSync(absolute, { recursive: true, force: true });
  for (const item of packageData.records) {
    const relative = path.join(outputDirectory, item.file);
    writeJson(relative, {
      schema: 1,
      contentId: item.contentId,
      revision: item.revision,
      iv: item.encrypted.iv,
      ciphertext: item.encrypted.ciphertext,
    });
  }
  writeJson(path.join(outputDirectory, 'manifest.json'), packageData.manifest);
  return { topics: packageData.manifest.records.filter((item) => item.type === 'topic').length,
    books: packageData.manifest.records.filter((item) => item.type === 'book').length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const encodedKey = process.env.PAID_CONTENT_ENCRYPTION_KEY || '';
  const contentKey = Buffer.from(encodedKey, 'base64url');
  if (contentKey.length !== 32) throw new Error('PAID_CONTENT_ENCRYPTION_KEY must be a 32-byte base64url secret.');
  const library = readJson('public/content/library.seed.json');
  const books = [1, 2, 3, 4, 5].map((id) => ({
    id,
    title: library.books.find((item) => Number(item.legacyId) === id)?.title || ('کتاب ' + id),
    content: readJson('public/content/books/book' + id + '.json'),
  }));
  const packageData = buildPaidContentPackage({
    content: readJson('public/content/path-content.json'),
    overrides: readJson('public/content/daily-text-overrides.v1.json'),
    topicsRegistry: readJson('public/assistant/knowledge/topics.v1.json'),
    books,
    contentKey,
  });
  const result = writePaidContentPackage(packageData);
  process.stdout.write('Generated encrypted paid package: ' + result.topics + ' topics and ' + result.books + ' books.\n');
}
