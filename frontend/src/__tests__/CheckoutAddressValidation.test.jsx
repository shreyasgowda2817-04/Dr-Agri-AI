import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import CheckoutPage from '../pages/marketplace/CheckoutPage';
import CartSidebar from '../components/cart/CartSidebar';
import OrderSuccess from '../pages/OrderSuccess';
import api from '../services/api';
import i18n from '../i18n';
import {
  formatDeliveryAddress,
  isValidIndianPin,
  validateAddressForm,
  classifyCheckoutError,
} from '../pages/marketplace/addressUtils';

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

const makeStore = (items = [], userOverrides = {}) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'f-addr-1', role: 'FARMER', name: 'Basavaraj', phone: '9876543210', ...userOverrides },
        token: 'tok-addr',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
      },
      cart: {
        items,
        savedForLater: [],
        totalAmount: items.reduce((s, i) => s + i.price * i.quantity, 0),
        isOpen: true,
      },
    },
  });

describe('Checkout Address Validation, Rural/Urban Support & Multilingual Errors', () => {
  const originalWidth = window.innerWidth;

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    delete window.Razorpay;
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    window.innerWidth = originalWidth;
    await i18n.changeLanguage('en');
  });

  it('validates Indian 6-digit PIN strings, strips duplicate commas, and keeps apartment/street/landmark optional', () => {
    expect(isValidIndianPin('571401')).toBe(true);
    expect(isValidIndianPin('056001')).toBe(false);
    expect(isValidIndianPin('57140')).toBe(false);
    expect(isValidIndianPin(571401)).toBe(false);

    const formatted = formatDeliveryAddress({
      house_number: '12/A, ',
      apartment_number: '',
      street_name: '',
      street_address: '12/A, , Kiragavalu',
      village: 'Kiragavalu',
      post_office: 'Kiragavalu SO',
      taluk: 'Malavalli',
      district: 'Mandya',
      state: 'Karnataka',
      pincode: '571401',
    });
    expect(formatted).toBe('12/A, Kiragavalu, Kiragavalu SO, Malavalli, Mandya, Karnataka, 571401');
    expect(formatted).not.toContain(', ,');

    const ruralResult = validateAddressForm({
      recipient_name: 'Ramesh',
      phone: '9876543210',
      house_number: 'No 14',
      village: 'Hullahalli',
      post_office: 'Hullahalli SO',
      taluk: 'Nanjangud',
      district: 'Mysuru',
      state: 'Karnataka',
      pincode: '571314',
    });
    expect(ruralResult.isValid).toBe(true);
  });

  it('supports rural & urban addresses, persists entered draft across steps/reload, and completes COD checkout', async () => {
    api.get.mockResolvedValue({ data: { addresses: [] } });
    api.post.mockImplementation((url, body) => {
      if (url === '/addresses') {
        return Promise.resolve({
          data: { id: 'addr-rural-1', ...body, pincode: '571401', is_default: true },
        });
      }
      if (url === '/payments/checkout/quote') {
        return Promise.resolve({
          data: { subtotal: 500, discount_applied: 0, delivery_fee: 40, gst_total: 0, total_amount: 540, cod_eligible: true, serviceability_warnings: [] },
        });
      }
      if (url === '/payments/create-checkout-session') {
        return Promise.resolve({
          data: { order_id: 'o-rural', order_ref: 'ORD-RUR1', payment_type: 'cod', total: 540, message: 'Order placed!' },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const items = [{ id: 'seed-1', name: 'Ragi Seed', category: 'Seeds', price: 500, quantity: 1, stock_quantity: 10 }];
    const { unmount } = render(
      <Provider store={makeStore(items)}>
        <MemoryRouter initialEntries={['/marketplace/checkout']}>
          <Routes>
            <Route path="/marketplace/checkout" element={<CheckoutPage />} />
            <Route path="/order-success/:orderId" element={<OrderSuccess />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByLabelText(/Village \/ Town/i)).toBeTruthy());

    // Leave optional Apartment, Street Name, Landmark blank; enter rural Indian address + valid 6-digit PIN
    fireEvent.change(screen.getByLabelText(/House \/ Plot \/ Survey No\./i), { target: { value: 'Survey 18' } });
    fireEvent.change(screen.getByLabelText(/Village \/ Town/i), { target: { value: 'Kiragavalu' } });
    fireEvent.change(screen.getByLabelText(/Post Office/i), { target: { value: 'Kiragavalu SO' } });
    fireEvent.change(screen.getByLabelText(/Taluk/i), { target: { value: 'Malavalli' } });
    fireEvent.change(screen.getByLabelText(/District/i), { target: { value: 'Mandya' } });
    fireEvent.change(screen.getByLabelText(/6-Digit PIN Code/i), { target: { value: '571401' } });

    expect(screen.getByTestId('addr-formatted-preview').textContent).toBe(
      'Survey 18, Kiragavalu, Kiragavalu SO, Malavalli, Mandya, Karnataka, 571401'
    );

    fireEvent.click(screen.getByRole('button', { name: /Continue to Delivery Options/i }));
    await waitFor(() => expect(screen.getByText(/Choose Delivery Speed/i)).toBeTruthy());
    expect(api.post).toHaveBeenCalledWith(
      '/addresses',
      expect.objectContaining({
        house_number: 'Survey 18',
        village: 'Kiragavalu',
        post_office: 'Kiragavalu SO',
        taluk: 'Malavalli',
        district: 'Mandya',
        state: 'Karnataka',
        pincode: '571401',
      })
    );

    fireEvent.click(screen.getByRole('button', { name: /Continue to Payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Cash on Delivery/i }));

    // Simulate reload persistence in sessionStorage at Step 3/4
    unmount();
    api.get.mockResolvedValue({
      data: {
        addresses: [
          {
            id: 'addr-rural-1',
            label: 'Farm',
            recipient_name: 'Basavaraj',
            phone: '9876543210',
            house_number: 'Survey 18',
            village: 'Kiragavalu',
            post_office: 'Kiragavalu SO',
            taluk: 'Malavalli',
            district: 'Mandya',
            state: 'Karnataka',
            pincode: '571401',
            is_default: true,
          },
        ],
      },
    });

    render(
      <Provider store={makeStore(items)}>
        <MemoryRouter initialEntries={['/marketplace/checkout']}>
          <Routes>
            <Route path="/marketplace/checkout" element={<CheckoutPage />} />
            <Route path="/order-success/:orderId" element={<OrderSuccess />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Review Order/i }));
    await waitFor(() => {
      expect(screen.getByTestId('review-delivery-address').textContent).toBe(
        'Survey 18, Kiragavalu, Kiragavalu SO, Malavalli, Mandya, Karnataka, 571401'
      );
    });

    fireEvent.click(screen.getByTestId('place-order-btn'));
    await waitFor(() => expect(screen.getByText('ORD-RUR1')).toBeTruthy());
    expect(api.post).toHaveBeenCalledWith(
      '/payments/create-checkout-session',
      expect.objectContaining({
        payment_method: 'cod',
        village: 'Kiragavalu',
        post_office: 'Kiragavalu SO',
        district: 'Mandya',
        pincode: '571401',
        idempotency_key: expect.stringMatching(/^co-/),
      })
    );
  });

  it('shows Edit Delivery Address (never Switch to COD) when Step 4 COD order hits an address validation error', async () => {
    window.innerWidth = 375;
    api.get.mockResolvedValue({
      data: {
        addresses: [
          {
            id: 'addr-nursery',
            label: 'Home',
            recipient_name: 'Basavaraj',
            phone: '9876543210',
            village: 'Sonipat',
            district: 'Sonipat',
            state: 'Haryana',
            pincode: '131001',
            is_default: true,
          },
        ],
      },
    });
    api.post.mockImplementation((url) => {
      if (url === '/payments/checkout/quote') {
        return Promise.resolve({
          data: { subtotal: 300, discount_applied: 0, delivery_fee: 40, total_amount: 340, cod_eligible: true, serviceability_warnings: [] },
        });
      }
      if (url === '/payments/create-checkout-session') {
        return Promise.reject({
          response: {
            status: 400,
            data: {
              detail: 'Live nursery saplings ship only within South India hub PIN codes (5xxxxx–6xxxxx).',
              error_type: 'address_validation',
              missing_fields: ['pincode'],
              field_errors: { pincode: 'Live nursery saplings ship only within South India hub PIN codes (5xxxxx–6xxxxx).' },
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const items = [{ id: 'sapling-1', name: 'Coconut Sapling', category: 'Nursery', price: 300, quantity: 1 }];
    render(
      <Provider store={makeStore(items)}>
        <MemoryRouter initialEntries={['/marketplace/checkout']}>
          <CheckoutPage />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByTestId('saved-addr-line-addr-nursery')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Continue to Delivery Options/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Cash on Delivery/i }));
    fireEvent.click(screen.getByRole('button', { name: /Review Order/i }));
    fireEvent.click(screen.getByTestId('place-order-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('checkout-error-banner')).toBeTruthy();
    });
    expect(screen.getByTestId('edit-delivery-address-btn')).toBeTruthy();
    expect(screen.queryByTestId('switch-to-cod-btn')).toBeNull();

    // Clicking Edit Delivery Address returns to Step 1 with the editable PIN input highlighted
    fireEvent.click(screen.getByTestId('edit-delivery-address-btn'));
    await waitFor(() => {
      const pinInput = screen.getByLabelText(/6-Digit PIN Code/i);
      expect(pinInput.getAttribute('aria-invalid')).toBe('true');
    });
  });

  it('completes Razorpay online payment flow and preserves idempotency key on retries', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/addresses') {
        return Promise.resolve({
          data: {
            addresses: [
              {
                id: 'addr-u1',
                label: 'City Flat',
                recipient_name: 'Basavaraj',
                phone: '9876543210',
                house_number: '42',
                apartment_number: 'Flat 304',
                street_name: '1st Main Road',
                district: 'Bengaluru Urban',
                state: 'Karnataka',
                pincode: '560092',
                is_default: true,
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    let capturedHandler = null;
    window.Razorpay = vi.fn().mockImplementation(function MockRzp(opts) {
      capturedHandler = opts.handler;
      return {
        on: vi.fn(),
        open: vi.fn(() => capturedHandler?.({
          razorpay_payment_id: 'pay_test_1',
          razorpay_order_id: 'order_rzp_1',
          razorpay_signature: 'sig_test_1',
        })),
      };
    });

    const seenKeys = [];
    let attempt = 0;
    api.post.mockImplementation((url, body) => {
      if (url === '/payments/checkout/quote') {
        return Promise.resolve({
          data: { subtotal: 700, discount_applied: 0, delivery_fee: 40, total_amount: 740, cod_eligible: true, serviceability_warnings: [] },
        });
      }
      if (url === '/payments/create-checkout-session') {
        seenKeys.push(body.idempotency_key);
        attempt += 1;
        if (attempt === 1) {
          return Promise.reject({ response: { status: 503, data: { detail: 'Temporary gateway timeout' } } });
        }
        return Promise.resolve({
          data: {
            order_id: 'o-rzp-1',
            order_ref: 'ORD-RZP1',
            payment_type: 'razorpay',
            razorpay_order_id: 'order_rzp_1',
            razorpay_key_id: 'rzp_test_key',
            total: 740,
          },
        });
      }
      if (url === '/payments/verify-payment') {
        return Promise.resolve({ data: { message: 'Verified', order_id: 'o-rzp-1' } });
      }
      return Promise.resolve({ data: {} });
    });

    const items = [{ id: 'p-1', name: 'Bio Fertiliser', price: 700, quantity: 1 }];
    render(
      <Provider store={makeStore(items)}>
        <MemoryRouter initialEntries={['/marketplace/checkout']}>
          <Routes>
            <Route path="/marketplace/checkout" element={<CheckoutPage />} />
            <Route path="/order-success/:orderId" element={<OrderSuccess />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByTestId('saved-addr-line-addr-u1')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Continue to Delivery Options/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to Payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Review Order/i }));
    fireEvent.click(screen.getByTestId('place-order-btn'));

    // Card failure offers Switch to COD, and retrying reuses the exact same idempotency_key
    await waitFor(() => expect(screen.getByTestId('switch-to-cod-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('place-order-btn'));

    await waitFor(() => expect(screen.getByText('ORD-RZP1')).toBeTruthy());
    expect(seenKeys).toHaveLength(2);
    expect(seenKeys[0]).toBe(seenKeys[1]);
    expect(api.post).toHaveBeenCalledWith(
      '/payments/verify-payment',
      expect.objectContaining({ razorpay_payment_id: 'pay_test_1', order_ref: 'ORD-RZP1' })
    );
  });

  it('localizes address validation errors in English, Kannada, and Hindi and blocks invalid CartSidebar PIN', async () => {
    const errObj = {
      response: {
        status: 400,
        data: {
          detail: 'PIN err',
          error_type: 'address_validation',
          missing_fields: ['pincode'],
          field_errors: { pincode: 'PIN err' },
        },
      },
    };
    expect(classifyCheckoutError(errObj, 'cod', 'en').canSwitchToCod).toBe(false);
    expect(classifyCheckoutError(errObj, 'cod', 'kn').message).toMatch(/ಪಿನ್ ಕೋಡ್/);
    expect(classifyCheckoutError(errObj, 'cod', 'hi').message).toMatch(/पिन कोड/);

    // Verify CartSidebar rejects leading-zero PIN code cleanly
    api.get.mockResolvedValue({ data: { addresses: [] } });
    const store = makeStore([{ id: 'p-c1', name: 'Seeds', price: 200, quantity: 1 }]);
    render(
      <Provider store={store}>
        <MemoryRouter>
          <CartSidebar />
        </MemoryRouter>
      </Provider>
    );
    fireEvent.change(screen.getByPlaceholderText(/Street \/ Farm Plot \/ House No\./i), {
      target: { value: 'No 5, Mandya' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Details/i }));
    fireEvent.change(screen.getByPlaceholderText(/PIN Code \*/i), { target: { value: '012345' } });
    fireEvent.click(screen.getByRole('button', { name: /Place Order/i }));
    expect(api.post).not.toHaveBeenCalled();
  });
});
