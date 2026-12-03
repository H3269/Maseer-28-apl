import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeDailyTextOverrides } from '../src/features/content/dailyTextOverrides.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const readJson = (relativePath) => JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(absolute) : [absolute];
  });
}
function fail(message) {
  throw new Error(`BUILD CONTENT SECURITY AUDIT FAILED: ${message}`);
}
if (!fs.existsSync(dist)) fail('dist directory is missing.');
const outputFiles = walk(dist);
const relativeFiles = outputFiles.map((file) => path.relative(dist, file).split(path.sep).join('/'));
const forbiddenPathPatterns = [
  /^content\/path-content\.json$/,
  /^content\/daily-text-overrides\.v1\.json$/,
  /^content\/books\//,
  /^content\/runtime-v1\/overrides\//,
  /^assistant\//,
];
for (const file of relativeFiles) {
  if (forbiddenPathPatterns.some((pattern) => pattern.test(file))) fail(`private source file was packaged: ${file}`);
}
const indexPath = path.join(dist, 'content/runtime-v1/index.json');
const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
if (index.access_policy_version !== 2 || index.free_percent !== 10 || index.free_days_per_topic !== 3
  || !Array.isArray(index.topics) || index.topics.length !== 34) fail('free topic preview index is incomplete or has an unexpected policy.');
for (const topic of index.topics) {
  const relative = `content/runtime-v1/${topic.basePath}`;
  const category = JSON.parse(fs.readFileSync(path.join(dist, relative), 'utf8'));
  if (!Array.isArray(category.days) || category.days.length !== 28) fail(`invalid day placeholders: ${topic.key}`);
  for (let day = 0; day < 28; day += 1) {
    const record = category.days[day];
    if (Number(record.day) !== day + 1) fail(`day sequence mismatch: ${topic.key} day ${day + 1}`);
    if (day < 3 && record.locked === true) fail(`free day unexpectedly locked: ${topic.key} day ${day + 1}`);
    if (day >= 3 && (record.locked !== true
      || ['exercise', 'action', 'personalizedAction', 'text', 'title'].some((field) => Object.hasOwn(record, field)))) {
      fail(`paid day contains readable content: ${topic.key} day ${day + 1}`);
    }
  }
}
const library = readJson('public/content/library.seed.json');
if (library.books?.length !== 5) fail('five-book manifest missing.');
const bookFiles = library.books.map((book) => readJson(`public/content/books/book${book.legacyId}.json`));
const totalBookPages = bookFiles.reduce((sum, book) => sum + book.pages.length, 0);
const totalContentUnits = (index.topics.length * 28) + totalBookPages;
const globalBookPageLimits = index.free_book_page_limits || {};
const freeTopicUnits = index.topics.length * index.free_days_per_topic;
const freeBookUnits = index.free_book_page_limits && typeof index.free_book_page_limits === 'object'
  ? Object.values(index.free_book_page_limits).reduce((sum, count) => sum + Number(count || 0), 0)
  : -1;
if (Object.keys(index.free_book_page_limits || {}).sort().join(',') !== '1,2,3,4,5'
  || !Object.values(index.free_book_page_limits).every((count) => Number.isInteger(count) && count >= 0)
  || index.total_content_units !== totalContentUnits
  || index.free_content_units !== Math.ceil(totalContentUnits * index.free_percent / 100)
  || freeTopicUnits + freeBookUnits !== index.free_content_units) {
  fail('global 10 percent allocation does not match the complete topic-day and book-page inventory.');
}
for (const book of library.books) {
  if (!/^content\\/free-preview\\/books\\/book[1-5]\\.json$/.test(book.file || '')) fail(`unsafe book manifest path: ${book.file}`);
  const preview = JSON.parse(fs.readFileSync(path.join(dist, book.file), 'utf8'));
  const bookId = Number(book.legacyId);
  const expectedPages = Number(index.free_book_page_limits[bookId]);
  if (preview.access?.tier !== 'free-preview' || !Array.isArray(preview.pages)
    || preview.access.accessiblePages !== preview.pages.length
    || preview.pages.length !== expectedPages) {
    fail(`book preview does not match the global 10 percent allocation: ${book.id}`);
  }
}
const paidManifestPath = path.join(dist, 'content/paid-v1/manifest.json');
if (!fs.existsSync(paidManifestPath)) fail('encrypted paid-content manifest is missing from the APK build.');
const paidManifest = JSON.parse(fs.readFileSync(paidManifestPath, 'utf8'));
if (paidManifest.schema !== 1 || paidManifest.productId !== 'maseer28'
  || paidManifest.encryption !== 'AES-256-GCM'
  || paidManifest.keyEnvelope !== 'RSA-2048-OAEP-SHA256-MGF1-SHA1'
  || !Array.isArray(paidManifest.records) || paidManifest.records.length !== 39) {
  fail('encrypted paid-content manifest has an invalid schema or inventory.');
}
const paidIds = new Set();
for (const item of paidManifest.records) {
  if (!item || typeof item.contentId !== 'string' || paidIds.has(item.contentId)
    || typeof item.revision !== 'string' || !/^[a-f0-9]{64}$/.test(item.revision)
    || typeof item.file !== 'string'
    || !/^(?:topics\/T(?:0[1-9]|[12][0-9]|3[0-4])\.json\.enc|books\/book[1-5]\.json\.enc)$/.test(item.file)) {
    fail('encrypted paid-content manifest contains an invalid record.');
  }
  paidIds.add(item.contentId);
  const encryptedPath = path.join(dist, 'content/paid-v1', item.file);
  if (!fs.existsSync(encryptedPath)) fail('encrypted paid-content record is missing: ' + item.contentId);
  const encrypted = JSON.parse(fs.readFileSync(encryptedPath, 'utf8'));
  if (encrypted.schema !== 1 || encrypted.contentId !== item.contentId
    || encrypted.revision !== item.revision || typeof encrypted.iv !== 'string'
    || typeof encrypted.ciphertext !== 'string' || encrypted.ciphertext.length < 24) {
    fail('encrypted paid-content record metadata is invalid: ' + item.contentId);
  }
}
if (paidManifest.records.filter((item) => item.type === 'topic').length !== 34
  || paidManifest.records.filter((item) => item.type === 'book').length !== 5) {
  fail('encrypted paid-content inventory must contain 34 topics and five books.');
}
const assetManifest = JSON.parse(fs.readFileSync(path.join(dist, 'offline-assets.json'), 'utf8'));
if (assetManifest.schema !== 2 || !Array.isArray(assetManifest.files)) fail('offline asset manifest is not the safe-preview schema.');
for (const item of paidManifest.records) {
  const expected = 'content/paid-v1/' + item.file;
  if (!assetManifest.files.includes(expected)) fail('offline asset manifest omits encrypted paid content: ' + item.contentId);
}
for (const file of assetManifest.files) {
  if (forbiddenPathPatterns.some((pattern) => pattern.test(file))) fail(`offline manifest references private content: ${file}`);
}
const merged = mergeDailyTextOverrides(
  readJson('public/content/path-content.json'),
  readJson('public/content/daily-text-overrides.v1.json'),
);
const bundledText = outputFiles.map((file) => {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}).join('\n');
const assistantExamples = readJson('src/features/assistant/sharedDailyAssistantExamples.v1.json');
const assistantExampleMarkers = (assistantExamples.records || [])
  .filter((record) => Number(record.day) > 3)
  .flatMap((record) => [record.exerciseExample, record.actionExample])
  .filter((value) => typeof value === 'string' && value.trim().length >= 40);
for (const marker of assistantExampleMarkers) {
  if (bundledText.includes(marker)) fail('paid daily assistant example leaked into the client build.');
}
for (const serverOnlyMarker of [
  'MIGRATED_EXAMPLES_BY_DAY',
  'getMigratedDailyExamples',
  'buildSharedDailyAssistantAnswerFromDailyContent',
]) {
  if (bundledText.includes(serverOnlyMarker)) fail(`server-only daily assistant engine was packaged: ${serverOnlyMarker}`);
}
for (const [topicKey, category] of Object.entries(merged.categories || {})) {
  const dayFour = category.days?.[3];
  for (const field of ['exercise', 'action', 'personalizedAction', 'text']) {
    const marker = String(dayFour?.[field] || '').trim();
    if (marker.length >= 40 && bundledText.includes(marker)) {
      fail(`paid topic content leaked into the build: ${topicKey} day 4 ${field}`);
    }
  }
}
for (let index = 0; index < bookFiles.length; index += 1) {
  const full = bookFiles[index];
  const bookId = Number(library.books[index].legacyId);
  const previewCount = Number(globalBookPageLimits[bookId]);
  const nextPageText = (full.pages[previewCount]?.blocks || []).map((block) => block.text || '').join(' ').trim();
  if (nextPageText.length >= 40 && bundledText.includes(nextPageText)) {
    fail(`paid book page text leaked into the build: book ${index + 1}`);
  }
}
process.stdout.write(`PASS: ${index.topics.length} topic previews, ${library.books.length} book previews; private source content is not packaged.\n`);
