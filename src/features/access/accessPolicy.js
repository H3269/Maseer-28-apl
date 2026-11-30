export const ACCESS_PRODUCT_ID = 'maseer28';
export const ACCESS_POLICY_VERSION = 1;

function isPositiveDayList(value) {
  return Array.isArray(value)
    && value.every((day) => Number.isInteger(day) && day >= 1 && day <= 28);
}

function isTopicMap(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, days]) => key.trim().length > 0 && isPositiveDayList(days)));
}

/**
 * Validate the one centrally managed free-access policy.
 * Empty lists are valid while the owner is still deciding the initial free tier.
 */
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
  return { valid: true, reason: null };
}

export function isFullAccessEntitlement(entitlement) {
  return Boolean(entitlement
    && entitlement.productId === ACCESS_PRODUCT_ID
    && entitlement.level === 'full'
    && entitlement.status === 'active'
    && (!entitlement.expiresAt || Date.parse(entitlement.expiresAt) > Date.now()));
}

/**
 * All paid/free decisions go through this function; UI components must not
 * implement their own topic/day/book checks.
 */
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
