import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildFreeAccessPolicy,
  canAccessResource,
  getFreeBookPageLimit,
  validateAccessPolicy,
} from '../src/features/access/accessPolicy.js';

const topicKeys = Array.from({ length: 34 }, (_, index) => `topic-${String(index + 1).padStart(2, '0')}`);

test('each topic exposes the first three complete days at the 10 percent policy granularity', () => {
  const policy = buildFreeAccessPolicy({ topicKeys });
  assert.equal(validateAccessPolicy(policy).valid, true);
  assert.deepEqual(policy.inventory, {
    topicDays: 952, bookPages: 947, totalContentUnits: 1899, books: 5,
  });
  for (const key of topicKeys) {
    assert.deepEqual(policy.free.topicDays[key], [1, 2, 3]);
    assert.deepEqual(policy.free.assistantDays[key], [1, 2, 3]);
    assert.deepEqual(policy.free.readingRecommendationDays[key], [1, 2, 3]);
  }
});

test('the 10 percent free allowance is shared across topic days and all five book page inventories', () => {
  const policy = buildFreeAccessPolicy({ topicKeys });
  assert.deepEqual(policy.free.bookIds, [1, 2, 3, 4, 5]);
  assert.deepEqual(policy.free.bookPageLimits, { 1: 9, 2: 24, 3: 25, 4: 11, 5: 19 });
  assert.equal(Object.values(policy.free.bookPageLimits).reduce((sum, value) => sum + value, 0), 88);
  assert.equal(policy.inventory.totalContentUnits, 1899);
  assert.equal(102 + 88, 190);
  assert.equal(Math.ceil(1899 * 0.1), 190);
  assert.equal(getFreeBookPageLimit(100, policy.freePercent), 10);
  assert.equal(getFreeBookPageLimit(37, policy.freePercent), 4);
  assert.equal(getFreeBookPageLimit(5, policy.freePercent), 1);
  assert.equal(canAccessResource({
    policy, resource: { type: 'book-page', bookId: 1, pageNumber: 9, pageCount: 93 },
  }).allowed, true);
  assert.equal(canAccessResource({
    policy, resource: { type: 'book-page', bookId: 1, pageNumber: 10, pageCount: 93 },
  }).allowed, false);
  for (const bookId of [1, 2, 3, 4, 5]) {
    assert.equal(canAccessResource({ policy, resource: { type: 'book', bookId } }).allowed, true);
  }
});

test('daily reading recommendations are limited independently to the first three days of every topic', () => {
  const policy = buildFreeAccessPolicy({ topicKeys });
  assert.equal(canAccessResource({
    policy, resource: { type: 'reading-recommendation-day', topicKey: topicKeys[0], day: 3 },
  }).allowed, true);
  assert.equal(canAccessResource({
    policy, resource: { type: 'reading-recommendation-day', topicKey: topicKeys[0], day: 4 },
  }).allowed, false);
});

test('full entitlement bypasses each category gate while invalid policies fail closed', () => {
  const policy = buildFreeAccessPolicy({ topicKeys });
  const entitlement = { productId: 'maseer28', level: 'full', status: 'active' };
  const paidResources = [
    { type: 'topic-day', topicKey: topicKeys[0], day: 28 },
    { type: 'assistant-day', topicKey: topicKeys[0], day: 28 },
    { type: 'reading-recommendation-day', topicKey: topicKeys[0], day: 28 },
    { type: 'book', bookId: 5 },
    { type: 'book-page', bookId: 5, pageNumber: 1000, pageCount: 1000 },
  ];
  for (const resource of paidResources) {
    assert.equal(canAccessResource({ policy, entitlement, resource }).allowed, true, resource.type);
  }
  assert.equal(validateAccessPolicy({ ...policy, version: 1 }).valid, false);
});

test('invalid free percentages and day counts are rejected', () => {
  assert.throws(() => buildFreeAccessPolicy({ topicKeys, freePercent: 0 }), /free_percent/);
  assert.throws(() => buildFreeAccessPolicy({ topicKeys, freePercent: 101 }), /free_percent/);
  assert.throws(() => buildFreeAccessPolicy({ topicKeys, dayCount: 29 }), /day_count/);
});

test('daily time lock remains a separate gate from free entitlement and reader receives clipped content', async () => {
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const assistant = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
  const library = await readFile(new URL('../src/features/library/LibraryPage.jsx', import.meta.url), 'utf8');
  const assistantUi = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
  const reader = await readFile(new URL('../src/features/library/Reader.jsx', import.meta.url), 'utf8');

  assert.match(app, /type: 'topic-day'/);
  assert.match(app, /isDayUnlockedAt\(effectiveJourney, currentDay, trustedNow\)/);
  assert.match(app, /canOpenPendingFirstDay\(journey, currentDay\)/);
  assert.match(app, /reconcilePendingTimeLock\(journey, trustedNow\)/);
  assert.match(app, /getAccessibleBookVersion\(version, book\.legacyId\)/);
  assert.match(app, /entitlement: hasFullCatalogAccess\(\) \? accessSnapshot\.entitlement : null/);
  assert.match(app, /bookPageLimits: content\?\.free_book_page_limits/);
  assert.match(app, /function hasFullCatalogAccess/);
  assert.match(app, /pages\.slice\(0, freePageLimit\)/);
  assert.match(app, /type: 'reading-recommendation-day'/);
  assert.match(assistant, /if \(!accessAllowed\)/);
  assert.match(assistant, /freeBookIds/);
  assert.match(assistantUi, /restrictLibraryAssistantContent/);
  assert.match(assistantUi, /libraryContext\\?\.loadBookContent/);
  assert.match(assistantUi, /loadedLibraryBooks\.map\(\(book\) => \(\{ \.\.\.book, content: restrictLibraryAssistantContent/);
  assert.match(assistantUi, /content\.pages\.slice\(0, freePageLimit\)/);
  assert.match(library, /isBookAccessible/);
  assert.match(app, /accessLimited=\{Number\(readerState\.book\?\.legacyId\) >= 1 && Number\(readerState\.book\?\.legacyId\) <= 5 && \(!hasFullCatalogAccess\(\) \|\| readerState\.version\?\.content\?\.access\?\.tier === 'free-preview'\)\}/);
  assert.match(app, /onAccessDenied=\{\(\) => requestUpgrade\(/);
  assert.match(reader, /accessLimited && direction === 'next' && pageIndex >= layout\.pageCount - 1/);
  assert.match(reader, /onAccessDenied\?\.\(\)/);
  assert.match(reader, /pageIndex >= total - 1 && !accessLimited/);
  assert.match(app, /Full offline book could not replace its free preview/);
  assert.match(app, /offlineCatalogRevision, accessSnapshot/);
  assert.match(app, /accessiblePages: freePageLimit/);
});
