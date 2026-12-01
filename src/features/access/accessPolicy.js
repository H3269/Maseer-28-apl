export const ACCESS_PRODUCT_ID = 'maseer28';
export const ACCESS_POLICY_VERSION = 1;
export const DEFAULT_FREE_ACCESS_PERCENT = 10;
export const DEFAULT_TOPIC_DAY_COUNT = 28;
export const DEFAULT_BOOK_IDS = Object.freeze([1, 2, 3, 4, 5]);

function isPositiveDayList(value) {
  return Array.isArray(value)
    && value.every((day) => Number.isInteger(day) && day >= 1 && day <= DEFAULT_TOPIC_DAY_COUNT);
}

function isTopicMap(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, days]) => key.trim().length > 0 && isPositiveDayList(days)));
}

function freeQuota(total, percent) {
  if (!Number.isInteger(total) || total < 0) return 0;
  if (total === 0) return 0;
  // Each service category gets a visible starting point; the resulting global
  // free share remains approximately 10% because the book catalogue is small.
  return Math.min(total, Math.max(1, Math.floor(total * percent / 100)));
}

/**
 * Select a deterministic, evenly distributed free sample from the complete
 * content inventory. Every topic receives at least two free days when the
 * catalogue has 34 topics; the remaining quota is spread over the next day.
 * The same policy is generated for every user and every installation.
 */
function stableTopicHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function selectBalancedTopicDays(topicKeys, dayCount, quota) {
  const keys = [...new Set(topicKeys)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const result = Object.fromEntries(keys.map((key) => [key, []]));
  if (!keys.length || quota <= 0) return result;

  // A stable hash distributes the small remainder without systematically
  // favoring alphabetically early topics. Every topic still gets the first
  // two days before any topic receives a third free day.
  const selectionOrder = [...keys].sort((a, b) => (
    stableTopicHash(a) - stableTopicHash(b) || (a < b ? -1 : a > b ? 1 : 0)
  ));
  const pairs = [];
  for (let day = 1; day <= dayCount; day += 1) {
    for (const topicKey of selectionOrder) pairs.push({ topicKey, day });
  }

  for (const { topicKey, day } of pairs.slice(0, quota)) result[topicKey].push(day);
  return result;
}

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

  const topicResourceCount = keys.length * dayCount;
  const assistantResourceCount = topicResourceCount;
  const topicFreeCount = freeQuota(topicResourceCount, freePercent);
  const assistantFreeCount = freeQuota(assistantResourceCount, freePercent);
  const bookFreeCount = freeQuota(ids.length, freePercent);

  return {
    version: ACCESS_POLICY_VERSION,
    freePercent,
    inventory: {
      topicDays: topicResourceCount,
      assistantDays: assistantResourceCount,
      books: ids.length,
    },
    free: {
      topicDays: selectBalancedTopicDays(keys, dayCount, topicFreeCount),
      assistantDays: selectBalancedTopicDays(keys, dayCount, assistantFreeCount),
      bookIds: ids.slice(0, bookFreeCount),
    },
  };
}

export function validateAccessPolicy(policy) {
  if (!policy || typeof policy !== 'object' || policy.version !== ACCESS_POLICY_VERSION) {
    return { valid: false, reason: 'unsupported_policy_version' };
  }
  const free = policy.free;
  if (!free || typeof free !== 'object'
    || !isTopicMap(free.topicDays)
    || !isTopicMap(free.assistantDays)
    || !Array.isArray(free.bookIds)
    || !free.bookIds.every((id) => Number.isInteger(id) && id >= 1 && id <= 5)) {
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
  if (resource.type === 'book' && policy.free.bookIds.includes(resource.bookId)) {
    return { allowed: true, reason: 'free_policy' };
  }
  return { allowed: false, reason: 'upgrade_required' };
}
