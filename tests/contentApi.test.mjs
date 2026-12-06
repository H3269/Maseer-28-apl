import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchPremiumBookContent,
  fetchPremiumTopicContent,
  syncPremiumCatalogOffline,
} from '../src/features/content/contentApi.js';

const credentials = {
  installationId: 'c0a80123-4567-489a-bcde-1234567890ab',
  activationCode: 'p28a1.payload.signature',
};

test('premium topic requests use the server API, installation binding and no-store transport', async () => {
  let request;
  const result = await fetchPremiumTopicContent('موضوع/آزمایشی', credentials, {
    apiBaseUrl: 'https://api.example.test/',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ topicKey: 'موضوع/آزمایشی', category: { days: [] } }) };
    },
  });
  assert.equal(request.url, 'https://api.example.test/v1/topics/%D9%85%D9%88%D8%B6%D9%88%D8%B9%2F%D8%A2%D8%B2%D9%85%D8%A7%DB%8C%D8%B4%DB%8C');
  assert.equal(request.options.method, 'GET');
  assert.equal(request.options.cache, 'no-store');
  assert.equal(request.options.credentials, 'omit');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.headers.Authorization, `Bearer ${credentials.activationCode}`);
  assert.equal(request.options.headers['X-Installation-ID'], credentials.installationId);
  assert.equal(result.topicKey, 'موضوع/آزمایشی');
});

test('premium book requests validate book IDs and do not accept missing credentials', async () => {
  let request;
  await fetchPremiumBookContent(5, credentials, {
    apiBaseUrl: '/api',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ bookId: 5, access: { tier: 'full' }, content: { pages: [] } }) };
    },
  });
  assert.equal(request.url, '/api/v1/books/5');
  await assert.rejects(fetchPremiumBookContent(6, credentials), /invalid_book_id/);
  await assert.rejects(fetchPremiumTopicContent('خشم', { installationId: '', activationCode: '' }), /کد فعال‌سازی معتبر/);
});

test('test-only bypass header is added only when explicitly requested by CI', async () => {
  let request;
  await fetchPremiumTopicContent('خشم', credentials, {
    testFullAccess: true,
    fetchImpl: async (_url, options) => {
      request = options;
      return { ok: true, json: async () => ({}) };
    },
  });
  assert.equal(request.headers['X-Test-Full-Access'], 'true');
  assert.equal(request.headers.Authorization, undefined);
});

test('daily assistant sends only canonical identifiers to the no-store server endpoint', async () => {
  let request;
  const result = await (await import('../src/features/content/contentApi.js')).postDailyAssistantTurn({
    topicKey: 'خشم',
    day: 2,
    questionId: 'q01',
    relationshipSafetyResponse: 'safe',
  }, {
    apiBaseUrl: 'https://api.example.test',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return {
        ok: true,
        json: async () => ({
          topicKey: 'خشم', day: 2, questionId: 'q01',
          status: 'daily_guidance_available', message: 'پاسخ روزمحور',
        }),
      };
    },
  });
  assert.equal(request.url, 'https://api.example.test/v1/assistant/daily-turn');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.cache, 'no-store');
  assert.equal(request.options.credentials, 'omit');
  assert.equal(request.options.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(request.options.body), {
    topicKey: 'خشم', day: 2, questionId: 'q01', relationshipSafetyResponse: 'safe',
  });
  assert.equal(result.message, 'پاسخ روزمحور');
});

test('daily assistant adds device-bound authorization only when credentials are present', async () => {
  let request;
  const { postDailyAssistantTurn } = await import('../src/features/content/contentApi.js');
  await postDailyAssistantTurn({
    topicKey: 'خشم', day: 4, questionId: 'q01',
    credentials: { installationId: credentials.installationId, activationCode: credentials.activationCode },
  }, {
    fetchImpl: async (_url, options) => {
      request = options;
      return { ok: true, json: async () => ({
        topicKey: 'خشم', day: 4, questionId: 'q01', status: 'daily_guidance_available', message: 'پاسخ',
      }) };
    },
  });
  assert.equal(request.headers.Authorization, `Bearer ${credentials.activationCode}`);
  assert.equal(request.headers['X-Installation-ID'], credentials.installationId);
});

test('daily assistant test bypass header is emitted only when CI explicitly requests it', async () => {
  let request;
  const { postDailyAssistantTurn } = await import('../src/features/content/contentApi.js');
  await postDailyAssistantTurn({
    topicKey: 'خشم', day: 4, questionId: 'q01',
  }, {
    testFullAccess: true,
    fetchImpl: async (_url, options) => {
      request = options;
      return { ok: true, json: async () => ({
        topicKey: 'خشم', day: 4, questionId: 'q01',
        status: 'daily_guidance_available', message: 'پاسخ',
      }) };
    },
  });
  assert.equal(request.headers['X-Test-Full-Access'], 'true');
  assert.equal(request.headers.Authorization, undefined);
});

test('server authorization failures are not converted into local full access', async () => {
  await assert.rejects(
    fetchPremiumBookContent(1, credentials, {
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        json: async () => ({ error: 'wrong_installation' }),
      }),
    }),
    (error) => error.status === 401 && error.code === 'wrong_installation',
  );
});


test('Android free users cannot route paid daily assistant requests to a runtime API', async () => {
  const { postDailyAssistantTurn } = await import('../src/features/content/contentApi.js');
  const previous = globalThis.Capacitor;
  let runtimeApiCalled = false;
  globalThis.Capacitor = { isNativePlatform: () => true };
  try {
    await assert.rejects(postDailyAssistantTurn({
      topicKey: 'خشم', day: 4, questionId: 'q01',
    }, {
      fetchImpl: async () => {
        runtimeApiCalled = true;
        throw new Error('runtime_api_must_not_be_called');
      },
    }), (error) => error.status === 403 && error.code === 'premium_access_required');
    assert.equal(runtimeApiCalled, false);
  } finally {
    if (previous === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = previous;
  }
});

test('Android full access reads encrypted bundled catalog and never calls a runtime content API', async () => {
  const { generateKeyPairSync, sign, randomUUID, webcrypto } = await import('node:crypto');
  const {
    createActivationPayload, serializeActivationPayload, encodeActivationCodeV3,
  } = await import('../src/features/access/activationCode.js');
  const { refreshAccessState } = await import('../src/features/access/accessService.js');
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const publicDer = publicKey.export({ type: 'spki', format: 'der' });
  const publicKeyBase64Url = publicDer.subarray(publicDer.length - 32).toString('base64url');
  const installationId = 'a'.repeat(64);
  const wrappedContentKey = Buffer.alloc(256, 9).toString('base64url');
  const payload = createActivationPayload({
    targetId: installationId, codeId: randomUUID(),
    issuedAt: new Date().toISOString(), wrappedContentKey,
  });
  const payloadBytes = Buffer.from(serializeActivationPayload(payload));
  const activationCode = encodeActivationCodeV3(payloadBytes, sign(null, payloadBytes, privateKey));
  const storageValues = new Map([['maseer28_signed_activation_v1', activationCode]]);
  const storage = {
    getItem: (key) => storageValues.get(key) ?? null,
    setItem: (key, value) => storageValues.set(key, value),
    removeItem: (key) => storageValues.delete(key),
  };
  let storedRecord = null;
  let bundleFetches = [];
  let decryptCalls = 0;
  const previous = globalThis.Capacitor;
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = storage;
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Path28OfflineVault: {
        async getInstallationIdentity() {
          return { installationId, publicKey: 'ec-public', contentPublicKey: 'rsa-public', contentAgreementPublicKey: 'A'.repeat(44), secureHardware: true };
        },
        async getDecryptedRecord() {
          if (!storedRecord) throw new Error('offline_record_unavailable');
          return storedRecord;
        },
        async decryptAndStoreEncryptedRecord(input) {
          decryptCalls += 1;
          await new Promise((resolve) => setTimeout(resolve, 15));
          storedRecord = {
            contentId: input.contentId,
            revision: input.revision,
            plaintext: JSON.stringify({
              topicKey: 'خشم',
              access: { tier: 'full' },
              category: { topic_id: 'T01', days: Array.from({ length: 28 }, (_, index) => ({ day: index + 1, exercise: 'روز ' + (index + 1), exerciseExample: 'نمونه تمرین ' + (index + 1), actionExample: 'نمونه اقدام ' + (index + 1) })) },
            }),
          };
          return { stored: true };
        },
      },
    },
  };
  try {
    const state = await refreshAccessState({
      storage, cryptoProvider: webcrypto, publicKey: publicKeyBase64Url,
    });
    assert.equal(state.status, 'verified');
    assert.equal(storageValues.has('maseer28_offline_catalog_ready_v2:' + installationId), false);
    const records = [
      { type: 'topic', key: 'خشم', contentId: 'topic:T01', revision: 'a'.repeat(64), file: 'topics/T01.json.enc' },
      ...Array.from({ length: 33 }, (_, i) => ({
        type: 'topic', key: 'topic-' + (i + 2), contentId: 'topic:T' + String(i + 2).padStart(2, '0'),
        revision: String(i + 1).padStart(64, '0'), file: 'topics/T' + String(i + 2).padStart(2, '0') + '.json.enc',
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        type: 'book', id: i + 1, contentId: 'book:' + (i + 1),
        revision: String(i + 50).padStart(64, '0'), file: 'books/book' + (i + 1) + '.json.enc',
      })),
    ];
    const [result, concurrentResult] = await Promise.all([fetchPremiumTopicContent('خشم', {
      installationId, activationCode,
    }, {
      fetchImpl: async (url) => {
        bundleFetches.push(String(url));
        if (String(url).endsWith('/manifest.json')) {
          return { ok: true, json: async () => ({
            schema: 1, productId: 'maseer28', contentKeyFingerprint: '0'.repeat(64), records,
          }) };
        }
        return { ok: true, json: async () => ({
          schema: 1, contentId: 'topic:T01', revision: 'a'.repeat(64),
          iv: 'a'.repeat(16), ciphertext: 'b'.repeat(32),
        }) };
      },
    }), fetchPremiumTopicContent('خشم', {
      installationId, activationCode,
    }, {
      fetchImpl: async (url) => {
        bundleFetches.push(String(url));
        if (String(url).endsWith('/manifest.json')) {
          return { ok: true, json: async () => ({ schema: 1, productId: 'maseer28', contentKeyFingerprint: '0'.repeat(64), records }) };
        }
        return { ok: true, json: async () => ({
          schema: 1, contentId: 'topic:T01', revision: 'a'.repeat(64),
          iv: 'a'.repeat(16), ciphertext: 'b'.repeat(32),
        }) };
      },
    })]);
    assert.equal(result.access.tier, 'full');
    assert.equal(concurrentResult.topicKey, 'خشم');
    assert.equal(decryptCalls, 1, 'concurrent access and background preparation must share one vault write');
    assert.equal(result.topicKey, 'خشم');
    assert.equal(result.contentRevision, 'a'.repeat(64));
    assert.equal(bundleFetches.length, 2);
    assert.ok(bundleFetches.every((url) => url.includes('/content/paid-v1/')));
    assert.equal(bundleFetches.some((url) => url.includes('/api/')), false);
  } finally {
    if (previous === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = previous;
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    await refreshAccessState({
      storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      cryptoProvider: webcrypto,
      publicKey: publicKeyBase64Url,
    });
  }
});

test('Android compact p28a4 activation envelope can prepare the complete offline catalog', async () => {
  const { generateKeyPairSync, sign, webcrypto, createECDH } = await import('node:crypto');
  const { encodeActivationCodeV4 } = await import('../src/features/access/activationCode.js');
  const { wrapContentKeyForDeviceV4 } = await import('../scripts/device-content-key-envelope.mjs');
  const { refreshAccessState } = await import('../src/features/access/accessService.js');
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const publicDer = publicKey.export({ type: 'spki', format: 'der' });
  const activationPublicKey = publicDer.subarray(publicDer.length - 32).toString('base64url');
  const installationId = 'b'.repeat(64);
  const agreement = createECDH('prime256v1');
  agreement.generateKeys();
  const contentAgreementPublicKey = agreement.getPublicKey(undefined, 'compressed').toString('base64url');
  const payload = wrapContentKeyForDeviceV4({
    targetId: installationId,
    contentAgreementPublicKey,
    contentKey: Buffer.alloc(32, 7),
    issuedAt: new Date(),
  });
  const activationCode = encodeActivationCodeV4(payload, sign(null, payload, privateKey));
  const values = new Map([['maseer28_signed_activation_v1', activationCode]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const stored = new Map();
  const calls = [];
  const previousCapacitor = globalThis.Capacitor;
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = storage;
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Path28OfflineVault: {
        async getInstallationIdentity() {
          return {
            installationId,
            publicKey: 'installation-signing-public-key',
            contentPublicKey: 'legacy-rsa-public-key',
            contentAgreementPublicKey,
            secureHardware: true,
          };
        },
        async validateContentKeyEnvelope({ expectedContentKeyFingerprint }) {
          assert.match(expectedContentKeyFingerprint, /^[a-f0-9]{64}$/);
          return { valid: true };
        },
        async getDecryptedRecord({ contentId }) {
          if (!stored.has(contentId)) throw new Error('offline_record_unavailable');
          return stored.get(contentId);
        },
        async decryptAndStoreEncryptedRecord(input) {
          calls.push(input);
          const isTopic = input.contentId.startsWith('topic:');
          const payload = isTopic
            ? {
              topicKey: input.contentId,
              access: { tier: 'full' },
              category: { topic_id: input.contentId.slice(6), days: Array.from({ length: 28 }, (_, index) => ({ day: index + 1, exercise: 'تمرین ' + (index + 1), exerciseExample: 'نمونه تمرین ' + (index + 1), actionExample: 'نمونه اقدام ' + (index + 1) })) },
            }
            : {
              bookId: Number(input.contentId.slice(5)),
              access: { tier: 'full' },
              content: { pages: [{ page: 1, text: 'متن کامل کتاب' }], access: { tier: 'full', totalPages: 1, accessiblePages: 1 } },
            };
          stored.set(input.contentId, {
            contentId: input.contentId,
            revision: input.revision,
            plaintext: JSON.stringify(payload),
          });
          return { stored: true };
        },
      },
    },
  };
  try {
    const state = await refreshAccessState({
      storage, cryptoProvider: webcrypto, publicKey: activationPublicKey,
    });
    assert.equal(state.status, 'verified');
    assert.equal(typeof state.entitlement.contentKeyEnvelope, 'object');
    assert.equal(state.entitlement.wrappedContentKey, null);
    const records = [
      ...Array.from({ length: 34 }, (_, index) => ({
        type: 'topic',
        key: 'topic:T' + String(index + 1).padStart(2, '0'),
        contentId: 'topic:T' + String(index + 1).padStart(2, '0'),
        revision: String(index + 1).padStart(64, '0'),
        file: 'topics/T' + String(index + 1).padStart(2, '0') + '.json.enc',
      })),
      ...Array.from({ length: 5 }, (_, index) => ({
        type: 'book',
        contentId: 'book:' + (index + 1),
        revision: String(index + 50).padStart(64, '0'),
        file: 'books/book' + (index + 1) + '.json.enc',
      })),
    ];
    const result = await syncPremiumCatalogOffline({
      fetchImpl: async (url) => {
        if (String(url).endsWith('/manifest.json')) {
          return { ok: true, json: async () => ({ schema: 1, productId: 'maseer28', contentKeyFingerprint: '0'.repeat(64), records }) };
        }
        const item = records.find((record) => String(url).endsWith('/' + record.file));
        assert.ok(item, 'only manifest-listed encrypted records may be fetched');
        return { ok: true, json: async () => ({
          schema: 1, contentId: item.contentId, revision: item.revision,
          iv: 'a'.repeat(16), ciphertext: 'b'.repeat(32),
        }) };
      },
    });
    assert.deepEqual(result, { completed: 39, total: 39 });
    assert.equal(calls.length, 39);
    assert.ok(calls.every((call) => call.wrappedContentKey === null
      && call.contentKeyEnvelope?.ephemeralPublicKey
      && call.contentKeyEnvelope?.ciphertext));
    assert.equal(values.get('maseer28_offline_catalog_ready_v2:' + installationId), '39');
  } finally {
    if (previousCapacitor === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = previousCapacitor;
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    await refreshAccessState({
      storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      cryptoProvider: webcrypto,
      publicKey: activationPublicKey,
    });
  }
});

test('Android free daily assistant answers its first three days from bundled preview content without API', async () => {
  const previous = globalThis.Capacitor;
  globalThis.Capacitor = { isNativePlatform: () => true };
  const topics = Array.from({ length: 34 }, (_, index) => ({
    key: index === 0 ? 'خشم' : 'موضوع-' + (index + 1),
    topic_id: 'T' + String(index + 1).padStart(2, '0'),
    basePath: 'topics/T' + String(index + 1).padStart(2, '0') + '.json',
  }));
  const category = {
    days: Array.from({ length: 28 }, (_, index) => ({
      day: index + 1,
      id: 'خشم-' + String(index + 1).padStart(2, '0'),
      topic_id: 'T01',
      risk_level: 'low',
      ...(index < 3 ? {
        title: 'تمرین روز ' + (index + 1),
        exercise: 'احساس خود را در یک موقعیت روزمره ثبت کن.',
        action: 'در پایان روز یک اقدام کوچک و امن را یادداشت کن.',
        closing: 'معیار موفقیت: ثبت یک مشاهده مشخص',
      } : { locked: true }),
    })),
  };
  const requests = [];
  try {
    const { postDailyAssistantTurn } = await import('../src/features/content/contentApi.js');
    const result = await postDailyAssistantTurn({
      topicKey: 'خشم', day: 1, questionId: 'q01',
    }, {
      fetchImpl: async (url) => {
        requests.push(String(url));
        if (String(url).endsWith('/index.json')) {
          return { ok: true, json: async () => ({
            schema_version: '1.0.0', access_policy_version: 2,
            free_percent: 10, free_days_per_topic: 3,
            free_book_page_limits: { 1: 9, 2: 24, 3: 25, 4: 11, 5: 19 },
            total_content_units: 1899, free_content_units: 190, topics,
          }) };
        }
        return { ok: true, json: async () => category };
      },
    });
    assert.equal(result.access.tier, 'free-preview');
    assert.equal(result.offline, true);
    assert.match(result.message, /تمرین روز 1/);
    assert.equal(requests.length, 2);
    assert.ok(requests.every((url) => url.includes('/content/runtime-v1/')));
    await assert.rejects(postDailyAssistantTurn({
      topicKey: 'خشم', day: 4, questionId: 'q01',
    }, { fetchImpl: async () => { throw new Error('must_not_fetch_api'); } }),
    (error) => error.status === 403 && error.code === 'premium_access_required');
  } finally {
    if (previous === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = previous;
  }
});

test('Android free topic and book previews stay inside the APK without a runtime API', async () => {
  const previous = globalThis.Capacitor;
  globalThis.Capacitor = { isNativePlatform: () => true };
  const topics = Array.from({ length: 34 }, (_, index) => ({
    key: index === 0 ? 'خشم' : 'موضوع-' + (index + 1),
    topic_id: 'T' + String(index + 1).padStart(2, '0'),
    basePath: 'topics/T' + String(index + 1).padStart(2, '0') + '.json',
  }));
  const category = {
    days: Array.from({ length: 28 }, (_, index) => ({
      day: index + 1,
      id: 'خشم-' + String(index + 1).padStart(2, '0'),
      ...(index < 3 ? { exercise: 'تمرین رایگان', action: 'اقدام رایگان' } : { locked: true }),
    })),
  };
  const requests = [];
  try {
    const topic = await fetchPremiumTopicContent('خشم', null, {
      fetchImpl: async (url) => {
        requests.push(String(url));
        if (String(url).endsWith('/index.json')) return { ok: true, json: async () => ({
          schema_version: '1.0.0', access_policy_version: 2,
          free_percent: 10, free_days_per_topic: 3,
            free_book_page_limits: { 1: 9, 2: 24, 3: 25, 4: 11, 5: 19 },
            total_content_units: 1899, free_content_units: 190, topics,
        }) };
        return { ok: true, json: async () => category };
      },
    });
    const book = await fetchPremiumBookContent(1, null, {
      fetchImpl: async (url) => {
        requests.push(String(url));
        return { ok: true, json: async () => ({
          access: { tier: 'free-preview', totalPages: 100, accessiblePages: 10 },
          pages: Array.from({ length: 10 }, (_, index) => ({ page: index + 1 })),
        }) };
      },
    });
    assert.equal(topic.access.tier, 'free-preview');
    assert.equal(topic.category.days.length, 28);
    assert.equal(topic.category.days[3].locked, true);
    assert.equal(book.access.tier, 'free-preview');
    assert.equal(book.content.pages.length, 10);
    assert.ok(requests.every((url) => url.includes('/content/')));
    assert.equal(requests.some((url) => url.includes('/api/')), false);
  } finally {
    if (previous === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = previous;
  }
});


test('Android free-preview recovery loaders remain usable independently of paid entitlement state', async () => {
  const previous = globalThis.Capacitor;
  const previousDocument = globalThis.document;
  globalThis.Capacitor = { isNativePlatform: () => true };
  globalThis.document = { baseURI: 'http://localhost/' };
  const { fetchFreeBookPreviewContent } = await import('../src/features/content/contentApi.js');
  try {
    const preview = await fetchFreeBookPreviewContent(1, {
      fetchImpl: async (url) => {
        assert.match(String(url), /content\/free-preview\/books\/book1\.json$/u);
        return {
          ok: true,
          json: async () => ({
            access: { tier: 'free-preview', totalPages: 100, accessiblePages: 10 },
            pages: Array.from({ length: 10 }, (_, index) => ({ page: index + 1 })),
          }),
        };
      },
    });
    assert.equal(preview.access.tier, 'free-preview');
    assert.equal(preview.content.pages.length, 10);
    await assert.rejects(
      fetchFreeBookPreviewContent(6, { fetchImpl: async () => { throw new Error('must_not_fetch'); } }),
      /invalid_book_id/u,
    );
  } finally {
    if (previous === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = previous;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
