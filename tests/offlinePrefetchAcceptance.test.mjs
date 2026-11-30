import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const serviceWorker = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const repository = await readFile(new URL('../src/features/content/runtimeContentRepository.js', import.meta.url), 'utf8');
const viteConfig = await readFile(new URL('../vite.config.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('offline hydration targets all 34 topic base files and overlays', () => {
  assert.ok(serviceWorker.includes('!Array.isArray(index?.topics) || index.topics.length !== 34'));
  assert.ok(serviceWorker.includes("topic?.basePath || ''"));
  assert.ok(serviceWorker.includes("topic?.overridePath || ''"));
  assert.ok(serviceWorker.includes('expectedTopicFiles: 68'));
  assert.ok(serviceWorker.includes('if (topicPaths.length !== 68 || new Set(topicPaths).size !== 68) return null;'));
  assert.ok(serviceWorker.includes('OFFLINE_ASSET_MANIFEST'));
  assert.ok(serviceWorker.includes('offline-assets\\.json'));
  assert.ok(serviceWorker.includes('await storePublicResponse(await openCacheSafely(SHELL_CACHE), assetManifestUrl.href, assetManifestResponse);'));
  assert.ok(serviceWorker.includes('assetManifest.files'));
  assert.ok(serviceWorker.includes('missingAfterWrite.length === 0'));
  assert.ok(serviceWorker.includes('const targetCache = await openCacheSafely(cacheNameForOfflinePath(path));'));
  assert.ok(serviceWorker.includes('previousState?.schema === 2'));
  assert.ok(serviceWorker.includes('if (self.navigator.onLine === false)'));
  assert.ok(serviceWorker.includes('async function isOfflineCacheComplete(state)'));
  assert.ok(serviceWorker.includes('assetManifest.version !== state.assetManifestVersion'));
  assert.ok(serviceWorker.includes('const ready = await isOfflineCacheComplete(state).catch(() => false);'));
  assert.ok(serviceWorker.includes('if (!ready && self.navigator.onLine !== false) prefetchOfflineContent().catch(() => {});'));
  assert.ok(serviceWorker.includes('const cached = await matchCacheSafely(cache, request);'));
  assert.ok(serviceWorker.includes('!Array.isArray(libraryManifest?.books) || libraryManifest.books.length !== 5'));
  assert.ok(serviceWorker.includes('let offlinePrefetchInFlight = null;'));
  assert.ok(serviceWorker.includes('offlinePrefetchInFlight = performOfflinePrefetch().finally'));
  assert.ok(serviceWorker.includes('function isExpectedPublicResponse(request, response)'));
  assert.ok(serviceWorker.includes("if (!response.ok || !isExpectedPublicResponse(request, response))"));
  assert.ok(serviceWorker.includes("topicPaths.push('content/runtime-v1/' + topic.basePath)"));
  assert.ok(serviceWorker.includes("topicPaths.push('content/runtime-v1/' + topic.overridePath)"));
});

test('production build emits a manifest for eager and lazy chunks plus app content', () => {
  assert.ok(viteConfig.includes('function offlineAssetManifest()'));
  assert.ok(viteConfig.includes('generateBundle(_options, bundle)'));
  assert.ok(viteConfig.includes("item.type === 'chunk' || item.type === 'asset'"));
  assert.ok(viteConfig.includes("fileName: 'offline-assets.json'"));
  assert.ok(viteConfig.includes('topic.overridePath'));
  assert.ok(viteConfig.includes('book.libraryCover'));
});

test('offline hydration includes published book texts and public covers', () => {
  assert.ok(serviceWorker.includes("new URL('content/library.seed.json', APP_SCOPE)"));
  assert.ok(serviceWorker.includes("bookPaths.push(book.file, book.cover, book.libraryCover)"));
  assert.ok(serviceWorker.includes('book?.cover'));
  assert.ok(serviceWorker.includes('book?.libraryCover'));
});

test('offline cache excludes private user data and cross-origin resources', () => {
  assert.ok(serviceWorker.includes('url.origin === APP_SCOPE.origin'));
  assert.ok(serviceWorker.includes('api|auth|account|profile|user-data'));
  assert.ok(serviceWorker.includes('/private|no-store/i'));
  assert.doesNotMatch(serviceWorker, /localStorage|indexedDB|Authorization|credentials: 'include'/i);
});

test('incomplete prefetch is not marked ready and can be retried', () => {
  assert.ok(serviceWorker.includes('if (failedFiles === 0 && missingAfterWrite.length === 0'));
  assert.ok(serviceWorker.includes('requiredPaths.length >= 73'));
  assert.ok(serviceWorker.includes('A later online visit can retry the incomplete prefetch.'));
  assert.ok(serviceWorker.includes('prefetchOfflineContent().catch(() => {})'));
});

test('runtime content requests have bounded timeouts and retry handling', () => {
  assert.ok(repository.includes('new AbortController()'));
  assert.ok(repository.includes('timeoutMs = 8000'));
  assert.ok(repository.includes('setTimeout(() => controller.abort(), timeoutMs)'));
  assert.ok(repository.includes('return await response.json();'));
  assert.ok(repository.includes('finally {\n          clearTimeout(timeout);'));

  assert.ok(repository.includes('attempt <= retries'));
  assert.ok(app.includes('بررسی اتصال و تلاش دوباره'));
  assert.ok(app.includes('setStartupAttempt((attempt) => attempt + 1)'));
  assert.ok(app.includes("window.addEventListener('online', retryWhenOnline)"));
  assert.ok(app.includes('const fetchJsonWithTimeout = async (url, options = {})'));
  assert.ok(app.includes('setTimeout(() => controller.abort(), 8000)'));
  assert.ok(app.includes('const data = response.ok ? await response.json() : null'));
});

test('lazy first-party screens are warmed without blocking online startup indefinitely', () => {
  assert.ok(app.includes('loadGlobalAssistantLauncher()'));
  assert.ok(app.includes('loadLibraryPage()'));
  assert.ok(app.includes('loadReader()'));
  assert.ok(app.includes('Promise.race'));
  assert.ok(app.includes('setTimeout(resolve, 3000)'));
});

test('Cache Storage failures never block successful online resource delivery', () => {
  assert.ok(serviceWorker.includes('async function openCacheSafely(cacheName)'));
  assert.ok(serviceWorker.includes('async function matchCacheSafely(cache, request)'));
  assert.ok(serviceWorker.includes('try { return await caches.open(cacheName); }'));
  assert.ok(serviceWorker.includes('catch { return null; }'));
  assert.ok(serviceWorker.includes('const cache = await openCacheSafely(cacheName);'));
  assert.ok(serviceWorker.includes('Fetch first whenever online, even if opening/reading Cache Storage failed.'));
  assert.ok(serviceWorker.includes('await storePublicResponse(cache, request, response);'));
  assert.ok(serviceWorker.includes('const response = await fetchWithTimeout(request);'));
  assert.ok(serviceWorker.includes('Service-worker installation should not fail solely because offline storage is full.'));
  assert.ok(serviceWorker.includes('const ready = await isOfflineCacheComplete(state).catch(() => false);'));
  assert.ok(serviceWorker.includes('if (!shell || !content) return false;'));
  assert.ok(serviceWorker.includes('function getOfflineRequiredPaths(index, libraryManifest, assetManifest)'));
  assert.ok(serviceWorker.includes("typeof index?.content_version !== 'string'"));
  assert.ok(serviceWorker.includes("typeof libraryManifest.revision !== 'string'"));
  assert.ok(serviceWorker.includes('const bookFiles = new Set();'));
  assert.ok(serviceWorker.includes('if (bookFiles.size !== 5) return null;'));
  assert.ok(serviceWorker.includes("new URL('content/runtime-v1/index.json', APP_SCOPE).href"));
  assert.ok(serviceWorker.includes("new URL('content/library.seed.json', APP_SCOPE).href"));
  assert.ok(serviceWorker.includes('const requiredPaths = getOfflineRequiredPaths(index, libraryManifest, assetManifest);'));
  assert.ok(serviceWorker.includes('requiredPaths.length !== Number(state.requestedFiles)'));
  assert.ok(serviceWorker.includes('Number(state.expectedTopicFiles) !== 68'));
  assert.ok(serviceWorker.includes('for (const path of requiredPaths)'));
  assert.ok(serviceWorker.includes("book?.libraryCover || ''"));
});

test('service worker source parses as valid JavaScript', () => {
  execFileSync(process.execPath, ['--check', fileURLToPath(new URL('../public/sw.js', import.meta.url))]);
});
