import http from 'node:http';
import { createContentService } from './contentService.js';
import { verifyInstallationProof } from './installationProof.js';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';
const TRUST_PROXY = process.env.TRUST_PROXY === 'true';
const MAX_REQUESTS_PER_MINUTE = process.env.NODE_ENV === 'test' && process.env.CONTENT_API_TEST_MODE === 'true'
  ? 10_000
  : 120;
const rateWindows = new Map();
const service = createContentService();
const allowedOrigins = new Set(String(process.env.ALLOWED_ORIGINS || '')
  .split(',').map((value) => value.trim()).filter(Boolean));

function securityHeaders(origin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    Vary: 'Origin',
  };
  if (origin && allowedOrigins.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}
function send(response, status, payload, origin) {
  response.writeHead(status, securityHeaders(origin));
  response.end(JSON.stringify(payload));
}
function clientKey(request) {
  const forwarded = TRUST_PROXY
    ? String(request.headers['x-forwarded-for'] || '').split(',')[0].trim()
    : '';
  return forwarded || request.socket.remoteAddress || 'unknown';
}
async function readJsonBody(request, maxBytes = 8192) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) {
      const error = new Error('request_too_large');
      error.status = 413;
      error.code = 'request_too_large';
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid_json');
    return value;
  } catch {
    const error = new Error('invalid_json');
    error.status = 400;
    error.code = 'invalid_json';
    throw error;
  }
}
function rateLimited(request) {
  const key = clientKey(request);
  const now = Date.now();
  const current = rateWindows.get(key);
  if (!current || now - current.startedAt >= 60_000) {
    rateWindows.set(key, { startedAt: now, count: 1 });
    if (rateWindows.size > 5000) {
      for (const [candidate, window] of rateWindows) {
        if (now - window.startedAt >= 60_000) rateWindows.delete(candidate);
      }
    }
    return false;
  }
  current.count += 1;
  return current.count > MAX_REQUESTS_PER_MINUTE;
}


function verifyPremiumRequestProof(request, body = '') {
  const authorization = request.headers.authorization || '';
  if (!authorization) return;
  if (process.env.NODE_ENV === 'test' && process.env.CONTENT_API_TEST_MODE === 'true'
    && request.headers['x-test-full-access'] === 'true') return;
  const result = verifyInstallationProof({
    method: request.method,
    path: request.url,
    timestamp: request.headers['x-installation-timestamp'],
    installationId: request.headers['x-installation-id'],
    publicKey: request.headers['x-installation-public-key'],
    signature: request.headers['x-installation-signature'],
    body,
  });
  if (!result.valid) {
    const error = new Error(result.reason);
    error.status = 401;
    error.code = result.reason;
    throw error;
  }
}

const server = http.createServer(async (request, response) => {
  const origin = request.headers.origin || '';
  if (origin && !allowedOrigins.has(origin)) return send(response, 403, { error: 'origin_not_allowed' }, '');
  if (request.method === 'OPTIONS') {
    if (!origin || !allowedOrigins.has(origin)) return send(response, 403, { error: 'origin_not_allowed' }, '');
    response.writeHead(204, {
      ...securityHeaders(origin),
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': process.env.NODE_ENV === 'test' && process.env.CONTENT_API_TEST_MODE === 'true'
        ? 'Authorization, X-Installation-ID, X-Installation-Public-Key, X-Installation-Timestamp, X-Installation-Signature, Cache-Control, Content-Type, X-Test-Full-Access'
        : 'Authorization, X-Installation-ID, X-Installation-Public-Key, X-Installation-Timestamp, X-Installation-Signature, Cache-Control, Content-Type',
      'Access-Control-Max-Age': '600',
    });
    return response.end();
  }
  if (!['GET', 'POST'].includes(request.method)) return send(response, 405, { error: 'method_not_allowed' }, origin);
  if (rateLimited(request)) return send(response, 429, { error: 'rate_limited' }, origin);

  let url;
  try { url = new URL(request.url, 'http://content-api.local'); }
  catch { return send(response, 400, { error: 'invalid_url' }, origin); }

  try {
    if (url.pathname === '/health') {
      return send(response, 200, { status: 'ok', service: 'maseer28-content-api', apiVersion: 'v1' }, origin);
    }
    if (url.pathname === '/v1/assistant/daily-turn' && request.method === 'POST') {
      const input = await readJsonBody(request);
      if (typeof input.topicKey !== 'string' || typeof input.questionId !== 'string'
        || !Number.isInteger(Number(input.day))) {
        return send(response, 400, { error: 'invalid_request' }, origin);
      }
      verifyPremiumRequestProof(request, JSON.stringify(input));
      return send(response, 200, service.answerDailyAssistant({
        topicKey: input.topicKey,
        day: Number(input.day),
        questionId: input.questionId,
        relationshipSafetyResponse: input.relationshipSafetyResponse || '',
        headers: request.headers,
      }), origin);
    }
    if (url.pathname === '/v1/assistant/daily-turn') {
      return send(response, 405, { error: 'method_not_allowed' }, origin);
    }
    if (url.pathname === '/v1/catalog') {
      return send(response, 200, service.getCatalog(), origin);
    }
    const topicMatch = /^\/v1\/topics\/([^/]+)$/.exec(url.pathname);
    if (topicMatch) {
      verifyPremiumRequestProof(request);
      const topicKey = decodeURIComponent(topicMatch[1]);
      return send(response, 200, service.getTopic(topicKey, request.headers), origin);
    }
    const bookMatch = /^\/v1\/books\/([1-5])$/.exec(url.pathname);
    if (bookMatch) {
      verifyPremiumRequestProof(request);
      return send(response, 200, service.getBook(bookMatch[1], request.headers), origin);
    }
    return send(response, 404, { error: 'not_found' }, origin);
  } catch (error) {
    return send(response, Number(error.status) || 500, {
      error: error.code || 'internal_error',
    }, origin);
  }
});

server.listen(PORT, HOST, () => {
  process.stdout.write(`Maseer28 content API listening on ${HOST}:${PORT}\n`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
