import api from '../services/api';
import { requestWithBoundedRetry, isOfflineBrowser } from './apiConfig';

const DRAFT_PREFIX = 'dr_agri_onboarding_v2:';
const PENDING_PREFIX = 'dr_agri_onboarding_pending:';
const POSTPONED_PREFIX = 'dr_agri_onboarding_postponed:';

const syncLocks = new Map();

function userKey(prefix, userId) {
  return userId ? `${prefix}${userId}` : null;
}

export function generateOnboardingIdempotencyKey(userId) {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `onb-${userId || 'anon'}-${randomPart}`;
}

export function readOnboardingDraft(userId) {
  const key = userKey(DRAFT_PREFIX, userId);
  if (!key) return {};
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function writeOnboardingDraft(userId, draft) {
  const key = userKey(DRAFT_PREFIX, userId);
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {}
}

export function clearOnboardingDraft(userId) {
  const key = userKey(DRAFT_PREFIX, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {}
}

export function getPendingOnboardingSync(userId) {
  const key = userKey(PENDING_PREFIX, userId);
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && parsed.payload ? parsed : null;
  } catch {
    return null;
  }
}

export function queuePendingOnboardingSync(userId, payload, action = 'complete') {
  const key = userKey(PENDING_PREFIX, userId);
  if (!key || !payload) return null;
  const existing = getPendingOnboardingSync(userId);
  const idempotencyKey =
    payload.idempotency_key ||
    existing?.idempotencyKey ||
    generateOnboardingIdempotencyKey(userId);

  const record = {
    action,
    idempotencyKey,
    payload: { ...payload, idempotency_key: idempotencyKey },
    queuedAt: Date.now(),
  };
  try {
    localStorage.setItem(key, JSON.stringify(record));
  } catch {}
  return record;
}

export function clearPendingOnboardingSync(userId) {
  const key = userKey(PENDING_PREFIX, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {}
}

export function isOnboardingPostponed(user) {
  const userId = user?.id || user?._id;
  if (!userId || user?.is_onboarded) return false;
  const key = userKey(POSTPONED_PREFIX, userId);
  if (!key) return false;
  try {
    return sessionStorage.getItem(key) === '1' || localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingPostponed(userId) {
  const key = userKey(POSTPONED_PREFIX, userId);
  if (!key) return;
  try {
    sessionStorage.setItem(key, '1');
    localStorage.setItem(key, '1');
  } catch {}
}

export function clearOnboardingPostponed(userId) {
  const key = userKey(POSTPONED_PREFIX, userId);
  if (!key) return;
  try {
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  } catch {}
}

export function clearAllOnboardingLocalState(userId) {
  if (userId) {
    clearOnboardingDraft(userId);
    clearPendingOnboardingSync(userId);
    clearOnboardingPostponed(userId);
    return;
  }
  try {
    for (const store of [localStorage, sessionStorage]) {
      for (let i = store.length - 1; i >= 0; i -= 1) {
        const k = store.key(i);
        if (k && (k.startsWith(DRAFT_PREFIX) || k.startsWith(PENDING_PREFIX) || k.startsWith(POSTPONED_PREFIX))) {
          store.removeItem(k);
        }
      }
    }
  } catch {}
}

export async function submitOnboardingProfile(payload, { retryOptions } = {}) {
  const headers = {};
  if (payload?.idempotency_key) {
    headers['X-Idempotency-Key'] = payload.idempotency_key;
  }
  return requestWithBoundedRetry(
    () => api.post('/auth/onboarding', payload, Object.keys(headers).length ? { headers } : undefined),
    {
      maxAttempts: 3,
      delaysMs: [350, 900],
      isIdempotent: true,
      ...(retryOptions || {}),
    }
  );
}

/**
 * Synchronizes any queued offline onboarding preferences for the currently authenticated user.
 * Uses a single-flight lock per account and clears local pending state only after HTTP confirmation.
 */
export async function syncPendingOnboardingForUser(user, { onSynced, retryOptions } = {}) {
  const userId = user?.id || user?._id;
  if (!userId || user?.is_onboarded) return null;
  if (isOfflineBrowser()) return null;

  const pending = getPendingOnboardingSync(userId);
  if (!pending?.payload) return null;

  if (syncLocks.has(userId)) {
    return syncLocks.get(userId);
  }

  const runPromise = (async () => {
    try {
      const res = await submitOnboardingProfile(pending.payload, { retryOptions });
      const savedUser = res?.data;
      if (savedUser && typeof savedUser === 'object') {
        clearPendingOnboardingSync(userId);
        clearOnboardingDraft(userId);
        clearOnboardingPostponed(userId);
        onSynced?.(savedUser);
        return savedUser;
      }
      return null;
    } catch (err) {
      const status = err?.response?.status;
      if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
        clearPendingOnboardingSync(userId);
      }
      return null;
    } finally {
      syncLocks.delete(userId);
    }
  })();

  syncLocks.set(userId, runPromise);
  return runPromise;
}
