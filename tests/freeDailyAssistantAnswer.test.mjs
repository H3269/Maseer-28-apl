import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFreeDailyAssistantAnswer } from '../src/features/assistant/freeDailyAssistantAnswer.js';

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
