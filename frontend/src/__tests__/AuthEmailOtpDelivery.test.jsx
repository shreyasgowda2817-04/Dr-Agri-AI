import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import Login from '../pages/Login';
import Register from '../pages/Register';
import i18n from '../i18n';

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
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

const makeStore = () =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: null,
        token: null,
        isAuthenticated: false,
        isInitializing: false,
        authLoading: false,
      },
      cart: { items: [], totalAmount: 0, isOpen: false },
    },
  });

describe('Email OTP Error Handling, Technical Details Toggle, Multilingual & Signup Flow', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    await i18n.changeLanguage('en');
    mockApi.get.mockImplementation((url) => {
      if (url === '/auth/providers') {
        return Promise.resolve({
          data: {
            password: true,
            mobile_otp: false,
            email_otp: true,
            google_oauth: true,
            webauthn_passkey: false,
            guest_demo: true,
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows farmer-friendly 503 delivery error with collapsible Technical details, Try Again, and preserved email', async () => {
    mockApi.post
      .mockRejectedValueOnce({
        response: {
          status: 503,
          data: {
            detail: 'Unable to send verification code. Please try again shortly or continue with Google.',
            request_id: '05591ce0-1f4f-42fd-9a12-4d8726bf7d15',
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          message: 'Verification code sent.',
          expires_in_seconds: 300,
          resend_after_seconds: 30,
        },
      });

    render(
      <Provider store={makeStore()}>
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
    fireEvent.change(emailInput, { target: { value: 'ramesh@farm.in' } });
    fireEvent.click(screen.getByRole('button', { name: /Send 6-Digit Code/i }));

    await waitFor(() => {
      expect(
        screen.getByText('Unable to send verification code. Please try again shortly or continue with Google.')
      ).toBeTruthy();
    });

    // Entered email is preserved and technical Reference ID is hidden until toggled
    expect(emailInput.value).toBe('ramesh@farm.in');
    expect(screen.queryByText(/05591ce0-1f4f-42fd-9a12-4d8726bf7d15/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Technical details/i }));
    expect(screen.getByText(/05591ce0-1f4f-42fd-9a12-4d8726bf7d15/)).toBeTruthy();

    // Try Again retries OTP submission cleanly and moves into OTP input
    fireEvent.click(screen.getByRole('button', { name: /Try Again/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/Enter 6-Digit Email Code/i)).toBeTruthy();
    });
  });

  it('shows exact cooldown, expired, and incorrect OTP messages and translates in Kannada & Hindi', async () => {
    mockApi.post
      .mockRejectedValueOnce({
        response: { status: 429, data: { detail: 'Please wait 30 seconds before requesting another code.' } },
      })
      .mockResolvedValueOnce({
        data: { message: 'Sent', expires_in_seconds: 300, resend_after_seconds: 30 },
      })
      .mockRejectedValueOnce({
        response: { status: 400, data: { detail: 'Your code has expired. Request a new code.' } },
      })
      .mockRejectedValueOnce({
        response: { status: 401, data: { detail: 'Incorrect verification code. Please try again.' } },
      })
      .mockRejectedValueOnce({
        response: { status: 401, data: { detail: 'Incorrect verification code. Please try again.' } },
      })
      .mockRejectedValueOnce({
        response: { status: 401, data: { detail: 'Incorrect verification code. Please try again.' } },
      });

    render(
      <Provider store={makeStore()}>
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
    fireEvent.change(emailInput, { target: { value: 'farmer@farm.in' } });

    // Cooldown 429
    fireEvent.click(screen.getByRole('button', { name: /Send 6-Digit Code/i }));
    await waitFor(() => {
      expect(screen.getByText('Please wait 30 seconds before requesting another code.')).toBeTruthy();
    });

    // Successful request -> Expired -> Incorrect
    fireEvent.click(screen.getByRole('button', { name: /Send 6-Digit Code/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/Enter 6-Digit Email Code/i)).toBeTruthy();
    });
    const codeInput = screen.getByLabelText(/Enter 6-Digit Email Code/i);
    fireEvent.change(codeInput, { target: { value: '123456' } });

    fireEvent.submit(codeInput.closest('form'));
    await waitFor(() => {
      expect(screen.getByText('Your code has expired. Request a new code.')).toBeTruthy();
    });

    fireEvent.submit(codeInput.closest('form'));
    await waitFor(() => {
      expect(screen.getByText('Incorrect verification code. Please try again.')).toBeTruthy();
    });

    // Kannada & Hindi translation checks via Retry trigger
    await i18n.changeLanguage('kn');
    fireEvent.submit(codeInput.closest('form'));
    await waitFor(() => {
      expect(screen.getByText(/ತಪ್ಪಾದ ಪರಿಶೀಲನಾ ಕೋಡ್/)).toBeTruthy();
    });
    await i18n.changeLanguage('hi');
    fireEvent.submit(codeInput.closest('form'));
    await waitFor(() => {
      expect(screen.getByText(/गलत सत्यापन कोड/)).toBeTruthy();
    });
  });

  it('supports Email OTP signup verification on Register page cleanly', async () => {
    mockApi.post.mockImplementation((url) => {
      if (url === '/auth/email-otp/request') {
        return Promise.resolve({ data: { message: 'Sent', expires_in_seconds: 300, resend_after_seconds: 30 } });
      }
      if (url === '/auth/email-otp/verify') {
        return Promise.resolve({
          data: {
            access_token: 'reg-otp-jwt',
            user: { id: 'u-reg-1', name: 'Asha', email: 'asha@farm.in', role: 'FARMER' },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/register']}>
          <Register />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Email OTP/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Email OTP/i }));

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Asha' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'asha@farm.in' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Send 6-Digit Code/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/Enter 6-Digit Email Code/i)).toBeTruthy();
    });
    const codeInput = screen.getByLabelText(/Enter 6-Digit Email Code/i);
    fireEvent.change(codeInput, { target: { value: '654321' } });
    fireEvent.submit(codeInput.closest('form'));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith(
        '/auth/email-otp/verify',
        expect.objectContaining({
          email: 'asha@farm.in',
          otp: '654321',
          is_registration: true,
          accepted_terms: true,
        })
      );
    });
  });
});
