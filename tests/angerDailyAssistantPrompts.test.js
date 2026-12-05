import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  ANGER_DAILY_ASSISTANT_GUIDES,
  ANGER_DAILY_PLAIN_LANGUAGE_STEPS,
  answerAngerDailyPreparedQuestion,
  getAngerDailyAssistantPromptGroups,
} from '../src/features/assistant/angerDailyAssistantPrompts.js';
import { makeDailyExerciseGuidanceTurn } from '../src/features/assistant/dailyExerciseAssistantGuidance.js';
import { makePageAssistantTurn } from '../src/features/assistant/pageAssistantTurn.js';

test('anger assistant guide covers all 28 days with fourteen day-scoped prepared questions each', () => {
  assert.equal(ANGER_DAILY_ASSISTANT_GUIDES.length, 28);
  assert.deepEqual(ANGER_DAILY_ASSISTANT_GUIDES.map((item) => item.day), Array.from({ length: 28 }, (_, index) => index + 1));
  for (const guide of ANGER_DAILY_ASSISTANT_GUIDES) {
    assert.equal(guide.topicId, 'T01');
    assert.equal(guide.questions.length, 14, `day ${guide.day}`);
    assert.equal(new Set(guide.questions.map((item) => item.value)).size, 14, `day ${guide.day}`);
    assert.ok(guide.exercise && guide.action && guide.exerciseExample && guide.actionExample);
    assert.ok(guide.lightVersion && guide.successCriterion && guide.stopCondition);
  }
});

test('all 28 anger days have distinct plain-language instructions for both exercise and action', () => {
  assert.equal(Object.keys(ANGER_DAILY_PLAIN_LANGUAGE_STEPS).length, 28);
  const exerciseSteps = new Set();
  const actionSteps = new Set();
  for (let day = 1; day <= 28; day += 1) {
    const entry = ANGER_DAILY_PLAIN_LANGUAGE_STEPS[day];
    assert.ok(entry?.exercise?.length > 80, 'day ' + day + ' needs a concrete exercise explanation');
    assert.ok(entry?.action?.length > 80, 'day ' + day + ' needs a concrete action explanation');
    exerciseSteps.add(entry.exercise);
    actionSteps.add(entry.action);
    const exerciseQuestion = ANGER_DAILY_ASSISTANT_GUIDES[day - 1].questions.find((item) => item.kind === 'exercise_meaning');
    const actionQuestion = ANGER_DAILY_ASSISTANT_GUIDES[day - 1].questions.find((item) => item.kind === 'action_meaning');
    const exerciseAnswer = answerAngerDailyPreparedQuestion({ day, message: exerciseQuestion.value });
    const actionAnswer = answerAngerDailyPreparedQuestion({ day, message: actionQuestion.value });
    assert.ok(exerciseAnswer.includes(entry.exercise), 'exercise explanation missing on day ' + day);
    assert.ok(actionAnswer.includes(entry.action), 'action explanation missing on day ' + day);
  }
  assert.equal(exerciseSteps.size, 28, 'exercise explanations must not repeat across days');
  assert.equal(actionSteps.size, 28, 'action explanations must not repeat across days');
});

test('prompt groups are scoped to the selected day and contain all prepared questions', () => {
  for (let day = 1; day <= 28; day += 1) {
    const groups = getAngerDailyAssistantPromptGroups(day);
    assert.equal(groups.length, 5);
    assert.equal(groups.reduce((count, group) => count + group.questions.length, 0), 14);
    const allQuestions = groups.flatMap((group) => group.questions);
    assert.ok(allQuestions.every((question) => question.value === question.label
      && (!question.value.includes('خشم') || question.kind === 'anger_increased')));
    const angerSafetyQuestion = allQuestions.find((question) => question.kind === 'anger_increased');
    assert.equal(angerSafetyQuestion?.value, 'اگر هنگام تمرین فشار یا ناراحتی‌ام بیشتر شد چه کنم؟',
      `day ${day} must expose the exact, topic-specific safety question`);
  }
  assert.deepEqual(getAngerDailyAssistantPromptGroups(29), []);
  assert.equal(getAngerDailyAssistantPromptGroups('۱').reduce((count, group) => count + group.questions.length, 0), 14);
});

test('anger guide exercise and action text match the 28 runtime overrides exactly', async () => {
  const override = JSON.parse(await readFile(new URL('../public/content/daily-text-overrides.v1.json', import.meta.url), 'utf8'));
  const days = override.categories['خشم'].days;
  assert.equal(days.length, 28);
  for (const guide of ANGER_DAILY_ASSISTANT_GUIDES) {
    const source = days.find((item) => item.day === guide.day);
    assert.ok(source, `missing runtime day ${guide.day}`);
    assert.equal(guide.exercise, source.exercise, `exercise mismatch day ${guide.day}`);
    assert.equal(guide.action, source.actionText, `action mismatch day ${guide.day}`);
  }
});

test('prepared exercise answer is explicit, stepwise, and grounded in the selected day', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[0];
  const question = guide.questions.find((item) => item.kind === 'exercise_meaning');
  const answer = answerAngerDailyPreparedQuestion({ day: 1, message: question.value });
  assert.match(answer, /چه اتفاقی افتاد/);
  assert.match(answer, /قدم‌به‌قدم برو/);
  assert.match(answer, /تمرین را به‌ترتیب پیش ببر/);
  assert.match(answer, /جداکردن رویداد، احساس، میل و رفتار/);
});

test('prepared action example stays distinct from the exercise and preserves safety boundaries', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[9];
  const question = guide.questions.find((item) => item.kind === 'action_example');
  const answer = answerAngerDailyPreparedQuestion({ day: 10, message: question.value });
  assert.match(answer, /رفتار خروج خودت|فضای امن|مکث|اقدام امروز/);
  assert.match(answer, /اگر شرایط زندگی تو شبیه این نمونه نیست|اگر گفتن یا انجام‌دادن آن امن نیست/);
});

test('light version answer does not shame or force the user', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[3];
  const question = guide.questions.find((item) => item.kind === 'light_version');
  const answer = answerAngerDailyPreparedQuestion({ day: 4, message: question.value });
  assert.ok(answer.includes(guide.lightVersion));
  assert.match(answer, /خودت را تحت فشار نگذار/);
  assert.match(answer, /نشانه شکست نیست/);
});

test('stop answer includes the exact daily stop condition and a general urgent safety handoff', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[22];
  const question = guide.questions.find((item) => item.kind === 'stop');
  const answer = answerAngerDailyPreparedQuestion({ day: 23, message: question.value });
  assert.ok(answer.includes(guide.stopCondition));
  assert.match(answer, /فاصله امن ایجاد کن/);
  assert.match(answer, /خدمات اضطراری/);
});

test('no-event answer never asks the user to create an anger-provoking situation', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[14];
  const question = guide.questions.find((item) => item.kind === 'no_event');
  const answer = answerAngerDailyPreparedQuestion({ day: 15, message: question.value });
  assert.match(answer, /عمداً موقعیتی ایجاد نکن/);
  assert.match(answer, /مرور یک تجربه قبلی/);
});

test('neutral prepared question text is resolved against the active day, not a day embedded in the prompt', () => {
  const dayOne = ANGER_DAILY_ASSISTANT_GUIDES[0].questions[0].value;
  const dayTwoAnswer = answerAngerDailyPreparedQuestion({ day: 2, message: dayOne });
  assert.ok(dayTwoAnswer.includes('در روز 2'));
  assert.doesNotMatch(dayTwoAnswer, /موضوع: خشم|راهنمای روز 1/u);
  assert.equal(answerAngerDailyPreparedQuestion({ day: 1, message: 'این سؤال آماده در فهرست نیست' }), null);
});

test('daily turn routes prepared anger questions only after source identity and safety checks', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[0];
  const question = guide.questions.find((item) => item.kind === 'exercise_meaning');
  const ok = makeDailyExerciseGuidanceTurn({
    message: question.value,
    problem: 'خشم',
    day: 1,
    dayData: { id: 'T01-D01', topic_id: 'T01', day: 1, exercise: guide.exercise, actionText: guide.action },
  });
  assert.ok(ok.response.includes('در روز 1'));
  assert.match(ok.response, /چه اتفاقی افتاد، چه احساسی داشتی، چه میلی به ذهنت رسید/);
  assert.doesNotMatch(ok.response, /دستیار هوشمند مسیر ۲۸|موضوع: خشم|جمع‌بندی امروز/u);

  const adaptedTitle = 'عنوان متناسب‌شده روز اول';
  const adaptedExercise = 'نسخه متناسب‌شده تمرین روز اول که با هویت معتبر همین روز دریافت شده است.';
  const adaptedAction = 'نسخه متناسب‌شده اقدام روز اول که با هویت معتبر همین روز دریافت شده است.';
  const adaptedExerciseExample = 'نمونه تازه و متناسب‌شده برای تمرین روز اول.';
  const adaptedActionExample = 'نمونه تازه و متناسب‌شده برای اقدام روز اول.';
  const adaptedDayData = {
    id: 'T01-D01',
    topic_id: 'T01',
    day: 1,
    title: adaptedTitle,
    exercise: adaptedExercise,
    actionText: adaptedAction,
    exerciseExample: adaptedExerciseExample,
    actionExample: adaptedActionExample,
  };
  const adapted = makeDailyExerciseGuidanceTurn({
    message: question.value,
    problem: 'خشم',
    day: 1,
    dayData: adaptedDayData,
  });
  assert.match(adapted.response, new RegExp(adaptedTitle));
  assert.match(adapted.response, new RegExp(adaptedExercise));
  assert.equal(adapted.response.includes(guide.exercise), false);

  const actionQuestion = guide.questions.find((item) => item.kind === 'action_meaning');
  const adaptedActionAnswer = makeDailyExerciseGuidanceTurn({
    message: actionQuestion.value,
    problem: 'خشم',
    day: 1,
    dayData: adaptedDayData,
  });
  assert.match(adaptedActionAnswer.response, new RegExp(adaptedAction));
  assert.equal(adaptedActionAnswer.response.includes(guide.action), false);

  const exerciseExampleQuestion = guide.questions.find((item) => item.kind === 'exercise_example');
  const adaptedExerciseExampleAnswer = makeDailyExerciseGuidanceTurn({
    message: exerciseExampleQuestion.value,
    problem: 'خشم',
    day: 1,
    dayData: adaptedDayData,
  });
  assert.match(adaptedExerciseExampleAnswer.response, new RegExp(adaptedExerciseExample));
  assert.equal(adaptedExerciseExampleAnswer.response.includes(guide.exerciseExample), false);

  const actionExampleQuestion = guide.questions.find((item) => item.kind === 'action_example');
  const adaptedActionExampleAnswer = makeDailyExerciseGuidanceTurn({
    message: actionExampleQuestion.value,
    problem: 'خشم',
    day: 1,
    dayData: adaptedDayData,
  });
  assert.match(adaptedActionExampleAnswer.response, new RegExp(adaptedActionExample));
  assert.equal(adaptedActionExampleAnswer.response.includes(guide.actionExample), false);

    const mismatch = makeDailyExerciseGuidanceTurn({
    message: question.value,
    problem: 'خشم',
    day: 2,
    dayData: { id: 'T01-D01', topic_id: 'T01', day: 1, exercise: guide.exercise, actionText: guide.action },
  });
  assert.match(mismatch.response, /شناسه روزِ محتوای دریافتی/);
  assert.doesNotMatch(mismatch.response, /موضوع: خشم \\| روز 1/);

  const topicMismatch = makeDailyExerciseGuidanceTurn({
    message: question.value,
    problem: 'خشم',
    day: 1,
    dayData: { id: 'T02-D01', topic_id: 'T02', day: 1, exercise: guide.exercise, actionText: guide.action },
  });
  assert.match(topicMismatch.response, /شناسه موضوعِ محتوای دریافتی/);
  assert.doesNotMatch(topicMismatch.response, /موضوع: خشم \\| روز 1/);

  const pending = makeDailyExerciseGuidanceTurn({
    message: question.value,
    problem: 'خشم',
    day: 1,
    dayData: { id: 'T01-D01', topic_id: 'T01', day: 1, exercise: guide.exercise, actionText: guide.action },
    conversationState: { safetyStatus: 'pending' },
  });
  assert.match(pending.response, /آیا همین الآن خطر فوری/);
  assert.doesNotMatch(pending.response, /موضوع: خشم \\| روز 1/);
});

test('anger prepared answers are not returned for another selected topic', () => {
  const question = ANGER_DAILY_ASSISTANT_GUIDES[0].questions[0].value;
  const response = makeDailyExerciseGuidanceTurn({
    message: question,
    problem: 'اضطراب',
    day: 1,
    dayData: { day: 1, exercise: 'تمرین اضطراب', actionText: 'اقدام اضطراب' },
  });
  assert.doesNotMatch(response.response, /موضوع: خشم \| روز 1/);
});

test('additional prepared answers distinguish exercise from action and handle missed days without shame', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[6];
  const difference = guide.questions.find((item) => item.kind === 'exercise_action_difference');
  const missed = guide.questions.find((item) => item.kind === 'not_done');
  const differenceAnswer = answerAngerDailyPreparedQuestion({ day: 7, message: difference.value });
  const missedAnswer = answerAngerDailyPreparedQuestion({ day: 7, message: missed.value });
  assert.ok(differenceAnswer.includes('روز 7'), 'answer must stay bound to the selected day');
  assert.match(differenceAnswer, /تمرین/);
  assert.match(differenceAnswer, /اقدام/);
  assert.match(differenceAnswer, /تمرین، کاری است که متن امروز برای یادگیری یا تمرین مشخص کرده/);
  assert.ok(missedAnswer.includes(guide.lightVersion));
  assert.match(missedAnswer, /خودت را سرزنش نکن/);
});

test('prepared answer for increased anger prioritizes stopping and immediate safety', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[26];
  const question = guide.questions.find((item) => item.kind === 'anger_increased');
  const answer = answerAngerDailyPreparedQuestion({ day: 27, message: question.value });
  assert.ok(answer.includes(guide.stopCondition));
  assert.match(answer, /تمرین را کنار بگذار/);
  assert.match(answer, /خدمات اضطراری/);
});

test('talking to another person is never presented as mandatory', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[10];
  const question = guide.questions.find((item) => item.kind === 'talk_other');
  const answer = answerAngerDailyPreparedQuestion({ day: 11, message: question.value });
  assert.match(answer, /گفت‌وگو با فرد دیگری الزامی نیست، مگر اینکه متن خود تمرین صریحاً تعامل را بخواهد/);
  assert.match(answer, /رضایت آزادانه/);
});

test('duration answer does not invent a number that is absent from reviewed source content', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[0];
  const question = guide.questions.find((item) => item.kind === 'duration');
  const answer = answerAngerDailyPreparedQuestion({ day: 1, message: question.value });
  assert.match(answer, /در محتوای روز 1 زمان مشخصی برای این تمرین ثبت نشده/);
  assert.doesNotMatch(answer, /\d+ دقیقه/);
});


test('exercise explanation preserves the source-requested number of examples for days that need more than one', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[2];
  const question = guide.questions.find((item) => item.kind === 'exercise_meaning');
  const answer = answerAngerDailyPreparedQuestion({ day: 3, message: question.value });
  assert.match(answer, /دو تجربه کم‌فشار/);
  assert.match(answer, /اگر تعداد، زمان یا قالب مشخصی تعیین شده، همان را رعایت کن/);
  assert.doesNotMatch(answer, /فقط یک نمونه کم‌فشار و امن انتخاب کن/);
});


test('prepared FAQs remain available and free-form guidance is refused on every anger day', () => {
  const gatedDays = [10, 11, 17, 18, 19, 20, 21, 22, 23];
  for (const day of gatedDays) {
    const guide = ANGER_DAILY_ASSISTANT_GUIDES[day - 1];
    const dayData = {
      id: `خشم-${day}`,
      topic_id: 'T01',
      day,
      review_status: 'approved',
      risk_level: 'routine',
      exercise: guide.exercise,
      action: guide.action,
    };
    for (const question of guide.questions) {
      const turn = makePageAssistantTurn({
        screen: 'day',
        text: question.value,
        dailyContext: {
          day,
          problem: 'خشم',
          data: dayData,
          relationshipSafetyConfirmed: false,
        },
      });
      assert.equal(turn.status, 'daily_guidance_available');
      assert.ok(turn.message.length > 200, `day ${day}, ${question.kind} must return a substantive answer body`);
      assert.doesNotMatch(turn.message, /دستیار هوشمند مسیر ۲۸|جمع‌بندی امروز|توضیح و راهنمای امروز/u);
    }

    const freeForm = makePageAssistantTurn({
      screen: 'day',
      text: 'چطور با طرف مقابل وارد گفت‌وگو شوم؟',
      dailyContext: {
        day,
        problem: 'خشم',
        data: dayData,
        relationshipSafetyConfirmed: false,
      },
    });
    assert.equal(freeForm.status, 'prepared_question_required', `day ${day} free-form`);
    assert.match(freeForm.message, /گفت‌وگوی آزاد برای این موضوع فعال نیست/, `day ${day} free-form`);
  }
});

test('in-path assistant ignores review metadata but enforces risk classification and source identity', () => {
  const guide = ANGER_DAILY_ASSISTANT_GUIDES[10];
  const question = guide.questions[0];
  const blockedDay = {
    id: 'خشم-11',
    topic_id: 'T01',
    day: 11,
    review_status: 'blocked',
    risk_level: 'high',
    exercise: guide.exercise,
    action: guide.action,
  };
  const blocked = makePageAssistantTurn({
    screen: 'day',
    text: question.value,
    dailyContext: { day: 11, problem: 'خشم', data: blockedDay, relationshipSafetyConfirmed: false },
  });
  assert.equal(blocked.status, 'daily_guidance_unavailable');
  assert.match(blocked.message, /سطح خطر ثبت‌شده/u);

  const reviewStatusAloneDoesNotBlock = makePageAssistantTurn({
    screen: 'day',
    text: question.value,
    dailyContext: {
      day: 11,
      problem: 'خشم',
      data: { ...blockedDay, risk_level: 'routine' },
      relationshipSafetyConfirmed: false,
    },
  });
  assert.equal(reviewStatusAloneDoesNotBlock.status, 'daily_guidance_available');
  assert.ok(reviewStatusAloneDoesNotBlock.message.includes('در روز 11'));
  assert.doesNotMatch(reviewStatusAloneDoesNotBlock.message, /دستیار هوشمند مسیر ۲۸|موضوع: خشم|جمع‌بندی امروز/u);

  const wrongIdentity = makePageAssistantTurn({
    screen: 'day',
    text: question.value,
    dailyContext: {
      day: 11,
      problem: 'خشم',
      data: { ...blockedDay, id: 'خشم-10', review_status: 'approved', risk_level: 'routine' },
      relationshipSafetyConfirmed: false,
    },
  });
  assert.equal(wrongIdentity.status, 'daily_guidance_unavailable');
  assert.match(wrongIdentity.message, /محتوای معتبر روز جاری/);
});

test('all 392 prepared anger questions resolve to substantial, day-specific teacher-style answers', () => {
  assert.equal(ANGER_DAILY_ASSISTANT_GUIDES.length, 28);
  let resolved = 0;
  const answerBodies = new Set();
  for (const guide of ANGER_DAILY_ASSISTANT_GUIDES) {
    assert.equal(guide.questions.length, 14, `day ${guide.day}`);
    for (const question of guide.questions) {
      const answer = answerAngerDailyPreparedQuestion({ day: guide.day, message: question.value });
      assert.ok(answer, `missing answer for day ${guide.day}, ${question.kind}`);
      assert.ok(answer.length > 200, `answer too short for day ${guide.day}, ${question.kind}`);
      const dailyAnchors = [guide.title, guide.objective, guide.exercise, guide.action, guide.exerciseExample,
        guide.actionExample, guide.lightVersion, guide.successCriterion, guide.stopCondition].filter(Boolean);
      assert.ok(dailyAnchors.some(anchor => answer.includes(anchor)),
        `answer must retain a day-specific anchor for day ${guide.day}, ${question.kind}`);
      assert.doesNotMatch(answer, /دستیار هوشمند مسیر ۲۸|موضوع: خشم|جمع‌بندی امروز|توضیح و راهنمای امروز/u);
      answerBodies.add(answer);
      resolved += 1;
    }
  }
  assert.equal(resolved, 392);
  assert.equal(answerBodies.size, 392, 'every prepared question must produce its own day-scoped answer');
});