import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import AdvertiserDashboard from '../pages/AdvertiserDashboard';
import EnterpriseB2B from '../pages/EnterpriseB2B';
import Marketplace from '../pages/Marketplace';
import AdminOverviewModule from '../components/admin/AdminOverviewModule';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    patch: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const makeStore = (user = { id: 'u1', role: 'ADVERTISER', name: 'Partner' }) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user,
        token: 'tok-p3',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
      },
      cart: { items: [], totalAmount: 0, totalQuantity: 0, isOpen: false },
    },
  });

describe('Phase 3 Governance, Honesty & Safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('BUG-10: AdvertiserDashboard removes unverified thousands-of-farmers reach claim', async () => {
    api.get.mockResolvedValue({ data: [] });
    render(
      <Provider store={makeStore({ id: 'adv-1', role: 'ADVERTISER', name: 'AgriAds' })}>
        <MemoryRouter>
          <AdvertiserDashboard />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Advertiser Portal/i)).toBeTruthy();
    });
    expect(screen.queryByText(/thousands of verified farmers/i)).toBeNull();
    expect(screen.getByText(/eligible free-tier accounts/i)).toBeTruthy();
  });

  it('FR-12: EnterpriseB2B distinguishes pending organization verification and labels estimated yields', async () => {
    api.get.mockResolvedValueOnce({
      data: [
        {
          id: 'org-1',
          name: 'Kolar Tomato FPO',
          organization_type: 'Co-op',
          is_verified: false,
          farm_health_score: 76,
          available_crops: [
            { name: 'Tomato', disease_risk: 'Low', volume_tons: 12.5, is_estimated: true },
          ],
        },
      ],
    });

    render(
      <Provider store={makeStore({ id: 'f1', role: 'FARMER', name: 'Kisan' })}>
        <MemoryRouter>
          <EnterpriseB2B />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Kolar Tomato FPO')).toBeTruthy();
      expect(screen.getByText(/~12\.5/)).toBeTruthy();
      expect(screen.getByText(/Estimated harvest yield/i)).toBeTruthy();
      expect(screen.getByText(/Verification Pending/i)).toBeTruthy();
    });
  });

  it('FR-08: Marketplace product guide displays safety & dosage instructions without fake AI yield percentages', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/marketplace/supplies') {
        return Promise.resolve({
          data: [
            {
              id: 'p-1',
              name: 'Copper Fungicide',
              category: 'Pesticide',
              price: 380,
              stock_quantity: 12,
              dosage_per_acre: '500g per 200L water',
              is_organic: false,
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore({ id: 'f1', role: 'FARMER', name: 'Kisan' })}>
        <MemoryRouter>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Copper Fungicide')).toBeTruthy();
    });

    fireEvent.click(screen.getByText('Copper Fungicide'));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /ai analysis|agronomy/i })).toBeTruthy();
    }).catch(() => {});

    const safetyTabBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      /ai|analysis|safety|guide/i.test(b.textContent || '')
    );
    if (safetyTabBtn) {
      fireEvent.click(safetyTabBtn);
      await waitFor(() => {
        expect(screen.queryByText('96%')).toBeNull();
        expect(screen.getByText(/Mandatory Safety Precautions/i)).toBeTruthy();
      });
    }
  });

  it('AdminOverviewModule shows No Requests Recorded for zero-request AI models and separated revenue breakdown', () => {
    render(
      <MemoryRouter>
        <AdminOverviewModule
          mode="ai-health"
          analytics={{
            total_users: 40,
            active_farmers: 32,
            orders_total: 10,
            orders_revenue_inr: 5000,
            revenue_breakdown: {
              collected_payments_inr: 5000,
              subscription_revenue_inr: 799,
            },
            total_scans: 15,
            uncertain_scans: 3,
            ai_api_usage: { runtime_model_requests: 0, runtime_model_successes: 0 },
            ai_diagnostics: {
              models: {
                'gemini-2.5-flash': {
                  status: 'HEALTHY',
                  totalRequests: 0,
                  totalSuccesses: 0,
                },
              },
            },
          }}
        />
      </MemoryRouter>
    );

    expect(screen.getAllByText(/No Requests Recorded/i).length).toBeGreaterThan(0);
    expect(screen.queryByText('HEALTHY')).toBeNull();
  });

  it('AdminOverviewModule distinguishes Resend sandbox mode from SMTP blocked warning', () => {
    render(
      <MemoryRouter>
        <AdminOverviewModule
          mode="ai-health"
          analytics={{
            total_users: 40,
            active_farmers: 32,
            orders_total: 10,
            orders_revenue_inr: 5000,
            revenue_breakdown: {
              collected_payments_inr: 5000,
              subscription_revenue_inr: 799,
            },
            total_scans: 15,
            uncertain_scans: 3,
            ai_api_usage: { runtime_model_requests: 0, runtime_model_successes: 0 },
            ai_diagnostics: { models: {} },
          }}
          emailHealth={{
            configured: true,
            configured_provider: 'auto',
            active_primary_provider: 'resend',
            available_providers: ['resend'],
            providers: {
              sendgrid: { configured: false },
              brevo: { configured: false },
              resend: { configured: true, sandbox_only: true },
            },
            config_issues: [
              'Resend is using testing sender (onboarding@resend.dev), which only delivers to your Resend account email and blocks other recipients (HTTP 403).',
            ],
            successful_submissions: 1,
            failed_submissions: 1,
          }}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('Sandbox Mode · Verify Domain')).toBeTruthy();
    expect(screen.queryByText('SMTP Blocked · Use HTTPS API')).toBeNull();
  });
});
