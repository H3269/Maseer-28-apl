import { cleanPreparedAssistantTopicText } from '../src/features/assistant/teacherStylePreparedAnswer.js';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

import { makePageAssistantTurn } from '../src/features/assistant/pageAssistantTurn.js';
import { DAILY_ASSISTANT_SAFETY_REMINDER_MARKDOWN } from '../src/features/assistant/dailyAssistantSafetyReminder.js';
import { T10_DAILY_ASSISTANT_GUIDES } from '../src/features/assistant/t10DailyAssistantPrompts.js';
import {
  answerT11DailyPreparedQuestion,
  getT11DailyAssistantPromptGroups,
  T11_DAILY_ASSISTANT_GUIDES,
} from '../src/features/assistant/t11DailyAssistantPrompts.js';

const EXPECTED_QUESTIONS = [
  'منظور از تمرین امروز چیست؟',
  'برای تمرین امروز یک مثال می‌زنی؟',
  'منظور از اقدام اختصاصی امروز چیست؟',
  'برای اقدام امروز یک مثال می‌زنی؟',
  'اگر انجام کاملش برایم سخت بود چه کنم؟',
  'از کجا بفهمم درست انجامش داده‌ام؟',
  'چه زمانی باید تمرین امروز را متوقف کنم؟',
  'اگر امروز نمونه یا آمادگی انجام تمرین را نداشتم چه کنم؟',
  'تمرین و اقدام امروز چه تفاوتی دارند؟',
  'اگر تمرین را انجام ندادم یا فراموش کردم چه کنم؟',
  'اگر هنگام تمرین فشار یا ناراحتی‌ام بیشتر شد چه کنم؟',
  'آیا لازم است حتماً با فرد دیگری صحبت کنم؟',
  'می‌توانم تمرین را تغییر بدهم یا به روش خودم انجام بدهم؟',
  'این تمرین چقدر زمان می‌برد؟',
];

test('T11 assistant catalog contains exactly 28 days and 392 complete fixed-question answers', () => {
  assert.equal(T11_DAILY_ASSISTANT_GUIDES.length, 28);
  for (const [index, guide] of T11_DAILY_ASSISTANT_GUIDES.entries()) {
    assert.equal(guide.day, index + 1);
    assert.equal(guide.topicId, 'T11');
    assert.equal(guide.topic, 'عادت‌های تکراری');
    assert.equal(guide.questions.length, 14);
    assert.equal(guide.evidenceGrade, 'not_assessed');
    assert.equal(guide.subtopicId, null);
    assert.deepEqual(guide.subtopicIds, []);
    assert.deepEqual(guide.questions.map((item) => item.label), EXPECTED_QUESTIONS);
    assert.ok(guide.questions.every((item) => typeof item.answer === 'string' && item.answer.trim()));
  }
});

test('T11 package is available for daily assistant use with independent safety handling', async () => {
  const packageData = JSON.parse(await readFile(new URL('../src/features/assistant/t11DailyAssistantGuide.v1.json', import.meta.url), 'utf8'));
  assert.equal(packageData.records.length, 28);
  assert.ok(packageData.records.every((record) => record.evidenceGrade === 'not_assessed'));
});

test('T11 retains its own 392 answers and does not copy any exact T10 prepared answer', () => {
  const t10Answers = new Set(T10_DAILY_ASSISTANT_GUIDES.flatMap((guide) => guide.questions.map((question) => question.answer)));
  const t11Answers = T11_DAILY_ASSISTANT_GUIDES.flatMap((guide) => guide.questions.map((question) => question.answer));
  assert.equal(t11Answers.length, 392);
  assert.ok(t11Answers.every((answer) => !t10Answers.has(answer)), 'T11 prepared answers must remain topic-specific');
});

test('T11 prepared answers require exact topic/day identity and exact fixed question', () => {
  const guide = T11_DAILY_ASSISTANT_GUIDES[0];
  const dailyContent = {
    id: 'عادت‌های تکراری-01',
    day: 1,
    topic_id: 'T11',
    exercise: guide.exercise,
    actionText: guide.action,
  };
  const answer = answerT11DailyPreparedQuestion({
    day: 1,
    message: EXPECTED_QUESTIONS[0],
    dailyContent,
  });
  assert.match(answer, /راهنمای روز 1 عادت‌های تکراری/u);
  assert.equal(answerT11DailyPreparedQuestion({ day: 2, message: EXPECTED_QUESTIONS[0], dailyContent }), null);
  assert.equal(answerT11DailyPreparedQuestion({ day: 1, message: EXPECTED_QUESTIONS[0], dailyContent: { ...dailyContent, id: 'عادت‌های تکراری-02' } }), null);
  assert.equal(answerT11DailyPreparedQuestion({ day: 1, message: 'یک سؤال آزاد', dailyContent }), null);
  assert.equal(answerT11DailyPreparedQuestion({ day: 1, message: EXPECTED_QUESTIONS[0], dailyContent: { ...dailyContent, topic_id: 'T10' } }), null);
  assert.equal(answerT11DailyPreparedQuestion({ day: 1, message: EXPECTED_QUESTIONS[0], dailyContent: { ...dailyContent, actionText: 'اقدام ناسازگار' } }), null);
});

test('T11 assistant exposes five groups and exactly fourteen questions for each day', () => {
  for (let day = 1; day <= 28; day += 1) {
    const groups = getT11DailyAssistantPromptGroups(day);
    assert.equal(groups.length, 5);
    assert.deepEqual(groups.map((group) => group.label), [
      'فهم تمرین روز ' + day,
      'فهم اقدام اختصاصی روز ' + day,
      'تفاوت تمرین و اقدام',
      'اجرا و موانع',
      'ارزیابی و ایمنی',
    ]);
    assert.equal(groups.flatMap((group) => group.questions).length, 14);
    assert.deepEqual(groups.flatMap((group) => group.questions).sort((a, b) => a.id.localeCompare(b.id)).map((item) => item.value), EXPECTED_QUESTIONS);
  }
  assert.deepEqual(getT11DailyAssistantPromptGroups(0), []);
  assert.deepEqual(getT11DailyAssistantPromptGroups(29), []);
});

test('T11 q11 uses its own distress response and appends the exact shared safety reminder card', () => {
  const guide = T11_DAILY_ASSISTANT_GUIDES[1];
  const dailyContent = {
    id: 'عادت‌های تکراری-02',
    day: 2,
    topic_id: 'T11',
    exercise: guide.exercise,
    actionText: guide.action,
  };
  const answer = answerT11DailyPreparedQuestion({
    day: 2,
    message: EXPECTED_QUESTIONS[10],
    dailyContent,
  });
  assert.ok(answer.includes(guide.questions[10].answer));
  assert.match(answer, /شرط توقف امروز/u);
  assert.match(answer, /حمایت انسانی مناسب/u);
  assert.ok(answer.includes('راهنمای روز 2') && answer.includes(cleanPreparedAssistantTopicText(guide.title)));
  assert.doesNotMatch(answer, /پیش‌نمایش برای بازبینی مالک|مجوز اجرای عمومی یا خوددرمانی محسوب نمی‌شود/u);
  assert.ok(answer.endsWith(DAILY_ASSISTANT_SAFETY_REMINDER_MARKDOWN));
  assert.match(answer, /از خدمات اورژانسی محل زندگی خود کمک فوری دریافت کنید/u);
  assert.doesNotMatch(answer, /۰۹۱۹۰۸۸۹۰۶۲/u);
});



test('T11 appends the exact shared safety reminder to only its four evaluation/safety answers across all 28 days', () => {
  const safetyKinds = new Set(['t11_distress', 'talk_other', 'success', 'stop']);
  assert.equal(T11_DAILY_ASSISTANT_GUIDES.length, 28);
  for (const guide of T11_DAILY_ASSISTANT_GUIDES) {
    assert.equal(guide.questions.filter((question) => safetyKinds.has(question.kind)).length, 4,
      'T11 day ' + guide.day + ' must have exactly four evaluation/safety questions');
    for (const question of guide.questions) {
      const answer = answerT11DailyPreparedQuestion({
        day: guide.day,
        message: question.value,
        dailyContent: {
          id: 'عادت‌های تکراری-' + String(guide.day).padStart(2, '0'),
          day: guide.day,
          topic_id: 'T11',
          exercise: guide.exercise,
          actionText: guide.action,
        },
      });
      assert.equal(typeof answer, 'string', 'T11 day ' + guide.day + ' ' + question.kind);
      const expected = safetyKinds.has(question.kind);
      const count = answer.split(DAILY_ASSISTANT_SAFETY_REMINDER_MARKDOWN).length - 1;
      assert.equal(count, expected ? 1 : 0, 'T11 day ' + guide.day + ' ' + question.kind + ' reminder count');
      assert.equal(answer.endsWith(DAILY_ASSISTANT_SAFETY_REMINDER_MARKDOWN), expected,
        'T11 day ' + guide.day + ' ' + question.kind + ' reminder placement');
    }
  }
});

test('T11 page assistant routes every exact day-specific question and rejects mismatched identity', () => {
  for (const guide of T11_DAILY_ASSISTANT_GUIDES) {
    const dailyContent = {
      id: 'عادت‌های تکراری-' + String(guide.day).padStart(2, '0'),
      day: guide.day,
      topic_id: 'T11',
      exercise: guide.exercise,
      actionText: guide.action,
    };
    const result = makePageAssistantTurn({
      screen: 'day',
      text: guide.questions[10].value,
      dailyContext: {
        day: guide.day,
        problem: 'عادت‌های تکراری',
        data: dailyContent,
        guidanceData: {
          id: dailyContent.id,
          topic_id: 'T11',
          day: guide.day,
          exercise: guide.exercise,
          action: `برای مسئله «عادت‌های تکراری»، ${guide.action.charAt(0).toLowerCase()}${guide.action.slice(1)}`,
        },
      },
    });
    assert.equal(result.status, 'daily_guidance_available');
    assert.match(result.message, new RegExp('برای تمرین روز ' + guide.day));
    const wrongDay = makePageAssistantTurn({
      screen: 'day',
      text: guide.questions[0].value,
      dailyContext: {
        day: guide.day,
        problem: 'عادت‌های تکراری',
        data: { ...dailyContent, id: 'عادت‌های تکراری-28' },
        guidanceData: { ...dailyContent, id: 'عادت‌های تکراری-28' },
      },
    });
    if (guide.day !== 28) assert.equal(wrongDay.status, 'daily_guidance_unavailable');
  }
});

test('T11 uses the standard daily entry UI without owner-preview boxes or blocked controls', async () => {
  const ui = await readFile(new URL('../src/features/journey/JourneyScreens.jsx', import.meta.url), 'utf8');
  const launcher = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
  assert.match(launcher, /getDailyAssistantPromptGroups/);
  assert.match(launcher, /isTopicDailyPromptContext/);
  assert.match(launcher, /activeDailyTopicId/);
  assert.doesNotMatch(launcher, /!isT11DailyPromptContext && Boolean\(selectedPreparedQuestion/);
  const safety = await readFile(new URL('../src/features/content/dailySafety.js', import.meta.url), 'utf8');
  assert.match(ui, /id="openDailyEntryBtn"/);
  assert.match(ui, /id="dailyEntryPanel"/);
  assert.doesNotMatch(ui, /getDailySafetyMode|isT11SafetyBlocked|dailySafetyStatus|skipDailyReviewBtn|پیش‌نمایش برای بازبینی مالک|مشاهده مشخصات کامل این روز برای بازبینی/u);
  assert.match(safety, /if \(isRepetitiveBehaviorTopicDay\(day\)\) return riskMode\(day\)/);
  assert.match(launcher, /getDailyAssistantPromptGroups\(dailyContext\?\.day, activeDailyTopicId\)/);
  assert.doesNotMatch(launcher, /!isT11DailyPromptContext\s*&&\s*Boolean\(selectedPreparedQuestion/);
});

test('T11 assistant UI uses the shared prompt catalogue and keeps safety routing independent', async () => {
  const launcher = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(launcher, /!isT11DailyPromptContext\s*&&\s*Boolean\(selectedPreparedQuestion/);
  assert.match(launcher, /getDailyAssistantPromptGroups/);
  assert.match(launcher, /activeDailyTopicId/);
  assert.doesNotMatch(launcher, /(?:anxiety|fear|hatred|jealousy|grief|guilt|emotionalDependency|t09|t10|t11|t12|t13|t14)DailyAssistant(?:Prompts|Guides)/u);
  assert.match(launcher, /isT11DailyPromptContext/);
  assert.doesNotMatch(launcher, /t11DailyAssistantPrompts|t11DailyAssistantGuides/);
  assert.match(launcher, /getDailyAssistantPromptGroups\(dailyContext\?\.day, activeDailyTopicId\)/);
});
