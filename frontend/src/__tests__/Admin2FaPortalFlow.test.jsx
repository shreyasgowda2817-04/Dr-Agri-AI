import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import axios from 'axios';
import i18n from '../i18n';
import authReducer, { restoreSession, syncAuthFromStorage } from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import notificationReducer from '../store/slices/notificationSlice';
import RoleRoute from '../components/layout/RoleRoute';
import AuthLayout from '../components/layout/AuthLayout';
import WorkspaceSwitcher from '../components/layout/WorkspaceSwitcher';
import Settings from '../pages/Settings';
import Login from '../pages/Login';
import api from '../services/api';
import {
  getRoleHomeRoute,
  getPortalIdForRoute,
  resolveAuthorizedDestination,
  isRouteAuthorizedForUser,
} from '../utils/roleRouting';

vi.mock('framer-motion', () => {
  const cache = new Map();
  return {
    motion: new Proxy(
      {},
      {
        get: (_, Tag) => {
          if (!cache.has(Tag)) {
            const Comp = ({ children, initial: _i, animate: _a, exit: _e, transition: _t, ...props }) => (
              <Tag {...props}>{children}</Tag>
            );
            cache.set(Tag, Comp);
          }
          return cache.get(Tag);
        },
      }
    ),
    AnimatePresence: ({ children }) => <>{children}</>,
  };
});

vi.mock('../services/api', () => {
  const mockApi = {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    defaults: { headers: { common: {} } },
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  };
  return { default: mockApi };
});

vi.mock('react-toastify', () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

function makeStore(authOverrides = {}) {
  return configureStore({
    reducer: {
      auth: authReducer,
      cart: cartReducer,
      notifications: notificationReducer,
    },
    preloadedState: {
      auth: {
        user: null,
        token: null,
        refreshToken: null,
        isAuthenticated: false,
        isInitializing: false,
        authLoading: false,
        hasResolvedInitialAuth: true,
        isFetchingUser: false,
        loading: false,
        isRestoring: false,
        error: null,
        ...authOverrides,
      },
    },
  });
}

describe('Admin Portal Navigation, 2FA Enrollment UX & Cross-Tab Auth Sync', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    await i18n.changeLanguage('en');
    api.get.mockResolvedValue({ data: {} });
    api.post.mockResolvedValue({ data: {} });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('routes 2FA-enabled admin directly to /admin/overview and supports portal switching across routes', () => {
    const adminUser = {
      id: 'adm-1',
      name: 'Shreyas',
      role: 'ADMIN',
      two_factor_enabled: true,
      mfa_enrollment_required: false,
    };
    const store = makeStore({
      isAuthenticated: true,
      token: 'valid-adm-token',
      user: adminUser,
    });

    expect(getRoleHomeRoute(adminUser)).toBe('/admin/overview');
    expect(getPortalIdForRoute('/admin/overview')).toBe('admin');
    expect(getPortalIdForRoute('/dashboard')).toBe('farmer');
    expect(getPortalIdForRoute('/deliveries')).toBe('delivery');
    expect(getPortalIdForRoute('/seller')).toBe('seller');

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <WorkspaceSwitcher currentPortal="farmer" />
          <Routes>
            <Route path="/dashboard" element={<div>FARMER PLATFORM</div>} />
            <Route
              path="/admin/overview"
              element={
                <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}>
                  <div>ADMIN DASHBOARD</div>
                </RoleRoute>
              }
            />
            <Route
              path="/deliveries"
              element={
                <RoleRoute allowedRoles={['DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN']}>
                  <div>DELIVERY PORTAL</div>
                </RoleRoute>
              }
            />
            <Route
              path="/seller"
              element={
                <RoleRoute allowedRoles={['FARMER', 'SELLER', 'ADMIN', 'SUPER_ADMIN']}>
                  <div>SELLER PORTAL</div>
                </RoleRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByText('FARMER PLATFORM')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Switch workspace/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Admin Portal/i }));
    expect(screen.getByText('ADMIN DASHBOARD')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Switch workspace/i }));
    expect(screen.getByRole('button', { name: /Switch workspace/i }).textContent).toMatch(/Admin/i);

    fireEvent.click(screen.getByRole('menuitem', { name: /Delivery Portal/i }));
    expect(screen.getByText('DELIVERY PORTAL')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Switch workspace/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Seller Portal/i }));
    expect(screen.getByText('SELLER PORTAL')).toBeTruthy();
  });

  it('redirects un-enrolled admin from Admin Portal to security setup notice with return destination and prevents silent loop', () => {
    const adminNo2fa = {
      id: 'adm-2',
      name: 'Shreyas Admin',
      email: 'admin@dragri.in',
      role: 'ADMIN',
      two_factor_enabled: false,
      mfa_enrollment_required: true,
    };
    const store = makeStore({
      isAuthenticated: true,
      token: 'adm-pre-2fa-tok',
      user: adminNo2fa,
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/admin/overview']}>
          <WorkspaceSwitcher currentPortal="farmer" />
          <Routes>
            <Route
              path="/admin/overview"
              element={
                <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}>
                  <div>ADMIN DASHBOARD</div>
                </RoleRoute>
              }
            />
            <Route path="/settings/:section" element={<Settings />} />
            <Route path="/dashboard" element={<div>FARMER DASHBOARD</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(screen.queryByText('ADMIN DASHBOARD')).toBeNull();
    expect(screen.getAllByText('Secure Your Admin Account').length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(
        /Two-factor authentication is required to access the Admin Portal/i
      ).length
    ).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Set Up Authentication/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Return to Farmer Dashboard/i }).length).toBeGreaterThan(0);

    // Selecting Admin Portal again shows 2FA Required indicator and stays on setup instead of an unexplained bounce
    fireEvent.click(screen.getByRole('button', { name: /Switch workspace/i }));
    expect(screen.getAllByText('2FA Required').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('menuitem', { name: /Admin Portal/i }));
    expect(screen.getAllByText('Secure Your Admin Account').length).toBeGreaterThan(0);

    // Clicking Return to Farmer Dashboard works cleanly
    fireEvent.click(screen.getAllByRole('button', { name: /Return to Farmer Dashboard/i })[0]);
    expect(screen.getByText('FARMER DASHBOARD')).toBeTruthy();
  });

  it('completes 5-step 2FA enrollment, handles invalid code + profile retry, updates Redux, and redirects to Admin Dashboard', async () => {
    const adminNo2fa = {
      id: 'adm-3',
      name: 'Shreyas Admin',
      email: 'admin@dragri.in',
      role: 'ADMIN',
      two_factor_enabled: false,
      mfa_enrollment_required: true,
    };
    localStorage.setItem('token', 'old-adm-tok');
    localStorage.setItem('user', JSON.stringify(adminNo2fa));

    const store = makeStore({
      isAuthenticated: true,
      token: 'old-adm-tok',
      user: adminNo2fa,
    });

    let enableAttempts = 0;
    let meAttempts = 0;
    api.get.mockImplementation((url) => {
      if (url === '/auth/me') {
        meAttempts += 1;
        if (meAttempts === 1) {
          return Promise.reject({ code: 'ERR_NETWORK', message: 'Temporary failure' });
        }
        return Promise.resolve({
          data: {
            ...adminNo2fa,
            two_factor_enabled: true,
            mfa_enrollment_required: false,
            backup_codes_remaining: 8,
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    api.post.mockImplementation((url) => {
      if (url === '/auth/2fa/setup') {
        return Promise.resolve({
          data: {
            secret: 'ABCDEF1234567890',
            otpauth_uri: 'otpauth://totp/Dr%20Agri%20AI:admin@dragri.in?secret=ABCDEF1234567890',
            requires_current_password: false,
          },
        });
      }
      if (url === '/auth/2fa/enable') {
        enableAttempts += 1;
        if (enableAttempts === 1) {
          return Promise.reject({
            response: { status: 401, data: { detail: 'Invalid 6-digit authenticator code.' } },
          });
        }
        return Promise.resolve({
          data: {
            enabled: true,
            backup_codes: ['CODE-1111', 'CODE-2222', 'CODE-3333', 'CODE-4444'],
            access_token: 'rotated-admin-token',
            refresh_token: 'rotated-admin-rt',
            user: {
              ...adminNo2fa,
              two_factor_enabled: true,
              mfa_enrollment_required: false,
              backup_codes_remaining: 4,
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/settings/security?mfa_setup=1&next=%2Fadmin%2Foverview']}>
          <Routes>
            <Route path="/settings/:section" element={<Settings />} />
            <Route
              path="/admin/overview"
              element={
                <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}>
                  <div>VERIFIED ADMIN DASHBOARD</div>
                </RoleRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    // Trigger setup from banner button
    fireEvent.click(screen.getAllByRole('button', { name: /Set Up Authentication/i })[0]);

    await waitFor(() => {
      expect(screen.getAllByText('ABCDEF1234567890').length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText(/Step 2 - Scan QR Code/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Step 3 - Enter Six-Digit Verification Code/i).length).toBeGreaterThan(0);

    // Wrong 6-digit code displays inline friendly error
    const codeInput = screen.getAllByPlaceholderText('000000')[0];
    fireEvent.change(codeInput, { target: { value: '999999' } });
    fireEvent.submit(codeInput.closest('form'));

    await waitFor(() => {
      expect(screen.getAllByText(/Invalid 6-digit verification code/i).length).toBeGreaterThan(0);
    });

    // Valid code activates 2FA, updates Redux & storage, and shows profile retry when /auth/me initially fails
    fireEvent.change(codeInput, { target: { value: '123456' } });
    fireEvent.submit(codeInput.closest('form'));

    await waitFor(() => {
      expect(screen.getAllByText('CODE-1111').length).toBeGreaterThan(0);
      expect(screen.getAllByRole('button', { name: /Retry Profile Verification/i }).length).toBeGreaterThan(0);
    });

    expect(store.getState().auth.user.two_factor_enabled).toBe(true);
    expect(store.getState().auth.user.mfa_enrollment_required).toBe(false);
    expect(store.getState().auth.token).toBe('rotated-admin-token');

    // Retry server /auth/me verification succeeds -> wait for verification & enabled Continue button
    fireEvent.click(screen.getAllByRole('button', { name: /Retry Profile Verification/i })[0]);

    await waitFor(() => {
      expect(screen.getAllByText(/Admin authorization verified/i).length).toBeGreaterThan(0);
      const continueButtons = screen.getAllByRole('button', { name: /Continue to Admin Dashboard/i });
      expect(continueButtons.length).toBeGreaterThan(0);
      expect(continueButtons[0].disabled).toBe(false);
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Continue to Admin Dashboard/i })[0]);
    expect(await screen.findByText('VERIFIED ADMIN DASHBOARD')).toBeTruthy();
  });

  it('handles expired session cleanly on 2FA setup and keeps page refresh valid after enrollment', async () => {
    const adminNo2fa = {
      id: 'adm-exp',
      name: 'Shreyas Admin',
      email: 'admin@dragri.in',
      role: 'ADMIN',
      two_factor_enabled: false,
      mfa_enrollment_required: true,
    };
    const store = makeStore({
      isAuthenticated: true,
      token: 'expired-tok',
      user: adminNo2fa,
    });

    api.post.mockRejectedValueOnce({
      response: { status: 401, data: { detail: 'Session has expired' } },
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/settings/security?mfa_setup=1']}>
          <Routes>
            <Route path="/settings/:section" element={<Settings />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    fireEvent.click(screen.getAllByRole('button', { name: /Set Up Authentication/i })[0]);

    await waitFor(() => {
      expect(screen.getAllByText(/Your session has expired. Please sign in again./i).length).toBeGreaterThan(0);
    });

    // Network connection failure displays clear message without losing setup UI
    api.post.mockRejectedValueOnce({ code: 'ERR_NETWORK', message: 'Network Error' });
    fireEvent.click(screen.getAllByRole('button', { name: /Set Up Authentication/i })[0]);

    await waitFor(() => {
      expect(screen.getAllByText(/Network connection error/i).length).toBeGreaterThan(0);
    });

    // Simulate page refresh after enrollment via restoreSession with valid unexpired JWT -> /auth/me returns 2FA active
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const validJwt = `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ sub: 'adm-exp', exp: futureExp }))}.sig`;
    localStorage.setItem('token', validJwt);
    const getSpy = vi.spyOn(axios, 'get').mockResolvedValueOnce({
      data: {
        id: 'adm-exp',
        name: 'Shreyas Admin',
        role: 'ADMIN',
        two_factor_enabled: true,
        mfa_enrollment_required: false,
      },
    });
    const refreshStore = makeStore({ hasResolvedInitialAuth: false, isInitializing: true, authLoading: true });
    await refreshStore.dispatch(restoreSession({ force: true }));
    getSpy.mockRestore();

    expect(refreshStore.getState().auth.user.two_factor_enabled).toBe(true);
    expect(refreshStore.getState().auth.user.mfa_enrollment_required).toBe(false);
    expect(getRoleHomeRoute(refreshStore.getState().auth.user)).toBe('/admin/overview');
  });

  it('blocks unauthorized farmers from admin portals, validates destinations, and syncs cross-tab storage updates', () => {
    const farmerUser = {
      id: 'far-1',
      name: 'Ramesh',
      role: 'FARMER',
      two_factor_enabled: false,
      mfa_enrollment_required: false,
    };
    const adminNo2fa = {
      id: 'adm-4',
      name: 'Admin',
      role: 'ADMIN',
      two_factor_enabled: false,
      mfa_enrollment_required: true,
    };

    expect(isRouteAuthorizedForUser('/admin/overview', farmerUser)).toBe(false);
    expect(isRouteAuthorizedForUser('//evil.example/admin', adminNo2fa)).toBe(false);
    expect(resolveAuthorizedDestination(farmerUser, ['/admin/overview', '//evil.com'])).toBe('/dashboard');
    expect(resolveAuthorizedDestination(adminNo2fa, ['/admin/users'])).toBe(
      '/settings/security?mfa_setup=1&next=%2Fadmin%2Fusers'
    );

    const store = makeStore({
      isAuthenticated: true,
      token: 'far-tok',
      user: farmerUser,
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/admin/overview']}>
          <WorkspaceSwitcher currentPortal="farmer" />
          <Routes>
            <Route
              path="/admin/overview"
              element={
                <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}>
                  <div>FORBIDDEN ADMIN</div>
                </RoleRoute>
              }
            />
            <Route path="/dashboard" element={<div>FARMER HOME ONLY</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByText('FARMER HOME ONLY')).toBeTruthy();
    expect(screen.queryByText('FORBIDDEN ADMIN')).toBeNull();
    expect(screen.queryByRole('button', { name: /Switch workspace/i })).toBeNull();

    // Multi-tab sync: updating localStorage in another tab updates Redux cleanly
    const syncedAdmin = {
      id: 'adm-4',
      role: 'ADMIN',
      two_factor_enabled: true,
      mfa_enrollment_required: false,
    };
    localStorage.setItem('token', 'tab2-token');
    localStorage.setItem('user', JSON.stringify(syncedAdmin));
    act(() => {
      store.dispatch(syncAuthFromStorage());
    });
    expect(store.getState().auth.token).toBe('tab2-token');
    expect(store.getState().auth.user.mfa_enrollment_required).toBe(false);
  });

  it('prevents AuthLayout redirect loop when admin lacking 2FA arrives on /login?next=/admin/overview', () => {
    const adminUser = {
      id: 'adm-5',
      role: 'ADMIN',
      two_factor_enabled: false,
      mfa_enrollment_required: true,
    };
    const store = makeStore({
      isAuthenticated: true,
      token: 'adm-tok',
      user: adminUser,
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/login?next=%2Fadmin%2Foverview']}>
          <Routes>
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<Login />} />
            </Route>
            <Route path="/settings/security" element={<div>SECURITY WIZARD PAGE</div>} />
            <Route path="/dashboard" element={<div>FARMER DASH</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByText('SECURITY WIZARD PAGE')).toBeTruthy();
    expect(screen.queryByText('FARMER DASH')).toBeNull();
  });

  it('renders Kannada and Hindi translations for Secure Your Admin Account notice', async () => {
    const adminNo2fa = {
      id: 'adm-lang',
      name: 'Shreyas',
      role: 'ADMIN',
      two_factor_enabled: false,
      mfa_enrollment_required: true,
    };
    const store = makeStore({ isAuthenticated: true, token: 'tok', user: adminNo2fa });

    await i18n.changeLanguage('kn');
    const { rerender } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/settings/security?mfa_setup=1']}>
          <Routes>
            <Route path="/settings/:section" element={<Settings />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );
    expect(screen.getAllByText('ನಿಮ್ಮ ಅಡ್ಮಿನ್ ಖಾತೆಯನ್ನು ಸುರಕ್ಷಿತಗೊಳಿಸಿ').length).toBeGreaterThan(0);

    await i18n.changeLanguage('hi');
    rerender(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/settings/security?mfa_setup=1']}>
          <Routes>
            <Route path="/settings/:section" element={<Settings />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );
    expect(screen.getAllByText('अपना एडमिन खाता सुरक्षित करें').length).toBeGreaterThan(0);
  });

  it('automatically navigates to Admin Dashboard once 2FA enrollment and /auth/me verification complete', async () => {
    const adminNo2fa = {
      id: 'adm-auto',
      name: 'Shreyas Admin',
      email: 'admin@dragri.in',
      role: 'ADMIN',
      two_factor_enabled: false,
      mfa_enrollment_required: true,
    };
    const store = makeStore({
      isAuthenticated: true,
      token: 'old-tok',
      user: adminNo2fa,
    });

    api.post.mockImplementation((url) => {
      if (url === '/auth/2fa/setup') {
        return Promise.resolve({
          data: { secret: 'AUTO1234', otpauth_uri: 'otpauth://totp/test', requires_current_password: false },
        });
      }
      if (url === '/auth/2fa/enable') {
        return Promise.resolve({
          data: {
            enabled: true,
            backup_codes: ['AUTO-1111'],
            access_token: 'new-tok',
            refresh_token: 'new-rt',
            user: { ...adminNo2fa, two_factor_enabled: true, mfa_enrollment_required: false },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
    api.get.mockImplementation((url) => {
      if (url === '/auth/me') {
        return Promise.resolve({
          data: { ...adminNo2fa, two_factor_enabled: true, mfa_enrollment_required: false },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/settings/security?mfa_setup=1&next=%2Fadmin%2Foverview']}>
          <Routes>
            <Route path="/settings/:section" element={<Settings />} />
            <Route
              path="/admin/overview"
              element={
                <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}>
                  <div>AUTO NAVIGATED ADMIN</div>
                </RoleRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    fireEvent.click(screen.getAllByRole('button', { name: /Set Up Authentication/i })[0]);
    await waitFor(() => expect(screen.getAllByPlaceholderText('000000').length).toBeGreaterThan(0));

    vi.useFakeTimers({ shouldAdvanceTime: true });
    const input = screen.getAllByPlaceholderText('000000')[0];
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.submit(input.closest('form'));

    await waitFor(() => {
      expect(screen.getAllByText(/Admin authorization verified\. Redirecting in 3s/i).length).toBeGreaterThan(0);
    });

    for (let tick = 0; tick < 4; tick += 1) {
      await act(async () => {
        vi.advanceTimersByTime(1000);
        await Promise.resolve();
      });
    }
    vi.useRealTimers();

    expect(await screen.findByText('AUTO NAVIGATED ADMIN')).toBeTruthy();
  });

  it('supports show/hide password toggle and email verification code alternative during 2FA setup', async () => {
    const adminUser = {
      id: 'adm-email-reauth',
      name: 'Shreyas Admin',
      email: 'shreyasgowda2817@gmail.com',
      email_verified: true,
      role: 'ADMIN',
      two_factor_enabled: false,
      mfa_enrollment_required: true,
    };
    const store = makeStore({
      isAuthenticated: true,
      token: 'valid-tok',
      user: adminUser,
    });

    api.post.mockImplementation((url) => {
      if (url === '/auth/2fa/setup') {
        return Promise.resolve({
          data: { secret: 'REAUTH123', otpauth_uri: 'otpauth://totp/test', requires_current_password: true },
        });
      }
      if (url === '/auth/2fa/setup-email-otp') {
        return Promise.resolve({ data: { message: 'Verification code sent' } });
      }
      if (url === '/auth/2fa/enable') {
        return Promise.resolve({
          data: {
            enabled: true,
            backup_codes: ['MAIL-1111'],
            access_token: 'rotated-tok',
            refresh_token: 'rotated-rt',
            user: { ...adminUser, two_factor_enabled: true, mfa_enrollment_required: false },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
    api.get.mockImplementation((url) => {
      if (url === '/auth/me') {
        return Promise.resolve({
          data: { ...adminUser, two_factor_enabled: true, mfa_enrollment_required: false },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/settings/security?mfa_setup=1&next=%2Fadmin%2Foverview']}>
          <Routes>
            <Route path="/settings/:section" element={<Settings />} />
            <Route path="/admin/overview" element={<div>ADMIN UNLOCKED BY EMAIL OTP</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    fireEvent.click(screen.getAllByRole('button', { name: /Set Up Authentication/i })[0]);
    await waitFor(() => expect(screen.getAllByPlaceholderText('Current password').length).toBeGreaterThan(0));

    // Toggle Show password cleanly
    const pwInput = screen.getAllByPlaceholderText('Current password')[0];
    expect(pwInput.type).toBe('password');
    fireEvent.click(screen.getAllByRole('button', { name: /Show password/i })[0]);
    expect(pwInput.type).toBe('text');

    // Switch to email code alternative
    fireEvent.click(screen.getAllByRole('button', { name: /Use email code instead/i })[0]);
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/auth/2fa/setup-email-otp');
      expect(screen.getAllByPlaceholderText('Enter 6-digit email code').length).toBeGreaterThan(0);
    });

    fireEvent.change(screen.getAllByPlaceholderText('Enter 6-digit email code')[0], {
      target: { value: '654321' },
    });
    const totpInput = screen.getAllByPlaceholderText('000000')[0];
    fireEvent.change(totpInput, { target: { value: '123456' } });
    fireEvent.submit(totpInput.closest('form'));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/auth/2fa/enable', {
        code: '123456',
        email_otp: '654321',
      });
      expect(screen.getAllByRole('button', { name: /Continue to Admin Dashboard/i }).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Continue to Admin Dashboard/i })[0]);
    expect(await screen.findByText('ADMIN UNLOCKED BY EMAIL OTP')).toBeTruthy();
  });
});
