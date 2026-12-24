import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import CropManager from '../pages/CropManager';
import Deliveries from '../pages/Deliveries';
import ScanHistory from '../pages/ScanHistory';
import CommodityPrices from '../pages/CommodityPrices';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    patch: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock('../utils/offlineScanQueue', () => ({
  getQueuedScans: vi.fn().mockResolvedValue([]),
  removeQueuedScan: vi.fn().mockResolvedValue(),
  dataUrlToFile: vi.fn(),
}));

const makeStore = (user) =>
  configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        user,
        token: 'tok-p2',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
      },
    },
  });

describe('Phase 2 Reliability — Scan Cleanup, Overdue Crop Reconciliation, GPS Fallback & Market Units', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('BUG-07: ScanHistory formats PlantVillage delimiters cleanly and hides confidence on generic Unknown reports', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/reports/history') {
        return Promise.resolve({
          data: [
            {
              id: 'r1',
              crop_name: 'Tomato',
              disease_name: 'Tomato___Early_blight',
              confidence_score: 88,
              severity: 'Moderate',
              created_at: '2026-12-20T00:00:00Z',
            },
            {
              id: 'r2',
              crop_name: 'Crop Plant (Verification Recommended)',
              disease_name: 'Unknown',
              confidence_score: 91,
              created_at: '2026-12-21T00:00:00Z',
            },
          ],
        });
      }
      return Promise.resolve({ data: { regions: [] } });
    });

    render(
      <Provider store={makeStore({ id: 'f1', role: 'FARMER' })}>
        <MemoryRouter>
          <ScanHistory />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Tomato - Early blight/i)).toBeTruthy();
      expect(screen.getByText(/Confidence: 88%/)).toBeTruthy();
    });
    expect(screen.queryByText(/91%/)).toBeNull();
    expect(screen.getByText(/Clearer photo recommended/i)).toBeTruthy();
  });

  it('FR-04: CropManager flags overdue harvest crops and supports 1-click harvest cycle closure', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/farms') {
        return Promise.resolve({ data: [{ id: 'plot1', name: 'East Field', area_acres: 2 }] });
      }
      if (url === '/crops') {
        return Promise.resolve({
          data: [
            {
              id: 'c1',
              farm_id: 'plot1',
              crop_name: 'Maize',
              crop_stage: 'Seedling',
              expected_harvest_date: '2026-11-19T00:00:00Z',
              is_harvest_overdue: true,
              days_overdue: 35,
              needs_stage_reconciliation: true,
              area_acres: 1.5,
              images: [],
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });
    api.post.mockResolvedValueOnce({
      data: {
        id: 'c1',
        farm_id: 'plot1',
        crop_name: 'Maize',
        crop_stage: 'Post-Harvest',
        is_harvest_overdue: false,
        needs_stage_reconciliation: false,
        area_acres: 1.5,
        images: [],
      },
    });

    render(
      <Provider store={makeStore({ id: 'f1', role: 'FARMER' })}>
        <MemoryRouter>
          <CropManager />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Harvest overdue \(35d\)/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Mark Harvested/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/crops/c1/close-harvest');
    });
  });

  it('FR-06: CommodityPrices converts between Rs/Quintal and Rs/kg accurately', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/commodity/catalog') {
        return Promise.resolve({
          data: {
            states: ['Karnataka'],
            districts_by_state: { Karnataka: ['Kolar'] },
            markets_by_district: { Kolar: ['Kolar APMC'] },
            commodities: ['Tomato'],
            categories: ['Vegetables'],
            commodity_categories: { Tomato: 'Vegetables' },
            commodities_by_category: { Vegetables: ['Tomato'] },
            commodities_by_state: { Karnataka: ['Tomato'] },
            commodities_by_market: {},
            varieties_by_commodity: {},
            grades_by_commodity: {},
            prediction_supported_commodities: ['Tomato'],
            prediction_supported_keys: [],
          },
        });
      }
      if (url === '/commodity/rates') {
        return Promise.resolve({
          data: {
            rates: [
              {
                commodity: 'Tomato',
                state: 'Karnataka',
                district: 'Kolar',
                market: 'Kolar APMC',
                modal_price: 2400,
                min_price: 2000,
                max_price: 2800,
                unit: 'Quintal',
                date: '2026-12-24',
                price_status: 'live',
              },
            ],
            markets_count: 1,
            highest_price: 2400,
            lowest_price: 2400,
            average_modal_price: 2400,
            page: 1,
            total_pages: 1,
            total_results: 1,
          },
        });
      }
      if (url === '/commodity/commodities') {
        return Promise.resolve({ data: { commodities: ['Tomato'] } });
      }
      if (url === '/commodity/alerts') {
        return Promise.resolve({ data: { alerts: [] } });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore({ id: 'f1', role: 'FARMER' })}>
        <MemoryRouter>
          <CommodityPrices />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/₹2400/).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('button', { name: /₹ \/ kg/i }));
    await waitFor(() => {
      expect(screen.getAllByText(/₹24\.00/).length).toBeGreaterThan(0);
      expect(screen.getByText(/1 Qtl = 100 kg/i)).toBeTruthy();
    });
  });

  it('BUG-05: Deliveries portal replaces raw Location unavailable dead-end with address navigation fallback notice', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/delivery/orders') {
        return Promise.resolve({
          data: {
            orders: [
              {
                id: 'sh-1',
                order_id: 'ord-1',
                order_ref: 'ORD-ABC',
                customer_name: 'Siddappa',
                address: 'Kolar Main Road, Near Bus Stand',
                district: 'Kolar',
                pincode: '563101',
                has_coordinates: false,
                delivery_status: 'Assigned',
                bucket: 'requests',
                allowed_actions: ['accept'],
              },
            ],
            is_online: true,
          },
        });
      }
      if (url === '/delivery/profile') {
        return Promise.resolve({ data: { is_online: true } });
      }
      if (url === '/delivery/earnings') {
        return Promise.resolve({ data: { earnings: [], summary: {} } });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={makeStore({ id: 'dp-1', name: 'Ravi', role: 'DELIVERY_PARTNER' })}>
        <MemoryRouter>
          <Deliveries />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/GPS pin missing — address route ready/i)).toBeTruthy();
    });
  });
});
