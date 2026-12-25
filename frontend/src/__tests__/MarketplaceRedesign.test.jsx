import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import Marketplace from '../pages/Marketplace';
import api from '../services/api';
import i18n from '../i18n';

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

const makeStore = (role = 'FARMER') =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'u1', role, name: 'Basava', location: 'Mandya' },
        token: 'tok-redesign-1',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
      },
      cart: { items: [], savedForLater: [], totalAmount: 0, isOpen: false },
    },
  });

const sampleCatalog = [
  {
    id: 'p-seed',
    name: 'Tomato Arka Samrat F1',
    category: 'Seeds',
    brand: 'IIHR',
    pack_size: '10g Pack',
    seller_verified: true,
    price: 240,
    original_price: 300,
    discount_percentage: 20,
    stock_quantity: 2,
    average_rating: 4.8,
    review_count: 14,
    order_count: 42,
    is_organic: false,
    target_crops: ['Tomato'],
    image_url: '/products/tomato_f1_hybrid.jpg',
  },
  {
    id: 'p-fert',
    name: 'Organic Vermicompost Base',
    category: 'Organic Fertilizer',
    brand: 'Kaveri Organics',
    pack_size: '5 kg Bag',
    seller_verified: false,
    price: 420,
    stock_quantity: 10,
    average_rating: 0,
    review_count: 0,
    order_count: 8,
    is_organic: true,
    target_crops: ['Tomato', 'Paddy'],
    image_url: '/products/vermicompost_base.jpg',
  },
  {
    id: 'p-oos',
    name: 'Drip Irrigation Kit',
    category: 'Equipment',
    brand: 'Jain Agri',
    pack_size: '1 Acre Kit',
    seller_verified: true,
    price: 4990,
    stock_quantity: 0,
    average_rating: 4.2,
    review_count: 5,
    order_count: 25,
    is_organic: false,
    target_crops: ['Sugarcane'],
    image_url: '/products/drip_irrigation_kit_1_acre.jpg',
  },
];

describe('Marketplace Mobile & Desktop Redesign', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    await i18n.changeLanguage('en');
    api.get.mockImplementation((url) => {
      if (url === '/marketplace/supplies') return Promise.resolve({ data: sampleCatalog });
      if (url === '/marketplace/offers') {
        return Promise.resolve({
          data: {
            coupons: [{ code: 'KISAN10', discount_percentage: 10 }],
            delivery_offer: { free_delivery_configured: true, free_delivery_above: 999, base_delivery_fee: 40 },
          },
        });
      }
      if (url === '/marketplace/recommendations') return Promise.resolve({ data: { based_on_crops: [] } });
      if (url === '/marketplace/wishlist') return Promise.resolve({ data: { product_ids: [] } });
      if (url === '/marketplace/recently-viewed') return Promise.resolve({ data: [] });
      if (url === '/addresses') return Promise.resolve({ data: { addresses: [] } });
      if (url === '/shipping/serviceability') {
        return Promise.resolve({ data: { serviceable: true, pincode: '571401', delivery_fee: 40 } });
      }
      return Promise.resolve({ data: [] });
    });
    api.post.mockResolvedValue({ data: {} });
    api.patch.mockResolvedValue({ data: {} });
    api.delete.mockResolvedValue({ data: {} });
  });

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('removes homepage coupon box, renders genuine free delivery banner, categories, and [Filters][Sort][All Crops]', async () => {
    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Tomato Arka Samrat F1')).toBeTruthy();
    });

    // Coupon input moved off homepage cleanly
    expect(screen.queryByPlaceholderText(/Coupon code/i)).toBeNull();

    // Compact header & genuine configured offer banner
    expect(screen.getByText('Dr Agri Marketplace')).toBeTruthy();
    expect(screen.getByText(/Free delivery on orders above ₹999/i)).toBeTruthy();

    // Horizontal visual categories + filter/sort/crop controls
    expect(screen.getByRole('button', { name: 'Seeds' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fertilizers' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Irrigation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Filters/i })).toBeTruthy();
    expect(screen.getByLabelText('Sort products')).toBeTruthy();
    expect(screen.getByLabelText('Filter products by crop')).toBeTruthy();

    // Clicking Drip Irrigation category filters to Drip Irrigation Kit
    fireEvent.click(screen.getByRole('button', { name: 'Irrigation' }));
    expect(screen.getByText('Drip Irrigation Kit')).toBeTruthy();
    expect(screen.queryByText('Tomato Arka Samrat F1')).toBeNull();
  });

  it('hides free delivery claim when delivery_offer.free_delivery_configured is false', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/marketplace/supplies') return Promise.resolve({ data: sampleCatalog });
      if (url === '/marketplace/offers') {
        return Promise.resolve({
          data: {
            coupons: [],
            delivery_offer: { free_delivery_configured: false, free_delivery_above: null, base_delivery_fee: 40 },
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByText('Tomato Arka Samrat F1')).toBeTruthy());
    expect(screen.queryByText(/Free delivery on orders above/i)).toBeNull();
    expect(screen.getByText(/Certified agricultural inputs from verified suppliers/i)).toBeTruthy();
  });

  it('handles inline + Add -> [- ] 1 [ + ] stepper, stock cap, backend sync, and rollback on failure', async () => {
    const store = makeStore();
    render(
      <Provider store={store}>
        <MemoryRouter>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByLabelText('Add Tomato Arka Samrat F1 to cart')).toBeTruthy());

    // 1. Click + Add -> transforms into inline [- ] 1 [ + ], keeps CartSidebar closed
    fireEvent.click(screen.getByLabelText('Add Tomato Arka Samrat F1 to cart'));
    expect(store.getState().cart.items[0].quantity).toBe(1);
    expect(store.getState().cart.isOpen).toBe(false);
    expect(screen.getByTestId('card-qty-p-seed').textContent).toBe('1');

    // 2. Click + to increment to stock cap 2 -> + button disables cleanly at stock limit
    fireEvent.click(screen.getByLabelText('Increase quantity for Tomato Arka Samrat F1'));
    expect(store.getState().cart.items[0].quantity).toBe(2);
    expect(screen.getByLabelText('Increase quantity for Tomato Arka Samrat F1').disabled).toBe(true);

    // 3. Server error during decrement rolls back quantity accurately
    api.patch.mockRejectedValueOnce({ response: { status: 400, data: { detail: 'Stock reservation conflict' } } });
    fireEvent.click(screen.getByLabelText('Decrease quantity for Tomato Arka Samrat F1'));
    await waitFor(() => {
      expect(store.getState().cart.items[0].quantity).toBe(2);
    });
  });

  it('opens Location Picker modal and validates 6-digit PIN against /shipping/serviceability', async () => {
    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByText('Tomato Arka Samrat F1')).toBeTruthy());

    fireEvent.click(screen.getAllByLabelText(/Change delivery location/i)[0]);
    fireEvent.change(screen.getByLabelText(/Village \/ Town \/ City/i), { target: { value: 'Mandya Hub' } });
    fireEvent.change(screen.getByLabelText(/6-Digit PIN Code/i), { target: { value: '571401' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Location/i }));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/shipping/serviceability', { params: { pincode: '571401', subtotal: 0 } });
    });
    expect(localStorage.getItem('dr_agri_delivery_address')).toBe('Mandya Hub');
    expect(localStorage.getItem('dr_agri_delivery_pincode')).toBe('571401');
  });

  it('separates buyer and seller navigation cleanly inside Marketplace Menu by user role', async () => {
    render(
      <Provider store={makeStore('SELLER')}>
        <MemoryRouter>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByText('Tomato Arka Samrat F1')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Marketplace menu/i }));

    const menuDrawer = within(screen.getByRole('dialog', { name: /Marketplace Menu/i }));
    expect(menuDrawer.getByText('My Orders')).toBeTruthy();
    expect(menuDrawer.getByText('Sell Wholesale')).toBeTruthy();
    expect(menuDrawer.getByText('Seller Dashboard')).toBeTruthy();
    expect(menuDrawer.getByText('Sell Products')).toBeTruthy();
    expect(menuDrawer.getByText('Help and Support')).toBeTruthy();
  });

  it('displays Retry error banner when supplies request fails and translates cleanly to Kannada and Hindi', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/marketplace/supplies') return Promise.reject(new Error('Network offline'));
      return Promise.resolve({ data: {} });
    });

    await i18n.changeLanguage('kn');
    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Retry|ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ/i })).toBeTruthy();
    });
    expect(screen.getByPlaceholderText('ಕೃಷಿ ಸಾಮಗ್ರಿಗಳನ್ನು ಹುಡುಕಿ')).toBeTruthy();

    await i18n.changeLanguage('hi');
    expect(screen.getByPlaceholderText('कृषि सामग्री खोजें')).toBeTruthy();
  });
});
