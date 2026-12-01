import assert from 'node:assert/strict';
import test from 'node:test';
import { ANGER_DAILY_ASSISTANT_GUIDES } from '../src/features/assistant/angerDailyAssistantPrompts.js';
import { createContentService } from '../server/content-api/src/contentService.js';

function makeServer() {
  return createContentService({ testMode: true });
}
const testHeaders = { 'x-test-full-access': 'true' };

test('all prepared anger FAQs are answered by the server from canonical day records', () => {
  const service = makeServer();
  let checked = 0;
  for (const guide of ANGER_DAILY_ASSISTANT_GUIDES) {
    for (const question of guide.questions) {
      const result = service.answerDailyAssistant({
        topicKey: 'خشم',
        day: guide.day,
        questionId: question.id,
        relationshipSafetyResponse: 'safe',
        headers: testHeaders,
      });
      assert.equal(result.status, 'daily_guidance_available', 'day ' + guide.day + ' question ' + question.id);
      assert.equal(result.day, guide.day);
      assert.equal(result.questionId, question.id);
      assert.ok(result.message.length > 20);
      checked += 1;
    }
  }
  assert.equal(ANGER_DAILY_ASSISTANT_GUIDES.length, 28);
  assert.equal(checked, 392);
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
  const base = { topicKey: 'خشم', day: 10, questionId: 'q01', headers: testHeaders };
  const pending = service.answerDailyAssistant(base);
  assert.equal(pending.status, 'relationship_safety_confirmation_required');
  const unsafe = service.answerDailyAssistant({ ...base, relationshipSafetyResponse: 'unsafe' });
  assert.equal(unsafe.status, 'relationship_safety_blocked');
  const safe = service.answerDailyAssistant({ ...base, relationshipSafetyResponse: 'safe' });
  assert.equal(safe.status, 'daily_guidance_available');
});
