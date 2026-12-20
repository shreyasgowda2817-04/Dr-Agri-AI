import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import '../i18n';

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="leaflet-map">{children}</div>,
  TileLayer: () => null,
  Marker: ({ children }) => <div data-testid="leaflet-marker">{children}</div>,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  useMap: () => ({ fitBounds: vi.fn(), setView: vi.fn() }),
  useMapEvents: () => null,
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

import api from '../services/api';
import AdminDeliverySuite from '../components/admin/AdminDeliverySuite';
import OrderTracking from '../pages/OrderTracking';
import AdminLayout from '../components/layout/AdminLayout';
import Admin from '../pages/Admin';
import CartSidebar from '../components/cart/CartSidebar';

function makeStore(user = { id: 'admin-1', name: 'Admin User', role: 'SUPER_ADMIN' }, token = 'tok-123') {
  return configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user,
        token,
        isAuthenticated: Boolean(token),
        loading: false,
        authInitialized: true,
        error: null,
      },
      cart: { items: [], isOpen: false },
    },
  });
}

describe('Delivery Management System UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Admin Delivery Dashboard metrics from backend without dummy data', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/admin/delivery/metrics') {
        return Promise.resolve({
          data: {
            total_orders: 42,
            unassigned_orders: 5,
            assigned_orders: 12,
            ready_for_pickup: 4,
            out_for_delivery: 7,
            delivered_today: 11,
            failed_deliveries: 2,
            online_delivery_partners: 3,
            pending_returns: 1,
          },
        });
      }
      if (url.startsWith('/admin/delivery/orders')) {
        return Promise.resolve({ data: { orders: [] } });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <AdminDeliverySuite mode="delivery-dashboard" onNavigateTab={vi.fn()} />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('42')).toBeTruthy();
      expect(screen.getByText('11')).toBeTruthy();
      expect(screen.getByText('Online Partners')).toBeTruthy();
    });
  });

  it('opens Assign Delivery drawer and submits atomic manual assignment', async () => {
    api.get.mockImplementation((url) => {
      if (url.startsWith('/admin/delivery/orders?')) {
        return Promise.resolve({
          data: {
            orders: [
              {
                order_id: 'ord-10',
                order_ref: 'ORD-100',
                customer_name: 'Ramesh Gowda',
                shipping_address: 'Mandya Main Road',
                delivery_status: 'Ready for Pickup',
                payment_status: 'cod_pending',
                payment_method: 'cod',
                total_amount: 1200,
                items_count: 2,
                has_coordinates: true,
                lat: 12.52,
                lng: 76.89,
              },
            ],
          },
        });
      }
      if (url === '/admin/delivery/eligible-partners/ord-10') {
        return Promise.resolve({
          data: {
            partners: [
              {
                user_id: 'drv-1',
                name: 'Suresh Rider',
                phone: '+919900112233',
                is_online: true,
                is_verified: true,
                vehicle_type: 'Mini Truck',
                service_areas: ['Mandya'],
                current_workload: 1,
                max_capacity: 8,
                remaining_capacity: 7,
                distance_km: 4.2,
                eligible: true,
                ineligibility_reasons: [],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { orders: [] } });
    });
    api.post.mockResolvedValue({ data: { message: 'Assigned' } });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <AdminDeliverySuite mode="unassigned-orders" onNavigateTab={vi.fn()} />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByText('ORD-100')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Assign/i }));

    await waitFor(() => {
      expect(screen.getByText(/Assign Delivery — ORD-100/i)).toBeTruthy();
      expect(screen.getByText('Suresh Rider')).toBeTruthy();
    });

    fireEvent.click(screen.getByText('Suresh Rider'));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Assignment/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/admin/delivery/orders/ord-10/assign',
        expect.objectContaining({ driver_id: 'drv-1' })
      );
    });
  });

  it('reconciles COD partner earnings via backend PATCH', async () => {
    api.get.mockResolvedValue({
      data: {
        summary: {
          total_payout_inr: 120,
          total_cod_collected_inr: 950,
          unreconciled_cod_inr: 950,
        },
        earnings: [
          {
            id: 'earn-1',
            order_ref: 'ORD-501',
            driver_name: 'Raju Logistics',
            base_fee: 80,
            distance_bonus: 40,
            cod_collected_amount: 950,
            cod_reconciled: false,
            payout_status: 'pending',
          },
        ],
      },
    });
    api.patch.mockResolvedValue({ data: { ok: true } });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <AdminDeliverySuite mode="partner-earnings" onNavigateTab={vi.fn()} />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByText('ORD-501')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Reconcile Cash/i }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/admin/delivery/earnings/earn-1/reconcile');
    });
  });

  it('shows owner-only OTP and live map only during active transit in OrderTracking', async () => {
    api.get.mockResolvedValue({
      data: {
        order_ref: 'ORD-LIVE-1',
        delivery_status: 'Out for Delivery',
        payment_status: 'cod_pending',
        payment_method: 'cod',
        total_amount: 1450,
        delivery_otp: { code: '654321', expires_at: new Date(Date.now() + 600000).toISOString() },
        partner: { name: 'Raju Logistics', vehicle_type: 'Bike', phone: '+919900001122' },
        live_tracking_active: true,
        live_location: { lat: 12.525, lng: 76.899, last_updated: new Date().toISOString(), is_stale: false },
        destination: { has_coordinates: true, lat: 12.53, lng: 76.9 },
        can_cancel: false,
        can_return: false,
        timeline: [{ status: 'Out for Delivery', timestamp: new Date().toISOString(), notes: 'Started trip' }],
      },
    });

    render(
      <Provider store={makeStore({ id: 'farmer-1', name: 'Basavaraj', role: 'FARMER' }, 'tok-f')}>
        <MemoryRouter initialEntries={['/tracking/ORD-LIVE-1']}>
          <Routes>
            <Route path="/tracking/:orderId" element={<OrderTracking />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('654321')).toBeTruthy();
      expect(screen.getByTestId('leaflet-map')).toBeTruthy();
      expect(screen.getByText(/Raju Logistics/i)).toBeTruthy();
    });
  });

  it('falls back to public tracking without OTP or live map when unauthenticated', async () => {
    api.get.mockResolvedValue({
      data: {
        order_ref: 'ORD-PUB-1',
        delivery_status: 'Delivered',
        payment_status: 'paid',
        payment_method: 'razorpay',
        timeline: [{ status: 'Delivered', timestamp: new Date().toISOString() }],
      },
    });

    render(
      <Provider store={makeStore(null, null)}>
        <MemoryRouter initialEntries={['/tracking/ORD-PUB-1']}>
          <Routes>
            <Route path="/tracking/:orderId" element={<OrderTracking />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/ORD-PUB-1/i)).toBeTruthy();
      expect(screen.queryByTestId('leaflet-map')).toBeNull();
      expect(screen.queryByText(/Your Delivery OTP/i)).toBeNull();
    });
  });

  it('routes WAREHOUSE_MANAGER into Delivery Management and hides admin-only sidebar groups', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/admin/delivery/metrics') {
        return Promise.resolve({
          data: {
            total_orders: 9,
            unassigned_orders: 2,
            assigned_orders: 3,
            ready_for_pickup: 1,
            out_for_delivery: 1,
            delivered_today: 2,
            failed_deliveries: 0,
            online_delivery_partners: 2,
            pending_returns: 0,
          },
        });
      }
      return Promise.resolve({ data: { orders: [] } });
    });

    render(
      <Provider store={makeStore({ id: 'wm-1', name: 'Warehouse Lead', role: 'WAREHOUSE_MANAGER' }, 'tok-wm')}>
        <MemoryRouter initialEntries={['/admin/overview']}>
          <Routes>
            <Route path="/admin" element={<AdminLayout />}>
              <Route path=":tab" element={<Admin />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Dr Agri Warehouse')).toBeTruthy();
      expect(screen.queryByText('Revenue')).toBeNull();
      expect(screen.queryByText('System')).toBeNull();
      expect(screen.queryByText('Settings')).toBeNull();
      expect(screen.getAllByText('Unassigned Orders').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('loads, saves, and deletes customer saved addresses inside CartSidebar', async () => {
    localStorage.clear();
    api.get.mockImplementation((url) => {
      if (url === '/addresses') {
        return Promise.resolve({
          data: {
            addresses: [
              {
                id: 'addr-1',
                label: 'Home',
                street_address: 'Plot 14, Mandya Road',
                village: 'Mandya',
                taluk: 'Mandya',
                district: 'Mandya',
                pincode: '571401',
                has_coordinates: true,
                lat: 12.5218,
                lng: 76.8951,
                is_default: true,
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
    api.post.mockResolvedValue({
      data: {
        id: 'addr-2',
        label: 'North Farm',
        street_address: 'Plot 14, Mandya Road',
        has_coordinates: true,
        lat: 12.5218,
        lng: 76.8951,
        is_default: false,
      },
    });
    api.delete.mockResolvedValue({ data: { message: 'Address deleted' } });

    const store = configureStore({
      reducer: { auth: authReducer, cart: cartReducer },
      preloadedState: {
        auth: {
          user: { id: 'farmer-1', name: 'Basavaraj', role: 'FARMER' },
          token: 'tok-f',
          isAuthenticated: true,
          loading: false,
          authInitialized: true,
          error: null,
        },
        cart: {
          items: [{ id: 'p-1', name: 'Paddy Seed 10kg', price: 900, quantity: 1 }],
          totalAmount: 900,
          isOpen: true,
        },
      },
    });

    render(
      <Provider store={store}>
        <MemoryRouter>
          <CartSidebar />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Home • Default/i)).toBeTruthy();
      expect(screen.getByDisplayValue('Plot 14, Mandya Road')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    fireEvent.change(screen.getByPlaceholderText(/Label \(e\.g\. Home, North Farm\)/i), {
      target: { value: 'North Farm' },
    });
    const saveButtons = screen.getAllByRole('button', { name: /^Save$/i });
    fireEvent.click(saveButtons[saveButtons.length - 1]);

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/addresses',
        expect.objectContaining({ label: 'North Farm', street_address: 'Plot 14, Mandya Road' })
      );
      expect(screen.getByText('North Farm')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Delete address North Farm' }));
    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith('/addresses/addr-2');
    });
  });
});
