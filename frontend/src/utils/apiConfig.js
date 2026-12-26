import axios from 'axios';
import {
  readAuthStorage,
  writeAuthStorage,
  clearAuthStorage,
} from './authStorage';

export const PRODUCTION_API_URL = 'https://dr-agri-ai.onrender.com/api/v1';
export const PRODUCTION_WS_HOST = 'dr-agri-ai.onrender.com';

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isLocalBrowserHost(hostname) {
  if (!hostname || typeof hostname !== 'string') return false;
  return LOCAL_HOSTNAMES.has(hostname.trim().toLowerCase());
}

export function isLocalTargetUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return isLocalBrowserHost(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Resolves the authoritative API base URL across Vite dev, Vercel production, and Vitest.
 * Never leaks localhost/127.0.0.1 URLs when running on a deployed public host.
 */
export function resolveApiBaseUrl({
  configuredApiUrl = import.meta.env.VITE_API_URL,
  hostname = typeof window !== 'undefined' ? window.location?.hostname || '' : '',
  isDev = Boolean(import.meta.env.DEV),
} = {}) {
  const onLocalHost = isLocalBrowserHost(hostname);
  const raw = String(configuredApiUrl || '').trim().replace(/\/+$/, '');

  if (raw) {
    if (!onLocalHost && hostname && isLocalTargetUrl(raw)) {
      return PRODUCTION_API_URL;
    }
    return raw;
  }

  if (isDev && onLocalHost) {
    return '/api/v1';
  }
  return PRODUCTION_API_URL;
}

export function resolveAbsoluteApiBaseUrl(options = {}) {
  const base = resolveApiBaseUrl(options);
  if (base.startsWith('http://') || base.startsWith('https://')) {
    return base;
  }
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '';
  return origin ? `${origin}${base.startsWith('/') ? '' : '/'}${base}` : PRODUCTION_API_URL;
}

export function resolveOAuthUrl(oauthPath = '/oauth/login/google') {
  const normalizedPath = oauthPath.startsWith('/') ? oauthPath : `/${oauthPath}`;
  return `${resolveApiBaseUrl()}${normalizedPath}`;
}

export function resolveWsUrl(
  wsPath,
  {
    configuredWsHost = import.meta.env.VITE_WS_HOST,
    configuredApiUrl = import.meta.env.VITE_API_URL,
    hostname = typeof window !== 'undefined' ? window.location?.hostname || '' : '',
    protocol = typeof window !== 'undefined' ? window.location?.protocol || 'http:' : 'http:',
  } = {}
) {
  const normalizedPath = wsPath.startsWith('/') ? wsPath : `/${wsPath}`;
  const onLocalHost = isLocalBrowserHost(hostname);
  const wsProto = protocol === 'https:' ? 'wss:' : 'ws:';

  const cleanWsHost = String(configuredWsHost || '').trim();
  if (cleanWsHost && (onLocalHost || !hostname || !isLocalBrowserHost(cleanWsHost.split(':')[0]))) {
    return `${wsProto}//${cleanWsHost}${normalizedPath}`;
  }

  const resolvedApi = resolveApiBaseUrl({ configuredApiUrl, hostname });
  if (resolvedApi.startsWith('http://') || resolvedApi.startsWith('https://')) {
    try {
      const parsed = new URL(resolvedApi);
      const parsedProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${parsedProto}//${parsed.host}${normalizedPath}`;
    } catch {}
  }

  if (onLocalHost && typeof window !== 'undefined' && window.location?.host) {
    return `${wsProto}//${window.location.host}${normalizedPath}`;
  }
  return `${wsProto}//${onLocalHost ? 'localhost:8000' : PRODUCTION_WS_HOST}${normalizedPath}`;
}

export function isOfflineBrowser() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function isRetryableNetworkError(error) {
  if (!error || isOfflineBrowser()) return false;
  if (!error.response) return true;
  const status = error.response.status;
  return status === 502 || status === 503 || status === 504;
}

export async function requestWithBoundedRetry(
  requestFn,
  {
    maxAttempts = 3,
    delaysMs = [350, 900],
    isIdempotent = true,
    onRetry,
  } = {}
) {
  const attempts = isIdempotent ? Math.max(1, maxAttempts) : 1;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await requestFn(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= attempts || !isRetryableNetworkError(error)) {
        throw error;
      }
      if (typeof onRetry === 'function') {
        onRetry({ attempt, nextAttempt: attempt + 1, maxAttempts: attempts, error });
      }
      const delay = delaysMs[attempt - 1] ?? delaysMs[delaysMs.length - 1] ?? 500;
      if (delay > 0) {
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw lastError;
}

let inFlightRefreshPromise = null;
let lastNetworkFailureAt = 0;

export function _resetRefreshTransportForTests() {
  inFlightRefreshPromise = null;
  lastNetworkFailureAt = 0;
}

/**
 * Single-flight session refresh shared by both authSlice.restoreSession and api 401 interceptor.
 * Prevents duplicate concurrent /auth/refresh calls and preserves cached sessions across offline/network errors.
 */
export async function refreshSessionSingleFlight({
  apiUrl = resolveApiBaseUrl(),
  timeoutMs = 12000,
  minCooldownMs = 3000,
  force = false,
} = {}) {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }

  if (isOfflineBrowser()) {
    const offlineErr = new Error('You are offline.');
    offlineErr.code = 'ERR_NETWORK';
    offlineErr.isOffline = true;
    throw offlineErr;
  }

  const now = Date.now();
  if (!force && lastNetworkFailureAt && now - lastNetworkFailureAt < minCooldownMs) {
    const cooldownErr = new Error('Recent backend connectivity failure; awaiting cooldown.');
    cooldownErr.code = 'ERR_CONNECTION_COOLDOWN';
    cooldownErr.isCooldown = true;
    throw cooldownErr;
  }

  const storedRefreshToken = readAuthStorage('refreshToken');
  const headers = {};
  if (storedRefreshToken) {
    headers['X-Refresh-Token'] = storedRefreshToken;
  }

  inFlightRefreshPromise = (async () => {
    try {
      const refreshResponse = await axios.post(
        `${apiUrl}/auth/refresh`,
        { refresh_token: storedRefreshToken || undefined },
        {
          headers,
          withCredentials: true,
          timeout: timeoutMs,
        }
      );

      lastNetworkFailureAt = 0;
      const { access_token, refresh_token: newRefreshToken, user } = refreshResponse.data || {};
      if (!access_token) {
        throw new Error('No access token received from refresh session');
      }

      writeAuthStorage('token', access_token);
      if (newRefreshToken) {
        writeAuthStorage('refreshToken', newRefreshToken);
      }
      if (user) {
        writeAuthStorage('user', JSON.stringify(user));
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('auth:refreshed', {
            detail: { token: access_token, refreshToken: newRefreshToken, user },
          })
        );
      }

      return {
        access_token,
        refresh_token: newRefreshToken || storedRefreshToken,
        user,
      };
    } catch (refreshError) {
      const status = refreshError?.response?.status;
      if (status === 401 || status === 403 || status === 423) {
        clearAuthStorage();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('auth:unauthorized', {
              detail: { reason: 'session_expired' },
            })
          );
        }
      } else {
        lastNetworkFailureAt = Date.now();
      }
      throw refreshError;
    } finally {
      inFlightRefreshPromise = null;
    }
  })();

  return inFlightRefreshPromise;
}
