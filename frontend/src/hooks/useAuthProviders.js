import { useState, useEffect } from 'react';
import api from '../services/api';

let cachedProviders = null;
let inflightPromise = null;

export function clearAuthProvidersCache() {
  cachedProviders = null;
  inflightPromise = null;
}

/**
 * Discovers genuinely configured backend authentication providers (/api/v1/auth/providers).
 * Only displays methods that the server reports as active/configured.
 */
export default function useAuthProviders() {
  const supportsWebAuthn =
    typeof window !== 'undefined' && Boolean(window.PublicKeyCredential);

  const fallback = {
    password: true,
    mobile_otp: false,
    email_otp: false,
    google_oauth: false,
    webauthn_passkey: supportsWebAuthn,
    guest_demo: !import.meta.env.PROD || import.meta.env.VITE_ALLOW_DEMO_AUTH === 'true',
    loaded: false,
  };

  const [providers, setProviders] = useState(cachedProviders || fallback);

  useEffect(() => {
    if (cachedProviders) {
      setProviders(cachedProviders);
      return;
    }

    let active = true;
    const load = async () => {
      try {
        if (!inflightPromise) {
          inflightPromise = api.get('/auth/providers').finally(() => {
            inflightPromise = null;
          });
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
          };
          cachedProviders = normalized;
          if (active) setProviders(normalized);
          return;
        }
      } catch {
        // Silent safe fallback to password-only if discovery call fails offline
      }
      if (active) {
        setProviders((prev) => ({ ...prev, loaded: true }));
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [supportsWebAuthn]);

  return providers;
}
