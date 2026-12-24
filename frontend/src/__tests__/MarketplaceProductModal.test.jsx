import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import ProductDetailsModal from '../components/marketplace/ProductDetailsModal';
import SafeProductImage from '../components/marketplace/SafeProductImage';
import Marketplace from '../pages/Marketplace';
import api from '../services/api';
import i18n from '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

const makeStore = () =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'f-test', role: 'FARMER', name: 'Ramesh' },
        token: 'tok-test',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
      },
      cart: { items: [], totalAmount: 0, totalQuantity: 0, isOpen: false },
    },
  });

const nurseryProduct = {
  id: 'lemon-1',
  name: 'Lemon Plant (Kagzi)',
  category: 'Nursery',
  seller_name: 'Hassan Horticulture Nursery',
  seller_verified: true,
  average_rating: 4.5,
  review_count: 2,
  price: 159.79,
  original_price: 177.54,
  discount_percentage: 10,
  stock_quantity: 4,
  image_url: '/products/lemon_plant_kagzi.jpg',
  images: ['/products/lemon_plant_kagzi.jpg', '/products/mango_sapling_alphonso.jpg'],
  description: 'Premium grade Lemon Plant (Kagzi). Trusted by thousands of farmers for excellent results.',
  is_subscription_eligible: false,
  variety: 'Kagzi Lime',
  ai_guidance: {
    recommended: false,
    explanation: 'No active crop plot matches Lemon Plant in your account yet.',
    limitations: 'Decision support only based on saved records.',
  },
};

const fertilizerProduct = {
  id: 'fert-1',
  name: 'NPK 19:19:19 Water Soluble',
  category: 'Fertilizer',
  seller_name: 'AgriCare Inputs',
  seller_verified: true,
  average_rating: 0,
  review_count: 0,
  price: 200,
  discount_percentage: 0,
  stock_quantity: 10,
  image_url: '/products/npk.jpg',
  is_subscription_eligible: true,
  npk_ratio: '19:19:19',
  dosage_per_acre: '2 kg per acre',
  ai_guidance: {
    recommended: true,
    explanation: 'Relevant based on Registered crop: Tomato.',
    limitations: 'Confirm soil test recommendation before spraying.',
  },
};

describe('Marketplace Product Details Modal & SafeProductImage', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('SafeProductImage rejects broken share links and falls back cleanly on image error', () => {
    const { rerender } = render(
      <SafeProductImage src="https://chatgpt.com/s/not-an-image" alt="Invalid Image" category="Nursery" />
    );
    const imgBad = screen.getByAltText('Invalid Image');
    expect(imgBad.getAttribute('data-fallback')).toBe('true');
    expect(imgBad.getAttribute('src')).toContain('data:image/svg+xml');

    rerender(<SafeProductImage src="/products/broken.jpg" alt="Broken JPG" category="Seeds" />);
    const imgErr = screen.getByAltText('Broken JPG');
    expect(imgErr.getAttribute('data-fallback')).toBe('false');
    fireEvent.error(imgErr);
    expect(imgErr.getAttribute('data-fallback')).toBe('true');
    expect(imgErr.getAttribute('src')).toContain('data:image/svg+xml');
  });

  it('hides subscription toggle for Nursery, caps quantity at stock limit, and strips fluff text', () => {
    render(
      <ProductDetailsModal
        product={nurseryProduct}
        onClose={vi.fn()}
        onAddToCart={vi.fn()}
        onBuyNow={vi.fn()}
        onToggleWishlist={vi.fn()}
        reviews={[]}
      />
    );

    // Fluff & unsupported badges removed
    expect(screen.queryByText(/Trusted by thousands/i)).toBeNull();
    expect(screen.queryByText(/AI Recommended • High Relevance/i)).toBeNull();
    expect(screen.queryByText(/2-4 business days/i)).toBeNull();
    expect(screen.queryByText(/Subscribe & Save 10%/i)).toBeNull();

    // Selling, original & discount rendered
    expect(screen.getAllByText(/₹159\.79/).length).toBeGreaterThan(0);
    expect(screen.getByText(/₹177\.54/)).toBeTruthy();
    expect(screen.getByText(/10% OFF/)).toBeTruthy();

    // Stepper bounded at stock_quantity = 4
    const incBtn = screen.getByLabelText(/Increase quantity/i);
    fireEvent.click(incBtn);
    fireEvent.click(incBtn);
    fireEvent.click(incBtn);
    fireEvent.click(incBtn); // Attempt 5 -> stays at 4
    const qtyInput = screen.getByLabelText(/Product quantity/i);
    expect(qtyInput.value).toBe('4');
    expect(screen.getByTestId('modal-total-price').textContent).toContain('639.16');
  });

  it('shows Subscribe & Save 10% for Fertilizers and dynamically calculates subscription total', () => {
    render(
      <ProductDetailsModal
        product={fertilizerProduct}
        onClose={vi.fn()}
        onAddToCart={vi.fn()}
        onBuyNow={vi.fn()}
        onToggleWishlist={vi.fn()}
        reviews={[]}
      />
    );

    expect(screen.getByText(/Unrated/i)).toBeTruthy();
    const subBtn = screen.getByRole('button', { name: /Subscribe & Save 10%/i });
    fireEvent.click(subBtn);
    expect(screen.getByTestId('modal-total-price').textContent).toContain('180.00');
  });

  it('disables cart & buy actions when product is out of stock', () => {
    const outStock = { ...nurseryProduct, stock_quantity: 0 };
    render(
      <ProductDetailsModal
        product={outStock}
        onClose={vi.fn()}
        onAddToCart={vi.fn()}
        onBuyNow={vi.fn()}
        onToggleWishlist={vi.fn()}
        reviews={[]}
      />
    );

    expect(screen.getByLabelText(/Increase quantity/i).disabled).toBe(true);
    const addBtn = screen.getByRole('button', { name: /Out of Stock/i });
    expect(addBtn.disabled).toBe(true);
  });

  it('validates PIN code serviceability via API and toggles fullscreen viewer with Escape', async () => {
    api.get.mockResolvedValueOnce({
      data: {
        serviceable: true,
        valid_format: true,
        pincode: '560001',
        delivery_fee: 40,
        free_delivery_above: 999,
        estimated_days_min: 2,
        estimated_days_max: 3,
        estimated_delivery_from: '2026-12-26',
        estimated_delivery_to: '2026-12-27',
        region_hint: 'Direct regional hub coverage',
        cod_available: true,
      },
    });

    const onClose = vi.fn();
    render(
      <ProductDetailsModal
        product={nurseryProduct}
        onClose={onClose}
        onAddToCart={vi.fn()}
        onBuyNow={vi.fn()}
        onToggleWishlist={vi.fn()}
        reviews={[]}
      />
    );

    const pinInput = screen.getByPlaceholderText(/Enter 6-digit PIN/i);
    fireEvent.change(pinInput, { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: /^Check$/i }));
    expect(screen.getByText(/valid 6-digit Indian PIN code/i)).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();

    fireEvent.change(pinInput, { target: { value: '560001' } });
    fireEvent.click(screen.getByRole('button', { name: /^Check$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Direct regional hub coverage/i)).toBeTruthy();
      expect(screen.getByText(/2026-12-26 to 2026-12-27/i)).toBeTruthy();
    });

    // Open fullscreen viewer and press Escape -> closes viewer first, not modal
    fireEvent.click(screen.getByLabelText(/Fullscreen image preview/i));
    expect(screen.getByLabelText(/Fullscreen Product Preview/i)).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('integrates Add to Cart and Buy Now cleanly with selected quantity & pricing', () => {
    const onAdd = vi.fn();
    const onBuy = vi.fn();
    render(
      <ProductDetailsModal
        product={fertilizerProduct}
        onClose={vi.fn()}
        onAddToCart={onAdd}
        onBuyNow={onBuy}
        onToggleWishlist={vi.fn()}
        reviews={[]}
      />
    );

    fireEvent.click(screen.getByLabelText(/Increase quantity/i)); // qty = 2
    fireEvent.click(screen.getByRole('button', { name: /Add to Cart/i }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0][1]).toBe(2);

    fireEvent.click(screen.getByRole('button', { name: /Buy Now/i }));
    expect(onBuy).toHaveBeenCalledTimes(1);
    expect(onBuy.mock.calls[0][1]).toBe(2);
  });

  it('renders category-specific Specifications, context-backed AI Guidance, and Kannada/Hindi translations', async () => {
    const { rerender } = render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <ProductDetailsModal
            product={fertilizerProduct}
            onClose={vi.fn()}
            onAddToCart={vi.fn()}
            onBuyNow={vi.fn()}
            onToggleWishlist={vi.fn()}
            reviews={[]}
          />
        </MemoryRouter>
      </Provider>
    );

    fireEvent.click(screen.getByRole('tab', { name: /Specifications/i }));
    expect(screen.getByText('19:19:19')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /AI Guidance/i }));
    expect(screen.getAllByText(/Relevant based on Registered crop: Tomato/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Confirm soil test recommendation before spraying/i)).toBeTruthy();
    expect(screen.getByText(/Mandatory Safety Precautions/i)).toBeTruthy();

    await i18n.changeLanguage('kn');
    rerender(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <ProductDetailsModal
            product={fertilizerProduct}
            onClose={vi.fn()}
            onAddToCart={vi.fn()}
            onBuyNow={vi.fn()}
            onToggleWishlist={vi.fn()}
            reviews={[]}
          />
        </MemoryRouter>
      </Provider>
    );
    expect(screen.getByText('ಈಗಲೇ ಖರೀದಿಸಿ')).toBeTruthy();

    await i18n.changeLanguage('hi');
    rerender(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <ProductDetailsModal
            product={fertilizerProduct}
            onClose={vi.fn()}
            onAddToCart={vi.fn()}
            onBuyNow={vi.fn()}
            onToggleWishlist={vi.fn()}
            reviews={[]}
          />
        </MemoryRouter>
      </Provider>
    );
    expect(screen.getByText('अभी खरीदें')).toBeTruthy();
  });

  it('integrates Marketplace card click -> ProductDetailsModal -> Redux cart state with selected quantity', async () => {
    const store = makeStore();
    api.get.mockImplementation((url) => {
      if (url === '/marketplace/supplies') {
        return Promise.resolve({ data: [nurseryProduct] });
      }
      if (url === `/marketplace/supplies/${nurseryProduct.id}`) {
        return Promise.resolve({ data: { ...nurseryProduct, reviews: [] } });
      }
      if (url === `/marketplace/products/${nurseryProduct.id}/reviews`) {
        return Promise.resolve({ data: [] });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={store}>
        <MemoryRouter>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Quick view Lemon Plant (Kagzi)')).toBeTruthy();
    });

    fireEvent.click(screen.getByLabelText('Quick view Lemon Plant (Kagzi)'));

    await waitFor(() => {
      expect(screen.getByTestId('modal-total-price')).toBeTruthy();
    });

    fireEvent.click(screen.getByLabelText(/Increase quantity/i)); // qty = 2
    fireEvent.click(screen.getByRole('button', { name: /Buy Now/i }));

    const cartState = store.getState().cart;
    expect(cartState.isOpen).toBe(true);
    expect(cartState.items.length).toBe(1);
    expect(cartState.items[0].id).toBe('lemon-1');
    expect(cartState.items[0].quantity).toBe(2);
  });
});
