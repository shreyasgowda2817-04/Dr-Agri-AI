import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import Home from '../pages/Home';
import Admin from '../pages/Admin';
import AdminLayout from '../components/layout/AdminLayout';
import MLOpsDashboard from '../pages/MLOpsDashboard';
import DroneRecovery from '../pages/DroneRecovery';
import EnterpriseB2B from '../pages/EnterpriseB2B';
import CartSidebar from '../components/cart/CartSidebar';
import ScanHistory from '../pages/ScanHistory';
import SoilLab from '../pages/SoilLab';
import CommunityHub from '../pages/CommunityHub';
import FarmManager from '../pages/FarmManager';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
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

vi.mock('../utils/offlineScanQueue', () => ({
  getQueuedScans: vi.fn().mockResolvedValue([]),
  removeQueuedScan: vi.fn().mockResolvedValue(),
  dataUrlToFile: vi.fn(),
}));

const makeStore = (user = { id: 'f1', name: 'Basavaraj', role: 'FARMER' }, isAuthenticated = true, cartItems = []) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: isAuthenticated ? user : null,
        token: isAuthenticated ? 'tok' : null,
        isAuthenticated,
        isInitializing: false,
        authLoading: false,
      },
      cart: {
        items: cartItems,
        totalAmount: cartItems.reduce((acc, i) => acc + (i.price * (i.quantity || 1)), 0),
        totalQuantity: cartItems.reduce((acc, i) => acc + (i.quantity || 1), 0),
        isOpen: cartItems.length > 0,
      },
    },
  });

describe('Phase 10-13 Verification & Rule Compliance Flows', () => {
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

  it('Home renders live /public/stats counts without fabricated pilot testimonials', async () => {
    api.get.mockResolvedValueOnce({
      data: {
        scans_completed: 42,
        verified_experts: 5,
        marketplace_products: 11,
        verified_reviews: [],
      },
    });

    render(
      <Provider store={makeStore(null, false)}>
        <MemoryRouter>
          <Home />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('42')).toBeTruthy();
      expect(screen.getByText(/Verified farmer reviews and regional scan statistics appear automatically/i)).toBeTruthy();
    });
    expect(screen.queryByText(/Mandya Pilot Story/i)).toBeNull();
  });

  it('Admin switches to Analytics & Audit Logs displaying backend data', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/admin/users') return Promise.resolve({ data: [] });
      if (url === '/admin/analytics') {
        return Promise.resolve({
          data: {
            total_users: 19,
            active_premium_users: 4,
            total_scans: 30,
            uncertain_scans: 2,
            consultations_total: 7,
            orders_total: 3,
            orders_revenue_inr: 1500,
            pending_ads: 1,
          },
        });
      }
      if (url === '/admin/error-logs') return Promise.resolve({ data: [] });
      if (url === '/admin/audit-logs') {
        return Promise.resolve({
          data: [
            {
              id: 'log-1',
              action: 'UPDATE_USER_ROLE',
              target_type: 'user',
              target_id: 'u-99',
              admin_name: 'Root Admin',
              timestamp: new Date().toISOString(),
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore({ id: 'adm-1', name: 'Root Admin', role: 'SUPER_ADMIN' })}>
        <MemoryRouter initialEntries={['/admin/analytics']}>
          <Routes>
            <Route element={<AdminLayout />}>
              <Route path="/admin/:tab" element={<Admin />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Gemini AI Model Health/i)).toBeTruthy();
      expect(screen.getByText(/Total DB scans: 30/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'System' }));
    fireEvent.click(screen.getByRole('link', { name: /Error Logs/i }));
    await waitFor(() => {
      expect(screen.getByText(/Recorded Incidents/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('link', { name: /Audit Logs/i }));
    await waitFor(() => {
      expect(screen.getByText('UPDATE_USER_ROLE')).toBeTruthy();
    });
  });

  it('MLOpsDashboard exposes real empty states and blocked GPU retraining status without AWS fake warning', async () => {
    api.get.mockResolvedValueOnce({
      data: {
        status: 'ok',
        current_accuracy: null,
        accuracy_history: [],
        regional_drift: [],
        class_failures: [],
        retraining_available: false,
        retraining_blocker: 'Automated retraining requires a provisioned GPU training cluster.',
      },
    });

    render(
      <Provider store={makeStore({ id: 'adm-1', name: 'Root Admin', role: 'SUPER_ADMIN' })}>
        <MemoryRouter>
          <MLOpsDashboard />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Retraining Pipeline Status \(Blocked\)/i)).toBeTruthy();
      expect(screen.getByText(/No disease scan telemetry recorded/i)).toBeTruthy();
    });
    expect(screen.queryByText(/\$450 in AWS credits/i)).toBeNull();
  });

  it('DroneRecovery states hardware blockage honestly and uploads photo directly', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/farms') return Promise.resolve({ data: [{ id: 'farm-1', name: 'East Field' }] });
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <DroneRecovery />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Hardware Telemetry Notice/i)).toBeTruthy();
      expect(screen.getByText(/Upload Field Photo/i)).toBeTruthy();
    });
  });

  it('EnterpriseB2B renders honest empty state when zero FPOs are registered', async () => {
    api.get.mockResolvedValueOnce({ data: [] });
    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <EnterpriseB2B />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/No Registered FPO Partners Yet/i)).toBeTruthy();
    });
  });

  it('CartSidebar renders delivery address input and blocks synthetic fallback checkout without location', () => {
    render(
      <Provider
        store={makeStore(
          { id: 'f1', name: 'Basavaraj', role: 'FARMER' },
          true,
          [{ id: 'p1', name: 'Neem Oil', price: 250, quantity: 1 }]
        )}
      >
        <MemoryRouter>
          <CartSidebar />
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByPlaceholderText(/Street \/ Farm Plot \/ House No\./i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Place Order/i }));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('ScanHistory renders anonymized Regional Outbreak Monitor when alerts are returned', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/reports/regional-outbreaks') {
        return Promise.resolve({
          data: {
            regions: [
              {
                region: 'Mandya',
                total_detections: 4,
                top_diseases: [{ disease: 'Tomato Early Blight', count: 4 }],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <ScanHistory />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Regional Outbreak Monitor \(Anonymized\)/i)).toBeTruthy();
      expect(screen.getByText('Mandya')).toBeTruthy();
    });
  });

  it('SoilLab calls /agronomy/soil-test and /agronomy/irrigation and renders analysis results', async () => {
    api.post.mockImplementation((url) => {
      if (url === '/agronomy/soil-test') {
        return Promise.resolve({
          data: {
            crop_type: 'Tomato',
            area_acres: 2,
            soil_health_score: 80.0,
            predicted_yield_tons: 40.0,
            recommendation: 'Add Urea or Nitrogen-rich fertilizer.',
          },
        });
      }
      if (url === '/agronomy/irrigation') {
        return Promise.resolve({
          data: {
            daily_average_liters: 8400,
            schedule: [{ day: 'Day 1', liters_recommended: 8400, basis: 'crop_soil_baseline' }],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <SoilLab />
        </MemoryRouter>
      </Provider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Analyze Soil Report/i }));
    await waitFor(() => {
      expect(screen.getByText(/80\/100/i)).toBeTruthy();
      expect(screen.getByText(/Add Urea or Nitrogen-rich fertilizer\./i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Compute 7-Day Irrigation Plan/i }));
    await waitFor(() => {
      expect(screen.getByText(/8,400 L \/ day/i)).toBeTruthy();
    });
  });

  it('CommunityHub evaluates weather disease rules, displays anonymized outbreaks, and publishes community discussions', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/weather') return Promise.resolve({ data: { temp: 24, humidity: 85 } });
      if (url === '/reports/regional-outbreaks') {
        return Promise.resolve({ data: { regions: [{ region: 'Kolar', total_detections: 3, top_diseases: [{ disease: 'Blight', count: 3 }] }] } });
      }
      return Promise.resolve({ data: [] });
    });
    api.post.mockResolvedValueOnce({
      data: {
        id: 'post-1',
        title: 'Mulching tips in monsoon',
        content: 'Plastic mulch keeps soil splash down.',
        author_name: 'Basavaraj',
        author_role: 'FARMER',
        replies: [],
      },
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <CommunityHub />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Fungal Blight & Downy Mildew Window/i)).toBeTruthy();
      expect(screen.getByText('Kolar')).toBeTruthy();
    });

    fireEvent.change(screen.getByPlaceholderText(/Discussion title/i), { target: { value: 'Mulching tips in monsoon' } });
    fireEvent.change(screen.getByPlaceholderText(/Describe field symptoms/i), { target: { value: 'Plastic mulch keeps soil splash down.' } });
    fireEvent.click(screen.getByRole('button', { name: /Post Discussion/i }));

    await waitFor(() => {
      expect(screen.getByText('Mulching tips in monsoon')).toBeTruthy();
    });
  });

  it('FarmManager renders Geo-Mapped plot count and Boundary tracing controls without fake moisture badge', async () => {
    api.get.mockResolvedValueOnce({
      data: [
        {
          id: 'farm-9',
          name: 'River Bend Plot',
          area_acres: 4.5,
          crop: 'Rice',
          status: 'Active',
          latitude: 12.52,
          longitude: 76.89,
          boundary_points: [[12.52, 76.89], [12.53, 76.89], [12.53, 76.90]],
        },
      ],
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <FarmManager />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/1\/1 Geo-Mapped Plots/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: /Boundary/i })).toBeTruthy();
    });
    expect(screen.queryByText(/Soil Moisture Normal/i)).toBeNull();
  });
});
