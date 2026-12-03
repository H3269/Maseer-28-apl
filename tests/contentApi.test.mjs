import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchPremiumBookContent,
  fetchPremiumTopicContent,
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


test('Android installation proof uses the exact newline-delimited message accepted by the server', async () => {
  const { postDailyAssistantTurn } = await import('../src/features/content/contentApi.js');
  const previous = globalThis.Capacitor;
  const installationId = 'a'.repeat(64);
  let signedMessage = '';
  let requestOptions;
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Path28OfflineVault: {
        getInstallationIdentity: async () => ({ installationId, publicKey: 'public-key', secureHardware: true }),
        signMessage: async ({ message }) => {
          signedMessage = message;
          return { signature: 'signed-proof', installationId };
        },
      },
    },
  };
  try {
    await postDailyAssistantTurn({
      topicKey: 'خشم', day: 4, questionId: 'q01',
      credentials: { installationId, activationCode: 'p28a2.payload.signature' },
    }, {
      fetchImpl: async (_url, options) => {
        requestOptions = options;
        return { ok: true, json: async () => ({
          topicKey: 'خشم', day: 4, questionId: 'q01',
          status: 'daily_guidance_available', message: 'پاسخ',
        }) };
      },
    });
    const body = JSON.stringify({
      topicKey: 'خشم', day: 4, questionId: 'q01', relationshipSafetyResponse: '',
    });
    assert.equal(signedMessage, ['POST', '/v1/assistant/daily-turn', signedMessage.split('\n')[2], installationId, body].join('\n'));
    assert.equal(signedMessage.includes('\\n'), false);
    assert.equal(requestOptions.headers['X-Installation-Signature'], 'signed-proof');
  } finally {
    if (previous === undefined) delete globalThis.Capacitor;
    else globalThis.Capacitor = previous;
  }
});
