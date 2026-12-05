import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mergeDailyTextOverrides } from '../src/features/content/dailyTextOverrides.js';
import { buildOfflineDailyAssistantTurn } from '../src/features/content/contentApi.js';

const base = JSON.parse(await readFile(new URL('../public/content/path-content.json', import.meta.url), 'utf8'));
const overrides = JSON.parse(await readFile(new URL('../public/content/daily-text-overrides.v1.json', import.meta.url), 'utf8'));
const merged = mergeDailyTextOverrides(base, overrides);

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
