const TOKEN_KEY = 'token';
const REFRESH_TOKEN_KEY = 'refreshToken';
const USER_KEY = 'user';
const REMEMBER_ME_KEY = 'dr_agri_remember_me';
const PENDING_MFA_KEY = 'pending_mfa_token';
const PENDING_MFA_META_KEY = 'pending_mfa_meta';

const getSafeStorage = (kind) => {
  try {
    if (typeof window === 'undefined') return null;
    const storage = window[kind];
    if (
      storage &&
      typeof storage.getItem === 'function' &&
      typeof storage.setItem === 'function' &&
      typeof storage.removeItem === 'function'
    ) {
      return storage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return null;
};

export const getRememberMePreference = () => {
  const session = getSafeStorage('sessionStorage');
  const local = getSafeStorage('localStorage');

  try {
    if (session && session.getItem(REMEMBER_ME_KEY) === 'false') {
      return false;
    }
    if (local && local.getItem(REMEMBER_ME_KEY) === 'false') {
      return false;
    }
    if (local && local.getItem(REMEMBER_ME_KEY) === 'true') {
      return true;
    }
    if (
      session &&
      session.getItem(TOKEN_KEY) &&
      (!local || !local.getItem(TOKEN_KEY))
    ) {
      return false;
    }
  } catch {
    // Fallback to persistent storage by default for backward compatibility
  }
  return true;
};

export const setRememberMePreference = (rememberMe) => {
  const persistent = Boolean(rememberMe);
  const local = getSafeStorage('localStorage');
  const session = getSafeStorage('sessionStorage');

  try {
    if (persistent) {
      if (session) session.removeItem(REMEMBER_ME_KEY);
      if (local) local.setItem(REMEMBER_ME_KEY, 'true');
    } else {
      if (local) local.removeItem(REMEMBER_ME_KEY);
      if (session) session.setItem(REMEMBER_ME_KEY, 'false');
    }
  } catch {
    // Ignore storage errors
  }
};

export const readAuthStorage = (key) => {
  const local = getSafeStorage('localStorage');
  const session = getSafeStorage('sessionStorage');

  try {
    const remember = getRememberMePreference();
    if (!remember && session) {
      const sessionVal = session.getItem(key);
      if (sessionVal !== null && sessionVal !== undefined) {
        return sessionVal;
      }
    }
    if (local) {
      const localVal = local.getItem(key);
      if (localVal !== null && localVal !== undefined) {
        return localVal;
      }
    }
    if (session) {
      return session.getItem(key);
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
};

export const writeAuthStorage = (key, value, rememberMe) => {
  const persistent =
    rememberMe !== undefined ? Boolean(rememberMe) : getRememberMePreference();
  const local = getSafeStorage('localStorage');
  const session = getSafeStorage('sessionStorage');

  try {
    if (persistent) {
      if (session) session.removeItem(key);
      if (local) local.setItem(key, value);
    } else {
      if (local) local.removeItem(key);
      if (session) session.setItem(key, value);
    }
  } catch {
    // Ignore storage write errors
  }
};

export const removeAuthStorage = (key) => {
  const local = getSafeStorage('localStorage');
  const session = getSafeStorage('sessionStorage');

  try {
    if (local) local.removeItem(key);
  } catch {
    // Ignore
  }
  try {
    if (session) session.removeItem(key);
  } catch {
    // Ignore
  }
};

export const clearAuthStorage = () => {
  removeAuthStorage(TOKEN_KEY);
  removeAuthStorage(REFRESH_TOKEN_KEY);
  removeAuthStorage(USER_KEY);
  removeAuthStorage(REMEMBER_ME_KEY);
  clearPendingMfa();
};

export const storePendingMfa = (payload) => {
  const session = getSafeStorage('sessionStorage');
  if (!session || !payload) return;
  try {
    if (payload.mfa_token) {
      session.setItem(PENDING_MFA_KEY, payload.mfa_token);
    }
    const meta = {
      email_hint: payload.email_hint || '',
      mfa_methods: Array.isArray(payload.mfa_methods) ? payload.mfa_methods : ['totp', 'backup_code', 'email_otp'],
      remember_me: payload.remember_me !== undefined ? Boolean(payload.remember_me) : true,
    };
    session.setItem(PENDING_MFA_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore
  }
};

export const readPendingMfa = () => {
  const session = getSafeStorage('sessionStorage');
  if (!session) return null;
  try {
    const token = session.getItem(PENDING_MFA_KEY);
    if (!token) return null;
    let meta = {};
    const rawMeta = session.getItem(PENDING_MFA_META_KEY);
    if (rawMeta) {
      meta = JSON.parse(rawMeta);
    }
    return {
      mfa_token: token,
      email_hint: meta.email_hint || '',
      mfa_methods: Array.isArray(meta.mfa_methods) && meta.mfa_methods.length > 0
        ? meta.mfa_methods
        : ['totp', 'backup_code', 'email_otp'],
      remember_me: meta.remember_me !== undefined ? Boolean(meta.remember_me) : true,
    };
  } catch {
    return null;
  }
};

export const clearPendingMfa = () => {
  const session = getSafeStorage('sessionStorage');
  if (!session) return;
  try {
    session.removeItem(PENDING_MFA_KEY);
    session.removeItem(PENDING_MFA_META_KEY);
  } catch {
    // Ignore
  }
};
