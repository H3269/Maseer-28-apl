import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeDailyTextOverrides } from '../src/features/content/dailyTextOverrides.js';
import { buildGlobalFreeBookPageLimits, DEFAULT_BOOK_PAGE_COUNTS } from '../src/features/access/accessPolicy.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (relativePath) => JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));
const writeJson = (filePath, value) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
};
const FREE_PERCENT = 10;
const FREE_DAYS = 3;
const EXPECTED_DAYS_PER_TOPIC = 28;

function freeBookPreview(book, freePercent = FREE_PERCENT, accessiblePages = null, bookId = null) {
  if (!book || !Array.isArray(book.pages) || book.pages.length < 1) {
    throw new Error('Book preview generation requires a non-empty pages array.');
  }
  const totalPages = book.pages.length;
  const pageLimit = Number.isInteger(accessiblePages)
    ? Math.max(0, Math.min(totalPages, accessiblePages))
    : Math.max(1, Math.min(totalPages, Math.ceil(totalPages * freePercent / 100)));
  // Volumes 1 and 2 store chapter positions as half-pages (for example 9.5),
  // while the actual source page is an integer. Match the reader's existing
  // floor-based chapter mapping so a chapter beginning on the last free source
  // page is not accidentally removed from the free preview's TOC metadata.
  const chapterSourcePage = (chapter) => ([1, 2].includes(Number(bookId))
    ? Math.floor(Number(chapter.page))
    : Number(chapter.page));
  return {
    ...book,
    pages: book.pages.slice(0, pageLimit),
    chapters: (Array.isArray(book.chapters) ? book.chapters : [])
      .filter((chapter) => Number.isFinite(chapterSourcePage(chapter)) && chapterSourcePage(chapter) <= pageLimit),
    access: {
      tier: 'free-preview',
      freePercent,
      totalPages,
      accessiblePages: pageLimit,
    },
  };
}

export function buildRuntimeContentArtifacts({
  content,
  overrides,
  topicsRegistry,
  books = [],
  freePercent = FREE_PERCENT,
} = {}) {
  if (!content?.categories || !overrides?.categories || !Array.isArray(topicsRegistry?.topics)) {
    throw new Error('Runtime content generation requires canonical content, overlays, and topic registry.');
  }
  if (!Number.isFinite(freePercent) || freePercent <= 0 || freePercent > 100) {
    throw new RangeError('free_percent_must_be_between_0_and_100');
  }

  const mergedContent = mergeDailyTextOverrides(content, overrides);
  const topicByName = new Map(topicsRegistry.topics.map((topic) => [topic.name, topic]));
  const categoryEntries = Object.entries(mergedContent.categories);
  if (categoryEntries.length !== 34 || topicsRegistry.topics.length !== 34) {
    throw new Error(`Expected exactly 34 categories and topic records; found ${categoryEntries.length} and ${topicsRegistry.topics.length}.`);
  }

  const topics = [];
  const topicFiles = new Map();
  const seenIds = new Set();

  for (const [key, category] of categoryEntries) {
    const topic = topicByName.get(key);
    if (!topic?.topic_id || !/^[A-Z0-9]+$/.test(topic.topic_id)) {
      throw new Error(`Missing or invalid topic registry mapping for category: ${key}`);
    }
    if (!Array.isArray(category?.days) || category.days.length !== 28) {
      throw new Error(`Category ${key} must contain exactly 28 days.`);
    }
    for (let index = 0; index < category.days.length; index += 1) {
      const day = category.days[index];
      if (Number(day?.day) !== index + 1 || typeof day?.id !== 'string' || !day.id.trim() || seenIds.has(day.id)) {
        throw new Error(`Invalid sequence or duplicate/missing day ID in ${key}, day ${index + 1}.`);
      }
      seenIds.add(day.id);
    }

    const basePath = `topics/${topic.topic_id}.json`;
    const previewCategory = {
      ...category,
      days: category.days.map((day, index) => index < FREE_DAYS
        ? day
        : { day: index + 1, id: day.id, locked: true }),
    };
    topics.push({ topic_id: topic.topic_id, key, name: topic.name, basePath });
    topicFiles.set(basePath, previewCategory);
  }

  for (const topic of topicsRegistry.topics) {
    if (!mergedContent.categories[topic.name]) {
      throw new Error(`Topic registry category is missing from canonical content: ${topic.name}`);
    }
  }

  const actualBookPageCounts = books.length
    ? Object.fromEntries(books.map((entry) => [String(Number(entry?.legacyId)), Number(entry?.content?.pages?.length || 0)]))
    : DEFAULT_BOOK_PAGE_COUNTS;
  const globalFreeAllocation = buildGlobalFreeBookPageLimits({
    topicCount: topicsRegistry.topics.length,
    dayCount: EXPECTED_DAYS_PER_TOPIC,
    bookPageCounts: actualBookPageCounts,
    freePercent,
  });

  const metadata = Object.fromEntries(
    Object.entries(mergedContent).filter(([key]) => key !== 'categories'),
  );
  const index = {
    schema_version: '1.0.0',
    content_version: String(mergedContent.version || 'legacy') + '-free-preview-v3',
    access_policy_version: 2,
    free_percent: freePercent,
    free_days_per_topic: FREE_DAYS,
    free_book_page_limits: globalFreeAllocation.bookPageLimits,
    free_content_units: globalFreeAllocation.freeContentUnits,
    total_content_units: globalFreeAllocation.totalContentUnits,
    metadata,
    topics,
  };

  const bookPreviews = new Map();
  for (const entry of books) {
    const id = Number(entry?.legacyId);
    if (!Number.isInteger(id) || id < 1 || id > 5 || !entry?.content) {
      throw new Error('Book preview inventory must contain books 1 through 5.');
    }
    bookPreviews.set(`book${id}.json`, freeBookPreview(entry.content, freePercent, globalFreeAllocation.bookPageLimits[id], id));
  }
  if (books.length && bookPreviews.size !== 5) {
    throw new Error(`Expected five unique book previews; found ${bookPreviews.size}.`);
  }

  return { index, topicFiles, bookPreviews, freePercent, globalFreeAllocation };
}

export function writeRuntimeContentArtifacts(
  artifacts,
  outputDirectory = path.join(root, 'public/content/runtime-v1'),
  bookPreviewDirectory = path.join(root, 'public/content/free-preview/books'),
) {
  fs.rmSync(outputDirectory, { recursive: true, force: true });
  fs.rmSync(bookPreviewDirectory, { recursive: true, force: true });
  writeJson(path.join(outputDirectory, 'index.json'), artifacts.index);
  for (const [relativePath, category] of artifacts.topicFiles) {
    writeJson(path.join(outputDirectory, relativePath), category);
  }
  for (const [filename, preview] of artifacts.bookPreviews) {
    writeJson(path.join(bookPreviewDirectory, filename), preview);
  }
  return {
    topics: artifacts.topicFiles.size,
    books: artifacts.bookPreviews.size,
    outputDirectory,
    bookPreviewDirectory,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const books = [1, 2, 3, 4, 5].map((legacyId) => ({
    legacyId,
    content: readJson(`public/content/books/book${legacyId}.json`),
  }));
  const artifacts = buildRuntimeContentArtifacts({
    content: readJson('public/content/path-content.json'),
    overrides: readJson('public/content/daily-text-overrides.v1.json'),
    topicsRegistry: readJson('public/assistant/knowledge/topics.v1.json'),
    books,
  });
  const result = writeRuntimeContentArtifacts(artifacts);
  process.stdout.write(`Generated ${result.topics} safe topic previews and ${result.books} safe book previews.\n`);
}
