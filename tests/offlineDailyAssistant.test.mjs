import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mergeDailyTextOverrides } from '../src/features/content/dailyTextOverrides.js';
import { buildOfflineDailyAssistantTurn } from '../src/features/content/contentApi.js';
import assistantExamples from '../src/features/assistant/sharedDailyAssistantExamples.v1.json' with { type: 'json' };
import { getDailyAssistantPromptGroups } from '../src/features/assistant/dailyAssistantQuestions.js';
import { getCanonicalTopicIdForCategory } from '../src/features/journey/relationshipSafetyGate.js';

const base = JSON.parse(await readFile(new URL('../public/content/path-content.json', import.meta.url), 'utf8'));
const overrides = JSON.parse(await readFile(new URL('../public/content/daily-text-overrides.v1.json', import.meta.url), 'utf8'));
const merged = mergeDailyTextOverrides(base, overrides);
const examplesByTopicDay = new Map(assistantExamples.records.map((record) => [record.topicId + ':' + record.day, record]));
const fullCategories = Object.fromEntries(Object.entries(merged.categories).map(([topicKey, category]) => {
  const topicId = getCanonicalTopicIdForCategory(topicKey);
  return [topicKey, {
    ...category,
    days: category.days.map((day) => {
      const record = examplesByTopicDay.get(topicId + ':' + day.day);
      if (!record) return day;
      assert.equal(record.exerciseSource, day.exercise, topicId + ' day ' + day.day + ' exercise source');
      assert.equal(record.actionSource, day.actionText, topicId + ' day ' + day.day + ' action source');
      return { ...day, exerciseExample: record.exerciseExample, actionExample: record.actionExample };
    }),
  }];
}));

test('offline prepared assistant uses the encrypted full topic source and canonical success criterion', () => {
  const topicPayload = {
    access: { tier: 'full' },
    contentRevision: 'a'.repeat(64),
    category: merged.categories['اضطراب'],
  };
  const answer = buildOfflineDailyAssistantTurn({
    topicKey: 'اضطراب',
    day: 1,
    questionId: 'q06',
    topicPayload,
  });
  assert.equal(answer.offline, true);
  assert.equal(answer.access.tier, 'full');
  assert.match(answer.message, /ملاک ثبت‌شده/u);
  assert.match(answer.message, /یک موقعیت یا نبود نمونه مشخص، صادقانه ثبت شده باشد/u);
});

test('offline prepared assistant refuses a free-preview or missing topic payload', () => {
  assert.throws(() => buildOfflineDailyAssistantTurn({
    topicKey: 'اضطراب',
    day: 4,
    questionId: 'q01',
    topicPayload: { access: { tier: 'free-preview' }, category: merged.categories['اضطراب'] },
  }), /offline_daily_assistant_content_unavailable/u);
  assert.throws(() => buildOfflineDailyAssistantTurn({
    topicKey: 'اضطراب',
    day: 1,
    questionId: 'q99',
    topicPayload: { access: { tier: 'full' }, category: merged.categories['اضطراب'] },
  }), /offline_daily_assistant_content_unavailable/u);
});

test('offline daily assistant resolves every prepared question for all 34 topics and 28 days from full local content', () => {
  const questionIds = Array.from({ length: 14 }, (_, index) => 'q' + String(index + 1).padStart(2, '0'));
  let checked = 0;
  for (const [topicKey, category] of Object.entries(fullCategories)) {
    assert.equal(category.days.length, 28, topicKey + ' full offline day inventory');
    const topicPayload = { topicKey, access: { tier: 'full' }, contentRevision: 'b'.repeat(64), category };
    for (let day = 1; day <= 28; day += 1) {
      const dayRecord = category.days.find((item) => Number(item.day) === day);
      assert.ok(dayRecord && dayRecord.locked !== true, topicKey + ' day ' + day + ' must be unlocked in full package');
      const topicId = getCanonicalTopicIdForCategory(topicKey);
      const groups = getDailyAssistantPromptGroups(day, topicId);
      assert.equal(groups.flatMap((group) => group.questions).length, 14, topicKey + ' day ' + day + ' question inventory');
      for (const questionId of questionIds) {
        const answer = buildOfflineDailyAssistantTurn({ topicKey, day, questionId, topicPayload });
        assert.equal(answer.offline, true, topicKey + ' day ' + day + ' ' + questionId + ' offline');
        assert.equal(answer.access.tier, 'full', topicKey + ' day ' + day + ' ' + questionId + ' full tier');
        assert.ok(typeof answer.message === 'string' && answer.message.trim().length > 30,
          topicKey + ' day ' + day + ' ' + questionId + ' substantive local answer');
        checked += 1;
      }
    }
  }
  assert.equal(checked, 34 * 28 * 14);
});
