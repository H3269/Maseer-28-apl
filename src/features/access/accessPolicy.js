export const ACCESS_PRODUCT_ID = 'maseer28';
export const ACCESS_POLICY_VERSION = 2;
export const DEFAULT_FREE_ACCESS_PERCENT = 10;
export const DEFAULT_TOPIC_DAY_COUNT = 28;
export const DEFAULT_BOOK_IDS = Object.freeze([1, 2, 3, 4, 5]);

function isPositiveDayList(value, dayCount = DEFAULT_TOPIC_DAY_COUNT) {
  return Array.isArray(value)
    && value.every((day) => Number.isInteger(day) && day >= 1 && day <= dayCount);
}

function isTopicMap(value, dayCount = DEFAULT_TOPIC_DAY_COUNT) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, days]) => key.trim().length > 0 && isPositiveDayList(days, dayCount)));
}

function freeCount(total, percent) {
  if (!Number.isInteger(total) || total < 0 || total === 0) return 0;
  return Math.min(total, Math.max(1, Math.ceil(total * percent / 100)));
}

/**
 * Each topic and each book is treated independently. A 28-day topic therefore
 * receives its first 3 days (3/28 = 10.71%, the nearest whole-day amount).
 * All five books remain discoverable; the reader separately limits free users
 * to the first 10% of each book's source pages.
 */
export function buildFreeAccessPolicy({
  topicKeys = [],
  dayCount = DEFAULT_TOPIC_DAY_COUNT,
  bookIds = DEFAULT_BOOK_IDS,
  freePercent = DEFAULT_FREE_ACCESS_PERCENT,
} = {}) {
  const keys = [...new Set((Array.isArray(topicKeys) ? topicKeys : [])
    .filter((key) => typeof key === 'string' && key.trim())
    .map((key) => key.trim()))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const ids = [...new Set((Array.isArray(bookIds) ? bookIds : [])
    .filter((id) => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);

  if (!Number.isFinite(freePercent) || freePercent <= 0 || freePercent > 100) {
    throw new RangeError('free_percent_must_be_between_0_and_100');
  }
  if (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > DEFAULT_TOPIC_DAY_COUNT) {
    throw new RangeError('invalid_topic_day_count');
  }

  const perTopicFreeDays = freeCount(dayCount, freePercent);
  const topicDayMap = Object.fromEntries(keys.map((key) => [key, Array.from({ length: perTopicFreeDays }, (_, index) => index + 1)]));
  const bookFreeIds = ids;

  return {
    version: ACCESS_POLICY_VERSION,
    freePercent,
    inventory: {
      topicDays: keys.length * dayCount,
      assistantDays: keys.length * dayCount,
      readingRecommendationDays: keys.length * dayCount,
      books: ids.length,
    },
    free: {
      topicDays: topicDayMap,
      assistantDays: Object.fromEntries(Object.entries(topicDayMap).map(([key, days]) => [key, [...days]])),
      readingRecommendationDays: Object.fromEntries(Object.entries(topicDayMap).map(([key, days]) => [key, [...days]])),
      bookIds: [...bookFreeIds],
    },
  };
}

export function getFreeBookPageLimit(pageCount, freePercent = DEFAULT_FREE_ACCESS_PERCENT) {
  if (!Number.isInteger(pageCount) || pageCount < 1) return 0;
  if (!Number.isFinite(freePercent) || freePercent <= 0 || freePercent > 100) return 0;
  return Math.max(1, Math.min(pageCount, Math.ceil(pageCount * freePercent / 100)));
}

export function validateAccessPolicy(policy) {
  if (!policy || typeof policy !== 'object' || policy.version !== ACCESS_POLICY_VERSION) {
    return { valid: false, reason: 'unsupported_policy_version' };
  }
  const free = policy.free;
  if (!free || typeof free !== 'object'
    || !isTopicMap(free.topicDays)
    || !isTopicMap(free.assistantDays)
    || !isTopicMap(free.readingRecommendationDays)
    || !Array.isArray(free.bookIds)
    || !free.bookIds.every((id) => Number.isInteger(id) && id > 0)) {
    return { valid: false, reason: 'invalid_free_policy' };
  }
  if (policy.freePercent !== undefined
    && (!Number.isFinite(policy.freePercent) || policy.freePercent <= 0 || policy.freePercent > 100)) {
    return { valid: false, reason: 'invalid_free_percent' };
  }
  return { valid: true, reason: null };
}

export function isFullAccessEntitlement(entitlement) {
  return Boolean(entitlement
    && entitlement.productId === ACCESS_PRODUCT_ID
    && entitlement.level === 'full'
    && entitlement.status === 'active'
    && (!entitlement.expiresAt || Date.parse(entitlement.expiresAt) > Date.now()));
}

export function canAccessResource({ policy, entitlement, resource }) {
  if (isFullAccessEntitlement(entitlement)) return { allowed: true, reason: 'full_access' };
  const validation = validateAccessPolicy(policy);
  if (!validation.valid) return { allowed: false, reason: validation.reason };
  if (!resource || typeof resource !== 'object') return { allowed: false, reason: 'invalid_resource' };

  const topicKey = typeof resource.topicKey === 'string' ? resource.topicKey : '';
  if (resource.type === 'topic-day' && topicKey
    && policy.free.topicDays[topicKey]?.includes(resource.day)) {
    return { allowed: true, reason: 'free_policy' };
  }
  if (resource.type === 'assistant-day' && topicKey
    && policy.free.assistantDays[topicKey]?.includes(resource.day)) {
    return { allowed: true, reason: 'free_policy' };
  }
  if (resource.type === 'reading-recommendation-day' && topicKey
    && policy.free.readingRecommendationDays[topicKey]?.includes(resource.day)) {
    return { allowed: true, reason: 'free_policy' };
  }
  if (resource.type === 'book' && policy.free.bookIds.includes(resource.bookId)) {
    return { allowed: true, reason: 'free_book_preview' };
  }
  if (resource.type === 'book-page' && policy.free.bookIds.includes(resource.bookId)
    && Number.isInteger(resource.pageNumber) && Number.isInteger(resource.pageCount)
    && resource.pageNumber >= 1
    && resource.pageNumber <= getFreeBookPageLimit(resource.pageCount, policy.freePercent)) {
    return { allowed: true, reason: 'free_book_page' };
  }
  return { allowed: false, reason: 'upgrade_required' };
}
