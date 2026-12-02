import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mergeDailyTextOverrides } from '../src/features/content/dailyTextOverrides.js';
import { getDailySafetyMode } from '../src/features/content/dailySafety.js';
import { buildSharedDailyAssistantAnswerFromDailyContent } from '../src/features/assistant/sharedDailyAssistantEngine.js';

const readJson = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

test('the 34-topic daily text overlay merges every configured runtime text field and keeps unconfigured fields unchanged for all 952 days', async () => {
  const [base, overrides, registry] = await Promise.all([
    readJson('../public/content/path-content.json'),
    readJson('../public/content/daily-text-overrides.v1.json'),
    readJson('../public/assistant/knowledge/topics.v1.json'),
  ]);
  const merged = mergeDailyTextOverrides(base, overrides);
  const topicNames = registry.topics.map((topic) => topic.name);

  assert.equal(Object.keys(overrides.categories).length, 34);
  assert.deepEqual(Object.keys(overrides.categories).sort(), [...topicNames].sort());

  let total = 0;
  const normalized = (value) => String(value ?? '').normalize('NFKC')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[\u200c\u200f\u202a-\u202e]/g, '')
    .replace(/\s+/g, ' ').trim();
  const exerciseTexts = new Set();
  const actionTexts = new Set();
  for (const topic of topicNames) {
    const originalDays = base.categories[topic]?.days || [];
    const overrideDays = overrides.categories[topic]?.days || [];
    const mergedDays = merged.categories[topic]?.days || [];
    assert.equal(originalDays.length, 28, topic + ' original day count');
    assert.equal(overrideDays.length, 28, topic + ' override day count');
    assert.equal(mergedDays.length, 28, topic + ' merged day count');

    for (let index = 0; index < 28; index += 1) {
      const original = originalDays[index];
      const replacement = overrideDays[index];
      const actual = mergedDays[index];
      assert.equal(replacement.day, index + 1);
      assert.ok(replacement.exercise.trim(), topic + ' day ' + (index + 1) + ' exercise');
      assert.ok(replacement.actionText.trim(), topic + ' day ' + (index + 1) + ' action');
      assert.equal(actual.id, original.id, 'canonical day ID must remain unchanged');
      for (const field of ['title', 'intro', 'exercise', 'actionText', 'closing', 'lightExerciseText', 'lightActionText', 'progressActionText', 'restExerciseText', 'restActionText']) {
        if (typeof replacement[field] === 'string' && replacement[field].trim()) {
          assert.equal(actual[field], replacement[field], topic + ' day ' + (index + 1) + ' ' + field + ' override');
        } else {
          assert.equal(actual[field], original[field], topic + ' day ' + (index + 1) + ' ' + field + ' fallback');
        }
      }
      const normalizedExercise = normalized(actual.exercise);
      const normalizedAction = normalized(actual.actionText);
      assert.ok(!exerciseTexts.has(normalizedExercise), topic + ' day ' + (index + 1) + ' exercise must not duplicate another topic/day');
      assert.ok(!actionTexts.has(normalizedAction), topic + ' day ' + (index + 1) + ' action must not duplicate another topic/day');
      exerciseTexts.add(normalizedExercise);
      actionTexts.add(normalizedAction);
      total += 1;
    }
  }

  assert.equal(total, 952);
  assert.equal(exerciseTexts.size, 952);
  assert.equal(actionTexts.size, 952);
});

test('T02 anxiety overrides all ten runtime text fields uniquely across all 28 days', async () => {
  const [base, overrides] = await Promise.all([
    readJson('../public/content/path-content.json'),
    readJson('../public/content/daily-text-overrides.v1.json'),
  ]);
  const merged = mergeDailyTextOverrides(base, overrides);
  const fields = ['title', 'intro', 'exercise', 'actionText', 'closing', 'lightExerciseText', 'lightActionText', 'progressActionText', 'restExerciseText', 'restActionText'];
  const normalizeField = (value) => String(value ?? '').normalize('NFKC').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u064B-\u065F\u0670]/g, '').replace(/[\u200c\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();
  const original = base.categories['اضطراب'].days;
  const actual = merged.categories['اضطراب'].days;
  const allRecords = Object.entries(merged.categories).flatMap(([topic, category]) =>
    (category.days || []).map((day) => ({ topic, day })),
  );
  assert.equal(actual.length, 28);
  for (const field of fields) {
    const values = actual.map((day) => normalizeField(day[field]));
    assert.equal(values.filter(Boolean).length, 28, field + ' coverage');
    assert.equal(new Set(values).size, 28, field + ' must be unique within T02');
    for (let index = 0; index < 28; index += 1) {
      assert.equal(actual[index][field], overrides.categories['اضطراب'].days[index][field], field + ' day ' + (index + 1));
      const normalized = normalizeField(actual[index][field]);
      const duplicate = allRecords.find(({ topic, day }) =>
        !(topic === 'اضطراب' && Number(day.day) === index + 1)
        && normalizeField(day[field]) === normalized,
      );
      assert.equal(duplicate, undefined, field + ' T02 day ' + (index + 1) + ' must not exactly duplicate another topic/day');
    }
  }
  assert.deepEqual(actual.map(day => day.id), original.map(day => day.id), 'canonical IDs remain unchanged');
});

test('T03 fear overrides all ten runtime text fields uniquely across all 28 days', async () => {
  const [base, overrides] = await Promise.all([
    readJson('../public/content/path-content.json'),
    readJson('../public/content/daily-text-overrides.v1.json'),
  ]);
  const merged = mergeDailyTextOverrides(base, overrides);
  const fields = ['title', 'intro', 'exercise', 'actionText', 'closing', 'lightExerciseText', 'lightActionText', 'progressActionText', 'restExerciseText', 'restActionText'];
  const normalizeField = (value) => String(value ?? '').normalize('NFKC')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[\u200c\u200f\u202a-\u202e]/g, '')
    .replace(/\s+/g, ' ').trim();
  const original = base.categories['ترس'].days;
  const actual = merged.categories['ترس'].days;
  const allRecords = Object.entries(merged.categories).flatMap(([topic, category]) =>
    (category.days || []).map((day) => ({ topic, day })),
  );
  assert.equal(actual.length, 28);
  for (const field of fields) {
    const values = actual.map((day) => normalizeField(day[field]));
    assert.equal(values.filter(Boolean).length, 28, field + ' coverage');
    assert.equal(new Set(values).size, 28, field + ' must be unique within T03');
    for (let index = 0; index < 28; index += 1) {
      assert.equal(actual[index][field], overrides.categories['ترس'].days[index][field], field + ' day ' + (index + 1));
      const normalized = normalizeField(actual[index][field]);
      const duplicate = allRecords.find(({ topic, day }) =>
        !(topic === 'ترس' && Number(day.day) === index + 1)
        && normalizeField(day[field]) === normalized,
      );
      assert.equal(duplicate, undefined, field + ' T03 day ' + (index + 1) + ' must not exactly duplicate another topic/day');
    }
  }
  assert.deepEqual(actual.map(day => day.id), original.map(day => day.id), 'canonical IDs remain unchanged');
});

test('T03 daily content is served through runtime topic shards, not legacy override fetches', async () => {
 const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
 const repository = await readFile(new URL('../src/features/content/runtimeContentRepository.js', import.meta.url), 'utf8');
 assert.equal(app.includes('content/daily-text-overrides.v1.json'), false);
 assert.doesNotMatch(app, /DAILY_TEXT_OVERRIDES_CACHE_VERSION/);
 assert.ok(app.includes('runtimeRepository.loadTopicContent(topicKey)'));
 assert.doesNotMatch(repository, /overridePath|dailyTextOverrides/);
});


test('T06 grief overrides all ten runtime text fields uniquely across all 28 days', async () => {
  const [base, overrides] = await Promise.all([
    readJson('../public/content/path-content.json'),
    readJson('../public/content/daily-text-overrides.v1.json'),
  ]);
  const merged = mergeDailyTextOverrides(base, overrides);
  const fields = ['title', 'intro', 'exercise', 'actionText', 'closing', 'lightExerciseText', 'lightActionText', 'progressActionText', 'restExerciseText', 'restActionText'];
  const normalizeField = (value) => String(value ?? '').normalize('NFKC')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[\u200c\u200f\u202a-\u202e]/g, '')
    .replace(/\s+/g, ' ').trim();
  const original = base.categories['غم و سوگ'].days;
  const actual = merged.categories['غم و سوگ'].days;
  const allRecords = Object.entries(merged.categories).flatMap(([topic, category]) =>
    (category.days || []).map((day) => ({ topic, day })),
  );
  assert.equal(actual.length, 28);
  assert.deepEqual(actual.map(day => day.id), original.map(day => day.id), 'canonical IDs remain unchanged');
  for (const field of fields) {
    const values = actual.map((day) => normalizeField(day[field]));
    assert.equal(values.filter(Boolean).length, 28, field + ' coverage');
    assert.equal(new Set(values).size, 28, field + ' must be unique within T06');
    for (let index = 0; index < 28; index += 1) {
      assert.equal(actual[index][field], overrides.categories['غم و سوگ'].days[index][field], field + ' day ' + (index + 1));
      const normalized = normalizeField(actual[index][field]);
      const duplicate = allRecords.find(({ topic, day }) =>
        !(topic === 'غم و سوگ' && Number(day.day) === index + 1)
        && normalizeField(day[field]) === normalized,
      );
      assert.equal(duplicate, undefined, field + ' T06 day ' + (index + 1) + ' must not exactly duplicate another topic/day');
    }
  }
});


test('safety metadata overlays survive runtime merging for every topic, including T03', () => {
  const base = {
    categories: {
      'ترس': {
        name: 'ترس',
        days: [{
          id: 'ترس-14',
          day: 14,
          topic_id: 'T03',
          risk_level: 'routine',
          exercise: 'تمرین پایه',
        }],
      },
    },
  };
  const overrides = {
    categories: {
      'ترس': {
        days: [{
          day: 14,
          risk_level: 'caution',
          safety_rule_ids: ['SR-T03-D14'],
          subtopic_ids: ['T03-S01'],
          stop_conditions: ['با افزایش احساس ناایمنی تمرین را متوقف کن.'],
          contraindications: ['در موقعیت خطر جاری تمرین را انجام نده.'],
          when_to_seek_human_support: 'از متخصص یا فرد امن کمک بگیر.',
          control_context: 'self_control_need',
        }],
      },
    },
  };

  const merged = mergeDailyTextOverrides(base, overrides);
  const day = merged.categories['ترس'].days[0];
  assert.equal(day.id, 'ترس-14', 'overlay must never replace canonical record identity');
  assert.equal(day.topic_id, 'T03', 'overlay must never replace canonical topic identity');
  assert.equal(day.risk_level, 'caution');
  assert.deepEqual(day.safety_rule_ids, ['SR-T03-D14']);
  assert.deepEqual(day.subtopic_ids, ['T03-S01']);
  assert.deepEqual(day.stop_conditions, ['با افزایش احساس ناایمنی تمرین را متوقف کن.']);
  assert.deepEqual(day.contraindications, ['در موقعیت خطر جاری تمرین را انجام نده.']);
  assert.equal(day.when_to_seek_human_support, 'از متخصص یا فرد امن کمک بگیر.');
  assert.equal(day.control_context, 'self_control_need');
  assert.equal(getDailySafetyMode(day), 'caution');
});


test('T01 day-one assistant success guidance uses metadata aligned with the overlaid exercise', async () => {
  const [base, overrides] = await Promise.all([
    readJson('../public/content/path-content.json'),
    readJson('../public/content/daily-text-overrides.v1.json'),
  ]);
  const merged = mergeDailyTextOverrides(base, overrides);
  const day = merged.categories['خشم'].days[0];
  const answer = buildSharedDailyAssistantAnswerFromDailyContent({
    topicId: 'T01',
    topicName: 'خشم',
    day: 1,
    message: 'از کجا بفهمم درست انجامش داده‌ام؟',
    dailyContent: day,
  });

  assert.ok(day.exercise.includes('چهار مورد را جدا بنویس'));
  assert.ok(day.success_criterion.includes('چهار جزء خواسته‌شده'));
  assert.ok(answer.includes(day.exercise), 'success answer must anchor evaluation to the exact overlaid exercise');
  assert.ok(answer.includes(day.success_criterion), 'success answer must use the matching criterion');
  assert.ok(answer.includes(day.reflection_prompt), 'success answer must use the matching reflection prompt');
});

test('changing an exercise invalidates inherited success and reflection metadata unless replaced', () => {
  const base = {
    categories: {
      'موضوع آزمایشی': {
        days: [{
          id: 'موضوع آزمایشی-01',
          day: 1,
          topic_id: 'T34',
          exercise: 'تمرین قدیمی',
          success_criterion: 'معیار تمرین قدیمی',
          reflection_prompt: 'بازتاب تمرین قدیمی',
        }],
      },
    },
  };
  const overrides = {
    categories: {
      'موضوع آزمایشی': {
        days: [{ day: 1, exercise: 'تمرین جدید' }],
      },
    },
  };
  const merged = mergeDailyTextOverrides(base, overrides);
  const day = merged.categories['موضوع آزمایشی'].days[0];
  assert.equal(day.exercise, 'تمرین جدید');
  assert.equal(day.success_criterion, null, 'old success criterion must not leak onto a changed exercise');
  assert.equal(day.reflection_prompt, null, 'old reflection prompt must not leak onto a changed exercise');
});
