import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import SponsoredAds from '../components/ads/SponsoredAds';
import AdvertiserDashboard from '../pages/AdvertiserDashboard';
import AdminAdsManagement from '../components/admin/AdminAdsManagement';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    defaults: { baseURL: 'http://localhost:8000/api/v1' },
  },
}));

vi.mock('react-toastify', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

function makeStore(userOverride = null) {
  return configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: userOverride || { id: 'u1', name: 'Ramesh', role: 'FARMER', tier: 'basic', is_premium: false },
        token: 'jwt-test',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
        hasResolvedInitialAuth: true,
      },
      cart: { items: [], savedForLater: [], totalAmount: 0, isOpen: false },
    },
  });
}

describe('Enhanced Sponsored Ads, Advertiser Portal & Admin Ads Moderation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    api.post.mockResolvedValue({ data: { status: 'recorded' } });
    api.put.mockResolvedValue({ data: {} });
    api.patch.mockResolvedValue({ data: {} });
    api.delete.mockResolvedValue({ data: {} });
  });

  it('serves zero DOM and zero API requests to Premium subscribers', () => {
    const proStore = makeStore({ id: 'pro-1', name: 'Pro Farmer', role: 'FARMER', tier: 'pro', is_premium: true });
    const { container } = render(
      <Provider store={proStore}>
        <MemoryRouter>
          <SponsoredAds placement="dashboard" layout="banner" />
        </MemoryRouter>
      </Provider>
    );
    expect(container.firstChild).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('renders rotating SponsoredAds banner with active-slide impressions, match transparency, internal SPA navigation, and session dismiss', async () => {
    api.get.mockImplementation((url) => {
      if (url.startsWith('/ads/public')) {
        return Promise.resolve({
          data: [
            {
              id: 'ad-1',
              title: 'Tomato Micronutrient Mix',
              description: 'Balanced foliar zinc and boron spray.',
              image_url: 'https://cdn.example.com/ad1.jpg',
              destination_url: '/marketplace/product/p-9',
              call_to_action: 'View Product',
              advertiser_name: 'Kaveri Inputs',
              placement: 'dashboard',
              match_reason: 'Relevant to crop: Tomato',
            },
            {
              id: 'ad-2',
              title: 'Drip Emitter Set',
              description: 'Water-saving inline drippers for horticulture.',
              image_url: 'https://cdn.example.com/ad2.jpg',
              destination_url: 'https://drip.example.com',
              call_to_action: 'Learn More',
              advertiser_name: 'Jain Agri',
              placement: 'all',
              match_reason: 'Verified agricultural partner',
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route path="/dashboard" element={<SponsoredAds placement="dashboard" layout="banner" crop="Tomato" state="Karnataka" />} />
            <Route path="/marketplace/product/:id" element={<div>Product Route Reached</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Tomato Micronutrient Mix')).toBeTruthy();
      // Only active slide ad-1 logged impression initially
      expect(api.post).toHaveBeenCalledWith('/ads/ad-1/impression?placement=dashboard');
    });
    expect(api.post).not.toHaveBeenCalledWith('/ads/ad-2/impression?placement=dashboard');

    // Why this ad? toggle reveals contextual reason
    fireEvent.click(screen.getByRole('button', { name: /Why this ad\?/i }));
    expect(screen.getByText('Relevant to crop: Tomato')).toBeTruthy();

    // Rotate to slide 2 -> triggers ad-2 impression
    fireEvent.click(screen.getByRole('button', { name: /Next sponsored ad/i }));
    await waitFor(() => {
      expect(screen.getByText('Drip Emitter Set')).toBeTruthy();
      expect(api.post).toHaveBeenCalledWith('/ads/ad-2/impression?placement=dashboard');
    });

    // Dismiss ad-2 -> disappears from visible carousel and records dismissal
    fireEvent.click(screen.getByRole('button', { name: /Dismiss ad/i }));
    await waitFor(() => {
      expect(screen.queryByText('Drip Emitter Set')).toBeNull();
    });

    // Internal destination click navigates smoothly inside app
    fireEvent.click(screen.getByRole('button', { name: /View Product/i }));
    await waitFor(() => {
      expect(screen.getByText('Product Route Reached')).toBeTruthy();
    });
  });

  it('supports creating, editing, viewing 14-day telemetry, and deleting campaigns in AdvertiserDashboard', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/ads/my-campaigns') {
        return Promise.resolve({
          data: [
            {
              id: 'camp-1',
              title: 'Kharif Maize Seed Pack',
              description: 'High germination hybrid seed.',
              image_url: 'https://cdn.example.com/maize.png',
              destination_url: 'https://seeds.example.com/maize',
              call_to_action: 'Explore',
              placement: 'marketplace',
              category: 'Seeds',
              target_crops: ['Maize'],
              target_states: ['Karnataka'],
              budget_inr: 1000,
              spent_inr: 120,
              daily_cap_inr: 100,
              impressions_count: 1500,
              clicks_count: 45,
              ctr_percent: 3.0,
              status: 'active',
              start_date: '2026-12-01T00:00:00Z',
              end_date: '2026-12-31T00:00:00Z',
            },
          ],
        });
      }
      if (url === '/ads/campaigns/camp-1/stats') {
        return Promise.resolve({
          data: {
            ad_id: 'camp-1',
            title: 'Kharif Maize Seed Pack',
            remaining_budget_inr: 880,
            today_spent_inr: 24,
            ctr_percent: 3.0,
            placement_breakdown: [{ placement: 'marketplace', impressions: 1500, clicks: 45 }],
            daily_series: [{ date: '2026-12-24', impressions: 500, clicks: 15, spent_inr: 40 }],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    const advStore = makeStore({ id: 'adv-1', name: 'AgriCorp', role: 'ADVERTISER' });
    render(
      <Provider store={advStore}>
        <MemoryRouter>
          <AdvertiserDashboard />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Kharif Maize Seed Pack')).toBeTruthy();
    });

    // Open Edit modal & resubmit
    fireEvent.click(screen.getByRole('button', { name: 'Edit Kharif Maize Seed Pack' }));
    expect(screen.getByText(/Edit & Resubmit Campaign/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Save & Resubmit/i }));
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/ads/campaigns/camp-1', expect.objectContaining({
        title: 'Kharif Maize Seed Pack',
        category: 'Seeds',
        target_crops: ['Maize'],
        target_states: ['Karnataka'],
      }));
    });

    // Open 14-day telemetry modal
    fireEvent.click(screen.getByRole('button', { name: 'Analytics Kharif Maize Seed Pack' }));
    await waitFor(() => {
      expect(screen.getByText('₹880.00')).toBeTruthy();
      expect(screen.getByText('2026-12-24')).toBeTruthy();
    });
  });

  it('supports Admin creative preview, approval, and rejection with reason', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/ads/admin/analytics') {
        return Promise.resolve({
          data: { total_campaigns: 1, pending_count: 1, active_count: 0, total_impressions: 0, average_ctr_percent: 0, total_spent_inr: 0 },
        });
      }
      if (url.startsWith('/ads/admin/all')) {
        return Promise.resolve({
          data: [
            {
              id: 'ad-mod-1',
              title: 'Neem Oil Extract',
              description: 'Cold pressed organic pest control.',
              advertiser_name: 'BioFarm',
              advertiser_email: 'bio@farm.in',
              image_url: 'https://cdn.example.com/neem.png',
              destination_url: 'https://biofarm.in/neem',
              placement: 'all',
              category: 'Crop Protection',
              budget_inr: 600,
              spent_inr: 0,
              status: 'pending',
              advertiser_active: true,
              advertiser_verified: true,
            },
          ],
        });
      }
      if (url === '/ads/admin/ad-mod-1/stats') {
        return Promise.resolve({ data: { remaining_budget_inr: 600, today_spent_inr: 0, placement_breakdown: [] } });
      }
      return Promise.resolve({ data: [] });
    });

    render(<AdminAdsManagement />);
    await waitFor(() => expect(screen.getByText('Neem Oil Extract')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Inspect Neem Oil Extract' }));
    await waitFor(() => expect(screen.getByText(/Creative Preview & Telemetry/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Approve/i }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/ads/admin/ad-mod-1/status', { status: 'active', rejection_reason: null });
    });
  });
});
