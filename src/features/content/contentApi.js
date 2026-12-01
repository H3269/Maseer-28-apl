const DEFAULT_API_BASE = import.meta.env?.VITE_CONTENT_API_URL || '/api';

function buildAuthorizationHeaders({ installationId, activationCode }, testFullAccess = false) {
  if (testFullAccess) {
    return { 'X-Test-Full-Access': 'true', Accept: 'application/json', 'Cache-Control': 'no-store' };
  }
  if (typeof installationId !== 'string' || !installationId.trim()
    || typeof activationCode !== 'string' || !activationCode.trim()) {
    throw new Error('برای دریافت محتوای کامل، کد فعال‌سازی معتبر و شناسه نصب لازم است.');
  }
  return {
    Authorization: `Bearer ${activationCode.trim()}`,
    'X-Installation-ID': installationId.trim(),
    Accept: 'application/json',
    'Cache-Control': 'no-store',
  };
}

async function requestJson(path, credentials, {
  fetchImpl = globalThis.fetch,
  apiBaseUrl = DEFAULT_API_BASE,
  testFullAccess = false,
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('اتصال به سرویس محتوای امن در دسترس نیست.');
  const base = String(apiBaseUrl || '/api').replace(/\/+$/, '');
  const response = await fetchImpl(`${base}${path}`, {
    method: 'GET',
    headers: buildAuthorizationHeaders(credentials, testFullAccess),
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const error = new Error(response.status === 401
      ? 'مجوز دسترسی کامل در سرور تأیید نشد؛ اتصال و کد فعال‌سازی را بررسی کن.'
      : response.status === 404
        ? 'محتوای درخواستی در سرویس امن پیدا نشد.'
        : 'دریافت محتوای کامل از سرور ناموفق بود. اتصال را بررسی کن و دوباره تلاش کن.');
    error.status = response.status;
    error.code = errorBody?.error || 'content_api_failed';
    throw error;
  }
  return response.json();
}

export function fetchPremiumTopicContent(topicKey, credentials, options) {
  if (typeof topicKey !== 'string' || !topicKey.trim()) {
    return Promise.reject(new TypeError('topic_key_required'));
  }
  return requestJson(`/v1/topics/${encodeURIComponent(topicKey)}`, credentials, options);
}

export function fetchPremiumBookContent(bookId, credentials, options) {
  const id = Number(bookId);
  if (!Number.isInteger(id) || id < 1 || id > 5) {
    return Promise.reject(new TypeError('invalid_book_id'));
  }
  return requestJson(`/v1/books/${id}`, credentials, options);
}
