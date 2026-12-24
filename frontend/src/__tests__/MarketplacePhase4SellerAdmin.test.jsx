import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import SellerPortal from '../pages/marketplace/SellerPortal';
import AdminMarketplaceGovModule from '../components/admin/AdminMarketplaceGovModule';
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
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

function makeStore(role = 'SELLER') {
  return configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'seller-1', name: 'Kaveri Agro', role, email: 'kaveri@dragri.ai' },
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

describe('Phase 4 Seller Portal & Admin Marketplace Governance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.post.mockResolvedValue({ data: { id: 'new-1' } });
    api.patch.mockResolvedValue({ data: {} });
    api.put.mockResolvedValue({ data: {} });
  });

  it('renders KYC application form for farmer who has not yet applied and submits /seller/apply', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/seller/profile') {
        return Promise.resolve({ data: { applied: false, verification_status: 'not_applied', profile: null } });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore('FARMER')}>
        <MemoryRouter initialEntries={['/seller']}>
          <Routes>
            <Route path="/seller" element={<SellerPortal />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Sell on Dr Agri AI/i)).toBeTruthy();
    });

    fireEvent.change(screen.getByPlaceholderText(/Kaveri Agri Inputs/i), { target: { value: 'Mandya Seeds Co' } });
    fireEvent.change(screen.getByPlaceholderText(/Plot 12, APMC Yard/i), { target: { value: 'APMC Block B' } });
    fireEvent.change(screen.getByPlaceholderText('571401'), { target: { value: '571401' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Seller Application/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/seller/apply', expect.objectContaining({
        business_name: 'Mandya Seeds Co',
        pincode: '571401',
      }));
    });
  });

  it('renders approved seller dashboard, orders packing workflow, and payouts ledger', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/seller/profile') {
        return Promise.resolve({
          data: {
            applied: true,
            verification_status: 'approved',
            profile: { business_name: 'Kaveri Agro Store', licence_number: 'KA-AG-99', commission_rate_pct: 10 },
          },
        });
      }
      if (url === '/seller/analytics') {
        return Promise.resolve({
          data: { gross_sales: 2500, platform_commission: 250, gst_on_commission: 45, net_earnings: 2205, settled_amount: 1000, pending_settlement: 1205, total_orders: 1 },
        });
      }
      if (url === '/seller/products') {
        return Promise.resolve({ data: [{ id: 'p-1', name: 'Ragi Seed 2kg', category: 'Seeds', price: 450, stock_quantity: 4, moderation_status: 'pending' }] });
      }
      if (url === '/seller/orders') {
        return Promise.resolve({
          data: [{ order_ref: 'ORD-55', delivery_status: 'Confirmed', payment_method: 'cod', payment_status: 'cod_pending', recipient_name: 'Ramesh', destination_summary: 'Mandya', seller_subtotal: 900, items: [{ name: 'Ragi Seed 2kg', quantity: 2 }] }],
        });
      }
      if (url === '/seller/payouts') {
        return Promise.resolve({ data: { payouts: [] } });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore('SELLER')}>
        <MemoryRouter initialEntries={['/seller/orders']}>
          <Routes>
            <Route path="/seller/:section" element={<SellerPortal />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Kaveri Agro Store')).toBeTruthy();
      expect(screen.getByText('ORD-55')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Mark Packed/i }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/seller/orders/ORD-55/pack', { target_status: 'Packed' });
    });
  });

  it('operates Admin Seller Approval, Product Moderation, and Coupon Creation', async () => {
    api.get.mockImplementation((url) => {
      if (url.startsWith('/admin/sellers')) {
        return Promise.resolve({
          data: [{ user_id: 's-1', business_name: 'Sahyadri Inputs', owner_email: 's@agri.in', verification_status: 'pending', gstin: '29AABCS', commission_rate_pct: 8 }],
        });
      }
      if (url.startsWith('/admin/products/moderation')) {
        return Promise.resolve({
          data: [{ id: 'p-mod', name: 'Pending Bio Fungicide', category: 'Pesticide', price: 320, moderation_status: 'pending', seller_name: 'Sahyadri Inputs' }],
        });
      }
      if (url === '/admin/coupons') {
        return Promise.resolve({
          data: [{ id: 'cp-1', code: 'MONSOON10', discount_type: 'percent', discount_value: 10, min_order_amount: 500, used_count: 2, usage_limit: 50, is_active: true }],
        });
      }
      return Promise.resolve({ data: [] });
    });

    const { rerender } = render(<AdminMarketplaceGovModule mode="sellers" />);
    await waitFor(() => expect(screen.getByText('Sahyadri Inputs')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Approve Seller/i }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/admin/sellers/s-1/verify', expect.objectContaining({ verification_status: 'approved' }));
    });

    rerender(<AdminMarketplaceGovModule mode="moderation" />);
    await waitFor(() => expect(screen.getByText(/Pending Bio Fungicide/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Approve Listing/i }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/admin/products/p-mod/moderate', expect.objectContaining({ moderation_status: 'approved' }));
    });

    rerender(<AdminMarketplaceGovModule mode="coupons" />);
    await waitFor(() => expect(screen.getByText(/MONSOON10/)).toBeTruthy());
  });
});
