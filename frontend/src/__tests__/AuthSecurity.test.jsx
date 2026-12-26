import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import authReducer, { loginSuccess, logout } from '../store/slices/authSlice';
import Login from '../pages/Login';
import Register from '../pages/Register';
import ResetPassword from '../pages/ResetPassword';
import Onboarding from '../pages/Onboarding';
import AuthLayout from '../components/layout/AuthLayout';
import RoleRoute from '../components/layout/RoleRoute';
import ChatbotWidget from '../components/chat/ChatbotWidget';
import AccountSecurityCards from '../components/settings/AccountSecurityCards';
import { clearAuthProvidersCache } from '../hooks/useAuthProviders';
import { clearAuthStorage, readAuthStorage, readPendingMfa, storePendingMfa } from '../utils/authStorage';
import i18n from '../i18n';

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

const fullProviders = {
  password: true,
  mobile_otp: true,
  email_otp: true,
  google_oauth: true,
  webauthn_passkey: false,
  guest_demo: true,
};

describe('Enterprise Authentication & Security Flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAuthProvidersCache();
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    i18n.changeLanguage('en');
    mockApi.get.mockImplementation((url) => {
      if (url === '/auth/providers') {
        return Promise.resolve({ data: fullProviders });
      }
      return Promise.resolve({ data: {} });
    });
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

  it('renders unchecked Remember Me by default and completes Password -> 2FA Challenge cleanly', async () => {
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

    const rememberBox = screen.getByRole('checkbox');
    expect(rememberBox.checked).toBe(false);

    const emailInput = screen.getByPlaceholderText('Enter your email');
    const passInput = screen.getByPlaceholderText('Enter your password');

    fireEvent.change(emailInput, { target: { value: 'ramesh@farm.in' } });
    fireEvent.change(passInput, { target: { value: 'StrongFarm@2026' } });
    fireEvent.submit(emailInput.closest('form'));

    await waitFor(() => {
      expect(screen.getByText('Two-Factor Verification')).toBeTruthy();
    });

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

  it('reveals Email OTP inside More sign-in options, hides OTP values, and resumes OAuth MFA tokens', async () => {
    mockApi.post.mockImplementation((url) => {
      if (url === '/auth/email-otp/request') {
        return Promise.resolve({ data: { message: 'Verification code sent.', expires_in_seconds: 600, resend_after_seconds: 30 } });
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

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /More sign-in options/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /More sign-in options/i }));
    fireEvent.click(screen.getByRole('button', { name: /Email OTP/i }));

    const emailInput = screen.getByPlaceholderText('Enter your registered email');
    fireEvent.change(emailInput, { target: { value: 'kavya@farm.in' } });
    fireEvent.click(screen.getByRole('button', { name: /Send 6-Digit Code/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/Enter 6-Digit Email Code/i)).toBeTruthy();
    });

    // Must never render OTP value in UI
    expect(screen.queryByText(/Sandbox Preview/i)).toBeNull();

    const otpInput = screen.getByLabelText(/Enter 6-Digit Email Code/i);
    fireEvent.change(otpInput, { target: { value: '654321' } });
    fireEvent.submit(otpInput.closest('form'));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith(
        '/auth/email-otp/verify',
        expect.objectContaining({
          email: 'kavya@farm.in',
          otp: '654321',
        })
      );
    });
    unmount();

    // Resume OAuth MFA token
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

  it('requires Terms consent and enforces client password policy in Register and ResetPassword', async () => {
    render(
      <Provider store={makeStore()}>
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

    // Strong password without accepting Terms must still block submission
    fireEvent.change(screen.getByPlaceholderText('Minimum 8 characters'), { target: { value: 'FarmSecure@2026' } });
    fireEvent.change(screen.getByPlaceholderText('Confirm your password'), { target: { value: 'FarmSecure@2026' } });
    fireEvent.submit(screen.getByPlaceholderText('Minimum 8 characters').closest('form'));
    expect(screen.getByText(/accept the Terms/i)).toBeTruthy();
    expect(mockApi.post).not.toHaveBeenCalled();

    render(
      <Provider store={makeStore()}>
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

  it('hides ChatbotWidget on /login and supports language + dark mode toggling on auth layout', () => {
    const store = makeStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<Login />} />
            </Route>
          </Routes>
          <ChatbotWidget />
        </MemoryRouter>
      </Provider>
    );

    expect(screen.queryByRole('button', { name: /Open AI Assistant/i })).toBeNull();
    expect(screen.getByText('Your Farm. Smarter Decisions.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Switch to dark mode/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Kannada' }));
    expect(screen.getByText('ಮತ್ತೆ ಸ್ವಾಗತ')).toBeTruthy();
  });

  it('renders 5-step skippable Onboarding wizard and redirects Admin lacking MFA to security setup', async () => {
    mockApi.post.mockResolvedValue({ data: { is_onboarded: true } });

    const farmerStore = makeStore({
      isAuthenticated: true,
      token: 'farmer-tok',
      user: { id: 'f1', name: 'Asha', role: 'FARMER', is_onboarded: false },
    });

    render(
      <Provider store={farmerStore}>
        <MemoryRouter initialEntries={['/onboarding']}>
          <Routes>
            <Route path="/onboarding" element={<Onboarding />} />
            <Route path="/dashboard" element={<div>FARMER DASHBOARD</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByText('Step 1 of 5')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));
    expect(screen.getByText('Step 2 of 5')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Skip step/i }));
    expect(screen.getByText('Step 3 of 5')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Skip step/i }));
    expect(screen.getByText('Step 4 of 5')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Skip step/i }));
    expect(screen.getByText('Step 5 of 5')).toBeTruthy();

    mockApi.post.mockResolvedValueOnce({
      data: { id: 'f1', name: 'Asha', role: 'FARMER', is_onboarded: true, location: 'Karnataka' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Open Farmer Dashboard/i }));
    await waitFor(() => {
      expect(screen.getByText('FARMER DASHBOARD')).toBeTruthy();
    });
    expect(mockApi.get).not.toHaveBeenCalledWith('/auth/me');

    // Admin needing MFA enrollment is redirected from RoleRoute
    const adminStore = makeStore({
      isAuthenticated: true,
      token: 'adm-tok',
      user: { id: 'a1', role: 'ADMIN', mfa_enrollment_required: true },
    });

    render(
      <Provider store={adminStore}>
        <MemoryRouter initialEntries={['/admin/overview']}>
          <Routes>
            <Route
              path="/admin/overview"
              element={
                <RoleRoute allowedRoles={['ADMIN']}>
                  <div>ADMIN PANEL</div>
                </RoleRoute>
              }
            />
            <Route path="/settings/security" element={<div>MFA ENROLLMENT PAGE</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByText('MFA ENROLLMENT PAGE')).toBeTruthy();
    expect(screen.queryByText('ADMIN PANEL')).toBeNull();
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

  it('validates login fields cleanly, maps 401/offline/timeout/500 with Retry + Reference ID, and translates errors to KN/HI', async () => {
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

    // 1. Invalid email + empty password field errors clear as soon as user edits
    fireEvent.change(emailInput, { target: { value: 'bad-email' } });
    fireEvent.submit(emailInput.closest('form'));
    expect(screen.getByText('Please enter a valid email address.')).toBeTruthy();
    expect(screen.getByText('Please enter your password.')).toBeTruthy();
    expect(mockApi.post).not.toHaveBeenCalled();

    fireEvent.change(emailInput, { target: { value: 'farmer@example.com' } });
    expect(screen.queryByText('Please enter a valid email address.')).toBeNull();
    fireEvent.change(passInput, { target: { value: 'WrongPass@123' } });
    expect(screen.queryByText('Please enter your password.')).toBeNull();

    // 2. 401 maps to friendly non-enumerating message and preserves entered email
    mockApi.post.mockRejectedValueOnce({
      response: { status: 401, data: { detail: 'Incorrect email or password' } },
    });
    fireEvent.submit(emailInput.closest('form'));
    await waitFor(() => {
      expect(screen.getByText('Incorrect email or password. Please try again.')).toBeTruthy();
    });
    expect(emailInput.value).toBe('farmer@example.com');

    // 3. 500 Internal server error never renders raw technical detail, shows friendly message + Reference ID + Try Again Retry button
    mockApi.post
      .mockRejectedValueOnce({
        response: {
          status: 500,
          headers: { 'x-request-id': 'req-abc-12345' },
          data: { detail: 'Internal server error. The incident has been logged.', request_id: 'req-abc-12345' },
        },
      })
      .mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout of 60000ms exceeded' });

    fireEvent.submit(emailInput.closest('form'));
    await waitFor(() => {
      expect(screen.getByText("We couldn't sign you in right now. Please try again in a moment.")).toBeTruthy();
      expect(screen.queryByText(/req-abc-12345/)).toBeNull();
      expect(screen.getByRole('button', { name: /Technical details/i })).toBeTruthy();
      expect(screen.getByRole('button', { name: /Try Again/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Technical details/i }));
    expect(screen.getByText(/req-abc-12345/)).toBeTruthy();
    expect(screen.queryByText(/Internal server error/i)).toBeNull();

    // Retry re-invokes login and handles timeout cleanly
    fireEvent.click(screen.getByRole('button', { name: /Try Again/i }));
    await waitFor(() => {
      expect(screen.getByText('Taking longer than expected. Please try again.')).toBeTruthy();
    });

    // 4. Language switch to Kannada + Hindi keeps error messages localized
    fireEvent.click(screen.getByRole('button', { name: 'Kannada' }));
    mockApi.post.mockRejectedValueOnce({
      response: { status: 429, data: { detail: 'Rate limit' } },
    });
    fireEvent.submit(emailInput.closest('form'));
    await waitFor(() => {
      expect(screen.getByText(/ಹಲವು ಪ್ರಯತ್ನಗಳಾಗಿವೆ/)).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Kannada' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Hindi' }));
    mockApi.post.mockRejectedValueOnce({
      response: { status: 503, data: { detail: 'Service unavailable' } },
    });
    fireEvent.submit(emailInput.closest('form'));
    await waitFor(() => {
      expect(screen.getByText(/हमारी सेवा अस्थायी रूप से उपलब्ध नहीं है/)).toBeTruthy();
    });
  });

  it('displays localized session expired message and offline detection alert', async () => {
    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/login?session_expired=1']}>
          <Login />
        </MemoryRouter>
      </Provider>
    );
    expect(screen.getByText('Your session has expired. Please sign in again.')).toBeTruthy();

    // Offline simulation
    const origOnline = navigator.onLine;
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    mockApi.post.mockRejectedValueOnce({ message: 'Network Error' });
    try {
      const emailInput = screen.getByPlaceholderText('Enter your email');
      const passInput = screen.getByPlaceholderText('Enter your password');
      fireEvent.change(emailInput, { target: { value: 'farmer@example.com' } });
      fireEvent.change(passInput, { target: { value: 'StrongFarm@2026' } });
      fireEvent.submit(emailInput.closest('form'));
      await waitFor(() => {
        expect(screen.getByText('You are offline. Please check your internet connection.')).toBeTruthy();
      });
    } finally {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: origOnline });
    }
  });

  it('recovers Continue with Google and Email OTP when /auth/providers recovers via Try Again or reconnect', async () => {
    mockApi.get
      .mockRejectedValueOnce({ message: 'Network Error' })
      .mockResolvedValue({ data: fullProviders });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/login']}>
          <Login />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Our service is temporarily unavailable. Please try again later.')).toBeTruthy();
    });
    expect(screen.queryByText('Continue with Google')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Try Again/i }));

    await waitFor(() => {
      expect(screen.getByText('Continue with Google')).toBeTruthy();
    });
    expect(screen.queryByText('Our service is temporarily unavailable. Please try again later.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /More sign-in options/i }));
    expect(screen.getByRole('button', { name: /Email OTP/i })).toBeTruthy();
  });
});
