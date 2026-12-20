import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import i18n from '../i18n';
import ChatbotWidget from '../components/chat/ChatbotWidget';

vi.mock('../services/api', () => ({
  default: { get: vi.fn().mockResolvedValue({ data: [] }), post: vi.fn() },
}));

describe('Global Text Truncation Audit & Chatbot Workspace Visibility', () => {
  it('restores complete English, Kannada, and Hindi translations without 20-char chopped artifacts', async () => {
    const previouslyTruncatedKeys = [
      'logistics_command_ce',
      'ai_optimized_farm_ga',
      'record_proof_of_deli',
      'no_pending_deliverie',
      'buy_certified_agri_s',
      'connect_directly_wit',
      'weather_data_not_ava',
      'your_cart_is_empty_',
      'recommended_govt_sch',
      'click_to_chat___',
    ];

    for (const lang of ['en', 'kn', 'hi']) {
      const t = i18n.getFixedT(lang);
      for (const key of previouslyTruncatedKeys) {
        const val = t(key);
        expect(val, `Missing or empty ${lang}:${key}`).toBeTruthy();
        expect(val).not.toBe(key);
        expect(val).not.toMatch(/\b(Ce|Ga|Deli|Deliverie|S|Wit|Ava|Sch)$/i);
      }
      expect(t('logistics_command_ce').length).toBeGreaterThan(5);
    }

    expect(i18n.getFixedT('en')('logistics_command_ce')).toBe('My Deliveries');
    expect(i18n.getFixedT('en')('record_proof_of_deli')).toBe('Confirm Delivery');
  });

  it('hides floating ChatbotWidget completely inside /admin and /deliveries workspaces', () => {
    const store = configureStore({
      reducer: { auth: authReducer, cart: cartReducer },
      preloadedState: {
        auth: {
          user: { id: 'adm-1', name: 'Admin User', role: 'ADMIN' },
          token: 'jwt',
          isAuthenticated: true,
          isInitializing: false,
          authLoading: false,
          hasResolvedInitialAuth: true,
        },
        cart: { items: [], totalAmount: 0, isOpen: false },
      },
    });

    for (const path of ['/admin/overview', '/admin/products', '/deliveries', '/deliveries/map']) {
      const { container } = render(
        <Provider store={store}>
          <MemoryRouter initialEntries={[path]}>
            <ChatbotWidget />
          </MemoryRouter>
        </Provider>
      );
      expect(container.firstChild, `Chatbot rendered unexpectedly on ${path}`).toBeNull();
    }
  });
});
