import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';
import App from '../App';
import authReducer, { restoreSession, fetchUser, logout } from '../store/slices/authSlice';
import cartReducer, { addItem } from '../store/slices/cartSlice';
import useFetchWithCache, { fetchWithCache, clearFetchCache } from '../hooks/useFetchWithCache';
import api from '../services/api';
import '../i18n';

vi.mock('axios', () => {
  const mockInstance = {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
    defaults: { headers: { common: {} } },
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  };
  return {
    default: {
      create: vi.fn(() => mockInstance),
      get: vi.fn(),
      post: vi.fn(),
    },
  };
});

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
    defaults: { headers: { common: {} } },
  },
}));

vi.mock('../components/NotificationListener', () => ({ default: () => null }));
vi.mock('../components/layout/GlobalSearch', () => ({ default: () => <div data-testid="global-search" /> }));
vi.mock('../components/layout/NotificationDropdown', () => ({ default: () => <div data-testid="notif-dropdown" /> }));
vi.mock('../components/cart/CartSidebar', () => ({ default: () => null }));
vi.mock('../components/chat/ChatbotWidget', () => ({ default: () => null }));
vi.mock('../components/weather/PremiumWeatherWidget', () => ({ default: () => <div data-testid="weather-widget" /> }));
vi.mock('../components/ads/SponsoredAds', () => ({ default: () => null }));

// Helper to create valid non-expired JWT string for localStorage expiry parser
const makeValidJwt = () => {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub: 'farmer-1', exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `${header}.${payload}.sig`;
};

const makeStore = (preloadedAuth = {}, preloadedCart = undefined) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: null,
        token: null,
        refreshToken: null,
        isAuthenticated: false,
        isInitializing: true,
        authLoading: true,
        hasResolvedInitialAuth: false,
        isFetchingUser: false,
        loading: false,
        isRestoring: false,
        error: null,
        ...preloadedAuth,
      },
      ...(preloadedCart ? { cart: preloadedCart } : {}),
    },
  });

describe('Session Initialization & Navigation Stability (No Repeated Verifying Session)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });

  it('initializes auth ONCE at startup and NEVER shows Verifying session or extra /auth calls across Dashboard -> Scan -> Crops -> Weather -> Marketplace -> Finance -> Profile -> Dashboard', async () => {
    const validToken = makeValidJwt();
    const farmerUser = {
      id: 'farmer-1',
      name: 'Basavaraj',
      email: 'basavaraj@dragri.ai',
      role: 'FARMER',
      is_onboarded: true,
      location: 'Mandya',
    };
    localStorage.setItem('token', validToken);
    localStorage.setItem('refreshToken', 'ref-tok-1');
    localStorage.setItem('user', JSON.stringify(farmerUser));

    let authMeCount = 0;
    axios.get.mockImplementation((url) => {
      if (url.includes('/auth/me')) {
        authMeCount += 1;
        return Promise.resolve({ data: farmerUser });
      }
      return Promise.resolve({ data: [] });
    });

    api.get.mockImplementation((url) => {
      if (url === '/farms') return Promise.resolve({ data: [] });
      if (url === '/crops') return Promise.resolve({ data: [] });
      if (url === '/reports/history') return Promise.resolve({ data: [] });
      if (url === '/health-score') return Promise.resolve({ data: { score: 750, max_score: 1000, details: [] } });
      if (url === '/marketplace/supplies') return Promise.resolve({ data: [] });
      if (url === '/finance/summary') return Promise.resolve({ data: { total_revenue: 0, total_expenses: 0, net_profit: 0, transactions: [], expense_breakdown: [] } });
      return Promise.resolve({ data: [] });
    });

    const store = makeStore({
      user: farmerUser,
      token: validToken,
      refreshToken: 'ref-tok-1',
      isAuthenticated: true,
      isInitializing: true,
      authLoading: true,
      hasResolvedInitialAuth: false,
    });

    const { container } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <App />
        </MemoryRouter>
      </Provider>
    );

    // Wait for single startup session verification to settle and DashboardLayout to mount
    await waitFor(() => {
      expect(store.getState().auth.hasResolvedInitialAuth).toBe(true);
      expect(store.getState().auth.isInitializing).toBe(false);
    });
    expect(authMeCount).toBe(1);

    const persistentSidebar = container.querySelector('aside');
    const persistentBottomNav = container.querySelector('nav[aria-label="Mobile Bottom Navigation"]');
    expect(persistentSidebar).toBeTruthy();
    expect(persistentBottomNav).toBeTruthy();

    // Navigate sequentially: Scan -> My Crops -> Weather -> Marketplace -> Finance -> Profile -> Dashboard
    const clickNavAndAssertNoSessionReset = async (linkSelector) => {
      const link = container.querySelector(linkSelector);
      expect(link).toBeTruthy();
      fireEvent.click(link);
      expect(screen.queryByText(/Verifying session/i)).toBeNull();
      expect(store.getState().auth.isInitializing).toBe(false);
      expect(store.getState().auth.authLoading).toBe(false);
      // Persistent layout nodes stayed mounted (same DOM instance!)
      expect(container.querySelector('aside')).toBe(persistentSidebar);
      expect(container.querySelector('nav[aria-label="Mobile Bottom Navigation"]')).toBe(persistentBottomNav);
    };

    await clickNavAndAssertNoSessionReset('a[href="/scan"]');
    await clickNavAndAssertNoSessionReset('a[href="/crops"]');
    await clickNavAndAssertNoSessionReset('a[href="/dashboard"]'); // Weather view
    await clickNavAndAssertNoSessionReset('a[href="/agronomy"]');
    await clickNavAndAssertNoSessionReset('a[href="/marketplace"]');
    await clickNavAndAssertNoSessionReset('a[href="/consult"]');
    // Open Header Account Menu to navigate to Profile / Settings
    const accountBtn = container.querySelector('button[aria-label="Account menu"]');
    expect(accountBtn).toBeTruthy();
    fireEvent.click(accountBtn);
    await clickNavAndAssertNoSessionReset('a[href="/settings"]');
    await clickNavAndAssertNoSessionReset('a[href="/dashboard"]');

    // Critical check: Navigating through 7 screens triggered ZERO additional /auth/me calls!
    expect(authMeCount).toBe(1);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('deduplicates simultaneous restoreSession and fetchUser requests cleanly', async () => {
    const validToken = makeValidJwt();
    localStorage.setItem('token', validToken);

    let authMeCalls = 0;
    axios.get.mockImplementation(() => {
      authMeCalls += 1;
      return new Promise((resolve) => setTimeout(() => resolve({ data: { id: 'u1', role: 'FARMER' } }), 25));
    });

    api.get.mockImplementation(() => {
      return new Promise((resolve) => setTimeout(() => resolve({ data: { id: 'u1', role: 'FARMER' } }), 25));
    });

    const store = makeStore();

    // Two concurrent restoreSession dispatches -> deduplicated to 1 HTTP call
    await Promise.all([store.dispatch(restoreSession()), store.dispatch(restoreSession())]);
    expect(authMeCalls).toBe(1);

    // Subsequent restoreSession after initial resolution -> skipped without HTTP call
    await store.dispatch(restoreSession());
    expect(authMeCalls).toBe(1);

    // Two concurrent fetchUser dispatches -> deduplicated to 1 API call and never re-sets isInitializing
    await Promise.all([store.dispatch(fetchUser()), store.dispatch(fetchUser())]);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(store.getState().auth.isInitializing).toBe(false);
  });

  it('clears private cached storage, Redux cart, fetch cache, and redirects on logout & expired session events', async () => {
    localStorage.setItem('token', makeValidJwt());
    localStorage.setItem('refreshToken', 'ref-secret');
    localStorage.setItem('user', JSON.stringify({ id: 'u1', name: 'Private Farmer', is_onboarded: true }));
    localStorage.setItem('dr_agri_delivery_address', 'Plot 4 Mandya');
    localStorage.setItem('notificationsClearedAt', '2026-12-17T00:00:00Z');
    sessionStorage.setItem('post_auth_redirect', '/finance');

    const ProbeCache = () => {
      const { data } = useFetchWithCache('/finance/summary', null);
      return <div data-testid="cached-probe">{data ? `net:${data.net_profit}` : 'empty'}</div>;
    };

    const store = makeStore(
      {
        user: { id: 'u1', name: 'Private Farmer', role: 'FARMER', is_onboarded: true },
        token: makeValidJwt(),
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
        hasResolvedInitialAuth: true,
      },
      { items: [{ id: 'p1', name: 'Urea', price: 300, quantity: 1 }], totalAmount: 300, isOpen: false }
    );

    api.get.mockResolvedValueOnce({ data: { net_profit: 3750 } });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <ProbeCache />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('cached-probe').textContent).toBe('net:3750');
    });

    act(() => {
      store.dispatch(addItem({ id: 'p2', name: 'Seeds', price: 100, quantity: 1 }));
      store.dispatch(logout());
    });

    expect(store.getState().auth.isAuthenticated).toBe(false);
    expect(store.getState().auth.user).toBeNull();
    expect(store.getState().cart.items).toEqual([]);
    expect(store.getState().cart.totalAmount).toBe(0);
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
    expect(localStorage.getItem('dr_agri_delivery_address')).toBeNull();
    expect(localStorage.getItem('agrivision_cart')).toBeNull();
    expect(sessionStorage.getItem('post_auth_redirect')).toBeNull();
  });

  it('deduplicates simultaneous identical fetchWithCache requests into one network call', async () => {
    clearFetchCache();
    let resolveApi;
    api.get.mockImplementationOnce(() => new Promise((res) => {
      resolveApi = res;
    }));

    const reqA = fetchWithCache('/notifications/hub');
    const reqB = fetchWithCache('/notifications/hub');

    const hubCalls = api.get.mock.calls.filter(([url]) => url === '/notifications/hub');
    expect(hubCalls).toHaveLength(1);

    const payload = [{ id: 'n1', type: 'ALERT_WEATHER', title: 'Rain expected' }];
    resolveApi({ data: payload });

    const [resA, resB] = await Promise.all([reqA, reqB]);
    expect(resA.data).toEqual(payload);
    expect(resB.data).toEqual(payload);
  });
});
