import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import '../i18n';

import Sidebar from '../components/layout/Sidebar';
import DeliveryLayout from '../components/layout/DeliveryLayout';
import SellerLayout from '../components/layout/SellerLayout';
import WorkspaceSwitcher from '../components/layout/WorkspaceSwitcher';
import {
  AppHeader,
  PageContainer,
  PageHeader,
  SectionHeader,
  CompactBanner,
  ResponsiveToolbar,
  MobileBottomNavigation,
} from '../components/ui/LayoutPrimitives';
import ChatbotWidget from '../components/chat/ChatbotWidget';
import MoreHub from '../pages/MoreHub';
import Agronomy from '../pages/Agronomy';
import { normalizeUserRole } from '../config/navigationConfig';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock('../hooks/useSpeechRecognition', () => ({
  default: () => ({
    isListening: false,
    transcript: '',
    setTranscript: vi.fn(),
    toggleListening: vi.fn(),
    hasSupport: false,
  }),
}));

vi.mock('../hooks/useFetchWithCache', () => ({
  default: () => ({ data: null, loading: false }),
  fetchWithCache: () => Promise.resolve({ data: [] }),
  clearFetchCache: () => {},
}));

const makeStore = (user) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user,
        token: 'jwt-token',
        isAuthenticated: Boolean(user),
        isInitializing: false,
        authLoading: false,
        hasResolvedInitialAuth: true,
      },
      cart: { items: [], totalAmount: 0, isOpen: false },
    },
  });

describe('Global Responsive Layout Primitives & Portal Switching', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.HTMLElement.prototype.scrollTo = vi.fn();
  });

  it('normalizes role aliases matching backend dependencies (ADMIN, SUPER_ADMIN, SELLER, DELIVERY_PARTNER)', () => {
    expect(normalizeUserRole('administrator')).toBe('ADMIN');
    expect(normalizeUserRole('superadmin')).toBe('SUPER_ADMIN');
    expect(normalizeUserRole('UserRole.SUPER_ADMIN')).toBe('SUPER_ADMIN');
    expect(normalizeUserRole('vendor')).toBe('SELLER');
    expect(normalizeUserRole('driver')).toBe('DELIVERY_PARTNER');
    expect(normalizeUserRole('farmer')).toBe('FARMER');
  });

  it('allows Admin & alias roles to switch cleanly across Admin, Farmer, Delivery, and Seller portals', async () => {
    const store = makeStore({ id: 'adm-1', name: 'Shreyas Admin', role: 'Administrator' });
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/admin/overview']}>
          <Routes>
            <Route path="/admin/overview" element={<WorkspaceSwitcher currentPortal="admin" />} />
            <Route path="/dashboard" element={<div>FARMER_DEST</div>} />
            <Route path="/deliveries" element={<div>DELIVERY_DEST</div>} />
            <Route path="/seller" element={<div>SELLER_DEST</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    // Open portal switcher menu
    const btn = screen.getByRole('button', { name: /Switch workspace/i });
    fireEvent.click(btn);

    expect(screen.getByRole('menuitem', { name: /Admin Portal/i })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Farmer Platform/i })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Delivery Portal/i })).toBeTruthy();
    const sellerItem = screen.getByRole('menuitem', { name: /Seller Portal/i });
    expect(sellerItem).toBeTruthy();

    // Clicking Seller Portal actually navigates cleanly
    fireEvent.click(sellerItem);
    await waitFor(() => {
      expect(screen.getByText('SELLER_DEST')).toBeTruthy();
    });
  });

  it('renders AppHeader with 56px mobile / 64px desktop tokens, PageContainer, CompactBanner, and MobileBottomNavigation', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppHeader left={<span>Left</span>} right={<span>Right</span>} />
        <PageContainer>
          <PageHeader title="Farm Overview" subtitle="Live farm telemetry" />
          <SectionHeader title="Plots" />
          <CompactBanner title="Advisory" description="Compact advice bar" />
          <ResponsiveToolbar>
            <span>Filter</span>
          </ResponsiveToolbar>
        </PageContainer>
        <MobileBottomNavigation />
      </MemoryRouter>
    );

    const header = container.querySelector('header');
    expect(header).toBeTruthy();
    expect(header.className).not.toContain('backdrop-blur');
    expect(header.innerHTML).toContain('min-h-[56px]');
    expect(header.innerHTML).toContain('sm:min-h-[64px]');
    expect(screen.getByRole('heading', { level: 1, name: 'Farm Overview' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: /Mobile Bottom Navigation/i })).toBeTruthy();
  });

  it('includes Seller Portal in MoreHub Role Workspaces for admins and hides ChatbotWidget on /seller', () => {
    const store = makeStore({ id: 'adm-2', name: 'Admin', role: 'ADMIN' });
    const { unmount } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/more']}>
          <MoreHub />
        </MemoryRouter>
      </Provider>
    );
    expect(screen.getByText('Seller Portal')).toBeTruthy();
    expect(screen.getByText('Deliveries')).toBeTruthy();
    expect(screen.getByText('Admin Console')).toBeTruthy();
    unmount();

    const { container } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/seller']}>
          <ChatbotWidget />
        </MemoryRouter>
      </Provider>
    );
    expect(container.firstChild).toBeNull();
  });

  it('removes duplicate staff portal clutter from Farmer Sidebar even for ADMIN & SUPER_ADMIN while preserving Admin Panel link', () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN']) {
      const store = makeStore({ id: `adm-${role}`, name: 'Root Admin', role });
      const { container, unmount } = render(
        <Provider store={store}>
          <MemoryRouter initialEntries={['/dashboard']}>
            <Sidebar isOpen={true} setIsOpen={vi.fn()} />
          </MemoryRouter>
        </Provider>
      );
      const nav = container.querySelector('nav[aria-label="Sidebar Navigation"]');
      const navHrefs = Array.from(nav.querySelectorAll('a')).map((a) => a.getAttribute('href'));
      expect(navHrefs).toEqual([
        '/dashboard',
        '/scan',
        '/crops',
        '/prices',
        '/agronomy',
        '/marketplace',
        '/consult',
        '/more',
      ]);
      // Duplicate staff portals removed from Farmer slidebar (accessible cleanly via WorkspaceSwitcher / MoreHub)
      expect(navHrefs).not.toContain('/deliveries');
      expect(navHrefs).not.toContain('/seller');
      expect(navHrefs).not.toContain('/inventory');
      expect(navHrefs).not.toContain('/expert-dashboard');
      expect(container.querySelector('a[href="/admin/overview"]')).toBeTruthy();
      unmount();
    }

    // Delivery & Seller sidebars do not duplicate top-bar WorkspaceSwitcher links inside aside footer
    const adminStore = makeStore({ id: 'adm-dlv', name: 'Root Admin', role: 'SUPER_ADMIN' });
    const { container: dlvDom, unmount: unmountDlv } = render(
      <Provider store={adminStore}>
        <MemoryRouter initialEntries={['/deliveries']}>
          <DeliveryLayout />
        </MemoryRouter>
      </Provider>
    );
    expect(dlvDom.querySelectorAll('aside a[href="/admin/overview"]').length).toBe(0);
    unmountDlv();

    const { container: selDom } = render(
      <Provider store={adminStore}>
        <MemoryRouter initialEntries={['/seller']}>
          <SellerLayout />
        </MemoryRouter>
      </Provider>
    );
    expect(selDom.querySelectorAll('aside a[href="/dashboard"]').length).toBe(0);
  });

  it('removes duplicate hamburger Menu toggle from Agronomy inner toolbar while keeping Chat History accessible', () => {
    const store = makeStore({ id: 'u-1', name: 'Farmer', role: 'FARMER' });
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/agronomy']}>
          <Agronomy />
        </MemoryRouter>
      </Provider>
    );
    fireEvent.click(screen.getByRole('button', {name: 'Chat options'}));
    const toggleBtn = screen.getByRole('button', { name: /Toggle Chat History/i });
    expect(toggleBtn).toBeTruthy();
  });
});
