import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const [appSource, repository, launcher, questionCatalogue] = await Promise.all([
  readFile(new URL('../src/App.jsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/features/content/runtimeContentRepository.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/features/assistant/dailyAssistantQuestions.js', import.meta.url), 'utf8'),
]);

test('app startup no longer downloads canonical full content or daily answer overlays', () => {
  assert.doesNotMatch(appSource, /content\/path-content\.json|daily-text-overrides\.v1\.json/);
  assert.doesNotMatch(appSource, /PATH_CONTENT_CACHE_VERSION|DAILY_TEXT_OVERRIDES_CACHE_VERSION/);
  assert.match(appSource, /runtimeRepository\.loadContentIndex\(\)/);
  assert.match(appSource, /runtimeRepository\.loadTopicContent\(topicKey\)/);
});

test('daily launcher uses lightweight questions and local prepared answers', () => {
  assert.match(launcher, /dailyAssistantQuestions\.js/);
  assert.match(launcher, /buildPreparedDailyAssistantAnswer\(/);
  assert.doesNotMatch(launcher, /postDailyAssistantTurn\(/);
  assert.match(launcher, /dailyContent: dailyContext\?\.data/);
  assert.doesNotMatch(launcher, /sharedDailyAssistantEngine|pageAssistantTurn\.js/);
  assert.match(questionCatalogue, /questionId/);
  assert.doesNotMatch(questionCatalogue, /exerciseExample|actionExample|MIGRATED_EXAMPLES/);
});

test('runtime repository loads only the bounded preview shard without overlay fallback', () => {
  assert.match(repository, /index\.access_policy_version !== 2/);
  assert.match(repository, /index\.free_days_per_topic !== 3/);
  assert.doesNotMatch(repository, /overridePath|dailyTextOverrides/);
});
