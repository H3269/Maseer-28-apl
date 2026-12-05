import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const serviceWorker = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const repository = await readFile(new URL('../src/features/content/runtimeContentRepository.js', import.meta.url), 'utf8');
const viteConfig = await readFile(new URL('../vite.config.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const floatingAssistantLauncher = await readFile(new URL('../src/features/assistant/GlobalAssistantLauncher.jsx', import.meta.url), 'utf8');
const libraryManifest = JSON.parse(await readFile(new URL('../public/content/library.seed.json', import.meta.url), 'utf8'));
const contentApi = await readFile(new URL('../src/features/content/contentApi.js', import.meta.url), 'utf8');
const upgradeScreen = await readFile(new URL('../src/features/access/UpgradeScreen.jsx', import.meta.url), 'utf8');
const buildContentAudit = await readFile(new URL('../scripts/audit-build-protected-content.mjs', import.meta.url), 'utf8');
const nativeVault = await readFile(new URL('../android-native/src/main/java/ir/maseer28/mobile/Path28OfflineVaultPlugin.java', import.meta.url), 'utf8');

test('offline hydration caches only 34 free topic preview shards and five book previews', () => {
  assert.ok(serviceWorker.includes('!Array.isArray(index?.topics) || index.topics.length !== 34'));
  assert.ok(serviceWorker.includes("topic?.basePath || ''"));
  assert.ok(serviceWorker.includes('topicPaths.length !== 34'));
  assert.ok(serviceWorker.includes('expectedTopicFiles: 34'));
  assert.ok(serviceWorker.includes("content\\/free-preview\\/books\\/book[1-5]"));
  assert.doesNotMatch(serviceWorker, /overridePath/);
  assert.equal(serviceWorker.includes('content/books/'), false);
  assert.ok(serviceWorker.includes('OFFLINE_ASSET_MANIFEST'));
  assert.ok(serviceWorker.includes('assetManifest?.schema !== 2'));
  assert.ok(serviceWorker.includes('previousState?.schema === 4'));
  assert.ok(serviceWorker.includes('state?.schema !== 4'));
  assert.ok(serviceWorker.includes('requestedFiles) < 50'));
  assert.ok(serviceWorker.includes('requiredPaths.length >= 50'));
  assert.ok(serviceWorker.includes('if (failedFiles === 0 && missingAfterWrite.length === 0'));
  assert.ok(serviceWorker.includes('const ready = await isOfflineCacheComplete(state).catch(() => false);'));
  assert.ok(serviceWorker.includes('if (!ready && self.navigator.onLine !== false) prefetchOfflineContent().catch(() => {});'));
  assert.ok(serviceWorker.includes("topicPaths.push('content/runtime-v1/' + topic.basePath)"));
  assert.ok(serviceWorker.includes("bookPaths.push(book.file, book.cover, book.libraryCover)"));
  assert.ok(serviceWorker.includes('path28-public-content-v5'));
  assert.ok(serviceWorker.includes('path28-public-shell-v5'));
  assert.match(serviceWorker, /path28-\(\?:public-\(\?:shell\|content\)\|offline-prefetch\)-v\[1234\]/);
});

test('Vite never copies full source content into public build output', () => {
  assert.ok(viteConfig.includes('publicDir: false'));
  assert.ok(viteConfig.includes('function safePublicAssets()'));
  assert.ok(viteConfig.includes('PRIVATE_PUBLIC_FILES'));
  assert.ok(viteConfig.includes('content/path-content.json'));
  assert.ok(viteConfig.includes('content/daily-text-overrides.v1.json'));
  assert.ok(viteConfig.includes('content/books/'));
  assert.ok(viteConfig.includes("'assistant/'"));
  assert.ok(viteConfig.includes("'/public/assistant/'"));
  assert.ok(viteConfig.includes('/public/assistant/knowledge/topics.v1.json'));
  assert.ok(viteConfig.includes('/public/assistant/knowledge/subtopics.v1.json'));
  assert.ok(libraryManifest.books.every((book) => String(book.file).startsWith('content/free-preview/books/book') && String(book.file).endsWith('.json')));
  assert.doesNotMatch(viteConfig, /topic\.overridePath/);
});

test('offline manifests point to free book previews, never full book sources', () => {
  assert.ok(viteConfig.includes('book.file'));
  assert.ok(viteConfig.includes('path28-offline-paid-assets-v4'));
  assert.equal(libraryManifest.revision, '2026-12-01-secure-content-v2');
  assert.ok(serviceWorker.includes("new URL('content/library.seed.json', APP_SCOPE)"));
  assert.equal(serviceWorker.includes('content/books/'), false);
});

test('offline cache excludes private user data and cross-origin resources', () => {
  assert.ok(serviceWorker.includes('url.origin === APP_SCOPE.origin'));
  assert.ok(serviceWorker.includes('api|auth|account|profile|user-data'));
  assert.ok(serviceWorker.includes('/private|no-store/i'));
  assert.doesNotMatch(serviceWorker, /localStorage|indexedDB|Authorization|credentials: 'include'/i);
});

test('content API responses bypass service-worker offline caching', () => {
  assert.ok(contentApi.includes("cache: 'no-store'"));
  assert.ok(contentApi.includes("credentials: 'omit'"));
  assert.ok(serviceWorker.includes("if (/^(api|auth|account|profile|user-data)(\\/|$)/i.test(relative)) return null;"));
});

test('runtime content repository validates preview index and keeps bounded fetch retries', () => {
  assert.ok(repository.includes('new AbortController()'));
  assert.ok(repository.includes('timeoutMs = 8000'));
  assert.ok(repository.includes('setTimeout(() => controller.abort(), timeoutMs)'));
  assert.ok(repository.includes('return await response.json();'));
  assert.ok(repository.includes('attempt <= retries'));
  assert.ok(repository.includes('index.access_policy_version !== 2'));
  assert.ok(repository.includes('index.free_days_per_topic !== 3'));
  assert.doesNotMatch(repository, /overridePath|dailyTextOverrides/);
  assert.doesNotMatch(app, /content\/path-content\.json|daily-text-overrides\.v1\.json/);
  assert.ok(app.includes('setStartupAttempt((attempt) => attempt + 1)'));
  assert.ok(app.includes("window.addEventListener('online', retryWhenOnline)"));
  assert.doesNotMatch(app, /fetchJsonWithTimeout/);
});

test('secondary screens warm independently while the real draggable assistant launcher stays in the app shell', () => {
  assert.ok(app.includes('loadLibraryPage()'));
  assert.ok(app.includes('loadReader()'));
  assert.ok(app.includes("import GlobalAssistantLauncher from './features/assistant/GlobalAssistantLauncher.jsx'"));
  assert.ok(app.includes('assistantVisible && <GlobalAssistantLauncher'));
  assert.doesNotMatch(app, /loadGlobalAssistantLauncher|assistantLauncherLoaded/);
  assert.ok(floatingAssistantLauncher.includes("import('./GlobalAssistantDialog.jsx')"));
  assert.ok(floatingAssistantLauncher.includes('onClick={handleLauncherClick}'));
  assert.ok(floatingAssistantLauncher.includes('globalAssistantLauncherDraggable'));
  assert.ok(floatingAssistantLauncher.includes('onPointerDown={startLauncherDrag}'));
  assert.ok(floatingAssistantLauncher.includes('onTouchStart={startLauncherTouch}'));
});

test('service worker source parses as valid JavaScript', () => {
  execFileSync(process.execPath, ['--check', fileURLToPath(new URL('../public/sw.js', import.meta.url))]);
});


test('verified Android entitlement unlocks all paid resources before the full offline catalogue sync finishes', () => {
  assert.match(app, /function hasFullCatalogAccess\(\)\s*\{\s*return isFullAccessEntitlement\(accessSnapshot\.entitlement\)/);
  assert.doesNotMatch(app, /function hasFullCatalogAccess\(\)[\s\S]{0,500}offline_catalog_ready_v2/);
  assert.doesNotMatch(contentApi, /offline_paid_catalog_not_ready/);
  assert.match(contentApi, /verified_android_entitlement_required/);
  assert.match(upgradeScreen, /دسترسی کامل به همه امکانات همین حالا فعال شد/);
  assert.match(upgradeScreen, /اگر برنامه بسته شود، آماده‌سازی در اجرای بعدی ادامه می‌یابد/);
});

test('Android offline catalogue sync yields between records and accepts Base64-expanded vault envelopes', () => {
  assert.ok(contentApi.includes('await new Promise((resolve) => setTimeout(resolve, 35))'));
  assert.ok(contentApi.includes('let activePremiumCatalogSync = null'));
  assert.ok(contentApi.includes('validateOfflineContentKeyEnvelope'));
  assert.ok(contentApi.includes('contentKeyFingerprint'));
  assert.ok(contentApi.includes('offline_sync_retry_deferred'));
  assert.ok(contentApi.includes('export function isPremiumCatalogSyncRunning()'));
  assert.ok(contentApi.includes('active.listeners.add(onProgress)'));
  assert.ok(app.includes('syncPremiumCatalogOffline({'));
  assert.ok(app.includes('Offline catalogue recovery did not complete'));
  assert.ok(upgradeScreen.includes('syncPremiumCatalogOffline({'));
  assert.ok(upgradeScreen.includes('autoSyncStartedRef.current = true'));
  assert.ok(buildContentAudit.includes('global 10 percent allocation'));
  assert.ok(buildContentAudit.includes('index.free_book_page_limits[bookId]'));
  assert.doesNotMatch(buildContentAudit, /Math\.ceil\(preview\.access\.totalPages \* 0\.1\)/);
  assert.ok(nativeVault.includes('MAX_PLAINTEXT_BYTES = 2 * 1024 * 1024'));
  assert.ok(nativeVault.includes('MAX_ENCRYPTED_BYTES = MAX_PLAINTEXT_BYTES + 16'));
  assert.ok(nativeVault.includes('MAX_RECORD_FILE_BYTES = 3 * 1024 * 1024'));
  assert.ok(nativeVault.includes('file.length() > MAX_RECORD_FILE_BYTES'));
  assert.ok(nativeVault.includes('bundleEncrypted.length > MAX_ENCRYPTED_BYTES'));
});
