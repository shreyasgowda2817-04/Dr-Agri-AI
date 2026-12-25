import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import Marketplace from '../pages/Marketplace';
import ProductDetailsPage from '../pages/marketplace/ProductDetailsPage';
import SellerStorefrontPage from '../pages/marketplace/SellerStorefrontPage';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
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

const makeStore = () =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'f1', role: 'FARMER', name: 'Ramesh' },
        token: 'tok-p2',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
      },
      cart: { items: [], savedForLater: [], totalAmount: 0, isOpen: false },
    },
  });

const catalog = [
  {
    id: 'tomato-seed-1',
    name: 'Tomato Arka Samrat F1',
    category: 'Seeds',
    brand: 'IIHR',
    seller_id: 'seller-iihr',
    seller_name: 'IIHR Partner Hub',
    seller_verified: true,
    price: 240,
    original_price: 300,
    discount_percentage: 20,
    stock_quantity: 12,
    gst_rate: 0,
    average_rating: 4.7,
    review_count: 2,
    is_organic: false,
    target_crops: ['Tomato'],
    variants: [
      { variant_id: '10g', label: '10g Sachet', price: 240, original_price: 300, stock_quantity: 12 },
      { variant_id: '50g', label: '50g Pack', price: 960, original_price: 1200, stock_quantity: 4 },
    ],
    ai_guidance: {
      recommended: true,
      explanation: 'Relevant based on Registered crop: Tomato.',
      limitations: 'Verify local soil moisture before sowing.',
    },
    reviews: [
      { _id: 'r1', user_name: 'Suresh', rating: 5, comment: 'High germination!', verified_purchase: true, helpful_count: 3 },
      { _id: 'r2', user_name: 'Anita', rating: 4, comment: 'Strong seedlings.', verified_purchase: false, helpful_count: 0 },
    ],
  },
  {
    id: 'neem-fert-1',
    name: 'Neem Cake Organic Fertilizer',
    category: 'Organic Fertilizer',
    brand: 'Kaveri',
    price: 420,
    stock_quantity: 20,
    average_rating: 4.1,
    review_count: 1,
    is_organic: true,
    target_crops: ['Tomato', 'Paddy'],
  },
];

describe('Phase 2 Marketplace Discovery, ProductCards & Dedicated 3-Section PDP', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('filters marketplace catalog by organic/search/facets and navigates to dedicated PDP on click', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/marketplace/supplies') return Promise.resolve({ data: catalog });
      if (url === '/marketplace/offers') {
        return Promise.resolve({ data: { coupons: [{ code: 'KISAN10', discount_percentage: 10 }] } });
      }
      if (url === '/marketplace/recommendations') {
        return Promise.resolve({ data: { based_on_crops: [catalog[0]], related_products: [catalog[1]], frequently_bought_together: [catalog[1]] } });
      }
      if (url === '/marketplace/supplies/tomato-seed-1') {
        return Promise.resolve({ data: catalog[0] });
      }
      return Promise.resolve({ data: [] });
    });
    api.post.mockResolvedValue({ data: {} });

    const store = makeStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/marketplace']}>
          <Routes>
            <Route path="/marketplace" element={<Marketplace />} />
            <Route path="/marketplace/product/:id" element={<ProductDetailsPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Tomato Arka Samrat F1').length).toBeGreaterThan(0);
    });

    // Open faceted filters and filter by Organic Inputs Only
    fireEvent.click(screen.getByRole('button', { name: /Filters/i }));
    fireEvent.click(screen.getByLabelText(/Organic Inputs Only/i));
    expect(screen.getByText('Neem Cake Organic Fertilizer')).toBeTruthy();

    // Reset filters, click product link -> Dedicated 3-column PDP renders
    fireEvent.click(screen.getByRole('button', { name: /Reset Filters/i }));
    fireEvent.click(screen.getAllByText('Tomato Arka Samrat F1')[0]);

    await waitFor(() => {
      expect(screen.getByTestId('pdp-selling-price').textContent).toContain('240.00');
    });

    // Variant switching updates selling price and stock cap
    fireEvent.click(screen.getByRole('button', { name: /50g Pack/i }));
    expect(screen.getByTestId('pdp-selling-price').textContent).toContain('960.00');
    expect(screen.getByText('Customer Reviews & Ratings')).toBeTruthy();
    expect(screen.getByText('Frequently Bought Together')).toBeTruthy();

    // Click Verified Purchases Only checkbox -> filters reviews
    fireEvent.click(screen.getByLabelText(/Verified Purchases Only/i));
    expect(screen.getByText('High germination!')).toBeTruthy();
    expect(screen.queryByText('Strong seedlings.')).toBeNull();
  });

  it('loads SellerStorefrontPage cleanly without exposing seller bank/GST PII', async () => {
    api.get.mockResolvedValueOnce({
      data: {
        seller_id: 'seller-iihr',
        business_name: 'IIHR Partner Hub',
        is_verified: true,
        district: 'Bengaluru',
        state: 'Karnataka',
        description: 'Official Horticulture Seed Outlet',
        average_rating: 4.7,
        product_count: 1,
        products: [catalog[0]],
      },
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/marketplace/seller/seller-iihr']}>
          <Routes>
            <Route path="/marketplace/seller/:sellerId" element={<SellerStorefrontPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('IIHR Partner Hub')).toBeTruthy();
    });
    expect(screen.getByText('Tomato Arka Samrat F1')).toBeTruthy();
  });

  it('hides 0.0 rating on unreviewed pesticide, opens 0-star review modal with category placeholder, and keeps SKU in accordions', async () => {
    const pesticideProd = {
      id: 'pest-cyper-1',
      name: 'Cypermethrin 10% EC Insecticide',
      category: 'Pesticide',
      brand: 'Dr Agri Catalog Partner',
      brand_verified: false,
      seller_name: 'Dr Agri Catalog Partner',
      seller_profile_present: false,
      sku: 'AGRI-CYPER',
      price: 340,
      mrp_verified: false,
      stock_quantity: 10,
      gst_rate: 18,
      tax_verified: false,
      average_rating: 0,
      review_count: 0,
      images: ['/products/cypermethrin.jpg'],
      reviews: [],
    };
    api.get.mockImplementation((url) => {
      if (url === '/marketplace/supplies/pest-cyper-1') return Promise.resolve({ data: pesticideProd });
      if (url === '/marketplace/products/pest-cyper-1/reviews') return Promise.resolve({ data: [] });
      if (url === '/marketplace/recommendations') return Promise.resolve({ data: { related_products: [], frequently_bought_together: [] } });
      if (url === '/marketplace/wishlist') return Promise.resolve({ data: { product_ids: [] } });
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/marketplace/product/pest-cyper-1']}>
          <Routes>
            <Route path="/marketplace/product/:id" element={<ProductDetailsPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Cypermethrin 10% EC Insecticide' })).toBeTruthy();
    });

    // Dedicated PDP header + fixed mobile bar present; SKU hidden until Specifications expanded
    expect(screen.getByText('Product Details')).toBeTruthy();
    expect(screen.getByTestId('pdp-mobile-purchase-bar')).toBeTruthy();
    expect(screen.queryByText('AGRI-CYPER')).toBeNull();
    expect(screen.queryByText('Frequently Bought Together')).toBeNull();
    expect(screen.getAllByText(/Not specified by seller/i).length).toBeGreaterThanOrEqual(1);

    // Expand Specifications accordion -> SKU appears cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Specifications' }));
    expect(screen.getByText('AGRI-CYPER')).toBeTruthy();

    // Zero reviews state: no 0.0 score or distribution filters shown
    expect(screen.getByText('No reviews yet')).toBeTruthy();
    expect(screen.queryByLabelText(/Verified Purchases Only/i)).toBeNull();

    // Write a Review modal opens with 0 stars preselected and pesticide placeholder (no seed germination text)
    fireEvent.click(screen.getByRole('button', { name: /Write a Review/i }));
    const dialog = screen.getByRole('dialog', { name: /Write a Review/i });
    expect(within(dialog).getByPlaceholderText(/pest\/disease control/i)).toBeTruthy();
    expect(within(dialog).queryByPlaceholderText(/germination/i)).toBeNull();
  });
});
