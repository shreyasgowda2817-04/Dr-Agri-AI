import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer, {
  addItem,
  updateQuantity,
  saveForLater,
  moveToCart,
  removeItem,
} from '../store/slices/cartSlice';
import CartSidebar from '../components/cart/CartSidebar';
import ShoppingCartPage from '../pages/marketplace/ShoppingCartPage';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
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

const makeStore = (cartPreload = {}) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'f1', role: 'FARMER', name: 'Kisan' },
        token: 'tok-cart-1',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
      },
      cart: {
        items: [],
        savedForLater: [],
        totalAmount: 0,
        isOpen: false,
        ...cartPreload,
      },
    },
  });

describe('Phase 1 Cart Fixes, Variants, Stock Caps & ShoppingCartPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('cartSlice decrements/increments cleanly, caps at stock_quantity, and isolates variants', () => {
    const store = makeStore();
    store.dispatch(addItem({ id: 'p1', variant_id: '500g', name: 'Urea', price: 100, stock_quantity: 3, quantity: 2 }));
    store.dispatch(addItem({ id: 'p1', variant_id: '1kg', name: 'Urea', price: 190, stock_quantity: 5, quantity: 1 }));

    expect(store.getState().cart.items).toHaveLength(2);
    expect(store.getState().cart.totalAmount).toBe(390);

    // Increment past stock limit 3 -> clamped cleanly
    store.dispatch(updateQuantity({ id: 'p1', variant_id: '500g', quantity: 10 }));
    expect(store.getState().cart.items[0].quantity).toBe(3);

    // Decrement 3 -> 2 (must NOT remove item!)
    store.dispatch(updateQuantity({ id: 'p1', variant_id: '500g', quantity: 2 }));
    expect(store.getState().cart.items[0].quantity).toBe(2);

    // Save for later & Move back to cart
    store.dispatch(saveForLater('p1::500g'));
    expect(store.getState().cart.items).toHaveLength(1);
    expect(store.getState().cart.savedForLater).toHaveLength(1);
    store.dispatch(moveToCart('p1::500g'));
    expect(store.getState().cart.items).toHaveLength(2);

    // Explicit removal at qty 0
    store.dispatch(removeItem('p1::1kg'));
    expect(store.getState().cart.items).toHaveLength(1);
  });

  it('CartSidebar fixes Minus delete bug and Plus quantity-doubling bug', async () => {
    api.get.mockResolvedValue({ data: { addresses: [] } });
    const store = makeStore({
      isOpen: true,
      items: [
        {
          id: 'p-seed',
          name: 'Hybrid Paddy Seed',
          category: 'Seeds',
          price: 250,
          quantity: 2,
          stock_quantity: 5,
          image_url: 'https://chatgpt.com/s/bad',
        },
      ],
      totalAmount: 500,
    });

    render(
      <Provider store={store}>
        <MemoryRouter>
          <CartSidebar />
        </MemoryRouter>
      </Provider>
    );

    // Bad URL swapped to fallback SVG automatically
    const img = screen.getByAltText('Hybrid Paddy Seed');
    expect(img.getAttribute('data-fallback')).toBe('true');

    // Click Plus once -> qty goes 2 -> 3 (NOT 4!)
    fireEvent.click(screen.getByLabelText('Increase quantity'));
    expect(store.getState().cart.items[0].quantity).toBe(3);
    expect(store.getState().cart.totalAmount).toBe(750);

    // Click Minus once -> qty goes 3 -> 2 (NOT deleted!)
    fireEvent.click(screen.getByLabelText('Decrease quantity'));
    expect(store.getState().cart.items).toHaveLength(1);
    expect(store.getState().cart.items[0].quantity).toBe(2);
    expect(store.getState().cart.totalAmount).toBe(500);

    // View Full Cart link present
    expect(screen.getByRole('button', { name: /View Full Cart/i })).toBeTruthy();
  });

  it('ShoppingCartPage validates coupons via backend quote and handles Save for Later', async () => {
    api.get.mockResolvedValue({
      data: { coupons: [{ code: 'AGRI20', discount_percentage: 20 }] },
    });
    api.post.mockImplementation((url) => {
      if (url === '/payments/checkout/quote') {
        return Promise.resolve({
          data: {
            subtotal: 500,
            discount_applied: 100,
            delivery_fee: 40,
            free_delivery_above: 999,
            gst_total: 23.81,
            total_amount: 440,
            coupon_valid: true,
          },
        });
      }
      if (url === '/payments/coupons/validate') {
        return Promise.resolve({
          data: { valid: true, code: 'AGRI20', discount_amount: 100 },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const store = makeStore({
      items: [
        {
          id: 'p-fert',
          name: 'Bio Potash',
          category: 'Fertilizer',
          price: 250,
          quantity: 2,
          stock_quantity: 10,
        },
      ],
      totalAmount: 500,
    });

    render(
      <Provider store={store}>
        <MemoryRouter>
          <ShoppingCartPage />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('cart-final-total').textContent).toContain('440.00');
    });

    fireEvent.change(screen.getByPlaceholderText(/Enter coupon code/i), { target: { value: 'AGRI20' } });
    fireEvent.click(screen.getByRole('button', { name: /^Apply$/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/payments/coupons/validate',
        expect.objectContaining({ code: 'AGRI20' })
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Save for Later/i }));
    expect(screen.getByText(/Saved for Later \(1\)/i)).toBeTruthy();
  });
});
