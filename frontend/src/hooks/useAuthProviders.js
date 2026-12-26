import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../services/api';
import { isRetryableNetworkError } from '../utils/apiConfig';

let cachedProviders = null;
let inflightPromise = null;
const providerSubscribers = new Set();

function notifySubscribers(nextState) {
  providerSubscribers.forEach((listener) => {
    try {
      listener(nextState);
    } catch {
      // ignore unmounted subscriber
    }
  });
}

export function clearAuthProvidersCache() {
  cachedProviders = null;
  inflightPromise = null;
}

/**
 * Discovers genuinely configured backend authentication providers (/api/v1/auth/providers).
 * Only displays methods that the server reports as active/configured, and recovers automatically
 * if the backend was waking up or temporarily unreachable on first page load.
 */
export default function useAuthProviders() {
  const supportsWebAuthn =
    typeof window !== 'undefined' && Boolean(window.PublicKeyCredential);

  const buildFallback = useCallback(
    (overrides = {}) => ({
      password: true,
      mobile_otp: false,
      email_otp: false,
      google_oauth: false,
      webauthn_passkey: supportsWebAuthn,
      guest_demo: !import.meta.env.PROD || import.meta.env.VITE_ALLOW_DEMO_AUTH === 'true',
      loaded: false,
      unavailable: false,
      ...overrides,
    }),
    [supportsWebAuthn]
  );

  const [providers, setProviders] = useState(() => cachedProviders || buildFallback());
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef(null);
  const unavailableRef = useRef(Boolean(providers.unavailable));
  unavailableRef.current = Boolean(providers.unavailable);

  const fetchProviders = useCallback(
    async ({ force = false } = {}) => {
      if (force) {
        cachedProviders = null;
      } else if (cachedProviders) {
        setProviders(cachedProviders);
        return cachedProviders;
      }

      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }

      try {
        if (!inflightPromise || force) {
          const req = api.get('/auth/providers').finally(() => {
            if (inflightPromise === req) {
              inflightPromise = null;
            }
          });
          inflightPromise = req;
        }
        const res = await inflightPromise;
        const data = res?.data;
        if (data && typeof data === 'object' && 'password' in data) {
          const normalized = {
            password: Boolean(data.password),
            mobile_otp: Boolean(data.mobile_otp),
            email_otp: Boolean(data.email_otp),
            google_oauth: Boolean(data.google_oauth),
            webauthn_passkey: Boolean(data.webauthn_passkey) && supportsWebAuthn,
            guest_demo: Boolean(data.guest_demo),
            loaded: true,
            unavailable: false,
          };
          retryCountRef.current = 0;
          cachedProviders = normalized;
          notifySubscribers(normalized);
          return normalized;
        }

        // Handle empty test mocks gracefully without triggering an unavailable banner
        setProviders((prev) => ({ ...prev, loaded: true, unavailable: false }));
        return null;
      } catch (err) {
        const nextUnavailable = buildFallback({ loaded: true, unavailable: true });
        notifySubscribers(nextUnavailable);

        const isTestMode =
          typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test';
        if (!isTestMode && isRetryableNetworkError(err) && retryCountRef.current < 3) {
          const delayMs = 2500 * (2 ** retryCountRef.current);
          retryCountRef.current += 1;
          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null;
            fetchProviders({ force: true });
          }, delayMs);
        }
        return null;
      }
    },
    [buildFallback, supportsWebAuthn]
  );

  useEffect(() => {
    const subscriber = (next) => setProviders(next);
    providerSubscribers.add(subscriber);

    if (cachedProviders) {
      setProviders(cachedProviders);
    } else {
      fetchProviders();
    }

    const handleRecover = () => {
      if (unavailableRef.current || !cachedProviders) {
        fetchProviders({ force: true });
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleRecover);
      window.addEventListener('focus', handleRecover);
    }

    return () => {
      providerSubscribers.delete(subscriber);
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleRecover);
        window.removeEventListener('focus', handleRecover);
      }
    };
  }, [fetchProviders]);

  const refresh = useCallback(() => fetchProviders({ force: true }), [fetchProviders]);

  return {
    ...providers,
    refresh,
  };
}
