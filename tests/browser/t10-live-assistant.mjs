import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { buildRuntimeContentArtifacts } from '../../scripts/generate-runtime-content-shards.mjs';
import { mergeDailyTextOverrides } from '../../src/features/content/dailyTextOverrides.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const baseURL = process.env.PATH28_BASE_URL || 'http://127.0.0.1:4173';
const topic = 'بی‌خوابی و مشکلات خواب';
const canonical = JSON.parse(await readFile(new URL('../../public/content/path-content.json', import.meta.url), 'utf8'));
const overrides = JSON.parse(await readFile(new URL('../../public/content/daily-text-overrides.v1.json', import.meta.url), 'utf8'));
const t10Guide = JSON.parse(await readFile(new URL('../../src/features/assistant/t10DailyAssistantGuide.v1.json', import.meta.url), 'utf8'));
const topicsRegistry = JSON.parse(await readFile(new URL('../../public/assistant/knowledge/topics.v1.json', import.meta.url), 'utf8'));
const canonicalDays = canonical.categories?.[topic]?.days || [];
const overrideDays = overrides.categories?.[topic]?.days || [];
assert.equal(canonicalDays.length, 28, 'T10 canonical path fixture must contain 28 days');
assert.equal(overrideDays.length, 28, 'T10 override fixture must contain 28 days');
assert.equal(t10Guide.records.length, 28, 'T10 live-review fixture must contain 28 days');

// Feed the browser smoke test from the authored T10 assistant guide, not stale runtime copy.
// This remains a fixture-level rendering test; it does not claim production integration.
for (const draftDay of t10Guide.records) {
  const target = overrideDays.find(item => Number(item.day) === Number(draftDay.day));
  assert.ok(target, `T10 day ${draftDay.day} must exist in the override fixture`);
  target.exercise = draftDay.exercise;
  target.actionText = draftDay.action;
}

// Regression guard: keep this fixture aligned with the app's current sharded runtime URLs.
// The application now loads the generated sharded runtime format. Build the same
// artifacts in memory and intercept those exact production URLs in this browser test.
const runtimeArtifacts = buildRuntimeContentArtifacts({ content: canonical, overrides, topicsRegistry });
const runtimeT10Topic = runtimeArtifacts.index.topics.find(item => item.key === topic);
assert.ok(runtimeT10Topic, 'T10 must exist in the generated runtime index');
const runtimeT10Base = runtimeArtifacts.topicFiles.get(runtimeT10Topic.basePath);
assert.ok(runtimeT10Base, 'T10 consolidated runtime topic shard must be generated');
const fullT10FixtureCategory = mergeDailyTextOverrides(canonical, overrides).categories?.[topic];
assert.equal(fullT10FixtureCategory?.days?.length, 28, 'T10 full fixture must preserve all 28 authored days');

function normalize(value) {
  return String(value || '').normalize('NFKC')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

async function readDailyText(page, selector) {
  const section = page.locator(selector);
  const disclosure = section.locator('details.dailyTextDisclosure');
  if (await disclosure.count()) {
    const open = await disclosure.evaluate((element) => element.open);
    if (!open) await disclosure.locator('summary').click();
  }
  const preview = await section.locator('.dailyTextPreview').innerText();
  const full = await section.locator('.dailyTextFull p').allInnerTexts();
  return [preview, ...full].join(' ');
}

async function verifyDay(browser, dayNumber) {
  const page = await browser.newPage();
  const errors = [];
  const runtimeRequests = new Set();
  page.on('pageerror', error => errors.push(String(error)));
  const journey = {
    schema: 7, started: true, profile: true, assessment: true,
    completed: Array.from({ length: dayNumber - 1 }, (_, i) => i + 1),
    answers: {}, daily: {}, final: null, archive: [],
    pathId: 't10-sleep-package-browser-check',
    startedAt: new Date(Date.now() - 35 * 24 * 60 * 60 * 1000).toISOString(),
    lastView: 'dashboard',
    profileData: {
      problem: topic, durationYears: 1, durationMonths: 0,
      goal: 'آزمون مصنوعی نمایش محتوای خواب', code: 'T10-SLEEP-BROWSER',
    },
    assessmentData: { answers: [2, 2, 2, 2, 2], total: 8, score: 4, motivation: 2, scaleMax: 4, version: 2 },
  };
  await page.addInitScript((state) => {
    localStorage.setItem('maseer28_onboarding_complete_v1', '1');
    localStorage.setItem('maseer28_state', JSON.stringify(state));
    localStorage.setItem('maseer28_user_profile_v2', JSON.stringify({
      version: 2, name: 'کاربر مصنوعی آزمون', age: 35,
      gender: 'ترجیح می‌دهم نگویم', phone: '09123456789',
      medical: 'none', medicalNote: '', medication: 'no', medicationRisk: 'no',
    }));
  }, journey);

  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/content/runtime-v1/index.json')) {
      runtimeRequests.add('index');
      await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(runtimeArtifacts.index) });
      return;
    }
    if (url.pathname.endsWith(`/content/runtime-v1/${runtimeT10Topic.basePath}`)) {
      runtimeRequests.add('base');
      await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(runtimeT10Base) });
      return;
    }
    // This browser suite is a fixture-level renderer check. The CI build enables
    // full entitlement globally, so keep the premium fetch on the same audited
    // T10 fixture instead of silently replacing it with the server's live corpus.
    if (url.pathname.includes('/v1/topics/')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({
          topicKey: topic,
          access: { tier: 'full', freePercent: 10, freeDays: 3 },
          category: fullT10FixtureCategory,
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/v1/assistant/daily-turn') && route.request().method() === 'POST') {
      const request = route.request().postDataJSON();
      const sourceDay = fullT10FixtureCategory.days.find((item) => Number(item.day) === Number(request.day));
      if (!sourceDay) throw new Error('T10 assistant fixture day is missing.');
      await route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({
          topicKey: topic,
          day: Number(request.day),
          questionId: request.questionId,
          status: 'answered',
          message: `در روز ${request.day} این تمرین به این شکل انجام می‌شود: ${sourceDay.exercise}`,
          access: { tier: 'full', freeDays: 3 },
        }),
      });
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
  assert.deepEqual([...runtimeRequests].sort(), ['base', 'index'],
    'T10 browser test must exercise the production runtime index and the consolidated T10 topic shard');

  const badge = normalize(await page.locator('#dayBadge').innerText());
  assert.ok(badge.includes(normalize(topic)), 'daily screen must identify T10');
  assert.ok(badge.includes('روز ' + dayNumber), 'daily screen must identify the selected T10 day');

  const source = overrideDays.find(item => Number(item.day) === dayNumber);
  const exercise = normalize(await readDailyText(page, '#dayExercise'));
  const action = normalize(await readDailyText(page, '#dayAction'));
  assert.ok(exercise.includes(normalize(source.exercise)), `T10 day ${dayNumber} exercise must match its daily override`);
  assert.ok(action.includes(normalize(source.actionText)), `T10 day ${dayNumber} action mismatch; expected: ${source.actionText}; actual rendered: ${await readDailyText(page, '#dayAction')}; normalized expected: ${normalize(source.actionText)}; normalized actual: ${action}`);
  if (dayNumber === 1) {
    await page.locator('.globalAssistantLauncher').click();
    await page.locator('.globalAssistantDialog').waitFor({ state: 'visible' });
    const promptTrigger = page.getByTestId('t10-daily-prompt-trigger');
    await promptTrigger.waitFor({ state: 'visible' });
    await promptTrigger.click();
    const promptOption = page.locator('[data-prompt-option]').filter({ hasText: 'منظور از تمرین امروز چیست؟' }).first();
    await promptOption.click();
    const composer = page.locator('.assistantComposer');
    // Topic-specific assistant uses a guided prompt button, not a free-text textarea.
    const selectedPrompt = composer.getByTestId('t10-daily-prompt-trigger');
    await selectedPrompt.waitFor({ state: 'visible' });
    await selectedPrompt.getByText('منظور از تمرین امروز چیست؟').waitFor({ state: 'visible' });
    await composer.locator('button[aria-label="ارسال"]').click();
    const assistantReply = page.locator('.assistantMessage p').last();
    await assistantReply.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(() => {
      const dialog = document.querySelector('.globalAssistantDialog');
      const reply = dialog?.querySelector('.assistantMessage:last-child');
      const speaker = reply?.querySelector('.globalAssistantSpeakerIcon');
      return Boolean(reply && speaker?.getAttribute('data-assistant-state') === 'idle'
        && reply.querySelector('p')?.innerText.trim()
        && !reply.innerText.includes('در حال بررسی پرسش'));
    }, null, { timeout: 20000 });
    const replyText = await assistantReply.innerText();
    assert.ok(normalize(replyText).includes(normalize(source.exercise)),
      `T10 prepared assistant must explain the exact active-day exercise; actual reply: ${replyText}`);
    assert.ok(normalize(replyText).includes(normalize(`در روز ${dayNumber}`)),
      `T10 prepared assistant must retain the active day context; actual reply: ${replyText}`);
  }
  assert.deepEqual(errors, [], `T10 day ${dayNumber} must render without browser errors`);
  await page.close();
}

const browser = await chromium.launch({ headless: true });
try {
  for (let dayNumber = 1; dayNumber <= 28; dayNumber += 1) {
    process.stdout.write(`T10 live browser day ${dayNumber}\\n`);
    await verifyDay(browser, dayNumber);
  }
} finally {
  await browser.close();
}
