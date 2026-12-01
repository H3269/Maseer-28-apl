import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFreeAccessPolicy,
  canAccessResource,
  validateAccessPolicy,
} from '../src/features/access/accessPolicy.js';

const topicKeys = Array.from({ length: 34 }, (_, index) => `topic-${String(index + 1).padStart(2, '0')}`);

test('10 percent policy covers the full inventory across exercises, assistant, and books', () => {
  const policy = buildFreeAccessPolicy({ topicKeys });
  assert.equal(validateAccessPolicy(policy).valid, true);
  assert.deepEqual(policy.inventory, { topicDays: 952, assistantDays: 952, books: 5 });

  const freeTopicDays = Object.values(policy.free.topicDays).flat().length;
  const freeAssistantDays = Object.values(policy.free.assistantDays).flat().length;
  const totalResources = policy.inventory.topicDays + policy.inventory.assistantDays + policy.inventory.books;
  const freeResources = freeTopicDays + freeAssistantDays + policy.free.bookIds.length;

  assert.equal(freeTopicDays, 95);
  assert.equal(freeAssistantDays, 95);
  assert.equal(policy.free.bookIds.length, 1);
  assert.ok(freeResources / totalResources <= 0.101);
  assert.ok(freeResources / totalResources >= 0.099);
});

test('every topic receives at least two opening days and the global quota is not a fixed three-day rule', () => {
  const policy = buildFreeAccessPolicy({ topicKeys });
  const counts = Object.values(policy.free.topicDays).map((days) => days.length);
  assert.ok(counts.every((count) => count >= 2 && count <= 3));
  assert.equal(counts.filter((count) => count === 3).length, 27);
  assert.equal(counts.filter((count) => count === 2).length, 7);
});

test('same catalogue always produces the same public free selection', () => {
  const first = buildFreeAccessPolicy({ topicKeys });
  const second = buildFreeAccessPolicy({ topicKeys: [...topicKeys].reverse() });
  assert.deepEqual(first, second);
});

test('resource gate allows only the allocated free sample without full entitlement', () => {
  const policy = buildFreeAccessPolicy({ topicKeys });
  const firstTopic = topicKeys[0];
  const freeDay = policy.free.topicDays[firstTopic][0];
  const paidDay = 28;
  assert.equal(canAccessResource({
    policy, resource: { type: 'topic-day', topicKey: firstTopic, day: freeDay },
  }).allowed, true);
  assert.equal(canAccessResource({
    policy, resource: { type: 'topic-day', topicKey: firstTopic, day: paidDay },
  }).allowed, false);
  assert.equal(canAccessResource({
    policy, resource: { type: 'assistant-day', topicKey: firstTopic, day: policy.free.assistantDays[firstTopic][0] },
  }).allowed, true);
  assert.equal(canAccessResource({
    policy, resource: { type: 'book', bookId: policy.free.bookIds[0] },
  }).allowed, true);
  assert.equal(canAccessResource({
    policy, resource: { type: 'book', bookId: 5 },
  }).allowed, false);
});

test('invalid free percentages and day counts are rejected', () => {
  assert.throws(() => buildFreeAccessPolicy({ topicKeys, freePercent: 0 }), /free_percent/);
  assert.throws(() => buildFreeAccessPolicy({ topicKeys, freePercent: 101 }), /free_percent/);
  assert.throws(() => buildFreeAccessPolicy({ topicKeys, dayCount: 29 }), /day_count/);
});
