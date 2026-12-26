import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import axios from 'axios';
import authReducer from '../store/slices/authSlice';
import Onboarding from '../pages/Onboarding';
import ProtectedRoute from '../components/layout/ProtectedRoute';
import {
  PRODUCTION_API_URL,
  resolveApiBaseUrl,
  resolveWsUrl,
  refreshSessionSingleFlight,
  _resetRefreshTransportForTests,
} from '../utils/apiConfig';
import {
  clearAllOnboardingLocalState,
  getPendingOnboardingSync,
  syncPendingOnboardingForUser,
} from '../utils/onboardingSync';
import i18n from '../i18n';

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  defaults: { headers: { common: {} } },
}));

vi.mock('../services/api', () => ({
  default: mockApi,
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const makeStore = (authOverrides = {}) =>
  configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        user: { id: 'farmer-res-1', name: 'Basava', role: 'FARMER', is_onboarded: false },
        token: 'valid-jwt-1',
        refreshToken: 'refresh-tok-1',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
        hasResolvedInitialAuth: true,
        loading: false,
        ...authOverrides,
      },
    },
  });

describe('API Config, Single-Flight Refresh & Onboarding Connectivity Resilience', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    clearAllOnboardingLocalState();
    _resetRefreshTransportForTests();
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage('en');
  });

  it('never leaks localhost API or WS URLs on deployed Vercel hosts', () => {
    expect(
      resolveApiBaseUrl({
        configuredApiUrl: 'http://localhost:8000/api/v1',
        hostname: 'dragri-ai.vercel.app',
        isDev: false,
      })
    ).toBe(PRODUCTION_API_URL);

    expect(
      resolveApiBaseUrl({
        configuredApiUrl: '/api/v1',
        hostname: 'localhost',
        isDev: true,
      })
    ).toBe('/api/v1');

    expect(
      resolveWsUrl('/api/v1/notifications/ws/u1', {
        configuredWsHost: 'localhost:8000',
        configuredApiUrl: 'http://localhost:8000/api/v1',
        hostname: 'dragri-ai.vercel.app',
        protocol: 'https:',
      })
    ).toBe('wss://dr-agri-ai.onrender.com/api/v1/notifications/ws/u1');
  });

  it('deduplicates concurrent refresh calls and retains session on ERR_CONNECTION_RESET while logging out on 401', async () => {
    localStorage.setItem('token', 'old-jwt');
    localStorage.setItem('refreshToken', 'old-rt');

    const postSpy = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        access_token: 'new-jwt-123',
        refresh_token: 'new-rt-456',
        user: { id: 'u1', name: 'Asha' },
      },
    });

    // Two concurrent refresh calls execute only ONE HTTP request
    const [r1, r2] = await Promise.all([
      refreshSessionSingleFlight({ apiUrl: 'https://dr-agri-ai.onrender.com/api/v1' }),
      refreshSessionSingleFlight({ apiUrl: 'https://dr-agri-ai.onrender.com/api/v1' }),
    ]);
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(r1.access_token).toBe('new-jwt-123');
    expect(r2.access_token).toBe('new-jwt-123');

    // Network reset preserves stored tokens rather than kicking user out
    postSpy.mockRejectedValueOnce({ code: 'ERR_NETWORK', message: 'net::ERR_CONNECTION_RESET' });
    await expect(
      refreshSessionSingleFlight({ apiUrl: 'https://dr-agri-ai.onrender.com/api/v1', force: true })
    ).rejects.toBeTruthy();
    expect(localStorage.getItem('token')).toBe('new-jwt-123');

    // Explicit 401 clears stored credentials
    postSpy.mockRejectedValueOnce({ response: { status: 401, data: { detail: 'Session expired' } } });
    await expect(
      refreshSessionSingleFlight({ apiUrl: 'https://dr-agri-ai.onrender.com/api/v1', force: true })
    ).rejects.toBeTruthy();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('preserves preferences across bounded retries, renders EN/KN/HI recovery, postpones without faking completion, and syncs on reconnect', async () => {
    // 3 bounded retries fail with ERR_CONNECTION_RESET
    mockApi.post.mockRejectedValue({ code: 'ERR_NETWORK', message: 'net::ERR_CONNECTION_RESET' });

    const store = makeStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/onboarding']}>
          <Routes>
            <Route element={<ProtectedRoute />}>
              <Route path="/onboarding" element={<Onboarding />} />
              <Route path="/dashboard" element={<div>FARMER DASHBOARD DESTINATION</div>} />
            </Route>
            <Route path="/login" element={<div>LOGIN PAGE</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    // Navigate through onboarding to Step 5 and click Open Farmer Dashboard
    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));
    fireEvent.change(screen.getByLabelText(/District/i), { target: { value: 'Mandya' } });
    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));

    fireEvent.click(screen.getByRole('button', { name: /Open Farmer Dashboard/i }));

    // Bounded retries executed with stable idempotency key and never faked dashboard completion
    await waitFor(
      () => {
        expect(screen.getByRole('alert')).toBeTruthy();
        expect(screen.getByText(/Unable to reach the server right now/i)).toBeTruthy();
      },
      { timeout: 4000 }
    );
    expect(mockApi.post).toHaveBeenCalledTimes(3);
    const firstIdemKey = mockApi.post.mock.calls[0][2]?.headers?.['X-Idempotency-Key'];
    expect(firstIdemKey).toBeTruthy();
    expect(mockApi.post.mock.calls[1][2]?.headers?.['X-Idempotency-Key']).toBe(firstIdemKey);
    expect(store.getState().auth.user.is_onboarded).toBe(false);
    expect(getPendingOnboardingSync('farmer-res-1')?.payload?.district).toBe('Mandya');

    // Verify Kannada & Hindi translations of alert
    await i18n.changeLanguage('kn');
    fireEvent.click(screen.getByRole('button', { name: /Retry Save|ಮತ್ತೆ ಉಳಿಸಿ/i }));
    await waitFor(
      () => {
        expect(screen.getByText(/ಈಗ ಸರ್ವರ್ ಅನ್ನು ಸಂಪರ್ಕಿಸಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ/)).toBeTruthy();
      },
      { timeout: 4000 }
    );

    await i18n.changeLanguage('hi');
    await waitFor(() => {
      expect(screen.getByText(/जारी रखें और बाद में सिंक करें/)).toBeTruthy();
    });

    // Postponing enters authenticated dashboard while keeping is_onboarded=false until server confirms
    fireEvent.click(screen.getByRole('button', { name: /ಜಾರಿ|Continue & Sync Later|जारी रखें और बाद में सिंक करें/i }));
    await waitFor(() => {
      expect(screen.getByText('FARMER DASHBOARD DESTINATION')).toBeTruthy();
    });
    expect(store.getState().auth.user.is_onboarded).toBe(false);

    // When backend recovers, pending sync submits with same idempotency key and confirms server state
    mockApi.post.mockResolvedValueOnce({
      data: {
        id: 'farmer-res-1',
        name: 'Basava',
        role: 'FARMER',
        is_onboarded: true,
        district: 'Mandya',
      },
    });
    const syncedUser = await syncPendingOnboardingForUser(store.getState().auth.user);
    expect(syncedUser?.is_onboarded).toBe(true);
    expect(getPendingOnboardingSync('farmer-res-1')).toBeNull();
  });

  it('redirects cleanly to Login on 401 session expiry when Skip to Dashboard is clicked without postponing auth', async () => {
    mockApi.post.mockRejectedValueOnce({
      response: { status: 401, data: { detail: 'Session expired' } },
    });

    const store = makeStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/onboarding']}>
          <Routes>
            <Route path="/onboarding" element={<Onboarding />} />
            <Route path="/login" element={<div>EXPIRED LOGIN DESTINATION</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Skip to Dashboard/i }));

    await waitFor(() => {
      expect(screen.getByText('EXPIRED LOGIN DESTINATION')).toBeTruthy();
    });
  });
});
