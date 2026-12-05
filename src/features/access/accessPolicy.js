export const ACCESS_PRODUCT_ID = 'maseer28';
export const ACCESS_POLICY_VERSION = 2;
export const DEFAULT_FREE_ACCESS_PERCENT = 10;
export const DEFAULT_TOPIC_DAY_COUNT = 28;
export const DEFAULT_BOOK_IDS = Object.freeze([1, 2, 3, 4, 5]);
export const DEFAULT_BOOK_PAGE_COUNTS = Object.freeze({ 1: 93, 2: 257, 3: 272, 4: 120, 5: 205 });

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
 * The free share is calculated once across the unique core-content inventory:
 * all topic-day records plus all pages in the five built-in books. Assistant
 * guidance and reading recommendations are derived from those same topic-day
 * records, so they do not get counted as duplicate copies of the same content.
 * Whole-day granularity is rounded up; book-page allowances absorb the
 * difference so the combined inventory remains at the requested percentage.
 */
export function buildGlobalFreeBookPageLimits({
  topicCount = 34,
  dayCount = DEFAULT_TOPIC_DAY_COUNT,
  bookPageCounts = DEFAULT_BOOK_PAGE_COUNTS,
  freePercent = DEFAULT_FREE_ACCESS_PERCENT,
} = {}) {
  if (!Number.isInteger(topicCount) || topicCount < 0
    || !Number.isInteger(dayCount) || dayCount < 1
    || !Number.isFinite(freePercent) || freePercent <= 0 || freePercent > 100) {
    throw new RangeError('invalid_global_free_inventory');
  }
  const entries = Object.entries(bookPageCounts || {})
    .map(([id, count]) => [String(Number(id)), Number(count)])
    .filter(([id, count]) => /^[1-5]$/.test(id) && Number.isInteger(count) && count > 0)
    .sort(([a], [b]) => Number(a) - Number(b));
  const totalBookPages = entries.reduce((sum, [, count]) => sum + count, 0);
  const totalTopicDays = topicCount * dayCount;
  const totalContentUnits = totalTopicDays + totalBookPages;
  const targetFreeUnits = Math.ceil(totalContentUnits * freePercent / 100);
  const freeTopicUnits = topicCount * freeCount(dayCount, freePercent);
  const targetFreeBookPages = Math.max(0, Math.min(totalBookPages, targetFreeUnits - freeTopicUnits));
  const allocations = entries.map(([id, count]) => {
    const exact = totalBookPages ? targetFreeBookPages * count / totalBookPages : 0;
    return { id, count, pages: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let remaining = targetFreeBookPages - allocations.reduce((sum, item) => sum + item.pages, 0);
  allocations.sort((a, b) => b.remainder - a.remainder || Number(a.id) - Number(b.id));
  for (let index = 0; index < allocations.length && remaining > 0; index += 1, remaining -= 1) {
    allocations[index].pages += 1;
  }
  const bookPageLimits = Object.fromEntries(allocations
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map((item) => [item.id, Math.min(item.count, item.pages)]));
  return {
    bookPageLimits,
    totalTopicDays,
    totalBookPages,
    totalContentUnits,
    freeTopicUnits,
    freeBookPages: targetFreeBookPages,
    freeContentUnits: freeTopicUnits + targetFreeBookPages,
  };
}

export function buildFreeAccessPolicy({
  topicKeys = [],
  dayCount = DEFAULT_TOPIC_DAY_COUNT,
  bookIds = DEFAULT_BOOK_IDS,
  freePercent = DEFAULT_FREE_ACCESS_PERCENT,
  bookPageLimits = null,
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
  const inventoryLimits = buildGlobalFreeBookPageLimits({
    topicCount: keys.length,
    dayCount,
    freePercent,
  }).bookPageLimits;
  const suppliedLimits = bookPageLimits && typeof bookPageLimits === 'object' && !Array.isArray(bookPageLimits)
    ? bookPageLimits : inventoryLimits;
  const normalizedLimits = Object.fromEntries(ids.map((id) => [String(id), Number(suppliedLimits[id] ?? inventoryLimits[id] ?? 0)]));

  return {
    version: ACCESS_POLICY_VERSION,
    freePercent,
    inventory: {
      topicDays: keys.length * dayCount,
      bookPages: Object.values(DEFAULT_BOOK_PAGE_COUNTS).reduce((sum, count) => sum + count, 0),
      totalContentUnits: keys.length * dayCount + Object.values(DEFAULT_BOOK_PAGE_COUNTS).reduce((sum, count) => sum + count, 0),
      books: ids.length,
    },
    free: {
      topicDays: topicDayMap,
      assistantDays: Object.fromEntries(Object.entries(topicDayMap).map(([key, days]) => [key, [...days]])),
      readingRecommendationDays: Object.fromEntries(Object.entries(topicDayMap).map(([key, days]) => [key, [...days]])),
      bookIds: [...ids],
      bookPageLimits: normalizedLimits,
    },
  };
}

export function getFreeBookPageLimit(pageCount, freePercent = DEFAULT_FREE_ACCESS_PERCENT, bookId = null, bookPageLimits = null) {
  if (!Number.isInteger(pageCount) || pageCount < 1) return 0;
  if (!Number.isFinite(freePercent) || freePercent <= 0 || freePercent > 100) return 0;
  const configured = bookId !== null && bookPageLimits && Number(bookPageLimits[bookId]);
  if (Number.isInteger(configured) && configured >= 0) return Math.min(pageCount, configured);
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
    || !free.bookIds.every((id) => Number.isInteger(id) && id > 0)
    || !free.bookPageLimits || typeof free.bookPageLimits !== 'object' || Array.isArray(free.bookPageLimits)
    || free.bookIds.some((id) => !Number.isInteger(free.bookPageLimits[id]) || free.bookPageLimits[id] < 0)) {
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
    && resource.pageNumber <= Number(policy.free.bookPageLimits[resource.bookId] || 0)) {
    return { allowed: true, reason: 'free_book_page' };
  }
  return { allowed: false, reason: 'upgrade_required' };
}
