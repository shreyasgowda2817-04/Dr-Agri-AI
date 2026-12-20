import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import DeliveryLayout from '../components/layout/DeliveryLayout';
import Deliveries from '../pages/Deliveries';
import RoleRoute from '../components/layout/RoleRoute';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
  },
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

// Lightweight react-leaflet stub verifying OSM tile URL + markers without DOM canvas/SVG errors in JSDOM
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="leaflet-map-container">{children}</div>,
  TileLayer: ({ url }) => <div data-testid="leaflet-tile-layer" data-url={url} />,
  Marker: ({ children }) => <div data-testid="leaflet-marker">{children}</div>,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: ({ positions }) => <div data-testid="leaflet-polyline" data-points={positions?.length || 0} />,
  useMap: () => ({ fitBounds: vi.fn(), setView: vi.fn() }),
}));

function makeDeliveryStore(role = 'DELIVERY_PARTNER') {
  return configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'driver-1', name: 'Ravi Logistics', role, email: 'ravi@delivery.in' },
        token: 'jwt-delivery',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
        hasResolvedInitialAuth: true,
      },
      cart: { items: [], totalAmount: 0, isOpen: false },
    },
  });
}

describe('Dedicated Delivery Portal & Map Integration Redesign', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation((url) => {
      if (url === '/delivery/orders') {
        return Promise.resolve({
          data: {
            counts: { assigned: 1, active: 0, completed: 1, failed: 0, total: 2 },
            orders: [
              {
                id: 'ship-1',
                order_id: 'ord-1',
                order_ref: 'ORD-301',
                customer_name: 'Kiran Farmer',
                customer_phone: '9876543210',
                address: 'Hassan Plot 9',
                lat: 13.0033,
                lng: 76.1004,
                has_coordinates: true,
                status: 'Picked Up',
                delivery_status: 'Picked Up',
                allowed_actions: ['start_delivery', 'report_issue'],
                bucket: 'active',
              },
              {
                id: 'ship-2',
                order_id: 'ord-2',
                order_ref: 'ORD-302',
                customer_name: 'Suresh Buyer',
                customer_phone: null,
                address: 'Mysuru Road',
                lat: null,
                lng: null,
                has_coordinates: false,
                status: 'Delivered',
                delivery_status: 'Delivered',
                allowed_actions: [],
                bucket: 'completed',
              },
            ],
          },
        });
      }
      if (url === '/delivery/profile') {
        return Promise.resolve({
          data: {
            user: { id: 'driver-1', name: 'Ravi Logistics', email: 'ravi@delivery.in', role: 'DELIVERY_PARTNER' },
            stats: { assigned: 1, active: 0, completed: 1, failed: 0, total: 2, completion_rate_pct: 100 },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  it('renders isolated DeliveryLayout sidebar, bottom nav, My Deliveries header, and keyless OpenStreetMap tiles', async () => {
    const { container } = render(
      <Provider store={makeDeliveryStore('DELIVERY_PARTNER')}>
        <MemoryRouter initialEntries={['/deliveries']}>
          <Routes>
            <Route element={<RoleRoute allowedRoles={['DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN']}><DeliveryLayout /></RoleRoute>}>
              <Route path="/deliveries" element={<Deliveries />} />
              <Route path="/deliveries/:section" element={<Deliveries />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByLabelText('Delivery navigation')).toBeTruthy();
    expect(screen.getByLabelText('Delivery mobile navigation')).toBeTruthy();
    expect(screen.queryByText(/Logistics Command Center/i)).toBeNull();
    expect(screen.queryByText(/Crop Scanner/i)).toBeNull();
    expect(container.querySelector('footer')).toBeNull();

    await waitFor(() => {
      expect(screen.getByText('My Deliveries')).toBeTruthy();
      expect(screen.getByText('ORD-301')).toBeTruthy();
      expect(screen.getByText('Kiran Farmer')).toBeTruthy();
    });

    const tileLayer = screen.getByTestId('leaflet-tile-layer');
    expect(tileLayer.getAttribute('data-url')).toContain('tile.openstreetmap.org');
    expect(screen.queryByText(/API KEY REQUIRED/i)).toBeNull();
    expect(screen.queryByText('ORD-A1')).toBeNull();
    expect(screen.queryByText('Farmer John')).toBeNull();
  });

  it('never fabricates dummy stops when /delivery/orders fails and provides retry', async () => {
    api.get.mockImplementation((url) => {
      if (String(url).startsWith('/delivery/orders')) {
        return Promise.reject({ response: { status: 500, data: { detail: 'Dispatch DB offline' } } });
      }
      return Promise.resolve({ data: { items: [], unread_count: 0, important_count: 0 } });
    });

    render(
      <Provider store={makeDeliveryStore('DELIVERY_PARTNER')}>
        <MemoryRouter initialEntries={['/deliveries']}>
          <Routes>
            <Route element={<DeliveryLayout />}>
              <Route path="/deliveries" element={<Deliveries />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Dispatch DB offline');
    });
    expect(screen.queryByText('Farmer John')).toBeNull();
    expect(screen.queryByText('ORD-A1')).toBeNull();
  });

  it('triggers start delivery and report issue mutations against backend endpoints', async () => {
    api.patch.mockResolvedValue({ data: { status: 'Ok' } });

    render(
      <Provider store={makeDeliveryStore('DELIVERY_PARTNER')}>
        <MemoryRouter initialEntries={['/deliveries']}>
          <Routes>
            <Route element={<DeliveryLayout />}>
              <Route path="/deliveries" element={<Deliveries />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('ORD-301')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Start delivery/i }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/delivery/orders/ord-1/start');
    });

    fireEvent.click(screen.getByRole('button', { name: /Report issue/i }));
    fireEvent.click(screen.getByRole('button', { name: /Submit Issue/i }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/delivery/orders/ord-1/issue', expect.objectContaining({
        reason: expect.any(String),
      }));
    });
  });

  it('blocks unauthorized FARMER role from Delivery portal', () => {
    render(
      <Provider store={makeDeliveryStore('FARMER')}>
        <MemoryRouter initialEntries={['/deliveries']}>
          <Routes>
            <Route path="/dashboard" element={<div>Farmer Home</div>} />
            <Route element={<RoleRoute allowedRoles={['DELIVERY_PARTNER', 'ADMIN']}><DeliveryLayout /></RoleRoute>}>
              <Route path="/deliveries" element={<Deliveries />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );
    expect(screen.getByText('Farmer Home')).toBeTruthy();
    expect(screen.queryByLabelText('Delivery navigation')).toBeNull();
  });
});
