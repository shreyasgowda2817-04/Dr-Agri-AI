import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import '../i18n';

import CommodityPrices from '../pages/CommodityPrices';
import PremiumWeatherWidget from '../components/weather/PremiumWeatherWidget';
import Settings from '../pages/Settings';
import Finance from '../pages/Finance';
import DashboardLayout from '../components/layout/DashboardLayout';
import ChatbotWidget from '../components/chat/ChatbotWidget';
import Marketplace from '../pages/Marketplace';
import api from '../services/api';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: {} }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    patch: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock('../components/NotificationListener', () => ({ default: () => null }));
vi.mock('../components/cart/CartSidebar', () => ({ default: () => null }));
vi.mock('../components/layout/NotificationDropdown', () => ({ default: () => null }));
vi.mock('../components/ads/SponsoredAds', () => ({ default: () => null }));

const makeJwt = () => `hdr.${btoa(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 }))}.sig`;

const makeStore = (user) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user,
        token: makeJwt(),
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
        hasResolvedInitialAuth: true,
      },
      cart: { items: [], totalAmount: 0, isOpen: false },
    },
  });

describe('Requirements V2 Regression Suite (P0 & P1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });

  it('DATA-02: Scales ALL Market KPI summary cards by /100 in kg mode and labels yesterday recorded', async () => {
    api.get.mockImplementation((url) => {
      if (url.startsWith('/commodity/catalog')) {
        return Promise.resolve({
          data: {
            states: ['Karnataka'],
            commodities: ['Garlic', 'Tomato'],
            districts_by_state: { Karnataka: ['Bengaluru'] },
            markets_by_location: {},
            counts: { commodities: 2, markets: 1 },
          },
        });
      }
      if (url.startsWith('/commodity/commodities')) {
        return Promise.resolve({ data: { commodities: ['Garlic', 'Tomato'] } });
      }
      if (url.startsWith('/commodity/rates')) {
        return Promise.resolve({
          data: {
            rates: [
              {
                state: 'Karnataka',
                district: 'Bengaluru',
                market: 'KR Market',
                commodity: 'Garlic',
                min_price: 6000,
                max_price: 74000,
                modal_price: 74000,
                unit: 'Quintal',
                date: '2026-12-19',
                price_status: 'recorded',
              },
            ],
            summary: {
              markets_count: 1,
              highest_market: 'KR Market',
              highest_price: 74000,
              average_modal_price: 50000,
              lowest_market: 'KR Market',
              lowest_price: 6000,
              latest_date: '2026-12-19',
              live_data_available: false,
            },
          },
        });
      }
      return Promise.resolve({ data: { alerts: [] } });
    });

    const store = makeStore({ id: 'f1', name: 'Farmer', role: 'FARMER' });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <CommodityPrices />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('₹74000').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/Recorded • 2026-12-19/i)).toBeTruthy();
    });

    // Switch to kg mode -> top KPI summary MUST divide by 100 cleanly (never ₹74000!)
    fireEvent.click(screen.getByRole('button', { name: /₹ \/ kg/i }));
    await waitFor(() => {
      expect(screen.getByText('₹740.00/kg')).toBeTruthy();
      expect(screen.getByText('₹500.00/kg')).toBeTruthy();
      expect(screen.getByText('₹60.00/kg')).toBeTruthy();
      expect(screen.queryByText('₹74000')).toBeNull();
    });
  });

  it('DATA-01: Does not hallucinate 6 AM - 9 AM fallback when weather is stale', () => {
    const staleWeather = {
      is_stale: true,
      location_name: 'Mandya',
      fetched_at: new Date().toISOString(),
      current: { temperature_2m: 28, relative_humidity_2m: 60, wind_speed_10m: 8, weather_code: 1 },
      daily: { time: ['2026-12-25'], temperature_2m_min: [20], temperature_2m_max: [30], precipitation_probability_max: [10] },
    };

    render(<PremiumWeatherWidget weather={staleWeather} locationName="Mandya" />);
    expect(screen.getByText(/Unavailable \(stale cache\)/i)).toBeTruthy();
    expect(screen.queryByText(/6 AM – 9 AM/i)).toBeNull();
    expect(screen.queryByText(/early morning or late afternoon/i)).toBeNull();
  });

  it('BILL-01: Hides Cancel Auto-Renewal on Lifetime Pro plan and separates marketplace orders from subscription billing', async () => {
    api.get.mockImplementation((url) => {
      if (url.includes('/subscriptions/me')) {
        return Promise.resolve({
          data: {
            is_premium: true,
            plan_name: 'Lifetime Founder Pro',
            is_lifetime: true,
            auto_renew: false,
            end_date: null,
            status: 'active',
          },
        });
      }
      if (url.includes('/subscriptions/plans')) {
        return Promise.resolve({ data: [] });
      }
      if (url.includes('/subscriptions/history')) {
        return Promise.resolve({ data: { history: [] } });
      }
      if (url.includes('/payments/orders')) {
        return Promise.resolve({
          data: [
            {
              id: 'shop-1',
              order_ref: 'ORD-SHOP-99',
              order_type: 'marketplace',
              total_amount: 450,
              status: 'delivered',
              created_at: '2026-12-20T00:00:00Z',
              items: [{ id: 'prod-1', name: 'Neem Oil' }],
            },
            {
              id: 'sub-1',
              order_ref: 'SUB-PRO-01',
              order_type: 'subscription',
              total_amount: 799,
              status: 'completed',
              created_at: '2026-12-21T00:00:00Z',
              items: [{ id: 'sub_yearly', name: 'Yearly Plan' }],
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });

    const store = makeStore({ id: 'f1', name: 'Founder', role: 'FARMER', is_premium: true });
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/settings?tab=billing']}>
          <Settings />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Lifetime Founder Pro/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/Subscription Billing History/i).length).toBeGreaterThanOrEqual(1);
    });

    expect(screen.queryByRole('button', { name: /Cancel Auto-Renewal/i })).toBeNull();
    expect(screen.getAllByText(/SUB-PRO-01/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/ORD-SHOP-99/i)).toBeNull();
    const mktLinks = screen.getAllByRole('link', { name: /Marketplace Orders \(1\)/i });
    expect(mktLinks[0].getAttribute('href')).toBe('/marketplace/orders');
  });

  it('FIN-01: Shows possible duplicate ledger banner for farmer confirmation and real empty timeline message', async () => {
    api.get.mockImplementation((url) => {
      if (url.startsWith('/finance/summary')) {
        return Promise.resolve({
          data: {
            total_expenses: 400,
            total_revenue: 1000,
            net_profit: 600,
            monthly_breakdown: [],
            transactions: [],
          },
        });
      }
      if (url.startsWith('/finance/duplicates')) {
        return Promise.resolve({
          data: {
            count: 1,
            duplicate_groups: [
              {
                group_key: 'Expense|seeds|20000|2026-12-25',
                entry_type: 'Expense',
                date: '2026-12-25',
                amount: 200,
                entries: [
                  { id: 'e1', category: 'Seeds', amount: 200 },
                  { id: 'e2', category: 'Seeds', amount: 200 },
                ],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    const store = makeStore({ id: 'f1', name: 'Farmer', role: 'FARMER' });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <Finance />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/1 Possible Duplicate Ledger Group\(s\) Found/i)).toBeTruthy();
      expect(screen.getByText(/Add income and expense entries to build your monthly profitability timeline/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Remove Duplicate/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/finance/duplicates/resolve', expect.objectContaining({
        entry_type: 'Expense',
        action: 'delete_duplicate',
        entry_id: 'e2',
      }));
    });
  });

  it('UX-01 & UX-02: Removes marketing footer in DashboardLayout, opens unified Account Menu, hides Chatbot on checkout, and makes product Compare opt-in', async () => {
    api.get.mockImplementation((url) => {
      if (url.startsWith('/marketplace/supplies')) {
        return Promise.resolve({
          data: [
            { id: 'p1', name: 'Neem Cake', category: 'Organic Fertilizer', price: 250, stock_quantity: 10 },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });

    const store = makeStore({ id: 'f1', name: 'Kavitha Rao', role: 'FARMER' });
    const { container, unmount } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route element={<DashboardLayout />}>
              <Route path="/dashboard" element={<div>HOME_CONTENT</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    // No marketing footer inside authenticated dashboard
    expect(container.querySelector('footer')).toBeNull();
    // Unified Account Menu contains Settings, Preferences, Language & Sign Out
    const accBtn = screen.getByRole('button', { name: /Account menu/i });
    fireEvent.click(accBtn);
    await waitFor(() => {
      expect(screen.getByText(/Profile & Account/i)).toBeTruthy();
      expect(screen.getByText(/Widget & Theme Preferences/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: /Sign Out|Logout/i })).toBeTruthy();
    });
    unmount();

    // ChatbotWidget hides cleanly during Checkout flow
    const { container: botDom, unmount: unmountBot } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/marketplace/checkout']}>
          <ChatbotWidget />
        </MemoryRouter>
      </Provider>
    );
    expect(botDom.firstChild).toBeNull();
    unmountBot();

    // Marketplace cards hide + Compare clutter until Compare Mode is activated via Marketplace Menu
    render(
      <Provider store={store}>
        <MemoryRouter>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );
    await waitFor(() => {
      expect(screen.getByText('Neem Cake')).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: /^\+? ?Compare$/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Marketplace menu/i }));
    fireEvent.click(screen.getByRole('button', { name: /Compare Products/i }));
    expect(screen.getByRole('button', { name: /^Compare$/i })).toBeTruthy();
  });
});
