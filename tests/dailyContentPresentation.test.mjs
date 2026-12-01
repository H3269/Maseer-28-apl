import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanDailyCopy, contextualDailyAction } from '../src/features/content/dailyContentPresentation.js';

test('daily presentation helper removes authoring labels and preserves punctuation spacing', () => {
  assert.equal(cleanDailyCopy('تمرکز امروز: تمرین\\n\\nاقدام اختصاصی امروز: یک گام.  بعدی'), 'یک گام. بعدی');
});

test('server assistant action presentation matches the visible daily action prefix', () => {
  assert.equal(
    contextualDailyAction('امروز یک گام کوچک را ثبت کن.', 'خشم'),
    'برای مسئله «خشم»، امروز یک گام کوچک را ثبت کن.',
  );
});

test('daily action presentation does not duplicate a topic already present in the source', () => {
  assert.equal(
    contextualDailyAction('برای خشم، یک مکث کوتاه انجام بده.', 'خشم'),
    'برای خشم، یک مکث کوتاه انجام بده.',
  );
});
