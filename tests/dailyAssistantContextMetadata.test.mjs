import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mergeDailyTextOverrides } from '../src/features/content/dailyTextOverrides.js';
import { resolveDailyAssistantContext } from '../src/features/assistant/dailyAssistantContext.js';
import { buildPreparedDailyAssistantAnswer } from '../src/features/assistant/preparedDailyAssistantAnswer.js';

const base = JSON.parse(await readFile(new URL('../public/content/path-content.json', import.meta.url), 'utf8'));
const overrides = JSON.parse(await readFile(new URL('../public/content/daily-text-overrides.v1.json', import.meta.url), 'utf8'));
const merged = mergeDailyTextOverrides(base, overrides);

test('adapted daily assistant context retains canonical success criteria and closing metadata', () => {
  const canonical = merged.categories['اضطراب'].days.find((day) => Number(day.day) === 1);
  assert.ok(canonical?.closing, 'T02 day one must provide canonical closing metadata');
  assert.match(canonical.closing, /معیار امروز/u);

  // The UI adaptation intentionally omits evaluation metadata. The assistant
  // must not let those absent fields erase the canonical source.
  const resolved = resolveDailyAssistantContext({
    problem: 'اضطراب',
    day: 1,
    data: canonical,
    guidanceData: {
      id: canonical.id,
      topic_id: canonical.topic_id,
      day: canonical.day,
      exercise: canonical.exercise,
      action: canonical.actionText,
    },
  });
  assert.equal(resolved.canonicalIdentity, true);
  assert.equal(resolved.visibleContent.closing, canonical.closing);

  const answer = buildPreparedDailyAssistantAnswer({
    topicId: 'T02',
    topicName: 'اضطراب',
    day: 1,
    message: 'از کجا بفهمم درست انجامش داده‌ام؟',
    dailyContent: resolved.visibleContent,
  });
  assert.match(answer, /ملاک ثبت‌شده/u);
  assert.match(answer, /یک موقعیت یا نبود نمونه مشخص، صادقانه ثبت شده باشد/u);
  assert.doesNotMatch(answer, /معیار موفقیت جداگانه‌ای ثبت نشده است/u);
});
