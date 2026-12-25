import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import Sidebar from '../components/layout/Sidebar';
import DeliveryLayout from '../components/layout/DeliveryLayout';
import RoleRoute from '../components/layout/RoleRoute';
import App from '../App';
import Scan from '../pages/Scan';
import CropManager from '../pages/CropManager';
import Marketplace from '../pages/Marketplace';
import Finance from '../pages/Finance';
import CommodityPrices from '../pages/CommodityPrices';
import Consultation from '../pages/Consultation';
import api from '../services/api';
import '../i18n';

vi.mock('axios', () => {
  const mockInstance = {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
    interceptors: {
      request: { use: vi.fn(), eject: vi.fn() },
      response: { use: vi.fn(), eject: vi.fn() },
    },
  };
  return {
    default: {
      create: () => mockInstance,
      get: vi.fn().mockResolvedValue({ data: [] }),
      post: vi.fn().mockResolvedValue({ data: {} }),
    },
  };
});

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('../components/chat/ChatbotWidget', () => ({ default: () => null }));
vi.mock('../components/NotificationListener', () => ({ default: () => null }));
vi.mock('../components/cart/CartSidebar', () => ({ default: () => null }));
vi.mock('../components/layout/NotificationDropdown', () => ({ default: () => null }));
vi.mock('../components/ads/SponsoredAds', () => ({ default: () => null }));

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="leaflet-map">{children}</div>,
  TileLayer: () => null,
  Marker: () => null,
  Popup: () => null,
  Polygon: () => null,
  useMap: () => ({ flyTo: vi.fn() }),
  useMapEvents: () => null,
}));

const makeJwt = () => {
  const payload = btoa(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `hdr.${payload}.sig`;
};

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

describe('Sidebar Consolidation, Role Permissions, Redirects & Parent Internal Tabs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, '', '/');
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: { predictionAvailable: false } });
    axios.get.mockResolvedValue({ data: { id: 'u1', role: 'FARMER', is_onboarded: true } });
  });

  it('removes redundant entries from Farmer sidebar and preserves all parent modules', () => {
    const store = makeStore({ id: 'f1', name: 'Farmer', role: 'FARMER' });
    const { container } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Sidebar isOpen={true} setIsOpen={vi.fn()} />
        </MemoryRouter>
      </Provider>
    );

    const nav = container.querySelector('nav[aria-label="Sidebar Navigation"]');
    const hrefs = Array.from(nav.querySelectorAll('a')).map((a) => a.getAttribute('href'));

    expect(hrefs).toEqual([
      '/dashboard',
      '/scan',
      '/crops',
      '/prices',
      '/marketplace',
      '/consult',
      '/more',
    ]);

    // Redundant & sub-module top-level entries confirmed consolidated inside parent tabs
    expect(hrefs).not.toContain('/finance');
    expect(hrefs).not.toContain('/agronomy');
    expect(hrefs).not.toContain('/history');
    expect(hrefs).not.toContain('/farm');
    expect(hrefs).not.toContain('/calendar');
    expect(hrefs).not.toContain('/drones');
    expect(hrefs).not.toContain('/schemes');
    expect(hrefs).not.toContain('/expert-dashboard');
    expect(hrefs).not.toContain('/deliveries');
    expect(hrefs).not.toContain('/inventory');
    expect(hrefs).not.toContain('/b2b');
    expect(hrefs).not.toContain('/advertiser');
    expect(container.querySelector('a[href="/admin/overview"]')).toBeNull();
  });

  it('hides all admin and staff portals when user is null or role has lowercase/enum prefix', () => {
    for (const testUser of [null, { id: 'f2', role: 'farmer' }, { id: 'f3', role: 'UserRole.FARMER' }]) {
      const store = makeStore(testUser);
      const { container, unmount } = render(
        <Provider store={store}>
          <MemoryRouter initialEntries={['/dashboard']}>
            <Sidebar isOpen={true} setIsOpen={vi.fn()} />
          </MemoryRouter>
        </Provider>
      );
      const hrefs = Array.from(container.querySelectorAll('aside a')).map((a) => a.getAttribute('href'));
      expect(hrefs).not.toContain('/admin/overview');
      expect(hrefs).not.toContain('/expert-dashboard');
      expect(hrefs).not.toContain('/deliveries');
      expect(hrefs).not.toContain('/inventory');
      expect(hrefs).not.toContain('/b2b');
      expect(hrefs).not.toContain('/advertiser');
      unmount();
    }
  });

  it('displays role-specific sidebar workspaces exclusively to authorized roles', () => {
    const expertStore = makeStore({ id: 'e1', name: 'Dr Rao', role: 'AGRONOMY_EXPERT' });
    const { container: expertDom } = render(
      <Provider store={expertStore}>
        <MemoryRouter initialEntries={['/expert-dashboard']}>
          <Sidebar isOpen={true} setIsOpen={vi.fn()} />
        </MemoryRouter>
      </Provider>
    );
    const expertHrefs = Array.from(expertDom.querySelectorAll('aside a')).map((a) => a.getAttribute('href'));
    expect(expertHrefs).toContain('/expert-dashboard');
    expect(expertHrefs).toContain('/consult');
    expect(expertHrefs).not.toContain('/deliveries');
    expect(expertHrefs).not.toContain('/inventory');
    expect(expertHrefs).not.toContain('/admin/overview');

    const deliveryStore = makeStore({ id: 'd1', name: 'Ravi', role: 'DELIVERY_PARTNER' });
    const { container: deliveryDom } = render(
      <Provider store={deliveryStore}>
        <MemoryRouter initialEntries={['/deliveries']}>
          <Sidebar isOpen={true} setIsOpen={vi.fn()} />
        </MemoryRouter>
      </Provider>
    );
    const deliveryHrefs = Array.from(deliveryDom.querySelectorAll('aside a')).map((a) => a.getAttribute('href'));
    expect(deliveryHrefs).toContain('/deliveries');
    expect(deliveryHrefs).not.toContain('/expert-dashboard');
    expect(deliveryHrefs).not.toContain('/inventory');
  });

  it('hides admin and workspace switcher links inside Delivery Portal for DELIVERY_PARTNER', () => {
    const store = makeStore({ id: 'd2', name: 'Ravi', role: 'DELIVERY_PARTNER' });
    const { container } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/deliveries']}>
          <DeliveryLayout />
        </MemoryRouter>
      </Provider>
    );
    const links = Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(links.some((href) => href && href.startsWith('/admin'))).toBe(false);
    expect(links).not.toContain('/dashboard');
    expect(screen.queryByText(/Workspace/i)).toBeNull();
    expect(screen.queryByText(/Admin Delivery Console/i)).toBeNull();
  });

  it('blocks FARMER from /deliveries and /admin via RoleRoute and normalizes role strings', () => {
    const farmerStore = makeStore({ id: 'f9', name: 'Farmer', role: 'UserRole.FARMER' });
    const { unmount } = render(
      <Provider store={farmerStore}>
        <MemoryRouter initialEntries={['/deliveries']}>
          <RoleRoute allowedRoles={['DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN']}>
            <div>SECRET_DELIVERY_PORTAL</div>
          </RoleRoute>
        </MemoryRouter>
      </Provider>
    );
    expect(screen.queryByText('SECRET_DELIVERY_PORTAL')).toBeNull();
    unmount();

    const deliveryStore = makeStore({ id: 'd9', name: 'Driver', role: 'delivery_partner' });
    render(
      <Provider store={deliveryStore}>
        <MemoryRouter initialEntries={['/admin/overview']}>
          <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}>
            <div>SECRET_ADMIN_PORTAL</div>
          </RoleRoute>
        </MemoryRouter>
      </Provider>
    );
    expect(screen.queryByText('SECRET_ADMIN_PORTAL')).toBeNull();
  });

  it('redirects legacy /history, /farm, and /calendar routes directly to internal parent tabs', async () => {
    const user = { id: 'f1', name: 'Farmer', role: 'FARMER', is_onboarded: true };
    localStorage.setItem('token', makeJwt());
    localStorage.setItem('user', JSON.stringify(user));

    const { unmount: unmountHistory } = render(
      <Provider store={makeStore(user)}>
        <MemoryRouter initialEntries={['/history']}>
          <App />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      const historyTab = screen.getByRole('tab', { name: /Scan History/i });
      expect(historyTab.getAttribute('aria-selected')).toBe('true');
    });
    unmountHistory();

    const { unmount: unmountFarm } = render(
      <Provider store={makeStore(user)}>
        <MemoryRouter initialEntries={['/farm']}>
          <App />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      const plotsTab = screen.getByRole('tab', { name: /Farm Plots/i });
      expect(plotsTab.getAttribute('aria-selected')).toBe('true');
    });
    unmountFarm();

    render(
      <Provider store={makeStore(user)}>
        <MemoryRouter initialEntries={['/calendar']}>
          <App />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      const tasksTab = screen.getByRole('tab', { name: /Daily Tasks/i });
      expect(tasksTab.getAttribute('aria-selected')).toBe('true');
      expect(screen.queryByRole('tab', { name: /Crop Calendar/i })).toBeNull();
    });
  });

  it('switches internal tabs inside AI Scan, My Crops, Marketplace, Finance, Market Insights, and Consultation', async () => {
    const store = makeStore({ id: 'f1', name: 'Farmer', role: 'FARMER', is_onboarded: true });

    const { unmount: unmountScan } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/scan']}>
          <Scan />
        </MemoryRouter>
      </Provider>
    );
    expect(screen.getByRole('tab', { name: /New Scan/i }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: /Disease Reports/i }));
    expect(screen.getByRole('tab', { name: /Disease Reports/i }).getAttribute('aria-selected')).toBe('true');
    unmountScan();

    const { unmount: unmountCrops } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/crops']}>
          <CropManager />
        </MemoryRouter>
      </Provider>
    );
    fireEvent.click(screen.getByRole('tab', { name: /Daily Tasks/i }));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Daily Tasks/i }).getAttribute('aria-selected')).toBe('true');
      expect(screen.queryByRole('tab', { name: /Crop Calendar/i })).toBeNull();
    });
    unmountCrops();

    const { unmount: unmountMarket } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/marketplace']}>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );
    fireEvent.click(screen.getByRole('button', { name: /Wishlist/i }));
    await waitFor(() => {
      expect(screen.getByText(/Saved Wishlist/i)).toBeTruthy();
    });
    unmountMarket();

    const { unmount: unmountFinance } = render(
      <Provider store={store}>
        <Finance />
      </Provider>
    );
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Financial Reports/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Financial Reports/i }));
    expect(screen.getByText(/Agri-Credit Loan Dossier/i)).toBeTruthy();
    unmountFinance();

    const { unmount: unmountPrices } = render(
      <Provider store={store}>
        <CommodityPrices />
      </Provider>
    );
    fireEvent.click(screen.getByRole('tab', { name: /Price Predictor/i }));
    expect(screen.getByRole('button', { name: /Predict/i })).toBeTruthy();
    unmountPrices();

    render(
      <Provider store={store}>
        <Consultation />
      </Provider>
    );
    fireEvent.click(screen.getByRole('tab', { name: /Appointments/i }));
    expect(screen.getByRole('heading', { name: /Scheduled Appointments/i })).toBeTruthy();

    // Simulate Browser Back button restoring previous URL query tab state
    window.history.replaceState({}, '', '/consult?tab=history');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(screen.getByRole('tab', { name: /Consultation History/i }).getAttribute('aria-selected')).toBe('true');
  });
});
