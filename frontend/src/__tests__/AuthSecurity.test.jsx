import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer, { loginSuccess, logout } from '../store/slices/authSlice';
import Login from '../pages/Login';
import Register from '../pages/Register';
import ResetPassword from '../pages/ResetPassword';
import AccountSecurityCards from '../components/settings/AccountSecurityCards';
import { clearAuthStorage, readAuthStorage, readPendingMfa, storePendingMfa } from '../utils/authStorage';
import '../i18n';

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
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

vi.mock('../seo/SEO.jsx', () => ({
  default: () => null,
}));

const makeStore = (preloadedAuth = {}) =>
  configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        user: null,
        token: null,
        refreshToken: null,
        isAuthenticated: false,
        isInitializing: false,
        authLoading: false,
        hasResolvedInitialAuth: true,
        ...preloadedAuth,
      },
    },
  });

describe('Enterprise Authentication & Security Flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('stores tokens in sessionStorage when remember_me is false and wipes both storages on logout', () => {
    const store = makeStore();
    store.dispatch(
      loginSuccess({
        access_token: 'sess-jwt-1',
        refresh_token: 'sess-rt-1',
        remember_me: false,
        user: { id: 'u1', name: 'Basava', email: 'basava@farm.in' },
      })
    );

    expect(sessionStorage.getItem('token')).toBe('sess-jwt-1');
    expect(localStorage.getItem('token')).toBeNull();
    expect(readAuthStorage('token')).toBe('sess-jwt-1');

    store.dispatch(logout());
    expect(sessionStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
    clearAuthStorage();
  });

  it('handles Password -> 2FA Challenge (TOTP / Email Fallback) on Login page', async () => {
    mockApi.post.mockImplementation((url) => {
      if (url === '/auth/login') {
        return Promise.resolve({
          data: {
            requires_2fa: true,
            mfa_token: 'mfa-challenge-jwt',
            email_hint: 'r***@farm.in',
            mfa_methods: ['totp', 'backup_code', 'email_otp'],
          },
        });
      }
      if (url === '/auth/2fa/verify-login') {
        return Promise.resolve({
          data: {
            access_token: 'final-jwt-after-2fa',
            refresh_token: 'final-rt-after-2fa',
            user: { id: 'u1', name: 'Ramesh', email: 'ramesh@farm.in', role: 'farmer', is_onboarded: true },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const store = makeStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/login']}>
          <Login />
        </MemoryRouter>
      </Provider>
    );

    const emailInput = screen.getByPlaceholderText('Enter your email');
    const passInput = screen.getByPlaceholderText('Enter your password');

    fireEvent.change(emailInput, { target: { value: 'ramesh@farm.in' } });
    fireEvent.change(passInput, { target: { value: 'StrongFarm@2026' } });

    // Uncheck Remember Me
    const rememberBox = screen.getByRole('checkbox');
    fireEvent.click(rememberBox);

    fireEvent.submit(emailInput.closest('form'));

    await waitFor(() => {
      expect(screen.getByText('Two-Factor Verification')).toBeTruthy();
    });

    // Verify step-up code entry completes sign-in
    const codeInput = screen.getByPlaceholderText('000000');
    fireEvent.change(codeInput, { target: { value: '123456' } });
    fireEvent.submit(codeInput.closest('form'));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/auth/2fa/verify-login', {
        mfa_token: 'mfa-challenge-jwt',
        method: 'totp',
        code: '123456',
        remember_me: false,
      });
    });

    expect(sessionStorage.getItem('token')).toBe('final-jwt-after-2fa');
    expect(readPendingMfa()).toBeNull();
  });

  it('supports Email OTP tab and resumes pending OAuth MFA token cleanly', async () => {
    mockApi.post.mockImplementation((url) => {
      if (url === '/auth/email-otp/request') {
        return Promise.resolve({ data: { dev_otp_preview: '654321' } });
      }
      if (url === '/auth/email-otp/verify') {
        return Promise.resolve({
          data: {
            access_token: 'otp-email-jwt',
            refresh_token: 'otp-email-rt',
            user: { id: 'u2', name: 'Kavya', email: 'kavya@farm.in', role: 'farmer', is_onboarded: true },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const store = makeStore();
    const { unmount } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/login']}>
          <Login />
        </MemoryRouter>
      </Provider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Email OTP' }));
    const emailInput = screen.getByPlaceholderText('Enter your registered email');
    fireEvent.change(emailInput, { target: { value: 'kavya@farm.in' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send Sign-In Code to Email' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('6-digit code')).toBeTruthy();
    });

    const otpInput = screen.getByPlaceholderText('6-digit code');
    fireEvent.change(otpInput, { target: { value: '654321' } });
    fireEvent.submit(otpInput.closest('form'));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/auth/email-otp/verify', expect.objectContaining({
        email: 'kavya@farm.in',
        otp: '654321',
      }));
    });
    unmount();

    // Simulate OAuth callback stashing pending_mfa_token into sessionStorage
    localStorage.clear();
    sessionStorage.clear();
    storePendingMfa({ mfa_token: 'oauth-mfa-jwt', email_hint: 'o***@farm.in' });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/login?mfa=1']}>
          <Login />
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByText('Two-Factor Verification')).toBeTruthy();
  });

  it('enforces client password policy in Register and ResetPassword before network calls', () => {
    const store = makeStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/register']}>
          <Register />
        </MemoryRouter>
      </Provider>
    );

    fireEvent.change(screen.getByPlaceholderText('Enter your full name'), { target: { value: 'Suresh Gowda' } });
    fireEvent.change(screen.getByPlaceholderText('Enter your email'), { target: { value: 'suresh@farm.in' } });
    fireEvent.change(screen.getByPlaceholderText('Minimum 8 characters'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByPlaceholderText('Confirm your password'), { target: { value: 'password123' } });

    fireEvent.submit(screen.getByPlaceholderText('Minimum 8 characters').closest('form'));

    expect(screen.getByText(/too common/i)).toBeTruthy();
    expect(mockApi.post).not.toHaveBeenCalled();

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/reset-password?token=valid-reset-tok']}>
          <ResetPassword />
        </MemoryRouter>
      </Provider>
    );

    fireEvent.change(screen.getByPlaceholderText('Enter new password'), { target: { value: '12345678' } });
    fireEvent.change(screen.getByPlaceholderText('Confirm new password'), { target: { value: '12345678' } });
    fireEvent.submit(screen.getByPlaceholderText('Enter new password').closest('form'));
    expect(mockApi.post).not.toHaveBeenCalled();
  });

  it('renders 2FA setup QR, reveals 8 backup codes, and renders security timeline in AccountSecurityCards', async () => {
    mockApi.post.mockImplementation((url) => {
      if (url === '/auth/2fa/setup') {
        return Promise.resolve({
          data: {
            secret: 'JBSWY3DPEHPK3PXP',
            otpauth_uri: 'otpauth://totp/Dr%20Agri%20AI:test@farm.in?secret=JBSWY3DPEHPK3PXP&issuer=Dr%20Agri%20AI',
          },
        });
      }
      if (url === '/auth/2fa/enable') {
        return Promise.resolve({
          data: {
            enabled: true,
            backup_codes: ['AAAA-1111', 'BBBB-2222', 'CCCC-3333', 'DDDD-4444', 'EEEE-5555', 'FFFF-6666', 'GGGG-7777', 'HHHH-8888'],
            access_token: 'rotated-after-2fa',
            refresh_token: 'rotated-rt-2fa',
            user: { id: 'u1', email: 'test@farm.in', email_verified: false, two_factor_enabled: true },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const onSessionRotated = vi.fn();
    const onRefreshEvents = vi.fn();

    render(
      <AccountSecurityCards
        user={{ id: 'u1', email: 'test@farm.in', email_verified: false, two_factor_enabled: false }}
        securityEvents={[
          {
            id: 'evt-1',
            event_type: 'LOGIN_SUCCESS',
            ip_address: '127.0.0.1',
            user_agent: 'Chrome 130',
            created_at: '2026-12-25T10:00:00Z',
          },
        ]}
        onRefreshEvents={onRefreshEvents}
        onSessionRotated={onSessionRotated}
      />
    );

    expect(screen.getByText('Unverified')).toBeTruthy();
    expect(screen.getByText('Password sign-in succeeded')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Set Up Authenticator App/i }));

    await waitFor(() => {
      expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
    });

    fireEvent.change(screen.getByPlaceholderText('000000'), { target: { value: '123456' } });
    fireEvent.submit(screen.getByPlaceholderText('000000').closest('form'));

    await waitFor(() => {
      expect(screen.getByText('AAAA-1111')).toBeTruthy();
      expect(screen.getByText('HHHH-8888')).toBeTruthy();
    });
    expect(onSessionRotated).toHaveBeenCalled();
  });
});
