import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { buildSharedDailyAssistantAnswerFromDailyContent } from '../../src/features/assistant/sharedDailyAssistantEngine.js';
import { getDailySafetyMode } from '../../src/features/content/dailySafety.js';
import { mergeDailyTextOverrides } from '../../src/features/content/dailyTextOverrides.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const baseURL = process.env.PATH28_BASE_URL || 'http://127.0.0.1:4173';
const dailyTextOverrides = JSON.parse(await readFile(new URL('../../public/content/daily-text-overrides.v1.json', import.meta.url), 'utf8'));
const canonicalPathContent = JSON.parse(await readFile(new URL('../../public/content/path-content.json', import.meta.url), 'utf8'));
const effectiveDailyContent = mergeDailyTextOverrides(canonicalPathContent, dailyTextOverrides);
const controlRestrictedRestExercise = 'امروز فقط مکث کن و بررسی کن آیا به استراحت یا حمایت نیاز داری؛ اجرای تمرین لازم نیست.';
const previewBaseURL = baseURL.endsWith('/') ? baseURL : `${baseURL}/`;
const runtimeIndexResponse = await fetch(new URL('content/runtime-v1/index.json', previewBaseURL));
assert.equal(runtimeIndexResponse.status, 200, 'the production preview must serve the compact runtime content index');
const runtimeIndex = await runtimeIndexResponse.json();
assert.equal(runtimeIndex.topics.length, 34, 'runtime index must expose all 34 topic identifiers');
const angerRuntimeTopic = runtimeIndex.topics.find((topic) => topic.key === 'خشم');
assert.ok(angerRuntimeTopic?.basePath, 'the runtime index must map the selected topic to its shard');
const angerShardResponse = await fetch(new URL('content/runtime-v1/' + angerRuntimeTopic.basePath, previewBaseURL));
assert.equal(angerShardResponse.status, 200, 'the production preview must serve the free topic shard');
const angerShard = await angerShardResponse.json();
assert.equal(angerShard.days.length, 28);
assert.equal(angerShard.days[3].locked, true, 'day four must remain a content-free lock placeholder');
assert.equal(Object.hasOwn(angerShard.days[3], 'exercise'), false);
assert.equal(Object.hasOwn(angerShard.days[3], 'actionText'), false);
const servedOverrideResponse = await fetch(new URL('content/daily-text-overrides.v1.json', previewBaseURL));
assert.equal(servedOverrideResponse.headers.get('content-type')?.includes('application/json'), false,
  'private daily overrides must not be served as JSON to the client');
const servedFullContentResponse = await fetch(new URL('content/path-content.json', previewBaseURL));
assert.equal(servedFullContentResponse.headers.get('content-type')?.includes('application/json'), false,
  'canonical full daily content must not be served as JSON to the client');
const servedAssistantKnowledgeResponse = await fetch(new URL('assistant/knowledge/topic-definitions.v1.json', previewBaseURL));
assert.equal(servedAssistantKnowledgeResponse.headers.get('content-type')?.includes('application/json'), false,
  'assistant knowledge design files must not be copied to the public bundle');
// Test the elevated-risk engine branch with an explicit, controlled T31 record.
 // The former browser scenario labelled a normal day-one route as "control-restricted"
 // without changing its source metadata, so it never actually created elevated risk.
const elevatedControlFixture = {
  id: 'T31-D01',
  topic_id: 'T31',
  day: 1,
  title: 'نمونه آزمایشی کنترل بین‌فردی',
  objective: 'بررسی رفتار تحت اختیار خود',
  exercise: 'تمرین اصلی پرخطر که نباید به کاربر پیشنهاد شود',
  actionText: 'اقدام بین‌فردی پرخطر که نباید به کاربر پیشنهاد شود',
  subtopic_ids: ['T31-S02'],
  control_context: 'interpersonal_coercive_control',
  risk_level: 'high',
  restExerciseText: controlRestrictedRestExercise,
};
assert.equal(getDailySafetyMode(elevatedControlFixture), 'caution');
const elevatedControlAnswer = buildSharedDailyAssistantAnswerFromDailyContent({
  topicId: 'T31',
  topicName: 'کنترل‌گری',
  day: 1,
  message: 'منظور از تمرین امروز چیست؟',
  dailyContent: elevatedControlFixture,
});
assert.match(elevatedControlAnswer, /سطح خطر ثبت‌شده برای این روز بالاتر از حالت عادی است/u);
assert.equal(elevatedControlAnswer.includes(elevatedControlFixture.exercise), false,
  'elevated-risk T31 guidance must not expose the original exercise');
assert.equal(elevatedControlAnswer.includes(elevatedControlFixture.actionText), false,
  'elevated-risk T31 guidance must not expose the original action');
assert.ok(elevatedControlAnswer.includes('گزینه استراحت ثبت‌شده همین روز:'));
assert.ok(elevatedControlAnswer.includes('نسخه استراحت تمرین: ' + controlRestrictedRestExercise),
  'elevated-risk T31 guidance must use the exact approved rest alternative');

const browser = await chromium.launch({ headless: true });

const journey = {
  schema: 7,
  started: true,
  profile: true,
  assessment: true,
  completed: [],
  answers: {},
  daily: {},
  profileData: {
    problem: 'خشم',
    durationYears: 1,
    durationMonths: 0,
    goal: 'هدف مصنوعی برای آزمون رابط دستیار',
    code: 'M28-ASSISTANT-BROWSER',
  },
  assessmentData: { answers: [2, 2, 2, 2, 2], total: 8, score: 4, motivation: 2, scaleMax: 4, version: 2 },
  final: null,
  archive: [],
  pathId: 'daily-assistant-browser-check',
  startedAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
  lastView: 'dashboard',
};


function normalizeVisibleDailyText(value) {
  return String(value || '').normalize('NFKC')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

async function readExpandedDailyText(page, selector) {
  assert.equal(await page.locator('.globalAssistantDialog').count(), 0,
    'close the modal assistant before interacting with daily-screen disclosures');
  const section = page.locator(selector);
  const disclosure = section.locator('details.dailyTextDisclosure');
  if (await disclosure.count()) {
    const isOpen = await disclosure.evaluate((element) => element.open);
    if (!isOpen) {
      await disclosure.locator('summary').click();
      await page.waitForFunction((details) => details?.open === true, await disclosure.elementHandle());
    }
  }
  const preview = await section.locator('.dailyTextPreview').innerText();
  const remaining = await section.locator('.dailyTextFull p').allInnerTexts();
  return [preview, ...remaining].join(' ');
}

async function assertAssistantUsesVisibleDailySource(page, panel, topic, dayNumber, sourceTypes = ['exercise', 'action']) {
  const dayBadge = normalizeVisibleDailyText(await page.locator('#dayBadge').innerText());
  assert.ok(dayBadge.includes(normalizeVisibleDailyText(topic)), 'day UI must show the selected canonical topic');
  assert.ok(dayBadge.includes('روز ' + dayNumber), 'day UI must show the selected canonical day');
  const speakerIcon = panel.locator('.assistantMessage').last().locator('.globalAssistantSpeakerIcon');
  const speakerIconHandle = await speakerIcon.elementHandle();
  await page.waitForFunction((icon) => icon?.getAttribute('data-assistant-state') === 'idle', speakerIconHandle, { timeout: 10000 });
  const reply = normalizeVisibleDailyText(await panel.locator('.assistantMessage').last().innerText());
  if (topic !== 'خشم') {
    assert.ok(reply.includes('روز ' + dayNumber), 'assistant answer must use the selected day context; topic=' + topic + '; day=' + dayNumber + '; reply=' + reply);
  } else {
    assert.doesNotMatch(reply, /موضوع: خشم|دستیار هوشمند مسیر ۲۸|جمع‌بندی امروز/u,
      'anger answer must not repeat topic labels or a daily summary');
  }
  await panel.getByRole('button', { name: 'بستن پنجره دستیار' }).click();
  await panel.waitFor({ state: 'detached' });
  const visibleExercise = normalizeVisibleDailyText(await readExpandedDailyText(page, '#dayExercise'));
  const visibleAction = normalizeVisibleDailyText(await readExpandedDailyText(page, '#dayAction'));
  const visibleSources = { exercise: visibleExercise, action: visibleAction };
  const canonicalRecord = dailyTextOverrides.categories?.[topic]?.days
    ?.find((item) => Number(item.day) === Number(dayNumber));
  for (const label of sourceTypes) {
    const source = visibleSources[label];
    assert.ok(source, `unsupported daily source type: ${label}`);
    assert.ok(source.length > 20, `visible ${label} source must be substantial`);

    // The day screen adds a topic-specific lead-in (for example, "برای مسئله خشم")
    // around the canonical instruction. Compare the assistant against the exact
    // canonical instruction body, while separately proving that body is visible
    // on the page. This avoids treating presentation framing as part of the source.
    const canonicalText = normalizeVisibleDailyText(
      label === 'exercise' ? canonicalRecord?.exercise : canonicalRecord?.actionText,
    );
    const comparisonSource = canonicalText && source.includes(canonicalText)
      ? canonicalText
      : source;
    assert.ok(canonicalText ? source.includes(canonicalText) : true,
      `visible daily ${label} must contain its canonical source for ${topic}, day ${dayNumber}`);
    assert.ok(reply.includes(comparisonSource),
      `assistant response must preserve the canonical visible daily ${label} text for ${topic}, day ${dayNumber}; reply=${reply}; source=${comparisonSource}`);
  }
  await page.getByRole('button', { name: 'باز کردن دستیار مسیر۲۸' }).click();
  await panel.waitFor({ state: 'visible' });
}

async function openDay(page, { assistantDayMode = 'routine', problem = null, localModelInstalled = false } = {}) {
  const isLegacyMode = assistantDayMode === 'legacy' || assistantDayMode.startsWith('adaptedLegacy');
  const dayNumber = ['fear-blocked', 'fear-caution'].includes(assistantDayMode)
    ? 14
    : assistantDayMode === 'jealousy-communication'
      ? 16
      : assistantDayMode === 'grief-support'
        ? 15
        : assistantDayMode === 'relationship'
          ? 10
          : assistantDayMode === 'control-gate'
            ? 11
    : ['adaptedLegacyStreak', 'adaptedLegacyImprovement', 'adaptedAnxietyStreak', 'adaptedAnxietyImprovement', 'adaptedGriefStreak', 'adaptedGriefImprovement'].includes(assistantDayMode)
      ? 3
      : ['adaptedLegacy', 'adaptedLegacySame', 'adaptedAnxiety', 'adaptedGrief'].includes(assistantDayMode)
        ? 2
        : isLegacyMode ? 2 : 1;
  const topicKey = problem || (isLegacyMode ? 'غم و سوگ' : 'خشم');
  const adaptationHistory = ['adaptedLegacy', 'adaptedAnxiety'].includes(assistantDayMode)
    ? { 1: { feedback: 'hard', score: 8 } }
    : ['adaptedLegacyStreak', 'adaptedAnxietyStreak'].includes(assistantDayMode)
      ? { 1: { feedback: 'hard', score: 8 }, 2: { feedback: 'worse', score: 9 } }
      : ['adaptedLegacyImprovement', 'adaptedAnxietyImprovement'].includes(assistantDayMode)
        ? { 1: { feedback: 'better', score: 3 }, 2: { feedback: 'better', score: 4 } }
        : assistantDayMode === 'adaptedLegacySame'
          ? { 1: { feedback: 'same', score: 5 } }
          : assistantDayMode === 'adaptedGrief'
            ? { 1: { feedback: 'hard', score: 8 } }
            : assistantDayMode === 'adaptedGriefStreak'
              ? { 1: { feedback: 'hard', score: 8 }, 2: { feedback: 'worse', score: 9 } }
              : assistantDayMode === 'adaptedGriefImprovement'
                ? { 1: { feedback: 'better', score: 3 }, 2: { feedback: 'better', score: 4 } }
                : {};
  const testJourney = dayNumber === 1 && topicKey === journey.profileData.problem ? journey : {
    ...journey,
    profileData: { ...journey.profileData, problem: topicKey },
    completed: Array.from({ length: dayNumber - 1 }, (_, index) => index + 1),
    daily: adaptationHistory,
    startedAt: new Date(Date.now() - Math.max(12, dayNumber + 1) * 24 * 60 * 60 * 1000).toISOString(),
  };
  await page.addInitScript((state) => {
    localStorage.setItem('maseer28_onboarding_complete_v1', '1');
    localStorage.setItem('maseer28_state', JSON.stringify(state));
    localStorage.setItem('maseer28_user_profile_v2', JSON.stringify({
      version: 2,
      name: 'کاربر مصنوعی آزمون',
      age: 35,
      gender: 'ترجیح می‌دهم نگویم',
      phone: '09123456789',
      medical: 'none',
      medicalNote: '',
      medication: 'no',
      medicationRisk: 'no',
    }));
  }, testJourney);

  if (localModelInstalled) {
    await page.addInitScript(async ({ basePath, marker }) => {
      const cache = await caches.open('maseer28-local-model-state-v1');
      const markerUrl = new URL(`${basePath}local-model/qwen3-0.6b-ready.json`, location.origin);
      await cache.put(markerUrl.href, new Response(JSON.stringify(marker), {
        headers: { 'content-type': 'application/json' },
      }));
    }, {
      basePath: new URL(baseURL).pathname,
      marker: {
        modelId: 'onnx-community/Qwen3-0.6B-Instruct-ONNX',
        revision: '54250909aca286a05b9d013c8af7a21859ee6ead',
      },
    });
  }

  let t03RuntimeShardServed = false;
  let t03PremiumTopicServed = false;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/content/runtime-v1/topics/T03.json')) {
      if (topicKey === 'ترس') t03RuntimeShardServed = true;
      await route.continue();
      return;
    }
    if (decodeURIComponent(url.pathname).includes('/v1/topics/')) {
      if (topicKey === 'ترس') {
        t03PremiumTopicServed = true;
        if (assistantDayMode === 'fear-caution') {
          // The canonical T03-D14 record intentionally has no caution metadata,
          // so production correctly fails closed and blocks prepared guidance.
          // Inject a complete, explicit caution fixture only for this UI branch
          // test; do not weaken the production safety rule or mutate source data.
          const response = await route.fetch();
          assert.equal(response.ok(), true, 'T03 protected content must load before applying the caution fixture');
          const payload = await response.json();
          const dayFourteen = payload?.category?.days?.find((item) => Number(item.day) === 14);
          assert.ok(dayFourteen, 'T03 protected content must contain canonical day 14');
          Object.assign(dayFourteen, {
            risk_level: 'caution',
            safety_rule_ids: ['T03-D14-CAUTION-UI-TEST'],
            when_to_seek_human_support: 'اگر فشار ادامه یافت، از متخصص سلامت روان یا فرد مورد اعتماد کمک بگیر.',
            stop_conditions: ['اگر تمرین باعث افزایش محسوس ترس یا احساس ناایمنی شد، آن را متوقف کن.'],
          });
          assert.equal(getDailySafetyMode({ ...dayFourteen, topic_id: 'T03' }), 'caution',
            'the injected T03-D14 fixture must satisfy the complete caution contract');
          await route.fulfill({ response, body: JSON.stringify(payload) });
          return;
        }
      }
      await route.continue();
      return;
    }
    if (url.searchParams.has('_m28_time')) {
      await route.fulfill({ status: 200, headers: { date: new Date().toUTCString() } });
      return;
    }
    await route.continue();
  });

  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await page.locator('#copyrightModal').waitFor({ state: 'visible' });
  await page.locator('#copyrightModal').getByRole('button', { name: /متوجه شدم و ورود به مسیر را ادامه می‌دهم/ }).click();
  await page.locator('#dashboard').waitFor({ state: 'visible' });
  await page.locator('#dashboard .heroAction').click();
  await page.locator('#day').waitFor({ state: 'visible' });
  if (topicKey === 'ترس' && ['fear-blocked', 'fear-caution'].includes(assistantDayMode)) {
    assert.equal(t03RuntimeShardServed, true,
      'T03 safety browser scenarios must load the public free-preview topic shard');
    assert.equal(t03PremiumTopicServed, true,
      'T03 safety browser scenarios must obtain full canonical topic content from the protected API');
  }
  await page.getByRole('button', { name: 'باز کردن دستیار مسیر۲۸' }).click();
  await page.getByRole('dialog', { name: 'دستیار راهنمای مسیر ۲۸' }).waitFor({ state: 'visible' });
}

async function assertGriefAdaptiveDay(mode, dayNumber, exerciseField, actionField) {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  await openDay(page, { problem: 'غم و سوگ', assistantDayMode: mode });
  const panel = page.locator('.globalAssistantDialog');
  await panel.waitFor({ state: 'visible' });
  await panel.getByRole('button', { name: 'بستن پنجره دستیار' }).click();
  await panel.waitFor({ state: 'detached' });
  const visibleExercise = normalizeVisibleDailyText(await readExpandedDailyText(page, '#dayExercise'));
  const visibleAction = normalizeVisibleDailyText(await readExpandedDailyText(page, '#dayAction'));
  const source = dailyTextOverrides.categories['غم و سوگ'].days.find((item) => item.day === dayNumber);
  assert.ok(source, 'T06 adaptation fixture must exist for day ' + dayNumber);
  assert.ok(visibleExercise.includes(normalizeVisibleDailyText(source[exerciseField])),
    'T06 day ' + dayNumber + ' must display ' + exerciseField);
  assert.ok(visibleAction.includes(normalizeVisibleDailyText(source[actionField])),
    'T06 day ' + dayNumber + ' must display ' + actionField);
  assert.deepEqual(errors, [], 'T06 adaptive daily guidance must not raise page errors');
  await page.close();
}

 
try {
  const questions = [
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
  const topics = [
    { name: 'خشم', id: 'T01', trigger: 'anger-daily-prompt-trigger' },
    { name: 'اضطراب', id: 'T02', trigger: 'anxiety-daily-prompt-trigger' },
    { name: 'ترس', id: 'T03', trigger: 'fear-daily-prompt-trigger' },
    { name: 'نفرت', id: 'T04', trigger: 'hatred-daily-prompt-trigger' },
    { name: 'حسادت', id: 'T05', trigger: 'jealousy-daily-prompt-trigger' },
    { name: 'غم و سوگ', id: 'T06', trigger: 'grief-daily-prompt-trigger' },
    { name: 'احساس گناه', id: 'T07', trigger: 'guilt-daily-prompt-trigger' },
    { name: 'وابستگی عاطفی', id: 'T08', trigger: 'emotional-dependency-daily-prompt-trigger' },
    { name: 'اهمال‌کاری', id: 'T09', trigger: 't09-daily-prompt-trigger' },
    { name: 'بی‌خوابی و مشکلات خواب', id: 'T10', trigger: 't10-daily-prompt-trigger' },
    { name: 'عادت‌های تکراری', id: 'T11', trigger: 't11-daily-prompt-trigger' },
    { name: 'مرزبندی و نه گفتن', id: 'T12', trigger: 't12-daily-prompt-trigger' },
    { name: 'تنهایی', id: 'T13', trigger: 't13-daily-prompt-trigger' },
    { name: 'کمبود انگیزه', id: 'T14', trigger: 't14-daily-prompt-trigger' },
    { name: 'اعتمادبه‌نفس پایین', id: 'T15', trigger: 'extended-daily-prompt-trigger' },
    { name: 'افکار منفی و نشخوار فکری', id: 'T16', trigger: 'extended-daily-prompt-trigger' },
    { name: 'مشکلات رابطه', id: 'T17', trigger: 'extended-daily-prompt-trigger' },
    { name: 'نفرت از خود', id: 'T18', trigger: 'extended-daily-prompt-trigger' },
    { name: 'خودسرزنشی', id: 'T19', trigger: 'extended-daily-prompt-trigger' },
    { name: 'کمال‌گرایی', id: 'T20', trigger: 'extended-daily-prompt-trigger' },
    { name: 'اجتناب', id: 'T21', trigger: 'extended-daily-prompt-trigger' },
    { name: 'استرس', id: 'T22', trigger: 'extended-daily-prompt-trigger' },
    { name: 'احساس بی‌ارزشی', id: 'T23', trigger: 'extended-daily-prompt-trigger' },
    { name: 'مشکل در کنترل هیجان', id: 'T24', trigger: 'extended-daily-prompt-trigger' },
    { name: 'رنجش و کینه', id: 'T25', trigger: 'extended-daily-prompt-trigger' },
    { name: 'شرم', id: 'T26', trigger: 'extended-daily-prompt-trigger' },
    { name: 'ترس از قضاوت', id: 'T27', trigger: 'extended-daily-prompt-trigger' },
    { name: 'ترس از شکست', id: 'T28', trigger: 'extended-daily-prompt-trigger' },
    { name: 'ترس از طرد شدن', id: 'T29', trigger: 'extended-daily-prompt-trigger' },
    { name: 'شک و تردید', id: 'T30', trigger: 'extended-daily-prompt-trigger' },
    { name: 'بی‌انگیزگی', id: 'T32', trigger: 'extended-daily-prompt-trigger' },
    { name: 'خودانتقادی', id: 'T33', trigger: 'extended-daily-prompt-trigger' },
    { name: 'مشکل دیگر', id: 'T34', trigger: 'extended-daily-prompt-trigger' },
  ];
  const workerRequests = [];
  const privateMarker = 'private-assistant-browser-marker-7f31c2';
  let completedAnswers = 0;

  for (const topic of topics) {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('request', request => {
      if (/\/v1\/assistant\/turn|assistant-api|workers\.dev/u.test(request.url())) workerRequests.push(request.url());
    });
    await openDay(page, { problem: topic.name });
    const panel = page.locator('.globalAssistantDialog');
    await panel.waitFor({ state: 'visible' });
    assert.equal(await panel.locator('#global-assistant-message').count(), 0,
      topic.id + ' must remain prepared-only and must not expose free-form typing');
    const trigger = panel.getByTestId(topic.trigger);
    await trigger.waitFor({ state: 'visible' });
    await page.waitForFunction((testId) => {
      const button = document.querySelector('[data-testid="' + testId + '"]');
      return button && !button.disabled;
    }, topic.trigger);
    await trigger.click();
    const prompt = page.locator('#library-assistant-prompt-dialog');
    await prompt.waitFor({ state: 'visible' });
    assert.equal(await prompt.locator('.libraryAssistantPromptGroup').count(), 5,
      topic.id + ' must expose the same five shared question groups');
    assert.equal(await prompt.locator('[data-prompt-option]').count(), 14,
      topic.id + ' must expose exactly the same fourteen fixed questions');

    for (let questionIndex = 0; questionIndex < questions.length; questionIndex += 1) {
      if (questionIndex > 0) {
        await trigger.click();
        await prompt.waitFor({ state: 'visible' });
      }
      const shouldAnimate = questionIndex === 0 || (topic.id === 'T31' && questionIndex === 5);
      await page.emulateMedia({ reducedMotion: shouldAnimate ? 'no-preference' : 'reduce' });
      const question = questions[questionIndex];
      await prompt.getByRole('button', { name: question, exact: true }).click();
      const previousReplyCount = await panel.locator('.assistantMessage').count();
      await panel.getByRole('button', { name: 'ارسال' }).click();
      await page.waitForFunction((previous) => {
        const replies = [...document.querySelectorAll('.globalAssistantDialog .assistantMessage')];
        return replies.length > previous && !replies.at(-1).innerText.includes('در حال بررسی پرسش');
      }, previousReplyCount, { timeout: 15000 }).catch(async error => {
        const replies = await panel.locator('.assistantMessage').allInnerTexts();
        throw new Error(topic.id + ' ' + question + ' did not settle; replies='
          + JSON.stringify(replies) + '; pageErrors=' + JSON.stringify(errors)
          + '; cause=' + error.message);
      });

      if (questionIndex === 0) {
        await page.waitForFunction(() =>
          document.querySelector('.globalAssistantDialog .assistantMessage:last-child .globalAssistantSpeakerIcon')
            ?.getAttribute('data-assistant-state') === 'typing',
        null, { timeout: 10000 });
        const initialPartial = await panel.locator('.assistantMessage').last().locator('p').first().innerText();
        await page.waitForFunction((previousLength) => {
          const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child p');
          const icon = document.querySelector('.globalAssistantDialog .assistantMessage:last-child .globalAssistantSpeakerIcon');
          return icon?.getAttribute('data-assistant-state') === 'typing'
            && (reply?.innerText.length || 0) > previousLength;
        }, initialPartial.length, { timeout: 10000 });
        const intermediatePartial = await panel.locator('.assistantMessage').last().locator('p').first().innerText();
        await page.waitForFunction(() =>
          document.querySelector('.globalAssistantDialog .assistantMessage:last-child .globalAssistantSpeakerIcon')
            ?.getAttribute('data-assistant-state') === 'idle',
        null, { timeout: 20000 });
        const completeAnswer = await panel.locator('.assistantMessage').last().locator('p').first().innerText();
        assert.ok(intermediatePartial.length > initialPartial.length,
          topic.id + ' first prepared answer must visibly reveal additional words over time');
        assert.ok(intermediatePartial.length < completeAnswer.length,
          topic.id + ' first prepared answer must remain incomplete during the typing phase');
      } else {
        if ([5, 6, 10, 11].includes(questionIndex)) {
          const safetyReminder = panel.locator('.assistantMessage').last().locator('.dailyAssistantSafetyReminder');
          if (topic.id === 'T31' && questionIndex === 5) {
            await page.waitForFunction(() =>
              document.querySelector('.globalAssistantDialog .assistantMessage:last-child .globalAssistantSpeakerIcon')
                ?.getAttribute('data-assistant-state') === 'typing',
            null, { timeout: 10000 });
            assert.equal(await safetyReminder.count(), 0,
              topic.id + ' safety reminder must stay hidden while the animated answer is being typed');
          }
        }
        await page.waitForFunction(() =>
          document.querySelector('.globalAssistantDialog .assistantMessage:last-child .globalAssistantSpeakerIcon')
            ?.getAttribute('data-assistant-state') === 'idle',
        null, { timeout: 20000 });
      }

      const userQuestion = normalizeVisibleDailyText(await panel.locator('.userMessage').last().innerText());
      assert.ok(userQuestion.includes(normalizeVisibleDailyText(question)),
        topic.id + ' must display the selected fixed question before its answer');
      const answer = panel.locator('.assistantMessage').last();
      const visibleAnswer = await answer.innerText();
      const normalizedAnswer = normalizeVisibleDailyText(visibleAnswer);
      assert.ok(normalizedAnswer.length >= 45,
        topic.id + ' ' + question + ' must return a substantive prepared answer');
      assert.doesNotMatch(visibleAnswer, /آره عزیزم|حتماً عزیزم|بله عزیزم|نه عزیزم/u,
        'assistant answers must not use intimate pet names or the removed opening phrase');
      assert.doesNotMatch(visibleAnswer, /راهنمای روز\s*\d|دستیار هوشمند مسیر ۲۸|جمع‌بندی امروز|موضوع:\s/u,
        topic.id + ' must use the shared answer body, not retired per-topic headings or labels');
      assert.equal(visibleAnswer.includes('**'), false,
        topic.id + ' must not expose raw Markdown markers');
      assert.equal(visibleAnswer.includes(String.fromCharCode(92) + 'n'), false,
        topic.id + ' must not expose escaped newline tokens');
      assert.ok(visibleAnswer.includes('\n'),
        topic.id + ' answer paragraphs must render as separate lines');
      assert.ok(await answer.locator('p').count() > 0,
        topic.id + ' answer must render structured paragraph content');
      const safetyReminderCount = await answer.locator('.dailyAssistantSafetyReminder').count();
      assert.ok(safetyReminderCount <= 1,
        topic.id + ' answer must never duplicate the shared safety reminder card');
      assert.equal(safetyReminderCount, [5, 6, 10, 11].includes(questionIndex) ? 1 : 0,
        topic.id + ' ' + question + ' must show the reminder exactly when its question kind is safety/evaluation-scoped');
      if (questionIndex === 5) {
        assert.match(visibleAnswer, /برای بررسی|برای سنجش|برای اینکه بدانی درست انجامش داده‌ای|معیار ثبت‌شده/u,
          topic.id + ' q06 must tell the user how to evaluate the exact daily work');
        assert.doesNotMatch(visibleAnswer, /خروجی مشخصی را که خود تمرین خواسته ثبت کن/u,
          topic.id + ' q06 must not use the vague generic fallback');
        // Compare against the actual text shown in the daily screen after all
        // topic/day overrides and display adaptations, not the unmerged base file.
        await panel.getByRole('button', { name: 'بستن پنجره دستیار' }).click();
        await panel.waitFor({ state: 'detached' });
        const visibleExercise = normalizeVisibleDailyText(await readExpandedDailyText(page, '#dayExercise'));
        assert.ok(visibleExercise, topic.id + ' day 1 q06 visible exercise must exist');
        const canonicalDay = effectiveDailyContent.categories?.[topic.name]?.days
          ?.find((item) => Number(item.day) === 1);
        assert.ok(canonicalDay?.exercise,
          topic.id + ' day 1 q06 must resolve the protected canonical daily record');
        const visibleOverrideExercise = normalizeVisibleDailyText(
          dailyTextOverrides.categories?.[topic.name]?.days
            ?.find((item) => Number(item.day) === 1)?.exercise,
        );
        assert.ok(visibleOverrideExercise && visibleExercise.includes(visibleOverrideExercise),
          topic.id + ' day 1 q06 screen must visibly contain its approved presentation override');

        // q06 is an evaluation question, not a request to repeat q01's exercise.
        // When the protected record defines an explicit success criterion, the
        // answer must use that criterion. Otherwise the engine must derive its
        // checks from the canonical exercise instruction. Comparing every q06
        // answer to the presentation override incorrectly rejects valid,
        // criterion-led answers (notably T01 and T02).
        const canonicalCriterion = normalizeVisibleDailyText(canonicalDay.success_criterion);
        const canonicalExercise = normalizeVisibleDailyText(canonicalDay.exercise || canonicalDay.instructions);
        const q06Evidence = canonicalCriterion || canonicalExercise;
        assert.ok(q06Evidence,
          topic.id + ' day 1 q06 must have a canonical success criterion or exercise source');
        assert.ok(normalizedAnswer.includes(q06Evidence),
          topic.id + ' day 1 q06 must use the canonical evaluation source; answer='
            + normalizedAnswer + '; source=' + q06Evidence);
        await page.getByRole('button', { name: 'باز کردن دستیار مسیر۲۸' }).click();
        await panel.waitFor({ state: 'visible' });
        if (topic.id === 'T34') {
          assert.match(visibleAnswer, /سه نشانه|سه قدم|۱\)/u,
            'T34 day 1 q06 must give concrete observable checks, not merely ask the user to record an output');
          assert.match(visibleAnswer, /برچسب|توصیف/u,
            'T34 day 1 q06 must explain how to check the description task');
        }
      }

      completedAnswers += 1;

      // These three questions prove that the renderer uses the active topic/day
      // canonical exercise and action, not stale or cross-topic source data.
      if (questionIndex === 0) {
        await assertAssistantUsesVisibleDailySource(page, panel, topic.name, 1, ['exercise']);
      } else if (questionIndex === 2) {
        await assertAssistantUsesVisibleDailySource(page, panel, topic.name, 1, ['action']);
      } else if (questionIndex === 8) {
        await assertAssistantUsesVisibleDailySource(page, panel, topic.name, 1, ['exercise', 'action']);
      }
    }

    const dayBadge = normalizeVisibleDailyText(await page.locator('#dayBadge').innerText());
    assert.ok(dayBadge.includes(normalizeVisibleDailyText(topic.name)) && dayBadge.includes('روز 1'),
      topic.id + ' browser scenario must remain on the requested topic and day');
    const storedValues = await page.evaluate(() =>
      Object.keys(localStorage).map(key => localStorage.getItem(key) || '').join('\n'));
    assert.equal(storedValues.includes(privateMarker), false,
      topic.id + ' assistant transcript must not be persisted to localStorage');
    assert.deepEqual(errors, [], topic.id + ' prepared daily assistant must not raise page errors');
    await page.close();
  }

  assert.equal(completedAnswers, topics.length * questions.length,
    'all fourteen prepared questions must complete for each of the thirty-three non-blocked topics in this browser pass');
  assert.deepEqual(workerRequests, [],
    'prepared daily answers must not call a Worker or external assistant provider');

  // T31 keeps all fourteen daily questions available even when its context
  // metadata needs review. Missing context produces a conservative safety note,
  // not a blanket lock that suppresses the whole guide.
  const controlSafetyPage = await browser.newPage({ reducedMotion: 'reduce' });
  await openDay(controlSafetyPage, { problem: 'کنترل‌گری' });
  const controlPanel = controlSafetyPage.locator('.globalAssistantDialog');
  await controlPanel.waitFor({ state: 'visible' });
  const controlTrigger = controlPanel.getByTestId('extended-daily-prompt-trigger');
  await controlTrigger.waitFor({ state: 'visible' });
  assert.equal(await controlTrigger.isDisabled(), false);
  await controlTrigger.click();
  const controlPrompt = controlSafetyPage.locator('#library-assistant-prompt-dialog');
  await controlPrompt.waitFor({ state: 'visible' });
  assert.equal(await controlPrompt.locator('[data-prompt-option]').count(), 14,
    'T31 must expose all fourteen prepared questions');
  assert.equal(await controlPrompt.locator('[data-prompt-option]:not(:disabled)').count(), 14,
    'T31 must keep all prepared questions available when only control-context metadata is incomplete');
  // The selected topic is loaded from the runtime repository and, for full-access
  // test runs, replaced by the protected API response. Do not compare its UI
  // state with the legacy public path-content.json fixture: that file is not
  // the active source of truth and can have different safety metadata.
  for (const [questionIndex, question] of questions.entries()) {
    if (questionIndex > 0) {
      await controlTrigger.click();
      await controlPrompt.waitFor({ state: 'visible' });
    }
    await controlPrompt.getByRole('button', { name: question, exact: true }).click();
    await controlPanel.getByRole('button', { name: 'ارسال' }).click();
    await controlSafetyPage.waitForFunction(() => {
      const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child');
      return Boolean(reply && reply.querySelector('[data-assistant-state]')?.getAttribute('data-assistant-state') === 'idle'
        && (reply.querySelector('p')?.innerText.length || 0) > 35
        && !reply.innerText.includes('در حال بررسی پرسش'));
    }, { timeout: 12000 });
    const answer = await controlPanel.locator('.assistantMessage').last().innerText();
    assert.ok(normalizeVisibleDailyText(answer).includes('روز 1'), 'T31 prepared answer must remain grounded in its selected day: ' + question);
    assert.ok(answer.length > 80, 'T31 must return substantive guidance for every prepared question: ' + question);
  }
  await controlSafetyPage.close();

  // On T31's relationship-gated days, the safety notice remains visible but
  // must not disable the full catalogue. Direct-action questions get a safe
  // alternative until the interaction is confirmed safe.
  const gatedControlPage = await browser.newPage({ reducedMotion: 'reduce' });
  await openDay(gatedControlPage, { problem: 'کنترل‌گری', assistantDayMode: 'control-gate' });
  const gatedControlPanel = gatedControlPage.locator('.globalAssistantDialog');
  await gatedControlPanel.waitFor({ state: 'visible' });
  const gatedControlNotice = gatedControlPanel.getByTestId('extended-topic-relationship-safety-gate');
  await gatedControlNotice.waitFor({ state: 'visible' });
  const gatedControlTrigger = gatedControlPanel.getByTestId('extended-daily-prompt-trigger');
  await gatedControlTrigger.click();
  const gatedControlPrompt = gatedControlPage.locator('#library-assistant-prompt-dialog');
  await gatedControlPrompt.waitFor({ state: 'visible' });
  assert.equal(await gatedControlPrompt.locator('[data-prompt-option]').count(), 14);
  assert.equal(await gatedControlPrompt.locator('[data-prompt-option]:not(:disabled)').count(), 14,
    'T31 day 11 must keep all fourteen prepared questions available while interaction safety is unconfirmed');
  await gatedControlPrompt.getByRole('button', { name: questions[0], exact: true }).click();
  await gatedControlPanel.getByRole('button', { name: 'ارسال' }).click();
  await gatedControlPage.waitForFunction(() => {
    const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child');
    return Boolean(reply && reply.querySelector('[data-assistant-state]')?.getAttribute('data-assistant-state') === 'idle'
      && !reply.innerText.includes('در حال بررسی پرسش'));
  }, { timeout: 12000 });
  const gatedInfoAnswer = await gatedControlPanel.locator('.assistantMessage').last().innerText();
  // The confirmation copy was strengthened: it now explicitly says this is not
  // a risk assessment and directs uncertain users to choose the safer option.
  // Assert the safety meaning rather than the retired heading wording.
  assert.match(gatedInfoAnswer, /این پرسش ارزیابی خطر نیست/u);
  assert.match(gatedInfoAnswer, /گزینه دوم را انتخاب کن/u);
  await gatedControlTrigger.click();
  await gatedControlPrompt.waitFor({ state: 'visible' });
  await gatedControlPrompt.getByRole('button', { name: questions[2], exact: true }).click();
  await gatedControlPanel.getByRole('button', { name: 'ارسال' }).click();
  await gatedControlPage.waitForFunction(() => {
    const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child');
    return Boolean(reply && reply.querySelector('[data-assistant-state]')?.getAttribute('data-assistant-state') === 'idle'
      && !reply.innerText.includes('در حال بررسی پرسش'));
  }, { timeout: 12000 });
  const gatedActionAnswer = await gatedControlPanel.locator('.assistantMessage').last().innerText();
  const gatedSource = dailyTextOverrides.categories['کنترل‌گری'].days.find((item) => Number(item.day) === 11);
  assert.ok(gatedSource);
  assert.equal(gatedActionAnswer.includes(gatedSource.actionText), false,
    'T31 day 11 must not present an interpersonal action before safety is confirmed');
  assert.match(gatedActionAnswer, /این پرسش ارزیابی خطر نیست/u);
  assert.match(gatedActionAnswer, /گزینه دوم را انتخاب کن/u);
  await gatedControlPage.close();

  // T03 day 14 has an explicit safety-rule requirement. The catalogue remains
  // visible, but the UI must lock every choice when the source record is blocked.
  const fearSafetyPage = await browser.newPage({ reducedMotion: 'reduce' });
  await openDay(fearSafetyPage, { problem: 'ترس', assistantDayMode: 'fear-blocked' });
  const fearPanel = fearSafetyPage.locator('.globalAssistantDialog');
  await fearPanel.waitFor({ state: 'visible' });
  const fearTrigger = fearPanel.getByTestId('fear-daily-prompt-trigger');
  await fearTrigger.waitFor({ state: 'visible' });
  await fearTrigger.click();
  const fearPrompt = fearSafetyPage.locator('#library-assistant-prompt-dialog');
  await fearPrompt.waitFor({ state: 'visible' });
  assert.equal(await fearPrompt.locator('[data-prompt-option]').count(), 14,
    'T03 day 14 must retain its prepared catalogue while safety-blocked');
  assert.equal(await fearPrompt.locator('[data-prompt-option]:not(:disabled)').count(), 0,
    'T03 day 14 must disable every prepared question while safety-blocked');
  assert.equal(await fearPanel.locator('[data-testid="daily-assistant-safety-blocked"]').count(), 1,
    'T03 day 14 must display the daily safety block notice');
  await fearSafetyPage.close();

  const fearCautionPage = await browser.newPage({ reducedMotion: 'reduce' });
  await openDay(fearCautionPage, { problem: 'ترس', assistantDayMode: 'fear-caution' });
  const cautionPanel = fearCautionPage.locator('.globalAssistantDialog');
  await cautionPanel.waitFor({ state: 'visible' });
  const cautionNotice = cautionPanel.getByTestId('daily-assistant-safety-caution');
  await cautionNotice.waitFor({ state: 'visible' });
  assert.ok((await cautionNotice.innerText()).includes('اگر فشار ادامه یافت، از متخصص سلامت روان یا فرد مورد اعتماد کمک بگیر.'));
  assert.ok((await cautionNotice.innerText()).includes('اگر تمرین باعث افزایش محسوس ترس یا احساس ناایمنی شد، آن را متوقف کن.'));
  assert.equal(await cautionPanel.getByTestId('daily-assistant-safety-blocked').count(), 0,
    'a correctly classified caution day must not be mislabeled as blocked');
  const cautionTrigger = cautionPanel.getByTestId('fear-daily-prompt-trigger');
  await cautionTrigger.click();
  const cautionPrompt = fearCautionPage.locator('#library-assistant-prompt-dialog');
  await cautionPrompt.waitFor({ state: 'visible' });
  assert.equal(await cautionPrompt.locator('[data-prompt-option]:not(:disabled)').count(), 14,
    'a caution day keeps all prepared questions available');
  await fearCautionPage.close();

  process.stdout.write('PASS: Chromium shared daily assistant contract: 14 fixed questions × 33 non-blocked topics (462 answers), safety reminders on all four safety/evaluation question kinds, blocked-day locks, caution notices and stop conditions, identical five-group selector, active topic/day exercise and action source binding, shared answer formatting, prepared-only boundary, privacy, and no external assistant calls.\n');
} finally {
  await browser.close();
}
