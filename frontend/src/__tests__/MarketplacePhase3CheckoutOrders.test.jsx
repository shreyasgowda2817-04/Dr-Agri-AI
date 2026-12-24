import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import CheckoutPage from '../pages/marketplace/CheckoutPage';
import MyOrdersPage from '../pages/marketplace/MyOrdersPage';
import OrderSuccess from '../pages/OrderSuccess';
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

const makeStore = (items = []) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'f1', role: 'FARMER', name: 'Basava', phone: '9876543210' },
        token: 'tok-p3',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
      },
      cart: {
        items,
        savedForLater: [],
        totalAmount: items.reduce((s, i) => s + i.price * i.quantity, 0),
        isOpen: false,
      },
    },
  });

describe('Phase 3 5-Step Checkout, My Orders & Confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('completes 4-step checkout wizard -> OrderSuccess confirmation with COD', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/addresses') {
        return Promise.resolve({
          data: {
            addresses: [
              {
                id: 'addr-1',
                label: 'Main Farm',
                recipient_name: 'Basava',
                phone: '9876543210',
                street_address: 'Survey 42, Mandya',
                village: 'Kiragavalu',
                district: 'Mandya',
                state: 'Karnataka',
                pincode: '571401',
                is_default: true,
              },
            ],
          },
        });
      }
      if (url === '/payments/orders/ORD-CONF1') {
        return Promise.resolve({
          data: {
            order_ref: 'ORD-CONF1',
            payment_method: 'cod',
            payment_status: 'cod_pending',
            shipping_address: 'Survey 42, Mandya',
            total_amount: 540,
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    api.post.mockImplementation((url) => {
      if (url === '/payments/checkout/quote') {
        return Promise.resolve({
          data: {
            subtotal: 500,
            discount_applied: 0,
            delivery_fee: 40,
            gst_total: 23.81,
            total_amount: 540,
            cod_eligible: true,
            serviceability_warnings: [],
            estimated_delivery_from: '2026-12-26',
            estimated_delivery_to: '2026-12-28',
          },
        });
      }
      if (url === '/payments/create-checkout-session') {
        return Promise.resolve({
          data: {
            order_id: 'ord-conf-1',
            order_ref: 'ORD-CONF1',
            payment_type: 'cod',
            total: 540,
            message: 'Order placed successfully (COD)!',
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const store = makeStore([
      { id: 'fert-1', name: 'NPK 19:19:19', category: 'Fertilizer', price: 500, quantity: 1, stock_quantity: 10 },
    ]);

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/marketplace/checkout']}>
          <Routes>
            <Route path="/marketplace/checkout" element={<CheckoutPage />} />
            <Route path="/order-success/:orderId" element={<OrderSuccess />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Survey 42, Mandya/i)).toBeTruthy();
    });

    // Step 1 -> Step 2 -> Step 3 -> Step 4
    fireEvent.click(screen.getByRole('button', { name: /Continue to Delivery Options/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Cash on Delivery/i }));
    fireEvent.click(screen.getByRole('button', { name: /Review Order/i }));

    fireEvent.click(screen.getByTestId('place-order-btn'));

    await waitFor(() => {
      expect(screen.getByText('ORD-CONF1')).toBeTruthy();
    });
    expect(store.getState().cart.items).toHaveLength(0);
  });

  it('renders MyOrdersPage with status filters, search, and Return/Replacement submission', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/payments/orders') {
        return Promise.resolve({
          data: [
            {
              id: 'o1',
              order_ref: 'ORD-DELIV1',
              delivery_status: 'Delivered',
              payment_method: 'upi',
              payment_status: 'paid',
              total_amount: 640,
              can_cancel: false,
              can_return: true,
              created_at: '2026-12-20T10:00:00Z',
              items: [{ id: 's1', name: 'Ragi Seed', price: 320, quantity: 2 }],
            },
            {
              id: 'o2',
              order_ref: 'ORD-ACT2',
              delivery_status: 'Out for Delivery',
              payment_method: 'cod',
              payment_status: 'cod_pending',
              total_amount: 240,
              can_cancel: false,
              can_return: false,
              delivery_otp: { code: '741852' },
              created_at: '2026-12-24T10:00:00Z',
              items: [{ id: 's2', name: 'Neem Oil', price: 240, quantity: 1 }],
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });
    api.post.mockResolvedValue({ data: { status: 'requested' } });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/marketplace/orders']}>
          <MyOrdersPage />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('ORD-DELIV1')).toBeTruthy();
      expect(screen.getByText('ORD-ACT2')).toBeTruthy();
      expect(screen.getByText('741852')).toBeTruthy();
    });

    // Filter Delivered
    fireEvent.click(screen.getByRole('button', { name: /^Delivered$/i }));
    expect(screen.getByText('ORD-DELIV1')).toBeTruthy();
    expect(screen.queryByText('ORD-ACT2')).toBeNull();

    // Open Return/Replacement modal & submit replacement
    fireEvent.click(screen.getByRole('button', { name: /Request Return \/ Replacement/i }));
    fireEvent.click(screen.getByRole('button', { name: /Replace Item/i }));
    fireEvent.change(screen.getByPlaceholderText(/Explain damaged packaging/i), {
      target: { value: 'Seed packet seal was torn' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Request/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/payments/orders/ORD-DELIV1/return',
        expect.objectContaining({ request_type: 'replacement', reason: 'Seed packet seal was torn' })
      );
    });
  });
});
