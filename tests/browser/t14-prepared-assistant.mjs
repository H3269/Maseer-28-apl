import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const baseURL = process.env.PATH28_BASE_URL || 'http://127.0.0.1:4173/';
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
    problem: 'کمبود انگیزه',
    durationYears: 1,
    durationMonths: 0,
    goal: 'شناخت زمینه‌های دشواری شروع فعالیت',
    code: 'M28-T14-PREPARED-QUESTIONS-BROWSER',
  },
  assessmentData: { answers: [2, 2, 2, 2, 2], total: 10, score: 5, motivation: 2, scaleMax: 4, version: 2 },
  final: null,
  archive: [],
  pathId: 't14-prepared-assistant-browser-check',
  startedAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
  lastView: 'dashboard',
};

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript((state) => {
    localStorage.setItem('maseer28_onboarding_complete_v1', '1');
    localStorage.setItem('maseer28_state', JSON.stringify(state));
    localStorage.setItem('maseer28_user_profile_v2', JSON.stringify({
      version: 2,
      name: 'کاربر مصنوعی آزمون T14',
      age: 35,
      gender: 'ترجیح می‌دهم نگویم',
      phone: '09123456789',
      medical: 'none',
      medicalNote: '',
      medication: 'no',
      medicationRisk: 'no',
    }));
  }, journey);

  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/content/path-content.json')) {
      const response = await route.fetch();
      const payload = await response.json();
      const motivationCategory = payload.categories?.['کمبود انگیزه']
        || Object.values(payload.categories || {}).find((category) =>
          category.days?.some((item) => String(item.id || '').startsWith('کمبود انگیزه-')));
      const motivationDay = motivationCategory?.days?.find((item) => Number(item.day) === 1);
      assert.ok(motivationDay, 'the browser fixture must contain canonical T14 day 1');
      assert.equal(motivationDay.id, 'کمبود انگیزه-01');
      Object.assign(motivationDay, {
        topic_id: 'T14',
        day: 1,
        review_status: 'approved',
        risk_level: 'routine',
      });
      await route.fulfill({ response, json: payload });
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
  await page.locator('#copyrightModal')
    .getByRole('button', { name: /متوجه شدم و ورود به مسیر را ادامه می‌دهم/ }).click();
  await page.locator('#dashboard').waitFor({ state: 'visible' });
  await page.locator('#dashboard .heroAction').click();
  await page.locator('#day').waitFor({ state: 'visible' });

  const launcher = page.getByRole('button', { name: 'باز کردن دستیار مسیر۲۸' });
  await launcher.waitFor({ state: 'visible' });
  await launcher.click();
  const dialog = page.getByRole('dialog', { name: 'دستیار راهنمای مسیر ۲۸' });
  await dialog.waitFor({ state: 'visible' });

  const trigger = dialog.getByTestId('t14-daily-prompt-trigger');
  await trigger.waitFor({ state: 'visible' });
  assert.equal(await dialog.getByRole('textbox').count(), 0,
    'T14 must remain prepared-only and must not expose free-text input');
  await trigger.click();

  const picker = page.locator('#library-assistant-prompt-dialog');
  await picker.waitFor({ state: 'visible' });
  const options = picker.locator('[data-prompt-option]');
  assert.equal(await options.count(), 14,
    'the visible T14 picker must render all fourteen prepared questions');

  let previousAssistantCount = await dialog.locator('.assistantMessage').count();
  for (let questionIndex = 0; questionIndex < 14; questionIndex += 1) {
    if (questionIndex > 0) {
      await trigger.click();
      await picker.waitFor({ state: 'visible' });
    }
    await options.nth(questionIndex).click();
    await dialog.getByRole('button', { name: 'ارسال' }).click();

    // The new question must be anchored at the transcript top immediately
    // after submit, not after the assistant response finishes typing.
    await page.waitForFunction(() => {
      const viewport = document.querySelector('.globalAssistantDialog .assistantTranscript');
      const question = viewport?.querySelector('[data-testid="latest-user-question"]');
      if (!viewport || !question) return false;
      const topOffset = question.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      return topOffset >= 12 && topOffset <= 24;
    }, null, { timeout: 3000 });
    const immediateTurnOffset = await dialog.getByTestId('latest-user-question').evaluate((question) => {
      const viewport = question.closest('.assistantTranscript');
      return question.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    });
    assert.ok(immediateTurnOffset >= 12 && immediateTurnOffset <= 24,
      'each newly submitted question must jump to the transcript top immediately');

    const latestReply = dialog.locator('.assistantMessage').last();
    const latestIcon = latestReply.locator('.globalAssistantSpeakerIcon');
    let initialPartial = '';
    let intermediatePartial = '';
    try {
      await page.waitForFunction((previousCount) => {
        const replies = [...document.querySelectorAll('.globalAssistantDialog .assistantMessage')];
        return replies.length > previousCount;
      }, previousAssistantCount, { timeout: 10000 });
      await page.waitForFunction(() => {
        const icon = document.querySelector('.globalAssistantDialog .assistantMessage:last-child .globalAssistantSpeakerIcon');
        return icon?.getAttribute('data-assistant-state') === 'typing';
      }, null, { timeout: 10000 });
      assert.equal(await latestIcon.evaluate((element) => getComputedStyle(element).color), 'rgb(196, 154, 66)',
        'the active assistant icon must be visibly gold while the answer is being revealed');
      assert.equal(await latestIcon.evaluate((element) => getComputedStyle(element).animationName), 'm28AssistantIconBreath',
        'the assistant icon must breathe during answer reveal');
      initialPartial = await latestReply.locator('p').first().innerText();
      await page.waitForFunction((previousLength) => {
        const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child p');
        const icon = document.querySelector('.globalAssistantDialog .assistantMessage:last-child .globalAssistantSpeakerIcon');
        return icon?.getAttribute('data-assistant-state') === 'typing'
          && (reply?.innerText.length || 0) > previousLength;
      }, initialPartial.length, { timeout: 10000 });
      intermediatePartial = await latestReply.locator('p').first().innerText();
      await page.waitForFunction(() => {
        const icon = document.querySelector('.globalAssistantDialog .assistantMessage:last-child .globalAssistantSpeakerIcon');
        return icon?.getAttribute('data-assistant-state') === 'idle';
      }, null, { timeout: 20000 });
      await page.waitForFunction(() => {
        const viewport = document.querySelector('.globalAssistantDialog .assistantTranscript');
        const question = viewport?.querySelector('[data-testid="latest-user-question"]');
        if (!viewport || !question) return false;
        const topOffset = question.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
        return topOffset >= 12 && topOffset <= 24;
      }, null, { timeout: 5000 });
      const turnStartOffset = await dialog.getByTestId('latest-user-question').evaluate((question) => {
        const viewport = question.closest('.assistantTranscript');
        return question.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      });
      assert.ok(turnStartOffset >= 12 && turnStartOffset <= 24,
        'every new question and its answer must begin at the top of the transcript viewport');
    } catch (error) {
      console.error('T14_QUESTION_INDEX', questionIndex);
      console.error('T14_MESSAGES', JSON.stringify(await dialog.locator('.assistantMessage').allInnerTexts()));
      console.error('T14_ERRORS', JSON.stringify(errors));
      throw error;
    }

    const replyText = await latestReply.innerText();
    const completePrimaryParagraph = await latestReply.locator('p').first().innerText();
    assert.ok(intermediatePartial.length > initialPartial.length,
      `T14 prepared question ${questionIndex + 1} must reveal additional words progressively`);
    assert.ok(intermediatePartial.length < completePrimaryParagraph.length,
      `T14 prepared question ${questionIndex + 1} must not display its complete body before the reveal finishes`);
    assert.ok(replyText.trim().length > 20,
      `T14 prepared question ${questionIndex + 1} must receive a complete, nonempty answer`);
    assert.doesNotMatch(replyText, /در حال بررسی پرسش/u,
      `T14 prepared question ${questionIndex + 1} must not leave the pending placeholder visible`);
    const iconColor = await latestIcon.evaluate((element) => getComputedStyle(element).color);
    assert.equal(iconColor, 'rgb(196, 154, 66)',
      'the assistant icon must use the soft gold accent');
    const iconAnimation = await latestIcon.evaluate((element) => getComputedStyle(element).animationName);
    assert.equal(iconAnimation, 'none',
      'the assistant icon must stop breathing after the complete answer is revealed');
    previousAssistantCount = await dialog.locator('.assistantMessage').count();
    assert.equal(await dialog.getByTestId('t14-daily-prompt-trigger').count(), 1,
      'the T14 prepared-question trigger must remain available after answering');
  }

  // Reduced-motion users receive the complete answer without a word animation.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await trigger.click();
  await picker.waitFor({ state: 'visible' });
  await options.nth(0).click();
  await dialog.getByRole('button', { name: 'ارسال' }).click();
  await page.waitForFunction(() => {
    const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child');
    const icon = reply?.querySelector('.globalAssistantSpeakerIcon');
    return reply && !reply.innerText.includes('در حال بررسی پرسش')
      && icon?.getAttribute('data-assistant-state') === 'idle';
  }, null, { timeout: 10000 });
  const reducedMotionReply = dialog.locator('.assistantMessage').last();
  assert.ok((await reducedMotionReply.locator('p').first().innerText()).trim().length > 45,
    'reduced-motion mode must display the complete answer immediately');
  assert.equal(await reducedMotionReply.locator('.globalAssistantSpeakerIcon').evaluate((element) => getComputedStyle(element).animationName),
    'none', 'reduced-motion mode must keep the gold icon still');

  // Switching the operating-system preference to reduced motion mid-answer
  // must stop the active timer and reveal the complete answer immediately.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await trigger.click();
  await picker.waitFor({ state: 'visible' });
  await options.nth(4).click();
  await dialog.getByRole('button', { name: 'ارسال' }).click();
  await page.waitForFunction(() => {
    const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child');
    const icon = reply?.querySelector('.globalAssistantSpeakerIcon');
    return icon?.getAttribute('data-assistant-state') === 'typing'
      && (reply?.querySelector('p')?.innerText.length || 0) > 0;
  }, null, { timeout: 10000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => {
    const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child');
    const icon = reply?.querySelector('.globalAssistantSpeakerIcon');
    return reply && icon?.getAttribute('data-assistant-state') === 'idle'
      && (reply.querySelector('p')?.innerText.length || 0) > 45;
  }, null, { timeout: 10000 });
  assert.equal(await dialog.locator('.assistantMessage').last()
    .locator('.globalAssistantSpeakerIcon').evaluate((element) => getComputedStyle(element).animationName),
  'none', 'switching to reduced motion during typing must stop the gold icon animation');

  // Starting another question during an active reveal must cancel the old timer
  // and keep the two answers isolated.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await trigger.click();
  await picker.waitFor({ state: 'visible' });
  await options.nth(1).click();
  const beforeInterruptedTurn = await dialog.locator('.assistantMessage').count();
  await dialog.getByRole('button', { name: 'ارسال' }).click();
  await page.waitForFunction(() => {
    const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child');
    const icon = reply?.querySelector('.globalAssistantSpeakerIcon');
    return icon?.getAttribute('data-assistant-state') === 'typing' && (reply?.querySelector('p')?.innerText.length || 0) > 0;
  }, null, { timeout: 10000 });
  const interruptedAnswerIndex = (await dialog.locator('.assistantMessage').count()) - 1;
  const interruptedAnswer = dialog.locator('.assistantMessage').nth(interruptedAnswerIndex);
  const partialBeforeSwitch = await interruptedAnswer.locator('p').first().innerText();
  await trigger.click();
  await picker.waitFor({ state: 'visible' });
  await options.nth(2).click();
  await dialog.getByRole('button', { name: 'ارسال' }).click();
  await page.waitForFunction((minimumCount) =>
    document.querySelectorAll('.globalAssistantDialog .assistantMessage').length >= minimumCount,
  beforeInterruptedTurn + 2, { timeout: 10000 });
  const frozenAfterSwitch = await interruptedAnswer.locator('p').first().innerText();
  await page.waitForTimeout(160);
  assert.equal(await interruptedAnswer.locator('p').first().innerText(), frozenAfterSwitch,
    'the cancelled answer must stop changing after the next question starts');
  assert.ok(frozenAfterSwitch.length >= partialBeforeSwitch.length,
    'the prior answer must remain readable when its reveal is cancelled');
  await page.waitForFunction(() => {
    const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child');
    const icon = reply?.querySelector('.globalAssistantSpeakerIcon');
    return icon?.getAttribute('data-assistant-state') === 'idle';
  }, null, { timeout: 20000 });
  assert.match(await dialog.locator('.userMessage').last().innerText(), /منظور از اقدام اختصاصی امروز چیست/u,
    'the latest user turn must contain only the newly selected question');
  assert.doesNotMatch(await dialog.locator('.assistantMessage').last().innerText(), /در حال بررسی پرسش/u,
    'the latest answer must not remain stuck on the pending placeholder');

  // Changing screens while a response is typing must clear the old conversation.
  await trigger.click();
  await picker.waitFor({ state: 'visible' });
  await options.nth(3).click();
  await dialog.getByRole('button', { name: 'ارسال' }).click();
  await page.waitForFunction(() => {
    const reply = document.querySelector('.globalAssistantDialog .assistantMessage:last-child');
    const icon = reply?.querySelector('.globalAssistantSpeakerIcon');
    return icon?.getAttribute('data-assistant-state') === 'typing' && (reply?.querySelector('p')?.innerText.length || 0) > 0;
  }, null, { timeout: 10000 });
  await dialog.getByRole('button', { name: 'بستن پنجره دستیار' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'خانه', exact: true }).click();
  await page.locator('#dashboard').waitFor({ state: 'visible' });
  await launcher.click();
  const homeDialog = page.getByRole('dialog', { name: 'دستیار راهنمای مسیر ۲۸' });
  await homeDialog.waitFor({ state: 'visible' });
  assert.equal(await homeDialog.locator('.assistantMessage').count(), 0,
    'navigation during typing must not leak the previous daily conversation into another screen');

  assert.deepEqual(errors, [], 'the T14 browser flow must not emit page or console errors');
  console.log('PASS: T14 all 14 answers reveal progressively; reduced motion, rapid question replacement, cancellation, gold-icon completion, and screen-navigation reset are covered.');
} finally {
  await browser.close();
}
