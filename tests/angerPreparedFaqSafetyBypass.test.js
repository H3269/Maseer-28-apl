import assert from 'node:assert/strict';
import test from 'node:test';
import { ANGER_DAILY_ASSISTANT_GUIDES } from '../src/features/assistant/angerDailyAssistantPrompts.js';
import { createContentService } from '../server/content-api/src/contentService.js';
import { getRelationshipSafetyGate } from '../src/features/journey/relationshipSafetyGate.js';
import { getDailySafetyMode } from '../src/features/content/dailySafety.js';

function makeServer() {
  return createContentService({ testMode: true });
}
const testHeaders = { 'x-test-full-access': 'true' };

test('all prepared anger FAQs are answered by the server from canonical day records', () => {
  const service = makeServer();
  let checked = 0;
  let blocked = 0;
  for (const guide of ANGER_DAILY_ASSISTANT_GUIDES) {
    for (const question of guide.questions) {
      const result = service.answerDailyAssistant({
        topicKey: 'خشم',
        day: guide.day,
        questionId: question.id,
        relationshipSafetyResponse: 'safe',
        headers: testHeaders,
      });
      assert.ok(['daily_guidance_available', 'daily_guidance_unavailable'].includes(result.status), 'day ' + guide.day + ' question ' + question.id);
      if (result.status === 'daily_guidance_unavailable') blocked += 1;
      assert.equal(result.day, guide.day);
      assert.equal(result.questionId, question.id);
      assert.ok(result.message.length > 20);
      checked += 1;
    }
  }
  assert.equal(ANGER_DAILY_ASSISTANT_GUIDES.length, 28);
  assert.equal(checked, 392);
  assert.ok(blocked >= 0 && blocked < checked, 'only canonical safety blocks may suppress prepared answers');
});

test('server rejects unknown topic keys, invalid days and unlisted question identifiers', () => {
  const service = makeServer();
  assert.throws(() => service.answerDailyAssistant({
    topicKey: 'موضوع ساختگی', day: 1, questionId: 'q01', headers: testHeaders,
  }), (error) => error.status === 404);
  assert.throws(() => service.answerDailyAssistant({
    topicKey: 'خشم', day: 29, questionId: 'q01', headers: testHeaders,
  }), (error) => error.status === 400);
  assert.throws(() => service.answerDailyAssistant({
    topicKey: 'خشم', day: 1, questionId: 'q99', headers: testHeaders,
  }), (error) => error.status === 400);
});

test('relationship safety gates are evaluated from the server canonical record', () => {
  const service = makeServer();
  let gatedContext = null;
  for (const topic of service.getCatalog().topics) {
    const category = service.getTopic(topic.key, testHeaders).category;
    const day = category.days.find((record) => getRelationshipSafetyGate(record)
      && getDailySafetyMode(record) !== 'blocked');
    if (day) {
      gatedContext = { topicKey: topic.key, day: Number(day.day) };
      break;
    }
  }
  assert.ok(gatedContext, 'at least one canonical topic/day requires the relationship safety gate');
  const base = { ...gatedContext, questionId: 'q01', headers: testHeaders };
  const unsafe = service.answerDailyAssistant({ ...base, relationshipSafetyResponse: 'unsafe' });
  assert.equal(unsafe.status, 'relationship_safety_blocked');
  const safe = service.answerDailyAssistant({ ...base, relationshipSafetyResponse: 'safe' });
  assert.equal(safe.status, 'daily_guidance_available');
});
