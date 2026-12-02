import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { buildFreeDailyAssistantAnswer } from '../src/features/assistant/freeDailyAssistantAnswer.js';
import { mergeDailyTextOverrides } from '../src/features/content/dailyTextOverrides.js';

const dailyContent = {
  day: 1,
  topic_id: 'T05',
  id: 'حسادت-01',
  title: 'شناخت محرک',
  exercise: 'موقعیت محرک را بدون قضاوت ثبت کن.',
  actionText: 'پیش از واکنش، یک مکث کوتاه ایجاد کن.',
  stop_conditions: ['اگر فشار زیاد شد مکث کن.'],
};

test('free prepared answer engine uses only the first three days and source content', () => {
  const answer = buildFreeDailyAssistantAnswer({ topicId: 'T05', topicName: 'حسادت', day: 1, questionId: 'q01', dailyContent });
  assert.match(answer, /موقعیت محرک را بدون قضاوت ثبت کن/);
  assert.equal(buildFreeDailyAssistantAnswer({ topicId: 'T05', topicName: 'حسادت', day: 4, questionId: 'q01', dailyContent: { ...dailyContent, day: 4 } }), null);
  assert.equal(buildFreeDailyAssistantAnswer({ topicId: 'T06', topicName: 'غم و سوگ', day: 1, questionId: 'q01', dailyContent }), null);
});

test('unsafe relationship state blocks interpersonal action guidance', () => {
  const answer = buildFreeDailyAssistantAnswer({ topicId: 'T05', topicName: 'حسادت', day: 1, questionId: 'q03', relationshipSafetyResponse: 'unsafe', dailyContent });
  assert.match(answer, /انجام نده/);
  assert.doesNotMatch(answer, /پیش از واکنش، یک مکث کوتاه ایجاد کن/);
});

test('the free answer module does not import the paid shared example engine', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/features/assistant/freeDailyAssistantAnswer.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /sharedDailyAssistantEngine|SHARED_DAILY_ASSISTANT_EXAMPLES|MIGRATED_EXAMPLES/);
});


test('offline prepared-answer engine covers all 34 topics, all three free days, and all 14 question types', async () => {
  const readJson = async (relativePath) => JSON.parse(
    await readFile(new URL('../' + relativePath, import.meta.url), 'utf8'),
  );
  const [source, overrides, registry] = await Promise.all([
    readJson('public/content/path-content.json'),
    readJson('public/content/daily-text-overrides.v1.json'),
    readJson('public/assistant/knowledge/topics.v1.json'),
  ]);
  const merged = mergeDailyTextOverrides(source, overrides);
  assert.equal(registry.topics.length, 34);
  assert.equal(Object.keys(merged.categories).length, 34);
  let checked = 0;
  for (const topic of registry.topics) {
    const category = merged.categories[topic.name];
    assert.ok(category, 'missing canonical content for ' + topic.name);
    for (let day = 1; day <= 3; day += 1) {
      const dailyContent = category.days.find((item) => Number(item.day) === day);
      assert.ok(dailyContent, 'missing free day ' + day + ' for ' + topic.name);
      for (let question = 1; question <= 14; question += 1) {
        const questionId = 'q' + String(question).padStart(2, '0');
        const answer = buildFreeDailyAssistantAnswer({
          topicId: topic.topic_id,
          topicName: topic.name,
          day,
          questionId,
          dailyContent,
        });
        assert.equal(typeof answer, 'string', topic.topic_id + ' day ' + day + ' ' + questionId);
        assert.ok(answer.trim().length > 0, topic.topic_id + ' day ' + day + ' ' + questionId + ' is empty');
        assert.ok(answer.includes('روز ' + day), topic.topic_id + ' day ' + day + ' ' + questionId + ' must identify the active day');
        assert.ok(answer.includes(topic.name), topic.topic_id + ' day ' + day + ' ' + questionId + ' must identify the active topic');
        if (questionId === 'q09') {
          assert.ok(answer.includes('روز ' + day), topic.topic_id + ' day ' + day + ' q09 must identify the active day');
          assert.ok(answer.includes(topic.name), topic.topic_id + ' day ' + day + ' q09 must identify the active topic');
          assert.ok(answer.includes(String(dailyContent.exercise || dailyContent.instructions || '').trim()),
            topic.topic_id + ' day ' + day + ' q09 must preserve the exact exercise source');
          assert.ok(answer.includes(String(dailyContent.actionText || dailyContent.action || '').trim()),
            topic.topic_id + ' day ' + day + ' q09 must preserve the exact action source');
        }
        if (questionId === 'q06') {
          assert.match(answer, /برای بررسی|برای سنجش|معیار ثبت‌شده/u,
            topic.topic_id + ' day ' + day + ' q06 must provide an observable evaluation method');
          assert.ok(answer.includes(String(dailyContent.exercise || dailyContent.instructions || '').trim()),
            topic.topic_id + ' day ' + day + ' q06 must anchor its evaluation to the exact active exercise');
          const criterion = String(dailyContent.success_criterion || dailyContent.successCriterion || '').trim();
          if (criterion) assert.ok(answer.includes(criterion),
            topic.topic_id + ' day ' + day + ' q06 must use the matching explicit success criterion');
          const closingCriterion = String(dailyContent.closing || '').split(/\r?\n/u)
            .map((line) => line.trim().match(/^(?:معیار موفقیت|معیار امروز)\s*[:：]\s*(.+)$/u)?.[1]?.trim() || '')
            .find(Boolean);
          if (!criterion && closingCriterion) assert.ok(answer.includes(closingCriterion),
            topic.topic_id + ' day ' + day + ' q06 must recover the replacement criterion from its own closing text');
        }
        checked += 1;
      }
    }
  }
  assert.equal(checked, 34 * 3 * 14);
});
