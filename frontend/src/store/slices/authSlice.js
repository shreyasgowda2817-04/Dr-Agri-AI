import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import axios from 'axios';
import api from '../../services/api';
import { clearFetchCache } from '../../hooks/useFetchWithCache';
import {
  readAuthStorage,
  writeAuthStorage,
  removeAuthStorage,
  clearAuthStorage,
  setRememberMePreference,
} from '../../utils/authStorage';

import {
  resolveApiBaseUrl,
  refreshSessionSingleFlight,
  isOfflineBrowser,
} from '../../utils/apiConfig';
import { clearAllOnboardingLocalState } from '../../utils/onboardingSync';

const API_URL = resolveApiBaseUrl();

// Safe dual-storage helpers (localStorage for remember_me=true, sessionStorage for session-only)
const getStoredItem = (key) => readAuthStorage(key);

const setStoredItem = (key, val, rememberMe) => {
  writeAuthStorage(key, val, rememberMe);
};

const removeStoredItem = (key) => {
  removeAuthStorage(key);
};

// Check if a JWT token is expired using local client timestamp with a 10s grace buffer
export const isTokenExpired = (token) => {
  if (!token || typeof token !== 'string') return true;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return true;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const { exp } = JSON.parse(jsonPayload);
    if (!exp) return false;
    return Date.now() >= (exp * 1000) - 10000;
  } catch {
    return false; // If unable to decode locally, let server validate
  }
};

const normalizeAuthUser = (user) => {
  if (!user || typeof user !== 'object') return user;
  if (user.two_factor_enabled) {
    return {
      ...user,
      mfa_enrollment_required: false,
    };
  }
  return user;
};

// Restore the farmer's session automatically across page refreshes, tabs, and browser restarts
export const restoreSession = createAsyncThunk(
  'auth/restoreSession',
  async (_, { rejectWithValue }) => {
    const token = getStoredItem('token');
    const refreshToken = getStoredItem('refreshToken');

    // Step 1: If an unexpired access token exists in storage, verify/refresh user profile via /auth/me
    if (token && !isTokenExpired(token)) {
      if (isOfflineBrowser()) {
        const cachedUserStr = getStoredItem('user');
        let cachedUser = null;
        try {
          cachedUser = cachedUserStr ? JSON.parse(cachedUserStr) : null;
        } catch {}
        return { user: cachedUser, token, refreshToken, isOffline: true };
      }
      try {
        const response = await axios.get(`${API_URL}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
          withCredentials: true,
          timeout: 10000,
        });
        if (response.data) {
          const cleanUser = normalizeAuthUser(response.data);
          setStoredItem('user', JSON.stringify(cleanUser));
          return { user: cleanUser, token, refreshToken };
        }
      } catch (err) {
        // If network error, timeout, or server sleeping, PRESERVE cached session (offline resilience)
        if (!err.response || err.response.status >= 500 || err.code === 'ERR_NETWORK') {
          console.warn("Server unavailable or warming up. Preserving persistent offline session.");
          const cachedUserStr = getStoredItem('user');
          let cachedUser = null;
          try {
            cachedUser = cachedUserStr ? JSON.parse(cachedUserStr) : null;
          } catch {}
          return { user: cachedUser, token, refreshToken, isOffline: true };
        }
        // 401 error indicates access token expired/invalid, proceed to refresh step
      }
    }

    // Step 2: Deduplicated single-flight session refresh across app boot and API interceptor
    try {
      const refreshed = await refreshSessionSingleFlight({ apiUrl: API_URL, timeoutMs: 12000 });
      const cleanUser = normalizeAuthUser(refreshed.user);
      const finalRefreshToken = refreshed.refresh_token || refreshToken;
      if (cleanUser) setStoredItem('user', JSON.stringify(cleanUser));
      return { user: cleanUser, token: refreshed.access_token, refreshToken: finalRefreshToken };
    } catch (refreshErr) {
      // If network error, offline, cooldown, or server down, DO NOT log out! Keep cached credentials
      if (
        !refreshErr.response ||
        refreshErr.response.status >= 500 ||
        refreshErr.code === 'ERR_NETWORK' ||
        refreshErr.code === 'ERR_CONNECTION_COOLDOWN' ||
        refreshErr.isOffline
      ) {
        console.warn("Refresh request failed due to network/server timeout. Retaining cached session.");
        const cachedUserStr = getStoredItem('user');
        let cachedUser = null;
        try {
          cachedUser = cachedUserStr ? JSON.parse(cachedUserStr) : null;
        } catch {}
        if (cachedUser || token || refreshToken) {
          return { user: cachedUser, token, refreshToken, isOffline: true };
        }
      }

      // Explicit 401/403: Server confirmed session is revoked or expired
      removeStoredItem('token');
      removeStoredItem('refreshToken');
      removeStoredItem('user');
      clearAllOnboardingLocalState();
      return rejectWithValue('Session revoked or expired');
    }
  },
  {
    condition: (arg, { getState }) => {
      const { auth } = getState() || {};
      if (!auth) return true;
      if (auth.isRestoring) return false;
      if (auth.hasResolvedInitialAuth && !arg?.force) return false;
      return true;
    }
  }
);

// Fetch updated user profile
export const fetchUser = createAsyncThunk(
  'auth/fetchUser',
  async (_, { rejectWithValue }) => {
    const token = getStoredItem('token');
    if (!token) return rejectWithValue('No token found');

    try {
      const response = await api.get('/auth/me');
      return response.data;
    } catch (error) {
      return rejectWithValue(error.response?.data?.detail || 'Session expired');
    }
  },
  {
    condition: (_, { getState }) => {
      const { auth } = getState() || {};
      if (auth && auth.isFetchingUser) {
        return false;
      }
      return true;
    }
  }
);

// Logout user: revokes session in backend database, clears cookies and storage, and resets state
export const logoutUser = createAsyncThunk(
  'auth/logoutUser',
  async (_, { dispatch }) => {
    const refreshToken = getStoredItem('refreshToken');
    try {
      await api.post(
        '/auth/logout',
        { refresh_token: refreshToken || undefined },
        {
          headers: refreshToken ? { 'X-Refresh-Token': refreshToken } : {},
          withCredentials: true,
        }
      );
    } catch (err) {
      console.warn("Server logout request error:", err);
    } finally {
      try {
        const { unregisterBrowserPushOnLogout } = await import('../../services/pushService');
        await unregisterBrowserPushOnLogout();
      } catch {}
      try {
        const { resetNotifications } = await import('./notificationSlice');
        dispatch(resetNotifications());
      } catch {}
      clearFetchCache();
      removeStoredItem('token');
      removeStoredItem('refreshToken');
      removeStoredItem('user');
      removeStoredItem('dr_agri_delivery_address');
      removeStoredItem('dr_agri_delivery_pincode');
      removeStoredItem('agrivision_cart');
      removeStoredItem('notificationsClearedAt');
      removeStoredItem('dr_agri_onboarding_draft');
      clearAllOnboardingLocalState();
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.removeItem('post_auth_redirect');
          Object.keys(window.sessionStorage).forEach((k) => {
            if (k.startsWith('dr_agri_checkout_state:')) {
              window.sessionStorage.removeItem(k);
            }
          });
        }
      } catch {}
      dispatch(authSlice.actions.logout());
    }
  }
);

const savedToken = getStoredItem('token');
const savedRefreshToken = getStoredItem('refreshToken');
const savedUserStr = getStoredItem('user');
let savedUser = null;
try {
  savedUser = savedUserStr ? JSON.parse(savedUserStr) : null;
} catch {
  savedUser = null;
}

const initialState = {
  user: savedUser,
  token: savedToken,
  refreshToken: savedRefreshToken,
  isAuthenticated: !!(savedToken || savedRefreshToken),
  isInitializing: true, // Application starts in initializing state until initial session check finishes
  authLoading: true,    // Alias for isInitializing during initial boot
  hasResolvedInitialAuth: false, // Prevents full-screen "Verifying session..." from ever re-appearing on route navigation
  isFetchingUser: false,
  loading: false,       // Non-blocking: background session restoration
  isRestoring: false,
  error: null,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    loginSuccess: (state, action) => {
      const payload = action.payload;
      const rememberMe =
        payload && typeof payload === 'object' && payload.remember_me !== undefined
          ? Boolean(payload.remember_me)
          : undefined;
      if (rememberMe !== undefined) {
        setRememberMePreference(rememberMe);
      }
      if (typeof payload === 'string') {
        setStoredItem('token', payload, rememberMe);
        state.token = payload;
        state.isAuthenticated = true;
      } else if (payload && (payload.access_token || payload.token)) {
        const token = payload.access_token || payload.token;
        const refreshToken = payload.refresh_token || payload.refreshToken;
        setStoredItem('token', token, rememberMe);
        state.token = token;
        if (refreshToken) {
          setStoredItem('refreshToken', refreshToken, rememberMe);
          state.refreshToken = refreshToken;
        }
        if (payload.user) {
          const cleanUser = normalizeAuthUser(payload.user);
          state.user = cleanUser;
          setStoredItem('user', JSON.stringify(cleanUser), rememberMe);
        }
        state.isAuthenticated = true;
      }
      state.isInitializing = false;
      state.authLoading = false;
      state.hasResolvedInitialAuth = true;
      state.loading = false;
      state.error = null;
    },
    logout: (state) => {
      clearFetchCache();
      clearAuthStorage();
      removeStoredItem('dr_agri_delivery_address');
      removeStoredItem('dr_agri_delivery_pincode');
      removeStoredItem('agrivision_cart');
      removeStoredItem('notificationsClearedAt');
      removeStoredItem('dr_agri_onboarding_draft');
      clearAllOnboardingLocalState();
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.removeItem('post_auth_redirect');
          Object.keys(window.sessionStorage).forEach((k) => {
            if (k.startsWith('dr_agri_checkout_state:')) {
              window.sessionStorage.removeItem(k);
            }
          });
        }
      } catch {}
      state.user = null;
      state.token = null;
      state.refreshToken = null;
      state.isAuthenticated = false;
      state.isInitializing = false;
      state.authLoading = false;
      state.hasResolvedInitialAuth = true;
      state.isRestoring = false;
      state.isFetchingUser = false;
      state.loading = false;
      state.error = null;
    },
    setTokenFromOAuth: (state, action) => {
      const payload = action.payload;
      setRememberMePreference(true);
      if (typeof payload === 'string') {
        setStoredItem('token', payload, true);
        state.token = payload;
      } else if (payload && payload.token) {
        setStoredItem('token', payload.token, true);
        state.token = payload.token;
        if (payload.refreshToken) {
          setStoredItem('refreshToken', payload.refreshToken, true);
          state.refreshToken = payload.refreshToken;
        }
      }
      state.isAuthenticated = true;
      state.isInitializing = false;
      state.authLoading = false;
      state.hasResolvedInitialAuth = true;
      state.loading = false;
    },
    tokenRefreshedFromInterceptor: (state, action) => {
      const payload = action.payload || {};
      const nextToken = payload.token || payload.access_token;
      const nextRefresh = payload.refreshToken || payload.refresh_token;
      if (nextToken) {
        state.token = nextToken;
        setStoredItem('token', nextToken);
      }
      if (nextRefresh) {
        state.refreshToken = nextRefresh;
        setStoredItem('refreshToken', nextRefresh);
      }
      if (payload.user) {
        const cleanUser = normalizeAuthUser(payload.user);
        state.user = cleanUser;
        setStoredItem('user', JSON.stringify(cleanUser));
      }
      state.isAuthenticated = true;
      state.hasResolvedInitialAuth = true;
      state.isInitializing = false;
      state.authLoading = false;
    },
    syncAuthFromStorage: (state, action) => {
      const payload = action.payload || {};
      const nextToken = payload.token ?? getStoredItem('token');
      const nextRefresh = payload.refreshToken ?? getStoredItem('refreshToken');
      let nextUser = payload.user;
      if (nextUser === undefined) {
        try {
          const rawUser = getStoredItem('user');
          nextUser = rawUser ? JSON.parse(rawUser) : null;
        } catch {
          nextUser = state.user;
        }
      }
      state.token = nextToken || null;
      state.refreshToken = nextRefresh || null;
      state.user = normalizeAuthUser(nextUser) || null;
      state.isAuthenticated = Boolean(nextToken || nextRefresh);
      state.isInitializing = false;
      state.authLoading = false;
      state.hasResolvedInitialAuth = true;
      state.error = null;
    },
    setUser: (state, action) => {
      const cleanUser = normalizeAuthUser(action.payload);
      state.user = cleanUser;
      if (cleanUser) {
        setStoredItem('user', JSON.stringify(cleanUser));
      }
    },
  },
  extraReducers: (builder) => {
    builder
      // restoreSession runs once at initial startup without re-blocking navigation afterwards
      .addCase(restoreSession.pending, (state) => {
        state.isRestoring = true;
        if (!state.hasResolvedInitialAuth) {
          state.isInitializing = true;
          state.authLoading = true;
        }
      })
      .addCase(restoreSession.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.token = action.payload.token;
        if (action.payload.refreshToken) {
          state.refreshToken = action.payload.refreshToken;
        }
        if (action.payload.user) {
          setStoredItem('user', JSON.stringify(action.payload.user));
        }
        state.isAuthenticated = true;
        state.isRestoring = false;
        state.isInitializing = false;
        state.authLoading = false;
        state.hasResolvedInitialAuth = true;
        state.loading = false;
        state.error = null;
      })
      .addCase(restoreSession.rejected, (state) => {
        clearFetchCache();
        state.user = null;
        state.token = null;
        state.refreshToken = null;
        state.isAuthenticated = false;
        state.isRestoring = false;
        state.isInitializing = false;
        state.authLoading = false;
        state.hasResolvedInitialAuth = true;
        state.loading = false;
        removeStoredItem('token');
        removeStoredItem('refreshToken');
        removeStoredItem('user');
        removeStoredItem('dr_agri_delivery_address');
        removeStoredItem('agrivision_cart');
        removeStoredItem('notificationsClearedAt');
      })
      // fetchUser runs silently in the background without triggering global auth loading screens
      .addCase(fetchUser.pending, (state) => {
        state.isFetchingUser = true;
      })
      .addCase(fetchUser.fulfilled, (state, action) => {
        const cleanUser = normalizeAuthUser(action.payload);
        state.user = cleanUser;
        if (cleanUser) {
          setStoredItem('user', JSON.stringify(cleanUser));
        }
        state.isAuthenticated = true;
        state.isFetchingUser = false;
        state.isInitializing = false;
        state.authLoading = false;
        state.hasResolvedInitialAuth = true;
        state.loading = false;
      })
      .addCase(fetchUser.rejected, (state) => {
        state.isFetchingUser = false;
        state.isInitializing = false;
        state.authLoading = false;
        state.hasResolvedInitialAuth = true;
        state.loading = false;
      });
  },
});

export const {
  loginSuccess,
  logout,
  setTokenFromOAuth,
  tokenRefreshedFromInterceptor,
  syncAuthFromStorage,
  setUser,
} = authSlice.actions;
export default authSlice.reducer;
