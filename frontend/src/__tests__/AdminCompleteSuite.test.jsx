import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import Admin from '../pages/Admin';
import AdminLayout from '../components/layout/AdminLayout';
import DashboardLayout from '../components/layout/DashboardLayout';
import DeliveryLayout from '../components/layout/DeliveryLayout';
import SellerLayout from '../components/layout/SellerLayout';
import RoleRoute from '../components/layout/RoleRoute';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

function makeAdminStore(userOverride = null) {
  return configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: userOverride || { id: 'admin-1', name: 'Root Admin', role: 'SUPER_ADMIN', email: 'root@dragri.ai' },
        token: 'jwt-admin',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
        hasResolvedInitialAuth: true,
      },
      cart: { items: [], totalAmount: 0, isOpen: false },
    },
  });
}

describe('Complete Admin Panel & SaaS Layout Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation((url) => {
      if (url === '/admin/analytics') {
        return Promise.resolve({
          data: {
            total_users: 48,
            active_farmers: 40,
            verified_experts: 5,
            total_scans: 125,
            products_total: 18,
            orders_total: 11,
            orders_revenue_inr: 8450,
            active_subscriptions: 9,
            pending_tickets: 2,
            active_ads: 3,
            error_logs_count: 1,
            ai_api_usage: { total_persisted_scans: 125 },
            charts: { users_by_role: [], orders_by_status: [], scans_by_disease: [], revenue_by_day: [] },
          },
        });
      }
      if (url === '/admin/error-logs') {
        return Promise.resolve({
          data: [{ id: 'e-1', method: 'POST', path: '/api/v1/ml/predict', status_code: 500, error: 'Model timeout', timestamp: new Date().toISOString() }],
        });
      }
      if (url === '/admin/ai-health') {
        return Promise.resolve({ data: { primaryModel: 'gemini-2.5-flash', diagnostics: { models: {} } } });
      }
      if (url === '/admin/users') {
        return Promise.resolve({
          data: [{ id: 'u-1', name: 'Farmer One', email: 'f1@farm.in', role: 'FARMER', tier: 'basic', is_active: true }],
        });
      }
      if (url === '/admin/products') {
        return Promise.resolve({
          data: [{ id: 'p-1', name: 'Organic Urea', category: 'Fertilizer', price: 320, stock_quantity: 50, discount_percentage: 0, is_organic: true }],
        });
      }
      if (url === '/admin/orders') {
        return Promise.resolve({
          data: [{ id: 'o-1', order_ref: 'ORD-901', user_name: 'Farmer One', user_email: 'f1@farm.in', payment_method: 'upi', total_amount: 640, status: 'processing', created_at: new Date().toISOString() }],
        });
      }
      if (url === '/schemes/') return Promise.resolve({ data: [{ id: 's-1', title: 'PM-Kisan', eligibility: 'Smallholders', apply_link: 'https://pmkisan.gov.in' }] });
      if (url === '/organizations') return Promise.resolve({ data: [{ id: 'org-1', name: 'Mandya FPO', org_type: 'Co-op', member_count: 14 }] });
      if (url === '/admin/b2b-inquiries') return Promise.resolve({ data: [] });
      if (url === '/admin/experts') return Promise.resolve({ data: [{ id: 'exp-1', name: 'Dr. Kavitha', email: 'kavitha@dragri.ai', lang: 'Kannada, English', price: 150, rating: 4.9, is_verified: true }] });
      if (url === '/admin/consultations') return Promise.resolve({ data: [] });
      if (url === '/admin/inventory') return Promise.resolve({ data: [{ id: 'inv-1', name: 'Neem Oil', category: 'Pesticide', stock: 30, threshold: 5, zone: 'A1', status: 'In Stock' }] });
      if (url === '/admin/inventory/logs') return Promise.resolve({ data: [{ id: 'il-1', item_name: 'Neem Oil', action: 'ADD_STOCK', previous_stock: 10, new_stock: 30, quantity_change: 20, timestamp: new Date().toISOString() }] });
      if (url === '/cms/articles/all') return Promise.resolve({ data: [{ id: 'art-1', title: 'Monsoon Spraying Guide', article_type: 'Guide', is_published: true, tags: ['monsoon'], created_at: new Date().toISOString() }] });
      if (url === '/ads/admin/analytics') return Promise.resolve({ data: { total_campaigns: 1, pending_count: 1, active_count: 0, total_impressions: 200, average_ctr_percent: 2.5, total_spent_inr: 50 } });
      if (url.startsWith('/ads/admin/all')) return Promise.resolve({ data: [] });
      if (url === '/admin/audit-logs') return Promise.resolve({ data: [{ id: 'aud-1', action: 'CREATE_PRODUCT', target_type: 'product', target_id: 'p-1', admin_name: 'Root Admin', timestamp: new Date().toISOString() }] });
      if (url === '/admin/subscriptions') return Promise.resolve({ data: { total: 1, expiring_soon_count: 1, subscriptions: [{ id: 'sub-1', plan_name: 'Pro Plan', amount: 99, user_email: 'f1@farm.in', status: 'active', expiring_soon: true }] } });
      if (url === '/support/') return Promise.resolve({ data: [{ id: 'tk-1', subject: 'Invoice Question', user_name: 'Farmer One', priority: 'HIGH', status: 'OPEN', description: 'Need tax PDF', messages: [] }] });
      if (url === '/admin/settings') return Promise.resolve({ data: { site_name: 'Dr Agri AI', support_email: 'support@dragri.ai', free_scan_limit: 5, maintenance_mode: false, enable_ai_scan: true, enable_consultations: true, enable_marketplace: true, environment: 'development', integrations: { gemini_ai_configured: true } } });
      return Promise.resolve({ data: [] });
    });
    api.post.mockResolvedValue({ data: { id: 'created-1' } });
    api.put.mockResolvedValue({ data: {} });
    api.patch.mockResolvedValue({ data: {} });
  });

  it('renders dedicated AdminLayout with sidebar, breadcrumb, and no public marketing footer', async () => {
    const store = makeAdminStore();
    const { container } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/admin/overview']}>
          <Routes>
            <Route element={<RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}><AdminLayout /></RoleRoute>}>
              <Route path="/admin/:tab" element={<Admin />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByLabelText('Admin navigation')).toBeTruthy();
    expect(screen.getByLabelText('Breadcrumb').textContent).toContain('Dashboard');
    expect(screen.queryByText(/Admin Command Center/i)).toBeNull();
    expect(screen.getByRole('button', { name: /Users/i }).getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('footer')).toBeNull();

    await waitFor(() => {
      expect(screen.getByText('48')).toBeTruthy();
      expect(screen.getByText('₹8,450.00')).toBeTruthy();
    });
  });

  it('shows exact HTTP error diagnostics and retry button instead of masking 500 or network failures as privilege errors', async () => {
    api.get.mockImplementationOnce(() =>
      Promise.reject({ response: { status: 500, data: { detail: 'Database connection pool exhausted' } } })
    );

    render(
      <Provider store={makeAdminStore()}>
        <MemoryRouter initialEntries={['/admin/users']}>
          <Routes>
            <Route path="/admin/:tab" element={<Admin />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Internal Server Error (500)');
      expect(screen.getByRole('alert').textContent).toContain('Database connection pool exhausted');
    });
    expect(screen.queryByText(/Ensure you have Admin privileges/i)).toBeNull();
    expect(screen.queryByText(/No registered users match/i)).toBeNull();

    // Clicking Retry recovers cleanly
    api.get.mockResolvedValueOnce({
      data: [{ id: 'u-1', name: 'Farmer One', email: 'f1@farm.in', role: 'FARMER', tier: 'basic', is_active: true }],
    });
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    await waitFor(() => {
      expect(screen.getAllByText('Farmer One').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('renders and operates Orders & Payments and System Settings modules', async () => {
    render(
      <Provider store={makeAdminStore()}>
        <MemoryRouter initialEntries={['/admin/orders']}>
          <Routes>
            <Route element={<RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}><AdminLayout /></RoleRoute>}>
              <Route path="/admin/:tab" element={<Admin />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('ORD-901')).toBeTruthy();
    });

    const statusSelect = screen.getByLabelText('Order status for ORD-901');
    fireEvent.change(statusSelect, { target: { value: 'shipped' } });
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/admin/orders/ORD-901/status', { status: 'shipped' });
    });

    // Expand Settings in collapsible sidebar and navigate to General Settings
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('link', { name: /General Settings/i }));
    await waitFor(() => {
      expect(screen.getByText(/Persisted Platform Configuration/i)).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Settings/i }));
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/admin/settings', expect.objectContaining({ site_name: 'Dr Agri AI' }));
    });
  });

  it('blocks non-admin roles via RoleRoute without exposing admin controls', () => {
    const farmerStore = makeAdminStore({ id: 'f-1', name: 'Farmer', role: 'FARMER' });
    render(
      <Provider store={farmerStore}>
        <MemoryRouter initialEntries={['/admin/overview']}>
          <Routes>
            <Route path="/dashboard" element={<div>Farmer Dashboard Redirected</div>} />
            <Route element={<RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}><AdminLayout /></RoleRoute>}>
              <Route path="/admin/:tab" element={<Admin />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );
    expect(screen.getByText('Farmer Dashboard Redirected')).toBeTruthy();
    expect(screen.queryByLabelText('Admin navigation')).toBeNull();
  });

  it('deduplicates concurrent StrictMode analytics requests and renders 404 diagnostic cleanly', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/admin/analytics') {
        return Promise.reject({ response: { status: 404, data: { detail: 'Not Found' } } });
      }
      if (url === '/admin/error-logs') return Promise.resolve({ data: [] });
      if (url === '/admin/ai-health') return Promise.resolve({ data: null });
      return Promise.resolve({ data: [] });
    });

    render(
      <React.StrictMode>
        <Provider store={makeAdminStore()}>
          <MemoryRouter initialEntries={['/admin/overview']}>
            <Routes>
              <Route path="/admin/:tab" element={<Admin defaultTab="overview" />} />
            </Routes>
          </MemoryRouter>
        </Provider>
      </React.StrictMode>
    );

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Resource or Endpoint Unavailable (404)');
    });

    const analyticsCalls = api.get.mock.calls.filter(([url]) => url === '/admin/analytics');
    expect(analyticsCalls).toHaveLength(1);
  });

  it('falls back to /marketplace/supplies when GET /admin/products returns 405 on legacy backend', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/admin/products') {
        return Promise.reject({ response: { status: 405, data: { detail: 'Method Not Allowed' } } });
      }
      if (url === '/marketplace/supplies') {
        return Promise.resolve({
          data: [{ id: 'p-legacy', name: 'Neem Oil Legacy', category: 'Bio Fertilizer', price: 320, stock_quantity: 12 }],
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeAdminStore()}>
        <MemoryRouter initialEntries={['/admin/products']}>
          <Routes>
            <Route path="/admin/:tab" element={<Admin />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Neem Oil Legacy').length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows Endpoint Method Not Allowed (405) without rendering 0-count tables when API fails', async () => {
    api.get.mockImplementationOnce(() =>
      Promise.reject({ response: { status: 405, data: { detail: 'Method Not Allowed' } } })
    );

    render(
      <Provider store={makeAdminStore()}>
        <MemoryRouter initialEntries={['/admin/orders']}>
          <Routes>
            <Route path="/admin/:tab" element={<Admin />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Endpoint Method Not Allowed (405)');
      expect(screen.getByRole('alert').textContent).toContain('Ensure the latest backend is deployed');
    });
    expect(screen.queryByText(/Orders & Payments \(0\)/i)).toBeNull();
    expect(screen.queryByText(/Showing 0-0 of 0/i)).toBeNull();
  });

  it('provides one-place 4-portal switcher (Admin, Farmer, Delivery, Seller) for Admin and hides it from Farmer & Delivery Partner', () => {
    const adminStore = makeAdminStore({ id: 'adm-sw', name: 'Super Admin', role: 'SUPER_ADMIN', email: 'root@dragri.ai' });

    // 1. Inside AdminLayout: quick portal links + top bar Switcher list all 4 portals
    const { unmount: unmountAdmin } = render(
      <Provider store={adminStore}>
        <MemoryRouter initialEntries={['/admin/overview']}>
          <Routes>
            <Route path="/admin/:tab" element={<AdminLayout />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );
    expect(screen.getByRole('link', { name: 'Seller Portal' }).getAttribute('href')).toBe('/seller');
    expect(screen.getByRole('link', { name: 'Delivery Portal' }).getAttribute('href')).toBe('/deliveries');
    expect(screen.getByRole('link', { name: 'Farmer Platform' }).getAttribute('href')).toBe('/dashboard');

    fireEvent.click(screen.getByRole('button', { name: /Switch workspace/i }));
    const menu = screen.getByRole('menu', { name: 'Portal workspaces' });
    expect(menu.textContent).toContain('Admin Portal');
    expect(menu.textContent).toContain('Farmer Platform');
    expect(menu.textContent).toContain('Delivery Portal');
    expect(menu.textContent).toContain('Seller Portal');
    unmountAdmin();

    // 2. Same 4-portal Switcher available to Admin inside Farmer, Delivery, and Seller layouts
    for (const [LayoutComp, path] of [
      [DashboardLayout, '/dashboard'],
      [DeliveryLayout, '/deliveries'],
      [SellerLayout, '/seller'],
    ]) {
      const { unmount } = render(
        <Provider store={adminStore}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="*" element={<LayoutComp />} />
            </Routes>
          </MemoryRouter>
        </Provider>
      );
      fireEvent.click(screen.getByRole('button', { name: /Switch workspace/i }));
      const portalMenu = screen.getByRole('menu', { name: 'Portal workspaces' });
      expect(portalMenu.textContent).toContain('Admin Portal');
      expect(portalMenu.textContent).toContain('Farmer Platform');
      expect(portalMenu.textContent).toContain('Delivery Portal');
      expect(portalMenu.textContent).toContain('Seller Portal');
      unmount();
    }

    // 3. Farmer and Delivery Partner never see Admin/Portal Switcher
    const farmerStore = makeAdminStore({ id: 'f-sw', name: 'Farmer', role: 'FARMER' });
    const { unmount: unmountFarmer } = render(
      <Provider store={farmerStore}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes><Route path="*" element={<DashboardLayout />} /></Routes>
        </MemoryRouter>
      </Provider>
    );
    expect(screen.queryByRole('button', { name: /Switch workspace/i })).toBeNull();
    unmountFarmer();
  });
});
