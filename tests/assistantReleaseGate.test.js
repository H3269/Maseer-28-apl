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
const browserWorkflow = await readFile(new URL('../.github/workflows/browser-regression.yml', import.meta.url), 'utf8');
const androidWorkflow = await readFile(new URL('../.github/workflows/android-debug-apk.yml', import.meta.url), 'utf8');


test('global assistant launcher is mounted across navigable screens, including support', async () => {
  const appUi = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const launcherUi = await readFile(new URL('../src/features/assistant/GlobalAssistantDialog.jsx', import.meta.url), 'utf8');
  const floatingLauncherUi = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
  const readerUi = await readFile(new URL('../src/features/library/Reader.jsx', import.meta.url), 'utf8');
  const supportStart = journeyUi.indexOf('export function Support');
  const supportEnd = journeyUi.indexOf('function reflectionValues', supportStart);
  assert.ok(supportStart >= 0 && supportEnd > supportStart, 'support screen source must be identifiable');
  const supportUi = journeyUi.slice(supportStart, supportEnd);

  assert.match(appUi, /import GlobalAssistantLauncher from ['"]\.\/features\/assistant\/GlobalAssistantLauncher\.jsx['"]/);
  assert.doesNotMatch(appUi, /GlobalAssistantDialog|loadGlobalAssistantLauncher|assistantLauncherLoaded/);
  assert.match(appUi, /const assistantVisible = navVisible \|\| \['home', 'howWorks', 'about', 'profile', 'pathSetup', 'assessment'\]\.includes\(screen\)/);
  assert.match(appUi, /\{assistantVisible && <GlobalAssistantLauncher/);
  assert.match(appUi, /\{onboardingComplete && <GlobalAssistantLauncher/);
  assert.match(appUi, /if \(screen === 'bookReader' && readerState\)[\s\S]*?<GlobalAssistantLauncher/);
  assert.match(floatingLauncherUi, /import\('\.\/GlobalAssistantDialog\.jsx'\)/, 'the heavy dialog is imported only after launcher activation');
  assert.match(floatingLauncherUi, /onClick=\{handleLauncherClick\}/);
  assert.match(floatingLauncherUi, /initialOpen=\{true\}/, 'the lazily mounted dialog must open on its first mount');
  assert.doesNotMatch(floatingLauncherUi, /openRequestId/, 'the obsolete request-id handshake must not return');
  assert.match(floatingLauncherUi, /setAssistantDialog\(\(\) => module\.default\);[\s\S]*?setDialogOpen\(true\)/, 'the first activation must mount and open the lazy dialog');
  assert.match(floatingLauncherUi, /externalLauncherRef=\{launcherRef\}/);
  assert.match(floatingLauncherUi, /className=\{\x60globalAssistantLauncher/);
  assert.match(floatingLauncherUi, /aria-label="باز کردن دستیار مسیر۲۸"/);
  assert.match(floatingLauncherUi, /onPointerDown=\{startLauncherDrag\}/);
  assert.match(floatingLauncherUi, /onPointerMove=\{moveLauncher\}/);
  assert.match(floatingLauncherUi, /onTouchStart=\{startLauncherTouch\}/);
  assert.match(floatingLauncherUi, /onTouchMove=\{moveLauncherTouch\}/);
  assert.match(floatingLauncherUi, /onTouchEnd=\{finishLauncherTouch\}/);
  assert.match(floatingLauncherUi, /function beginLauncherDrag\(/);
  assert.match(floatingLauncherUi, /function updateLauncherDrag\(/);
  assert.match(floatingLauncherUi, /path28-assistant-launcher-position-v1/);
  assert.match(floatingLauncherUi, /globalAssistantLauncherPositioned/);
  assert.match(floatingLauncherUi, /Math\.hypot\(deltaX, deltaY\) < 6/);
  assert.match(floatingLauncherUi, /drag\.lastPosition = \{ x: Math\.max\(8, x\), y: Math\.max\(8, y\) \}/);
  assert.match(floatingLauncherUi, /if \(!visible \|\| screen === 'bookReader'\) return null/);
  assert.doesNotMatch(launcherUi, /support:\s*'پشتیبانی'/, 'dialog must not reintroduce screen-context helper labels');
  assert.doesNotMatch(launcherUi, /<textarea/);
  assert.match(launcherUi, /activePromptGroups\.some/);
  assert.match(launcherUi, /selectedPreparedQuestion/);
  assert.match(launcherUi, /هنوز سؤال آماده‌ای برای این بخش ثبت نشده است/);
  assert.doesNotMatch(launcherUi, /isDailyExercise/, 'dialog must not reference removed daily-context state');
  assert.doesNotMatch(appUi, /hideLauncher|externalLauncherRef|assistantLauncherButtonRef/);
  assert.ok(appUi.lastIndexOf('<GlobalAssistantLauncher') > appUi.indexOf('assistantVisible && <GlobalAssistantLauncher'));
  assert.match(appUi, /dailyContext=\{screen === 'day'/);
  assert.match(appUi, /libraryContext=\{screen === 'books'/);
  assert.doesNotMatch(appUi, /DailyExerciseAssistant/);
  assert.doesNotMatch(legacyDailyAssistantUi, /<textarea|onSubmit=\{send\}|makeDailyExerciseGuidanceTurn/);
  assert.doesNotMatch(readerUi, /GlobalAssistantLauncher/);
  assert.match(appUi, /screen === 'bookReader' && readerState/);
  assert.match(appUi, /<Reader book=/, 'reader must remain rendered inside its lazy-loaded Suspense boundary');
  assert.doesNotMatch(supportUi, /AssessmentAssistant|حریم خصوصی|بازیابی فایل پشتیبان|دستیار آزمایشی/);
});

test('eligible page guides include shared page-purpose, action, navigation, and app-feature prompts', async () => {
  const launcherUi = await readFile(new URL('../src/features/assistant/GlobalAssistantDialog.jsx', import.meta.url), 'utf8');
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

test('Android CI validates changes without publishing to external destinations', () => {
  assert.match(browserWorkflow, /npm run validate:content/);
  assert.match(browserWorkflow, /npm run validate:assistant-topics/);
  assert.match(browserWorkflow, /npm test/);
  assert.match(browserWorkflow, /npm run build/);
  assert.match(browserWorkflow, /PATH28_BASE_URL=http:\/\/127\.0\.0\.1:4173\//);
  assert.doesNotMatch(browserWorkflow, /deploy-pages|telegram-site|TELEGRAM_BOT_TOKEN|publish-tested-version/);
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
  const launcher = await readFile(new URL('../src/features/assistant/GlobalAssistantDialog.jsx', import.meta.url), 'utf8');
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

test('Android repository keeps pull-request validation separate from all publication', async () => {
  const journeyStore = await readFile(new URL('../src/features/journey/journeyStore.js', import.meta.url), 'utf8');
  assert.match(browserWorkflow, /pull_request:/);
  assert.doesNotMatch(browserWorkflow, /^\s+push:/m, 'pull-request validation must not also run on push and duplicate the same CI checks');
  assert.doesNotMatch(androidWorkflow, /^\s+push:/m, 'APK validation is triggered by pull-request updates or explicit manual dispatch, without duplicate push runs');
  assert.match(androidWorkflow, /pull_request:/);
  assert.match(browserWorkflow, /run: npm test/);
  assert.match(browserWorkflow, /npm run build/);
  assert.doesNotMatch(browserWorkflow, /deploy-pages|telegram-site|publish-tested-version|Telegram publication/i);
  assert.match(journeyStore, /TEST_MODE:\s*true/);
  assert.match(journeyStore, /TIME_LOCK_ENABLED:\s*false/);
  assert.match(journeyStore, /if \(IS_ANDROID_BUILD\)[\s\S]*?APP_CONFIG\.TEST_MODE = false[\s\S]*?APP_CONFIG\.TIME_LOCK_ENABLED = true/);
});

test('free-form assessment assistant stays disconnected; all three hosts use the prepared-question launcher', async () => {
  const appUi = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const launcherUi = await readFile(new URL('../src/features/assistant/GlobalAssistantDialog.jsx', import.meta.url), 'utf8');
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
  assert.match(browserWorkflow, /npm run build/);
  assert.doesNotMatch(browserWorkflow, /deploy-pages|telegram-site|publish-tested-version/);
  assert.doesNotMatch(productionPrep, /VITE_ENABLE_EXPERIMENTAL_ASSISTANT|assistantVisible|AssessmentAssistant/);
  assert.doesNotMatch(appUi, /VITE_ENABLE_EXPERIMENTAL_ASSISTANT/);

  // The Android entry point must not select a Mini App host-specific runtime.
  assert.doesNotMatch(mainEntry, /bale-webview|Telegram\.WebApp|Bale\.WebApp/);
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
  const launcher = await readFile(new URL('../src/features/assistant/GlobalAssistantDialog.jsx', import.meta.url), 'utf8');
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


test('the app keeps every generative assistant runtime fail-closed while prepared questions remain active', async () => {
  const localModel = await readFile(new URL('../src/features/assistant/localNeuralAssistant.js', import.meta.url), 'utf8');
  const localClient = await readFile(new URL('../src/features/assistant/localNeuralModelClient.js', import.meta.url), 'utf8');
  const worker = await readFile(new URL('../workers/assistant-api/src/index.js', import.meta.url), 'utf8');
  const workerConfig = await readFile(new URL('../workers/assistant-api/wrangler.toml', import.meta.url), 'utf8');
  const launcherUi = await readFile(new URL('../src/features/assistant/GlobalAssistantDialog.jsx', import.meta.url), 'utf8');

  assert.match(localModel, /export function shouldUseLocalNeuralModel\(\)\s*\{\s*return false;/);
  assert.match(localModel, /export function isLocalModelInstallCommand\(\)\s*\{\s*return false;/);
  assert.match(localClient, /export async function requestLocalNeuralModel\(\)\s*\{\s*throw disabledError\(\);/);
  assert.match(worker, /assistantEnabled:\s*false/);
  assert.match(worker, /providerConfigured:\s*false/);
  assert.match(worker, /assistant_not_configured/);
  assert.match(workerConfig, /^workers_dev\s*=\s*false$/m);
  assert.match(launcherUi, /این دستیار فقط از فهرست سؤال‌های آماده همین بخش پاسخ می‌دهد/);
});
