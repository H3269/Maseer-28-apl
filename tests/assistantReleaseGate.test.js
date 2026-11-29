import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const journeyUi = await readFile(new URL('../src/features/journey/JourneyScreens.jsx', import.meta.url), 'utf8');
const assistantUi = await readFile(new URL('../src/features/assistant/AssessmentAssistant.jsx', import.meta.url), 'utf8');
const legacyDailyAssistantUi = await readFile(new URL('../src/features/assistant/DailyExerciseAssistant.jsx', import.meta.url), 'utf8');
const engine = await readFile(new URL('../src/features/assistant/assessmentEngine.js', import.meta.url), 'utf8');
const turnEngine = await readFile(new URL('../src/features/assistant/assistantTurnEngine.js', import.meta.url), 'utf8');
const knowledgeGateway = await readFile(new URL('../src/features/assistant/knowledgeGateway.js', import.meta.url), 'utf8');
const topicRegistry = JSON.parse(await readFile(new URL('../public/assistant/knowledge/topics.v1.json', import.meta.url), 'utf8'));
const catalogSchema = JSON.parse(await readFile(new URL('../public/assistant/schemas/knowledge-catalog.v1.schema.json', import.meta.url), 'utf8'));
const knowledgeCatalog = JSON.parse(await readFile(new URL('../public/assistant/knowledge/items.v1.json', import.meta.url), 'utf8'));
const publishWorkflow = await readFile(new URL('../.github/workflows/publish-tested-version.yml', import.meta.url), 'utf8');
const integrityRunner = await readFile(new URL('../scripts/run-integrity-gates.mjs', import.meta.url), 'utf8');


test('global assistant launcher is mounted across navigable screens, including support', async () => {
  const appUi = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const launcherUi = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
  const readerUi = await readFile(new URL('../src/features/library/Reader.jsx', import.meta.url), 'utf8');
  const supportStart = journeyUi.indexOf('export function Support');
  const supportEnd = journeyUi.indexOf('function reflectionValues', supportStart);
  assert.ok(supportStart >= 0 && supportEnd > supportStart, 'support screen source must be identifiable');
  const supportUi = journeyUi.slice(supportStart, supportEnd);

  assert.match(appUi, /const GlobalAssistantLauncher = lazy\(\(\) => import\(['"]\.\/features\/assistant\/GlobalAssistantLauncher\.jsx['"]\)\)/, 'assistant launcher must remain lazy-loaded');
  assert.match(appUi, /loadGlobalAssistantLauncher\(\)\.then\(\(\) => \{/);
  assert.match(appUi, /setAssistantLauncherLoaded\(true\)/);
  assert.match(appUi, /const assistantVisible = navVisible \|\| \['home', 'howWorks', 'about', 'profile', 'pathSetup', 'assessment'\]\.includes\(screen\)/, 'onboarding pages must expose the page assistant before assessment is complete');
  assert.match(appUi, /visible=\{assistantVisible\}/);
  assert.match(appUi, /if \(!content\) return undefined;/, 'assistant chunk may load once core content is ready, before onboarding completes');
  assert.match(appUi, /\{assistantVisible && assistantLauncherLoaded && <Suspense fallback=\{null\}><GlobalAssistantLauncher/);
  assert.doesNotMatch(appUi, /onPointerDown=\{\(\) => \{ void loadGlobalAssistantLauncher/);
  assert.match(appUi, /<GlobalAssistantLauncher/);
  assert.doesNotMatch(appUi, /className="globalAssistantLauncher"/, 'App must not render a second, non-draggable assistant button');
  assert.doesNotMatch(appUi, /hideLauncher|externalLauncherRef|assistantLauncherButtonRef|assistantOpenRequest/);
  assert.ok(appUi.indexOf('<GlobalAssistantLauncher') > appUi.indexOf('assistantVisible && assistantLauncherLoaded'), 'the visible draggable launcher must be owned by the assistant component');
  assert.match(appUi, /dailyContext=\{screen === 'day'/);
  assert.match(appUi, /libraryContext=\{screen === 'books'/);
  assert.doesNotMatch(appUi, /DailyExerciseAssistant/);
  assert.doesNotMatch(legacyDailyAssistantUi, /<textarea|onSubmit=\{send\}|makeDailyExerciseGuidanceTurn/);
  assert.doesNotMatch(readerUi, /GlobalAssistantLauncher/);
  assert.match(appUi, /screen === 'bookReader' && readerState/);
  assert.match(appUi, /<Reader book=/, 'reader must remain rendered inside its lazy-loaded Suspense boundary');
  assert.doesNotMatch(launcherUi, /support:\s*'پشتیبانی'/, 'launcher must not reintroduce screen-context helper labels');
  assert.doesNotMatch(launcherUi, /<textarea/);
  assert.match(launcherUi, /activePromptGroups\.some/);
  assert.match(launcherUi, /selectedPreparedQuestion/);
  assert.match(launcherUi, /هنوز سؤال آماده‌ای برای این بخش ثبت نشده است/);
  assert.doesNotMatch(launcherUi, /isDailyExercise/, 'assistant launcher must not reference removed daily-context state');
  assert.match(launcherUi, /className=\{\`globalAssistantLauncher/);
  assert.match(launcherUi, /aria-label="باز کردن دستیار مسیر۲۸"/);
  assert.match(launcherUi, /onPointerDown=\{canMoveLauncher \? startLauncherDrag : undefined\}/);
  assert.match(launcherUi, /onPointerMove=\{canMoveLauncher \? moveLauncher : undefined\}/);
  assert.match(launcherUi, /onTouchStart=\{canMoveLauncher \? startLauncherTouch : undefined\}/, 'mobile touch input must have a drag fallback');
  assert.match(launcherUi, /onTouchMove=\{canMoveLauncher \? moveLauncherTouch : undefined\}/);
  assert.match(launcherUi, /onTouchEnd=\{canMoveLauncher \? finishLauncherTouch : undefined\}/);
  assert.match(launcherUi, /function beginLauncherDrag\(/);
  assert.match(launcherUi, /function updateLauncherDrag\(/);
  assert.match(launcherUi, /path28-assistant-launcher-position-v1/);
  assert.match(launcherUi, /globalAssistantLauncherPositioned/);
  assert.match(launcherUi, /Math\.hypot\(deltaX, deltaY\) < 6/);
  assert.match(launcherUi, /drag\.lastPosition = \{ x: Math\.max\(8, x\), y: Math\.max\(8, y\) \}/);
  assert.match(launcherUi, /const canMoveLauncher = screen !== 'bookReader'/, 'dragging must be enabled on every screen where the launcher is rendered');
  assert.match(launcherUi, /if \(!visible \|\| screen === 'bookReader'\) return null/);
  assert.doesNotMatch(supportUi, /AssessmentAssistant|حریم خصوصی|بازیابی فایل پشتیبان|دستیار آزمایشی/);
});

test('eligible page guides include shared page-purpose, action, navigation, and app-feature prompts', async () => {
  const launcherUi = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
  assert.match(launcherUi, /pageGroups \? \[\.\.\.pageGroups, \.\.\.PAGE_ASSISTANT_PROMPT_GROUPS\]/);
  assert.match(launcherUi, /screen === 'day' \? \[\] : \(/);
  assert.match(launcherUi, /if \(!visible \|\| screen === 'bookReader'\) return null/);
});

test('assistant runtime does not claim clinical validation or diagnostic capability', () => {
  assert.match(engine, /diagnostic_use:\s*false/);
  assert.match(engine, /validated_screening_tool:\s*false/);
  assert.match(engine, /safety_triage_validated:\s*false/);
  assert.match(engine, /cloud_processing:\s*false/);
});

test('production publication does not depend on review metadata', () => {
  assert.doesNotMatch(publishWorkflow, /assert:production-content/);
  assert.doesNotMatch(publishWorkflow, /expert approval|specialist approval|reviewer approval/i);
  assert.doesNotMatch(publishWorkflow, /validate-content\.yml|assert-validation-run\.mjs/);
  assert.match(publishWorkflow, /npm run verify:integrity/);
  assert.match(publishWorkflow, /npm run build -- --base=\/Maseer28-V1\//);
  assert.match(publishWorkflow, /npm run test:browser/);
  assert.match(publishWorkflow, /npm ci/);
  assert.match(integrityRunner, /args: \['test'\]/);
  assert.match(integrityRunner, /args: \['run', 'validate:content'\]/);
  assert.match(integrityRunner, /args: \['run', 'validate:assistant-topics'\]/);
  assert.match(integrityRunner, /args: \['run', 'audit:content-quality'\]/);
  assert.match(publishWorkflow, /npm run prepare:production/);
});

test('assistant conversation remains in-memory only in this prototype', () => {
  assert.doesNotMatch(assistantUi, /localStorage|sessionStorage|indexedDB|fetch\s*\(|XMLHttpRequest/);
  assert.doesNotMatch(engine, /localStorage|sessionStorage|indexedDB|fetch\s*\(|XMLHttpRequest/);
});


test('new orchestration and retrieval modules remain local-only', () => {
  for (const source of [turnEngine, knowledgeGateway]) {
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|fetch\s*\(|XMLHttpRequest/);
  }
});


test('source-linked knowledge catalog is active without an approval manifest', () => {
  assert.equal(knowledgeCatalog.status, 'active');
  assert.deepEqual(knowledgeCatalog.items, []);
  assert.match(knowledgeGateway, /retrieveKnowledge/);
  assert.match(knowledgeGateway, /retrieveKnowledge/);
});

test('knowledge catalog schema points to the non-approval item schema', () => {
  assert.equal(catalogSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(catalogSchema.additionalProperties, false);
  assert.ok(catalogSchema.properties.items.items.$ref.endsWith('knowledge-item.v1.schema.json'));
});

test('knowledge UI displays source attribution without reviewer attribution', () => {
  assert.match(assistantUi, /knowledgeResponse\.results\.map/);
  assert.match(assistantUi, /item\.source\.source_id/);
  assert.match(assistantUi, /item\.source\.locator/);
  assert.doesNotMatch(assistantUi, /item\.approval|reviewer_role|review_record_id/);
});

test('assistant uses one chat surface with the composer send action inside and end action outside', () => {
  assert.match(assistantUi, /className="assistantChatShell"/);
  assert.match(assistantUi, /className="assistantTranscript"/);
  assert.match(assistantUi, /className="assistantComposer"/);
  assert.match(assistantUi, /assistantSendButton/);
  assert.match(assistantUi, /onClick=\{stop\}>پایان گفتگو/);
  assert.doesNotMatch(assistantUi, /پایان و پاک‌کردن گفتگو|بستن و پاک‌کردن گفتگو/);
  assert.match(assistantUi, /scrollIntoView/);
});

test('assistant launcher and bottom navigation use glass surfaces without changing navigation icon markup', async () => {
  const css = await readFile(new URL('../src/styles/original-v72.css', import.meta.url), 'utf8');
  const journey = await readFile(new URL('../src/features/journey/JourneyScreens.jsx', import.meta.url), 'utf8');
  assert.ok(css.includes('html body .app .globalAssistantLauncher {') && css.includes('backdrop-filter: blur(15px) saturate(155%);'));
  assert.ok(css.includes('html body .app .appBottomDock .bottomNav {') && css.includes('backdrop-filter: blur(18px) saturate(165%);'));
  assert.ok(journey.includes('<span className="navIcon"><NavIcon name="home" /></span>'));
  assert.ok(journey.includes('<span className="navIcon"><NavIcon name="archive" /></span>'));
});

test('assistant chat styling distinguishes speaker bubbles and keeps composer integrated', async () => {
  const css = await readFile(new URL('../src/styles/original-v72.css', import.meta.url), 'utf8');
  assert.match(css, /\.assistantChatShell\s*\{/);
  assert.match(css, /\.assistantMessage\s*\{/);
  assert.match(css, /\.userMessage\s*\{/);
  assert.match(css, /\.assistantComposer\s*\{/);
  assert.match(css, /\.assistantSendButton\s*\{/);
});



test('global digit localization is installed at the app root without changing editable input values', async () => {
  const mainEntry = await readFile(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const digitDisplay = await readFile(new URL('../src/shared/persianDigitDisplay.js', import.meta.url), 'utf8');
  assert.match(mainEntry, /installPersianDigitDisplay\(appRoot\)/);
  assert.match(digitDisplay, /characterData:\s*true/);
  assert.match(digitDisplay, /attributeFilter:\s*\['placeholder', 'title', 'aria-label', 'aria-valuetext', 'alt'\]/);
  assert.match(digitDisplay, /textarea, input/);
});

test('global assistant conversation is one right-to-left transcript', async () => {
  const launcher = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
  const transcript = await readFile(new URL('../src/features/assistant/AssistantTranscript.jsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/styles/original-v72.css', import.meta.url), 'utf8');
  assert.equal((launcher.match(/className="assistantChatShell globalAssistantChat"/g) || []).length, 1);
  assert.match(launcher, /<AssistantTranscript messages=\{messages\}/);
  assert.match(transcript, /className="assistantTranscript" dir="rtl"/);
  // Every page uses the fixed question picker; no typing field remains.
  assert.match(launcher, /className="assistantComposer libraryAssistantGuidedComposer"/);
  assert.match(launcher, /<form[^>]*dir="rtl"[^>]*onSubmit=\{send\}/);
  assert.match(launcher, /libraryAssistantPromptRow/);
  assert.doesNotMatch(launcher, /<textarea/);
  assert.match(launcher, /PAGE_ASSISTANT_PROMPT_GROUPS/);
  assert.match(css, /\.globalAssistantChat \.assistantMessage,\s*\.globalAssistantChat \.userMessage\s*\{[^}]*align-self:\s*flex-start/);
  assert.match(css, /direction:\s*rtl !important;\s*text-align:\s*right !important;/);
  assert.match(css, /\.globalAssistantChat \.assistantMessage,\s*\.globalAssistantChat \.userMessage\s*\{[^}]*background:\s*transparent !important;[^}]*box-shadow:\s*none !important;/);
});

test('V1 test deployment is main-only, test-mode, and separate from manual Telegram release', async () => {
  const journeyStore = await readFile(new URL('../src/features/journey/journeyStore.js', import.meta.url), 'utf8');
  const testDeployWorkflow = await readFile(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  assert.match(testDeployWorkflow, /on:\s+push:\s+branches: \[main\]/, 'the browser preview deploys automatically only from main');
  assert.doesNotMatch(testDeployWorkflow, /^\s+pull_request:/m, 'pull requests must not deploy the public test preview');
  assert.match(testDeployWorkflow, /run: npm run verify:integrity/, 'all integrity checks must pass before the preview is built');
  assert.match(testDeployWorkflow, /run: npm run test:browser/, 'all browser regressions must pass before the preview is deployed');
  assert.match(testDeployWorkflow, /npm run build -- --base=\/Maseer28-V1\//, 'the preview uses the repository Pages base path');
  assert.match(testDeployWorkflow, /TEST_MODE=true|test defaults|TEST_MODE:\\s*true/i, 'the deployment remains a test build');
  assert.doesNotMatch(testDeployWorkflow, /prepare-production-build|telegram-site|TELEGRAM_BOT_TOKEN|publish-tested-version/, 'the preview workflow must not prepare or publish a production Telegram build');
  assert.match(publishWorkflow, /on:\s+pull_request:\s+branches: \[main\][\s\S]*?workflow_dispatch:/, 'pull requests may validate but cannot publish');
  assert.match(publishWorkflow, /github\.event_name == 'workflow_dispatch'[\s\S]*?inputs\.publish == 'publish'[\s\S]*?github\.ref == 'refs\/heads\/main'/, 'Telegram publishing remains manual and main-only');
  assert.doesNotMatch(publishWorkflow, /^\s+push:/m, 'Telegram publication must never run automatically on push');
  assert.match(journeyStore, /TEST_MODE:\s*true/);
  assert.match(journeyStore, /TIME_LOCK_ENABLED:\s*false/);
});


test('free-form assessment assistant stays disconnected; all three hosts use the prepared-question launcher', async () => {
  const appUi = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const launcherUi = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
  const mainEntry = await readFile(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const productionPrep = await readFile(new URL('../scripts/prepare-production-build.mjs', import.meta.url), 'utf8');

  // The free-form assessment component and its engine remain in the repository,
  // but must never be imported or mounted by the current main-branch app.
  assert.doesNotMatch(appUi, /AssessmentAssistant|assessmentEngine/);
  assert.doesNotMatch(journeyUi, /AssessmentAssistant|assessmentEngine/);
  assert.doesNotMatch(appUi, /DailyExerciseAssistant/);
  assert.doesNotMatch(launcherUi, /<textarea|<input|contentEditable/);

  // The only active assistant composer is a picker of pre-authored questions.
  assert.match(launcherUi, /find\(\(question\) => question\.value === message\)/);
  assert.match(launcherUi, /if \(!selectedPreparedQuestion\)/);
  assert.match(launcherUi, /این دستیار فقط از فهرست سؤال‌های آماده همین بخش پاسخ می‌دهد/);

  // Test and production builds share the same assistant UI. Production prep may
  // change journey timing/base-path flags, never assistant visibility or mode.
  assert.match(publishWorkflow, /npm run build -- --base=\/Maseer28-V1\//);
  assert.match(publishWorkflow, /npm run prepare:production/);
  assert.match(publishWorkflow, /npm run build/);
  assert.doesNotMatch(productionPrep, /VITE_ENABLE_EXPERIMENTAL_ASSISTANT|assistantVisible|AssessmentAssistant/);
  assert.doesNotMatch(appUi, /VITE_ENABLE_EXPERIMENTAL_ASSISTANT/);

  // Bale's User-Agent branch is presentation-only; it must not select another
  // assistant component or enable a free-text conversation mode.
  assert.match(mainEntry, /\/bale\/i\.test\(navigator\.userAgent/);
  assert.match(mainEntry, /classList\.add\('bale-webview'\)/);
  assert.doesNotMatch(mainEntry, /AssessmentAssistant|GlobalAssistantLauncher|VITE_ENABLE_EXPERIMENTAL_ASSISTANT/);
});


test('assistant speaker icon stays compact, uses a soft gold sparkle, and reflects active response state', async () => {
  const transcript = await readFile(new URL('../src/features/assistant/AssistantTranscript.jsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/styles/original-v72.css', import.meta.url), 'utf8');
  const motion = await readFile(new URL('../src/styles/soft-motion.css', import.meta.url), 'utf8');
  assert.match(transcript, /data-assistant-state=\{item\.role === 'assistant' && index === messages\.length - 1/);
  assert.match(transcript, /M12 2\.8 14\.25 9\.75 21\.2 12/);
  assert.match(css, /color: #C49A42 !important/);
  assert.match(css, /\.globalAssistantChat \.globalAssistantSpeakerIcon svg \{[^}]*width: 1em;[^}]*height: 1em;/);
  assert.match(motion, /@keyframes m28AssistantIconBreath/);
  assert.match(motion, /data-assistant-state="thinking"/);
  assert.match(motion, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?animation: none !important/);
});


test('prepared assistant answers reveal word by word and the gold speaker icon breathes only until reveal completes', async () => {
  const launcher = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
  const typewriter = await readFile(new URL('../src/features/assistant/useAssistantTypewriter.js', import.meta.url), 'utf8');
  const transcript = await readFile(new URL('../src/features/assistant/AssistantTranscript.jsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/styles/original-v72.css', import.meta.url), 'utf8');
  const motion = await readFile(new URL('../src/styles/soft-motion.css', import.meta.url), 'utf8');
  assert.match(launcher, /useAssistantTypewriter\(messages, sending\)/, 'the launcher must delegate reveal lifecycle to its dedicated hook');
  assert.match(launcher, /resetTypingProgress\(\)/, 'conversation boundaries must reset the isolated reveal state');
  assert.ok(typewriter.includes('const words = revealText.match('));
  assert.ok(typewriter.includes(String.raw`revealText.match(/\S+\s*/gu)`), 'word tokenizer must match actual whitespace-delimited words');
  assert.match(typewriter, /\}, 42\)/, 'word reveal should use a measured, non-instant pace');
  assert.match(typewriter, /return \(\) => \{\s*window\.clearInterval\(timer\);/, 'a replaced answer must cancel its previous reveal timer and detach its motion listener');
  assert.match(typewriter, /prefers-reduced-motion: reduce/, 'reduced-motion preference must skip or finish the reveal immediately');
  assert.match(typewriter, /visibleText \+= words\[visibleCount\]/, 'the reveal should append one token at a time without rebuilding the entire prefix');
  assert.match(typewriter, /resetTypingProgress: \(\) => setTypingProgress\(null\)/, 'the hook must expose a controlled reset for new turns and context changes');
  assert.match(transcript, /isLatestAssistantTyping \? 'typing' : 'idle'/);
  assert.match(transcript, /item\.dailySafetyReminder && !isLatestAssistantTyping && \(/, 'safety reminders must appear only after the latest answer reveal completes');
  assert.match(transcript, /revealNotInitialized/, 'a new answer must not flash in full before its reveal state is initialized');
  assert.match(css, /color: #C49A42 !important/);
  assert.match(motion, /data-assistant-state="typing"/);
  assert.match(motion, /data-assistant-state="idle"[\s\S]*?animation: none/);
});


test('v1 keeps every generative assistant runtime fail-closed while prepared questions remain active', async () => {
  const localModel = await readFile(new URL('../src/features/assistant/localNeuralAssistant.js', import.meta.url), 'utf8');
  const localClient = await readFile(new URL('../src/features/assistant/localNeuralModelClient.js', import.meta.url), 'utf8');
  const worker = await readFile(new URL('../workers/assistant-api/src/index.js', import.meta.url), 'utf8');
  const workerConfig = await readFile(new URL('../workers/assistant-api/wrangler.toml', import.meta.url), 'utf8');
  const launcherUi = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');

  assert.match(localModel, /export function shouldUseLocalNeuralModel\(\)\s*\{\s*return false;/);
  assert.match(localModel, /export function isLocalModelInstallCommand\(\)\s*\{\s*return false;/);
  assert.match(localClient, /export async function requestLocalNeuralModel\(\)\s*\{\s*throw disabledError\(\);/);
  assert.match(worker, /assistantEnabled:\s*false/);
  assert.match(worker, /providerConfigured:\s*false/);
  assert.match(worker, /assistant_not_configured/);
  assert.match(workerConfig, /^workers_dev\s*=\s*false$/m);
  assert.match(launcherUi, /این دستیار فقط از فهرست سؤال‌های آماده همین بخش پاسخ می‌دهد/);
});
