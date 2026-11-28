/* Path28 public-resource offline cache.
 * User records are deliberately outside this service worker's cache boundary.
 * Only same-origin, app-owned public resources are cached.
 */
const SHELL_CACHE = 'path28-public-shell-v2';
const CONTENT_CACHE = 'path28-public-content-v2';
const APP_SCOPE = new URL(self.registration.scope);
const PREFETCH_KEY = 'path28-offline-prefetch-v2';
const OFFLINE_ASSET_MANIFEST = 'offline-assets.json';

function cacheNameForOfflinePath(relativePath) {
  return /^(content|assistant)\//.test(relativePath) ? CONTENT_CACHE : SHELL_CACHE;
}


function getOfflineRequiredPaths(index, libraryManifest, assetManifest) {
  if (typeof index?.content_version !== 'string' || !index.content_version
    || !Array.isArray(index?.topics) || index.topics.length !== 34
    || !Array.isArray(libraryManifest?.books) || libraryManifest.books.length !== 5
    || typeof libraryManifest.revision !== 'string' || !libraryManifest.revision
    || assetManifest?.schema !== 1 || typeof assetManifest.version !== 'string'
    || !assetManifest.version || !Array.isArray(assetManifest.files) || !assetManifest.files.length) return null;

  const topicPaths = [];
  for (const topic of index.topics) {
    if (!/^topics\/T\d{2}\.json$/.test(topic?.basePath || '')
      || !/^overrides\/T\d{2}\.json$/.test(topic?.overridePath || '')) return null;
    topicPaths.push('content/runtime-v1/' + topic.basePath);
    topicPaths.push('content/runtime-v1/' + topic.overridePath);
  }
  if (topicPaths.length !== 68 || new Set(topicPaths).size !== 68) return null;

  const bookPaths = [];
  const bookFiles = new Set();
  for (const book of libraryManifest.books) {
    if (!/^content\/books\/[a-zA-Z0-9_-]+\.json$/.test(book?.file || '')
      || !/^assets\/covers\/[a-zA-Z0-9_./-]+\.(webp|png|jpg|jpeg)$/i.test(book?.cover || '')
      || !/^assets\/covers\/[a-zA-Z0-9_./-]+\.(webp|png|jpg|jpeg)$/i.test(book?.libraryCover || '')) return null;
    if (bookFiles.has(book.file)) return null;
    bookFiles.add(book.file);
    bookPaths.push(book.file, book.cover, book.libraryCover);
  }
  if (bookFiles.size !== 5) return null;

  if (assetManifest.files.some((path) => typeof path !== 'string' || !path
    || path.startsWith('/') || path.includes('..') || path.includes('\\')
    || /^(api|auth|account|profile|user-data)(\/|$)/i.test(path))) return null;
  if (!assetManifest.files.includes('content/runtime-v1/index.json')
    || !assetManifest.files.includes('content/library.seed.json')) return null;

  const requiredPaths = [...new Set([...assetManifest.files, ...topicPaths, ...bookPaths])];
  return requiredPaths.length >= 73 ? requiredPaths : null;
}

function isInsideApp(url) {
  return url.origin === APP_SCOPE.origin && url.pathname.startsWith(APP_SCOPE.pathname);
}

function cacheKind(url, request) {
  if (!isInsideApp(url)) return null;
  const relative = url.pathname.slice(APP_SCOPE.pathname.length);
  if (/^(api|auth|account|profile|user-data)(\/|$)/i.test(relative)) return null;
  if (/^assets\//i.test(relative)) return 'shell';
  if (/^(content|assistant)\//i.test(relative)) return 'content';
  if (/^(index\.html|manifest\.webmanifest|version\.json|Label\.png|offline-assets\.json)$/.test(relative)
    || request.mode === 'navigate') return 'shell';
  return null;
}

function isExpectedPublicResponse(request, response) {
  let url;
  try { url = new URL(request instanceof Request ? request.url : String(request)); }
  catch { return false; }
  const pathname = url.pathname;
  const contentType = response.headers.get('content-type') || '';
  if (/\.json$/i.test(pathname)) return /(?:application|text)\/[^;]*json/i.test(contentType);
  if (/\.webmanifest$/i.test(pathname)) return /manifest\+json|application\/json/i.test(contentType);
  if (/\.html?$/i.test(pathname) || pathname === APP_SCOPE.pathname
    || (request instanceof Request && request.mode === 'navigate')) return /text\/html/i.test(contentType);
  if (/\.m?js$/i.test(pathname)) return /(?:java|ecma)script/i.test(contentType);
  if (/\.css$/i.test(pathname)) return /text\/css/i.test(contentType);
  if (/\.(png|webp|jpe?g|svg|gif|ico)$/i.test(pathname)) return /image\//i.test(contentType);
  return true;
}

async function openCacheSafely(cacheName) {
  try { return await caches.open(cacheName); }
  catch { return null; }
}

async function matchCacheSafely(cache, request) {
  if (!cache) return null;
  try { return await cache.match(request, { ignoreSearch: true, ignoreVary: true }); }
  catch { return null; }
}

async function storePublicResponse(cache, request, response) {
  if (!cache || !response || !response.ok || response.type !== 'basic'
    || !isExpectedPublicResponse(request, response)) return false;
  const control = response.headers.get('cache-control') || '';
  if (/private|no-store/i.test(control) || response.headers.has('set-cookie')) return false;
  try { await cache.put(request, response.clone()); return true; }
  catch { return false; }
}

async function fetchWithTimeout(request, timeoutMs = 6500) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try { return await fetch(request, { signal: controller.signal }); }
  finally { clearTimeout(timeout); }
}

async function cachePublicUrl(relativePath, cacheName = CONTENT_CACHE) {
  if (typeof relativePath !== 'string' || relativePath.startsWith('/')
    || relativePath.includes('..') || /^(api|auth|account|profile|user-data)(\/|$)/i.test(relativePath)) return false;
  const url = new URL(relativePath, APP_SCOPE);
  if (!isInsideApp(url)) return false;
  // Storage is optional: never let quota/open failures escape into online flows.
  const cache = await openCacheSafely(cacheName);
  const request = new Request(url.href, { cache: 'reload' });
  try {
    const response = await fetchWithTimeout(request, 25000);
    return await storePublicResponse(cache, request, response);
  } catch { return false; }
}

async function notifyOfflineStatus(status) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clients) client.postMessage({ type: 'PATH28_OFFLINE_STATUS', status });
}

async function performOfflinePrefetch() {
  await notifyOfflineStatus('downloading');
  try {
    const cache = await openCacheSafely(CONTENT_CACHE);
    if (!cache) { await notifyOfflineStatus('pending'); return; }
    const indexUrl = new URL('content/runtime-v1/index.json', APP_SCOPE);
    const indexResponse = await fetchWithTimeout(new Request(indexUrl.href, { cache: 'reload' }));
    if (!indexResponse.ok) { await notifyOfflineStatus('pending'); return; }
    const index = await indexResponse.clone().json();
    if (!Array.isArray(index?.topics) || index.topics.length !== 34) { await notifyOfflineStatus('pending'); return; }

    const manifestUrl = new URL('content/library.seed.json', APP_SCOPE);
    const manifestResponse = await fetchWithTimeout(new Request(manifestUrl.href, { cache: 'reload' }));
    if (!manifestResponse.ok) { await notifyOfflineStatus('pending'); return; }
    const manifest = await manifestResponse.clone().json();

    const assetManifestUrl = new URL(OFFLINE_ASSET_MANIFEST, APP_SCOPE);
    const assetManifestResponse = await fetchWithTimeout(new Request(assetManifestUrl.href, { cache: 'reload' }));
    if (!assetManifestResponse.ok) { await notifyOfflineStatus('pending'); return; }
    const assetManifest = await assetManifestResponse.clone().json();
    if (assetManifest?.schema !== 1 || !Array.isArray(assetManifest?.files)
      || assetManifest.files.length < 1
      || assetManifest.files.some((path) => typeof path !== 'string' || !path
        || path.startsWith('/') || path.includes('..'))) { await notifyOfflineStatus('pending'); return; }

    await storePublicResponse(cache, indexUrl.href, indexResponse);
    await storePublicResponse(cache, manifestUrl.href, manifestResponse);
    await storePublicResponse(await openCacheSafely(SHELL_CACHE), assetManifestUrl.href, assetManifestResponse);

    // Build one canonical inventory used by both prefetch and readiness checks.
    // Any malformed/missing topic, book, cover or build asset keeps status pending.
    const requiredPaths = getOfflineRequiredPaths(index, manifest, assetManifest);
    if (!requiredPaths) { await notifyOfflineStatus('pending'); return; }
    const paths = [...requiredPaths];
    const previousMarker = await cache.match(new URL(PREFETCH_KEY, APP_SCOPE).href);
    const previousState = previousMarker ? await previousMarker.json().catch(() => null) : null;
    if (previousState?.schema === 2
      && previousState?.contentVersion === index.content_version
      && previousState?.libraryRevision === manifest.revision
      && previousState?.assetManifestVersion === assetManifest.version) {
      let allPresent = true;
      for (const path of requiredPaths) {
        const targetCache = await openCacheSafely(cacheNameForOfflinePath(path));
        if (!await matchCacheSafely(targetCache, new URL(path, APP_SCOPE).href)) { allPresent = false; break; }
      }
      if (allPresent) { await notifyOfflineStatus('ready'); return; }
    }
    // A bounded worker pool avoids flooding constrained mobile connections.
    let cursor = 0;
    let failedFiles = 0;
    const workers = Array.from({ length: 3 }, async () => {
      while (cursor < paths.length) {
        const current = paths[cursor++];
        const stored = await cachePublicUrl(current, cacheNameForOfflinePath(current));
        if (!stored) failedFiles += 1;
      }
    });
    await Promise.all(workers);
    // Do not mark the device offline-ready if even one required public file failed.
    // A later online visit can retry the incomplete prefetch.
    // Verify the cache read-back, not just successful network responses. The
    // browser may evict entries or reject writes under storage pressure.
    const missingAfterWrite = [];
    for (const path of requiredPaths) {
      const targetCache = await openCacheSafely(cacheNameForOfflinePath(path));
      if (!await matchCacheSafely(targetCache, new URL(path, APP_SCOPE).href)) missingAfterWrite.push(path);
    }
    if (failedFiles === 0 && missingAfterWrite.length === 0
      && requiredPaths.length >= 73) {
      try { await cache.put(new URL(PREFETCH_KEY, APP_SCOPE).href, new Response(JSON.stringify({
        schema: 2,
        completedAt: new Date().toISOString(),
        contentVersion: index.content_version,
        libraryRevision: manifest.revision,
        assetManifestVersion: assetManifest.version,
        expectedTopicFiles: 68,
        requestedFiles: requiredPaths.length,
      }), { headers: { 'Content-Type': 'application/json' } })); }
      catch { await notifyOfflineStatus('pending'); return; }
      await notifyOfflineStatus('ready');
    } else {
      await notifyOfflineStatus('pending');
    }
  } catch {
    await notifyOfflineStatus('pending');
    // Prefetch is best-effort; a failed optional download must not break online use.
  }
}

let offlinePrefetchInFlight = null;

function prefetchOfflineContent() {
  if (!offlinePrefetchInFlight) {
    offlinePrefetchInFlight = performOfflinePrefetch().finally(() => {
      offlinePrefetchInFlight = null;
    });
  }
  return offlinePrefetchInFlight;
}

async function matchCachedPublicResource(cache, request) {
  // Browser script/style requests carry different negotiation headers from the
  // background prefetch Request. Immutable, versioned app URLs must still match
  // their verified cached response regardless of Vary metadata.
  return cache.match(request, { ignoreSearch: true, ignoreVary: true });
}

async function networkFirst(request, cacheName) {
  // Cache Storage is an enhancement, never a prerequisite for online delivery.
  const cache = await openCacheSafely(cacheName);
  // Avoid a needless network timeout on known-offline launches when a cache exists.
  if (self.navigator.onLine === false) {
    const cached = await matchCacheSafely(cache, request);
    if (cached) return cached;
    throw new Error('در حال حاضر اتصال در دسترس نیست و این فایل قبلاً روی دستگاه ذخیره نشده است.');
  }
  // Fetch first whenever online, even if opening/reading Cache Storage failed.
  let response;
  try { response = await fetchWithTimeout(request); }
  catch {
    const cached = await matchCacheSafely(cache, request);
    if (cached) return cached;
    throw new Error('در حال حاضر اتصال در دسترس نیست و این فایل قبلاً روی دستگاه ذخیره نشده است.');
  }
  if (!response.ok || !isExpectedPublicResponse(request, response)) {
    // Filtering gateways may return 403/451/5xx or a synthetic HTML block page.
    const cached = await matchCacheSafely(cache, request);
    if (cached) return cached;
    return response;
  }
  // A quota error, denied write, or unavailable cache must not discard a valid
  // network response or turn a successful online request into a failed one.
  await storePublicResponse(cache, request, response);
  const url = new URL(request.url);
  const relative = url.pathname.slice(APP_SCOPE.pathname.length);
  if (relative === 'content/runtime-v1/index.json') {
    prefetchOfflineContent().catch(() => {});
  }
  return response;
}

async function cacheFirst(request, cacheName) {
  const cache = await openCacheSafely(cacheName);
  const cached = await matchCacheSafely(cache, request);
  if (cached) return cached;
  // Online asset delivery remains available even when Cache Storage is full or disabled.
  const response = await fetchWithTimeout(request);
  await storePublicResponse(cache, request, response);
  return response;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await openCacheSafely(SHELL_CACHE);
    const shellUrl = new URL('index.html', APP_SCOPE).href;
    const response = await fetchWithTimeout(new Request(shellUrl, { cache: 'reload' }), 8000);
    if (!response.ok) throw new Error('App shell could not be fetched.');
    // Service-worker installation should not fail solely because offline storage is full.
    await storePublicResponse(cache, shellUrl, response);
    await storePublicResponse(cache, APP_SCOPE.href, response);
    const html = await response.clone().text();
    const assetPaths = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css)(?:\?[^"']*)?)["']/g)]
      .map((match) => match[1]);
    await Promise.all(assetPaths.map(async (assetPath) => {
      try {
        const assetUrl = new URL(assetPath, shellUrl);
        if (!isInsideApp(assetUrl)) return;
        const asset = await fetchWithTimeout(new Request(assetUrl.href), 8000);
        await storePublicResponse(cache, assetUrl.href, asset);
      } catch { /* Optional preload failure does not invalidate a valid app shell. */ }
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => /^path28-public-(shell|content)-v1$/.test(name))
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function isOfflineCacheComplete(state) {
  if (state?.schema !== 2 || Number(state.requestedFiles) < 73
    || Number(state.expectedTopicFiles) !== 68) return false;
  const shell = await openCacheSafely(SHELL_CACHE);
  const content = await openCacheSafely(CONTENT_CACHE);
  if (!shell || !content) return false;
  const manifestResponse = await matchCacheSafely(shell, new URL(OFFLINE_ASSET_MANIFEST, APP_SCOPE).href);
  if (!manifestResponse) return false;
  const assetManifest = await manifestResponse.json().catch(() => null);
  if (assetManifest?.schema !== 1 || assetManifest.version !== state.assetManifestVersion
    || !Array.isArray(assetManifest.files) || assetManifest.files.length < 1) return false;

  // Reconstruct the complete inventory from cached source manifests. This catches
  // browser eviction of topic overlays, book JSON and either cover after prefetch.
  const indexResponse = await matchCacheSafely(content, new URL('content/runtime-v1/index.json', APP_SCOPE).href);
  const libraryResponse = await matchCacheSafely(content, new URL('content/library.seed.json', APP_SCOPE).href);
  if (!indexResponse || !libraryResponse) return false;
  const index = await indexResponse.json().catch(() => null);
  const libraryManifest = await libraryResponse.json().catch(() => null);
  if (!index || index.content_version !== state.contentVersion
    || !libraryManifest || libraryManifest.revision !== state.libraryRevision) return false;
  const requiredPaths = getOfflineRequiredPaths(index, libraryManifest, assetManifest);
  if (!requiredPaths || requiredPaths.length !== Number(state.requestedFiles)) return false;

  if (!await matchCacheSafely(shell, new URL('index.html', APP_SCOPE).href)) return false;
  for (const path of requiredPaths) {
    const target = cacheNameForOfflinePath(path) === CONTENT_CACHE ? content : shell;
    if (!await matchCacheSafely(target, new URL(path, APP_SCOPE).href)) return false;
  }
  return true;
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'PATH28_PREFETCH_OFFLINE') {
    event.waitUntil(prefetchOfflineContent());
    return;
  }
  if (event.data?.type === 'PATH28_GET_OFFLINE_STATUS') {
    event.waitUntil((async () => {
      const cache = await openCacheSafely(CONTENT_CACHE);
      const marker = await matchCacheSafely(cache, new URL(PREFETCH_KEY, APP_SCOPE).href);
      const state = marker ? await marker.json().catch(() => null) : null;
      const ready = await isOfflineCacheComplete(state).catch(() => false);
      event.source?.postMessage({
        type: 'PATH28_OFFLINE_STATUS',
        status: ready ? 'ready' : 'pending',
      });
      // Repair an evicted or incomplete cache automatically when connectivity
      // is available; never advertise readiness from a stale marker alone.
      if (!ready && self.navigator.onLine !== false) prefetchOfflineContent().catch(() => {});
    })());
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const kind = cacheKind(url, request);
  if (!kind) return;
  if (kind === 'shell' && /^assets\//i.test(url.pathname.slice(APP_SCOPE.pathname.length))) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
    return;
  }
  event.respondWith(networkFirst(request, kind === 'content' ? CONTENT_CACHE : SHELL_CACHE));
});
