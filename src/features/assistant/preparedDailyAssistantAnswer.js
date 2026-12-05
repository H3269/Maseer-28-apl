import { buildSharedDailyAssistantAnswerFromDailyContent } from './sharedDailyAssistantEngine.js';

/**
 * Single entry point for prepared daily answers.
 * T01 keeps its approved guide-data adapter; every topic delegates the final
 * response body to the shared daily-answer renderer.
 */
export function buildPreparedDailyAssistantAnswer({
  topicId,
  topicName,
  day,
  message,
  relationshipSafetyResponse = '',
  dailyContent,
} = {}) {
  const source = dailyContent && typeof dailyContent === 'object'
    ? {
      ...dailyContent,
      relationship_safety_gate_restriction: dailyContent.relationship_safety_gate_restriction === true
        || relationshipSafetyResponse === 'unsafe',
    }
    : dailyContent;
  return buildSharedDailyAssistantAnswerFromDailyContent({
    topicId,
    topicName,
    day,
    message,
    dailyContent: source,
  });
}
