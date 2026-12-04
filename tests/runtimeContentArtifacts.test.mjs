import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildRuntimeContentArtifacts } from '../scripts/generate-runtime-content-shards.mjs';
import { mergeDailyTextOverrides } from '../src/features/content/dailyTextOverrides.js';

const readJson = async (relativePath) => JSON.parse(await readFile(new URL(relativePath, import.meta.url), 'utf8'));

test('runtime bundle artifacts expose only the first three daily records for each of 34 topics', async () => {
  const [content, overrides, topicsRegistry] = await Promise.all([
    readJson('../public/content/path-content.json'),
    readJson('../public/content/daily-text-overrides.v1.json'),
    readJson('../public/assistant/knowledge/topics.v1.json'),
  ]);
  const artifacts = buildRuntimeContentArtifacts({ content, overrides, topicsRegistry });
  const mergedCanonical = mergeDailyTextOverrides(content, overrides);
  assert.equal(artifacts.topicFiles.size, 34);
  assert.equal(artifacts.index.topics.length, 34);
  assert.equal(artifacts.index.access_policy_version, 2);
  assert.equal(artifacts.index.free_days_per_topic, 3);
  assert.equal(Object.hasOwn(artifacts.index, 'categories'), false);
  assert.deepEqual(artifacts.index.metadata, Object.fromEntries(
    Object.entries(mergedCanonical).filter(([key]) => key !== 'categories'),
  ));
  let totalDays = 0;
  const allIds = new Set();
  for (const topic of artifacts.index.topics) {
    assert.equal(Object.hasOwn(topic, 'overridePath'), false);
    const preview = artifacts.topicFiles.get(topic.basePath);
    const canonical = mergedCanonical.categories[topic.key];
    assert.ok(preview);
    assert.equal(preview.days.length, 28);
    for (let index = 0; index < 28; index += 1) {
      const day = preview.days[index];
      assert.equal(day.id, canonical.days[index].id);
      assert.equal(allIds.has(day.id), false);
      allIds.add(day.id);
      totalDays += 1;
      if (index < 3) assert.deepEqual(day, canonical.days[index]);
      else {
        assert.equal(day.locked, true);
        for (const field of ['exercise', 'action', 'personalizedAction', 'text', 'title']) {
          assert.equal(Object.hasOwn(day, field), false);
        }
      }
    }
  }
  assert.equal(totalDays, 952);
  assert.equal(allIds.size, 952);
});

test('the five free book previews use the remaining share of the global 10 percent allowance', async () => {
  const [content, overrides, topicsRegistry, ...books] = await Promise.all([
    readJson('../public/content/path-content.json'),
    readJson('../public/content/daily-text-overrides.v1.json'),
    readJson('../public/assistant/knowledge/topics.v1.json'),
    ...[1, 2, 3, 4, 5].map((id) => readJson(`../public/content/books/book${id}.json`)),
  ]);
  const artifacts = buildRuntimeContentArtifacts({
    content, overrides, topicsRegistry,
    books: books.map((book, index) => ({ legacyId: index + 1, content: book })),
  });
  assert.equal(artifacts.bookPreviews.size, 5);
  assert.deepEqual(artifacts.index.free_book_page_limits, { 1: 9, 2: 24, 3: 25, 4: 11, 5: 19 });
  assert.equal(artifacts.index.free_content_units, 190);
  assert.equal(artifacts.index.total_content_units, 1899);
  for (let index = 0; index < books.length; index += 1) {
    const source = books[index];
    const preview = artifacts.bookPreviews.get(`book${index + 1}.json`);
    const expected = artifacts.index.free_book_page_limits[index + 1];
    assert.equal(preview.pages.length, expected);
    assert.deepEqual(preview.pages, source.pages.slice(0, expected));
    assert.equal(preview.access.tier, 'free-preview');
    assert.equal(preview.access.totalPages, source.pages.length);
    assert.equal(preview.access.accessiblePages, expected);
    const chapterPage = (chapter) => ([1, 2].includes(index + 1)
      ? Math.floor(Number(chapter.page))
      : Number(chapter.page));
    assert.ok(preview.chapters.every((chapter) => Number.isFinite(chapterPage(chapter)) && chapterPage(chapter) <= expected));
    if (index === 0) {
      assert.equal(expected, 9);
      assert.equal(preview.chapters[0]?.page, 9.5, 'book 1 must retain the chapter anchor that begins on its ninth free source page');
    }
    assert.equal(JSON.stringify(preview).includes(JSON.stringify(source.pages[expected])), false);
  }
});
