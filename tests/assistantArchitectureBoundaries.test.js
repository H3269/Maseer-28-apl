import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
test('daily domain orchestration is isolated from generic page routing', async () => {
  const [pageRouter, dailyTurn] = await Promise.all([
    read('../src/features/assistant/pageAssistantTurn.js'),
    read('../src/features/assistant/dailyAssistantTurn.js'),
  ]);
  assert.match(pageRouter, /return makeDailyAssistantTurn\(/);
  assert.doesNotMatch(pageRouter, /buildPreparedDailyAssistantAnswer|makeDailyExerciseGuidanceTurn|getDailySafetyMode/);
  assert.match(dailyTurn, /resolveDailyAssistantContext\(dailyContext\)/);
  assert.match(dailyTurn, /daily_guidance_available/);
  assert.match(dailyTurn, /SAFETY_STATUSES\.has\(inputProbe\.status\)/);
});

test('the lightweight draggable launcher is bundled with the app and loads the heavy dialog only on activation', async () => {
  const launcher = await read('../src/features/assistant/GlobalAssistantLauncher.jsx');
  assert.match(launcher, /import\('\.\/GlobalAssistantDialog\.jsx'\)/);
  assert.match(launcher, /onClick=\{handleLauncherClick\}/);
  assert.match(launcher, /className=\{\x60globalAssistantLauncher/);
  assert.match(launcher, /onPointerDown=\{startLauncherDrag\}/);
  assert.match(launcher, /onTouchStart=\{startLauncherTouch\}/);
  assert.match(launcher, /globalAssistantLauncherDraggable/);
  assert.doesNotMatch(launcher, /AssistantTranscript|useAssistantTypewriter|postDailyAssistantTurn/);
});
test('launcher delegates transcript rendering and typewriter lifecycle', async () => {
  const [launcher, transcript, typewriter] = await Promise.all([
    read('../src/features/assistant/GlobalAssistantDialog.jsx'),
    read('../src/features/assistant/AssistantTranscript.jsx'),
    read('../src/features/assistant/useAssistantTypewriter.js'),
  ]);
  assert.match(launcher, /useAssistantTypewriter\(messages, sending\)/);
  assert.match(launcher, /<AssistantTranscript messages=\{messages\} sending=\{sending\}/);
  assert.match(launcher, /assistantTranscriptRef\.current/);
  assert.match(launcher, /viewport\.scrollTop = Math\.max\(0, targetTop\)/);
  assert.match(launcher, /useLayoutEffect\(\(\) => \{/);
  assert.match(launcher, /\[latestUserMessageId, latestAssistantTyping, open\]/);
  assert.match(transcript, /ref=\{assistantTranscriptRef\}/);
  assert.doesNotMatch(launcher, /\}, \[messages, open\]\);/);
  assert.match(transcript, /latestUserMessageIndex/);
  assert.match(transcript, /data-testid=\{item\.role === 'user' && index === latestUserMessageIndex \? 'latest-user-question'/);
  assert.match(transcript, /function AssistantTranscript\(\{ messages, sending, typingProgress, latestUserMessageRef, assistantTranscriptRef \}\)/);
  assert.doesNotMatch(launcher, /const words = revealText\.match\(/);
  assert.doesNotMatch(launcher, /className="assistantTranscript"/);
  assert.match(transcript, /className="assistantTranscript"/);
  assert.match(typewriter, /window\.clearInterval\(timer\)/);
  assert.match(typewriter, /resetTypingProgress/);
});
test('T31 keeps its daily catalogue available while restricting only unsafe interpersonal actions', async () => {
  const [dailyTurn, launcher, engine] = await Promise.all([
    read('../src/features/assistant/dailyAssistantTurn.js'),
    read('../src/features/assistant/GlobalAssistantDialog.jsx'),
    read('../src/features/assistant/sharedDailyAssistantEngine.js'),
  ]);
  assert.match(dailyTurn, /preparedTopicId !== 'T31'/);
  assert.match(dailyTurn, /relationship_safety_gate_restriction/);
  assert.match(launcher, /activeDailyTopicId !== 'T31' && extendedRelationshipGatePending/);
  assert.match(engine, /relationshipSafetyGateRestriction && relationshipActionQuestion/);
});
test('daily content provenance and safety presentation do not depend on animation', async () => {
  const [context, transcript] = await Promise.all([
    read('../src/features/assistant/dailyAssistantContext.js'),
    read('../src/features/assistant/AssistantTranscript.jsx'),
  ]);
  assert.match(context, /sourceExercise: source\.exercise/);
  assert.match(context, /exerciseExample: source\.exerciseExample/);
  assert.match(context, /actionExample: source\.actionExample/);
  assert.match(context, /guidanceMatchesSource/);
  assert.match(transcript, /item\.dailySafetyReminder && !isLatestAssistantTyping && \(/);
  assert.match(transcript, /revealNotInitialized/);
  assert.doesNotMatch(transcript, /dailySafetyReminder && \(!typingProgress/);
});

test('daily launcher uses the lightweight question catalogue and local free-day answers and server paid-day transport', async () => {
  const [launcher, questions, pageClient] = await Promise.all([
    read('../src/features/assistant/GlobalAssistantDialog.jsx'),
    read('../src/features/assistant/dailyAssistantQuestions.js'),
    read('../src/features/assistant/pageAssistantClient.js'),
  ]);
  assert.match(launcher, /buildFreeDailyAssistantAnswer\(/);
  assert.match(launcher, /postDailyAssistantTurn\(/);
  assert.match(launcher, /Number\(dailyContext\?\.day\) <= 3/);
  assert.match(launcher, /getDailyAssistantPromptGroups/);
  assert.doesNotMatch(launcher, /sharedDailyAssistantEngine|pageAssistantTurn\.js/);
  assert.match(launcher, /topicId: activeDailyTopicId/);
  assert.match(launcher, /dailyContent: dailyContext\?\.data/);
  assert.match(launcher, /questionId: selectedPreparedQuestion\.id/);
  assert.match(launcher, /relationshipSafetyResponse: dailyContext\?\.relationshipSafetyResponse/);
  assert.match(launcher, /relationshipSafetyResponse: dailyContext\?\.relationshipSafetyResponse/);
  assert.match(questions, /export function getDailyAssistantPromptGroups/);
  assert.match(questions, /export function getDailyAssistantQuestionById/);
  assert.doesNotMatch(pageClient, /dailyAssistantTurn|sharedDailyAssistantEngine|preparedDailyAssistantAnswer/);
});
