import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import i18n from '../i18n';
import api from '../services/api';
import CommodityPrices from '../pages/CommodityPrices';
import AdminOverviewModule from '../components/admin/AdminOverviewModule';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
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

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }) => <div data-testid="chart-wrap">{children}</div>,
  ComposedChart: ({ children }) => <div data-testid="composed-chart">{children}</div>,
  Line: () => null,
  Area: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
}));

const makeStore = (userOverrides = {}) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'f1', name: 'Ramesh', role: 'FARMER', preferred_language: 'en', ...userOverrides },
        token: 'tok',
        isAuthenticated: true,
        isInitializing: false,
      },
    },
  });

const SAMPLE_CATALOG_PAYLOAD = {
  states: ['Karnataka', 'Maharashtra'],
  districts_by_state: {
    Karnataka: ['Bengaluru', 'Mysuru', 'Mandya'],
    Maharashtra: ['Nashik', 'Pune'],
  },
  markets_by_district: {
    'Karnataka||Bengaluru': ['Yeshwanthpur', 'K.R. Market'],
    'Karnataka||Mysuru': ['APMC Bandipalya'],
    'Karnataka||Mandya': ['Mandya APMC'],
    'Maharashtra||Nashik': ['Lasalgaon APMC'],
    'Maharashtra||Pune': ['Pune APMC'],
  },
  commodities: ['Arecanut', 'Coconut', 'Onion', 'Paddy', 'Ragi', 'Soyabean', 'Tomato'],
  commodities_by_state: {
    Karnataka: ['Arecanut', 'Coconut', 'Paddy', 'Ragi', 'Tomato'],
    Maharashtra: ['Onion', 'Soyabean'],
  },
  commodities_by_market: {
    'Karnataka||Bengaluru||Yeshwanthpur': ['Tomato', 'Ragi'],
    'Karnataka||Mandya||Mandya APMC': ['Ragi', 'Paddy', 'Coconut'],
  },
  varieties_by_commodity: {
    Tomato: ['Hybrid', 'Local'],
    Ragi: ['GPU-28', 'Indaf'],
    Arecanut: ['Rashi'],
    Soyabean: ['Yellow'],
  },
  grades_by_commodity: {
    Tomato: ['FAQ'],
    Ragi: ['FAQ', 'A'],
  },
  prediction_supported_commodities: ['Tomato'],
  prediction_supported_keys: ['Karnataka||Bengaluru||Yeshwanthpur||Tomato'],
  counts: { states: 2, districts: 5, markets: 6, commodities: 7, prediction_supported_commodities: 1, total_records: 120 },
  sync_status: {
    live_api_configured: false,
    last_successful_sync_at: '2026-12-19T06:00:00+00:00',
  },
};

const SAMPLE_RATES_PAYLOAD = {
  rates: [
    {
      state: 'Karnataka',
      district: 'Bengaluru',
      market: 'Yeshwanthpur',
      commodity: 'Tomato',
      variety: 'Hybrid',
      grade: 'FAQ',
      min_price: 2500,
      max_price: 3000,
      modal_price: 2800,
      previous_modal_price: 2650,
      change_pct: 5.66,
      unit: 'Quintal',
      date: '2026-12-19',
      source: 'Recorded APMC Dataset',
      price_status: 'recorded',
      prediction_eligible: true,
      is_demo_seed: true,
    },
    {
      state: 'Karnataka',
      district: 'Mysuru',
      market: 'APMC Bandipalya',
      commodity: 'Tomato',
      variety: 'Local',
      grade: 'FAQ',
      min_price: 2100,
      max_price: 2500,
      modal_price: 2300,
      previous_modal_price: 2400,
      change_pct: -4.17,
      unit: 'Quintal',
      date: '2026-12-19',
      source: 'Recorded APMC Dataset',
      price_status: 'recorded',
      prediction_eligible: true,
      is_demo_seed: true,
    },
  ],
  summary: {
    markets_count: 2,
    total_results: 2,
    page: 1,
    limit: 24,
    total_pages: 1,
    highest_market: 'Yeshwanthpur',
    highest_district: 'Bengaluru',
    highest_price: 2800,
    lowest_market: 'APMC Bandipalya',
    lowest_price: 2300,
    average_modal_price: 2550,
    latest_date: '2026-12-19',
    is_demo_seed: true,
    live_api_configured: false,
    live_data_available: false,
    showing_previously_recorded: true,
    last_successful_sync_at: '2026-12-19T06:00:00+00:00',
  },
};

describe('Market Insights & Mandi Prices', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    window.history.replaceState({}, '', '/prices');
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('keeps mobile filters off the price list, remembers selection and resets dependent filters', async () => {
    const width = window.innerWidth;
    window.innerWidth = 360;
    const storageKey = 'mandi-filters:f1';
    api.get.mockImplementation(async url => {
      if (url === '/commodity/catalog') return { data: SAMPLE_CATALOG_PAYLOAD };
      if (url === '/commodity/rates') return { data: {
        ...SAMPLE_RATES_PAYLOAD,
        rates: [SAMPLE_RATES_PAYLOAD.rates[0], { ...SAMPLE_RATES_PAYLOAD.rates[1], commodity: 'Ragi' }],
      } };
      return { data: {} };
    });
    const mount = () => render(<Provider store={makeStore()}><MemoryRouter><CommodityPrices /></MemoryRouter></Provider>);
    try {
      const view = mount();
      await screen.findByText('₹2800');
      expect(screen.queryByText('₹2550')).toBeNull();
      expect(screen.queryByLabelText('Select state')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
      fireEvent.change(screen.getByLabelText('Select district'), { target: { value: 'Bengaluru' } });
      fireEvent.change(screen.getByLabelText('Select market'), { target: { value: 'Yeshwanthpur' } });
      fireEvent.click(screen.getByText('Show results'));
      await waitFor(() => expect(api.get).toHaveBeenCalledWith('/commodity/rates',
        expect.objectContaining({ params: expect.objectContaining({ district: 'Bengaluru', market: 'Yeshwanthpur' }) })));
      view.unmount();
      mount();
      await screen.findByRole('button', { name: 'Yeshwanthpur' });
      fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
      expect(screen.getByLabelText('Select market').value).toBe('Yeshwanthpur');
      fireEvent.click(screen.getByText('Reset'));
      for (const field of ['Select state', 'Select district', 'Select market']) {
        expect(screen.getByLabelText(field).value).toBe('');
      }
    } finally {
      window.innerWidth = width;
      sessionStorage.removeItem(storageKey);
    }
  });

  it('loads dynamic catalog & /commodity/rates without developer warnings, computes net return, and jumps to Predictor with 14-day horizon', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/commodity/catalog') return Promise.resolve({ data: SAMPLE_CATALOG_PAYLOAD });
      if (url === '/commodity/rates') return Promise.resolve({ data: SAMPLE_RATES_PAYLOAD });
      if (url === '/commodity/alerts') return Promise.resolve({ data: { alerts: [] } });
      return Promise.resolve({ data: {} });
    });
    api.post.mockResolvedValue({
      data: {
        predictionAvailable: true,
        crop: 'Tomato',
        market: 'Yeshwanthpur',
        district: 'Bengaluru',
        unit: 'Quintal',
        latestMarketPrice: 2800,
        predictedPrice: 3050,
        predictionRange: { low: 2900, high: 3200 },
        horizonDays: 14,
        latestMarketPriceDate: '2026-12-19',
        dataSource: 'Agmarknet (Demo Seed)',
        model: 'RandomForest-TS',
        modelVersion: '2.0',
        recommendation: 'HOLD',
        action_color: 'blue',
        message: 'Prices expected to rise by 8.9%. Consider holding if storage is dry.',
        chart_data: [
          { date: 'Dec 18', actual_price: 2700, type: 'Historical' },
          { date: 'Dec 19', actual_price: 2800, predicted_price: 2800, type: 'Historical' },
          { date: 'Jan 02', predicted_price: 3050, lower_bound: 2900, upper_bound: 3200, type: 'Prediction' },
        ],
      },
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <CommodityPrices />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('₹2800').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('₹2550')).toBeTruthy();
    });

    // Verify zero ML predict calls happened during initial rates load
    expect(api.post).not.toHaveBeenCalled();

    // Honest farmer fallback notice when live prices unavailable; never show developer config text
    expect(
      screen.getByText(/Latest prices are temporarily unavailable\. Showing previously recorded market prices\./i)
    ).toBeTruthy();
    expect(screen.queryByText(/DATA_GOV_API_KEY/i)).toBeNull();
    expect(screen.queryByText(/APMC Stored Dataset/i)).toBeNull();

    // Transport cost calculation: 2800 - 200 = 2600
    const transportInput = screen.getByPlaceholderText('e.g. 150');
    fireEvent.change(transportInput, { target: { value: '200' } });
    expect(screen.getByText(/Est\. Net Return: ₹2600/i)).toBeTruthy();

    // Filter search to Mysuru -> Yeshwanthpur card disappears while APMC Bandipalya stays
    expect(screen.getByText(/Yeshwanthpur • Bengaluru/i)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Search market or district/i), { target: { value: 'Mysuru' } });
    expect(screen.queryByText(/Yeshwanthpur • Bengaluru/i)).toBeNull();
    expect(screen.getAllByText('₹2300').length).toBeGreaterThanOrEqual(1);

    // Clear search and jump to predictor from card
    fireEvent.change(screen.getByLabelText(/Search market or district/i), { target: { value: '' } });
    const forecastButtons = screen.getAllByRole('button', { name: /Forecast This Mandi/i });
    fireEvent.click(forecastButtons[0]);

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/commodity/predict',
        expect.objectContaining({ market: 'Yeshwanthpur', crop: 'Tomato' })
      );
      expect(screen.getByText('HOLD')).toBeTruthy();
      expect(screen.getByTestId('composed-chart')).toBeTruthy();
    });

    // Switch forecast horizon to 14 Days and submit Predict
    fireEvent.change(screen.getByLabelText(/Forecast horizon/i), { target: { value: '14' } });
    fireEvent.click(screen.getByRole('button', { name: /^Predict$/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenLastCalledWith(
        '/commodity/predict',
        expect.objectContaining({ horizonDays: 14 })
      );
    });
  });

  it('shows honest error with Retry button when rates API fails and persists price alerts', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/commodity/catalog') return Promise.resolve({ data: SAMPLE_CATALOG_PAYLOAD });
      if (url === '/commodity/rates') return Promise.reject(new Error('Network down'));
      if (url === '/commodity/alerts') {
        return Promise.resolve({
          data: {
            alerts: [
              {
                id: 'pa_1',
                crop: 'Tomato',
                state: 'Karnataka',
                district: 'Bengaluru',
                market: 'K.R. Market',
                target_price: 2900,
                condition: 'above',
                current_price: 2950,
                triggered_now: true,
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
    api.delete.mockResolvedValue({ data: { status: 'deleted' } });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <CommodityPrices />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Retry/i })).toBeTruthy();
    });
    expect(screen.queryByText(/Markets Reporting/i)).toBeNull();

    // Switch to Price Alerts tab and verify alert + deletion
    fireEvent.click(screen.getByRole('tab', { name: /Price Alerts/i }));
    await waitFor(() => {
      expect(screen.getByText(/Tomato — K\.R\. Market/i)).toBeTruthy();
      expect(screen.getByText(/Triggered \(₹2950\)/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByLabelText('Delete alert for Tomato K.R. Market'));
    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith('/commodity/alerts/pa_1');
    });
  });

  it('renders cleanly in Kannada when i18n language is kn', async () => {
    await i18n.changeLanguage('kn');
    api.get.mockImplementation((url) => {
      if (url === '/commodity/catalog') return Promise.resolve({ data: SAMPLE_CATALOG_PAYLOAD });
      if (url === '/commodity/rates') return Promise.resolve({ data: SAMPLE_RATES_PAYLOAD });
      if (url === '/commodity/alerts') return Promise.resolve({ data: { alerts: [] } });
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <CommodityPrices />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/ಮಾರುಕಟ್ಟೆ ಮಾಹಿತಿ ಮತ್ತು ಮಂಡಿ ಬೆಲೆಗಳು/i)).toBeTruthy();
      expect(screen.getByRole('tab', { name: /ಮಂಡಿ ದರಗಳು|ಸರಕು ಬೆಲೆಗಳು/i })).toBeTruthy();
      expect(screen.getByText(/ಗರಿಷ್ಠ ಬೆಲೆ ಮಂಡಿ/i)).toBeTruthy();
    });
  });

  it('defaults State/District from farmer location, includes regional Karnataka crops, switches states dynamically, and filters Variety/Grade', async () => {
    api.get.mockImplementation((url, cfg) => {
      if (url === '/commodity/catalog') return Promise.resolve({ data: SAMPLE_CATALOG_PAYLOAD });
      if (url === '/commodity/rates') {
        const st = cfg?.params?.state;
        const cp = cfg?.params?.crop;
        if (st === 'Maharashtra') {
          return Promise.resolve({
            data: {
              rates: [
                {
                  state: 'Maharashtra',
                  district: 'Nashik',
                  market: 'Lasalgaon APMC',
                  commodity: 'Soyabean',
                  variety: 'Yellow',
                  grade: 'FAQ',
                  min_price: 4200,
                  max_price: 4550,
                  modal_price: 4400,
                  unit: 'Quintal',
                  date: '2026-12-19',
                  price_status: 'recorded',
                  prediction_eligible: false,
                },
              ],
              summary: { ...SAMPLE_RATES_PAYLOAD.summary, markets_count: 1, total_results: 1, highest_market: 'Lasalgaon APMC', highest_price: 4400 },
            },
          });
        }
        if (cp === 'Ragi') {
          return Promise.resolve({
            data: {
              rates: [
                {
                  state: 'Karnataka',
                  district: 'Mysuru',
                  market: 'APMC Bandipalya',
                  commodity: 'Ragi',
                  variety: 'GPU-28',
                  grade: 'FAQ',
                  min_price: 3200,
                  max_price: 3500,
                  modal_price: 3350,
                  unit: 'Quintal',
                  date: '2026-12-19',
                  price_status: 'recorded',
                  prediction_eligible: false,
                },
              ],
              summary: { ...SAMPLE_RATES_PAYLOAD.summary, markets_count: 1, total_results: 1, highest_market: 'APMC Bandipalya', highest_price: 3350 },
            },
          });
        }
        return Promise.resolve({ data: SAMPLE_RATES_PAYLOAD });
      }
      if (url === '/commodity/alerts') return Promise.resolve({ data: { alerts: [] } });
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={makeStore({ location: 'Mysuru, Karnataka' })}>
        <MemoryRouter>
          <CommodityPrices />
        </MemoryRouter>
      </Provider>
    );

    // Defaults State=Karnataka & District=Mysuru from farmer profile
    await waitFor(() => {
      expect(screen.getByLabelText('Select state').value).toBe('Karnataka');
      expect(screen.getByLabelText('Select district').value).toBe('Mysuru');
    });

    // Regional crops such as Ragi, Arecanut, Coconut, Paddy exist in commodity dropdown
    const cropSelect = screen.getByLabelText('Select commodity');
    const cropOptions = Array.from(cropSelect.options).map((o) => o.value);
    expect(cropOptions).toEqual(expect.arrayContaining(['Arecanut', 'Coconut', 'Paddy', 'Ragi', 'Tomato']));

    // Searchable commodity selection selects Ragi dynamically
    fireEvent.change(screen.getByLabelText('Search commodity'), { target: { value: 'Ragi' } });
    await waitFor(() => {
      expect(screen.getAllByText(/Ragi • Karnataka/i).length).toBeGreaterThanOrEqual(1);
    });

    // Variety & Grade filter calls backend with parameters
    fireEvent.change(screen.getByLabelText('Select variety'), { target: { value: 'GPU-28' } });
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith(
        '/commodity/rates',
        expect.objectContaining({ params: expect.objectContaining({ variety: 'GPU-28', crop: 'Ragi' }) })
      );
    });

    // Switch State to Maharashtra -> commodities list dynamically shows Maharashtra crops (Soyabean, Onion)
    fireEvent.change(screen.getByLabelText('Select state'), { target: { value: 'Maharashtra' } });
    await waitFor(() => {
      const mhOptions = Array.from(screen.getByLabelText('Select commodity').options).map((o) => o.value);
      expect(mhOptions).toEqual(expect.arrayContaining(['Soyabean', 'Onion']));
      expect(screen.getByText(/Lasalgaon APMC • Nashik/i)).toBeTruthy();
    });
  });

  it('displays DATA_GOV_API_KEY configuration warning and Sync button inside Admin API Monitoring', async () => {
    const syncMock = vi.fn().mockResolvedValue({});
    render(
      <AdminOverviewModule
        mode="analytics"
        analytics={{
          total_scans: 42,
          charts: { scans_by_disease: [], users_by_role: [] },
          agmarknet_monitoring: {
            data_gov_api_configured: false,
            config_warning: 'Set DATA_GOV_API_KEY on the backend to enable live Agmarknet daily sync.',
            counts: { commodities: 15, states: 10, markets: 80, total_records: 1200 },
            last_successful_sync_at: null,
          },
        }}
        aiHealth={{ primaryModel: 'gemini-2.5-flash', diagnostics: { models: {} } }}
        onSyncMarketData={syncMock}
      />
    );

    expect(screen.getByText(/Agmarknet Market Data & API Monitoring/i)).toBeTruthy();
    expect(screen.getByText(/DATA_GOV_API_KEY Missing/i)).toBeTruthy();
    expect(screen.getByText(/Set DATA_GOV_API_KEY on the backend to enable live Agmarknet daily sync\./i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Sync Market Data Now/i }));
    await waitFor(() => {
      expect(syncMock).toHaveBeenCalledTimes(1);
    });
  });

  it('strictly shows only Bengaluru records and removes Mysuru when Karnataka + Bengaluru is selected, ignoring stale delayed responses', async () => {
    let resolveDelayedKarnataka;
    const delayedAllKarnatakaPromise = new Promise((resolve) => {
      resolveDelayedKarnataka = resolve;
    });

    api.get.mockImplementation((url, cfg) => {
      if (url === '/commodity/catalog') return Promise.resolve({ data: SAMPLE_CATALOG_PAYLOAD });
      if (url === '/commodity/commodities') {
        const dist = cfg?.params?.district;
        return Promise.resolve({
          data: {
            commodities: dist === 'Bengaluru' ? ['Banana', 'Onion', 'Potato', 'Tomato'] : ['Arecanut', 'Coconut', 'Ragi', 'Tomato'],
            count: 4,
          },
        });
      }
      if (url === '/commodity/rates') {
        const dist = cfg?.params?.district;
        if (!dist) {
          return delayedAllKarnatakaPromise;
        }
        if (dist === 'Bengaluru') {
          return Promise.resolve({
            data: {
              rates: [
                {
                  state: 'Karnataka',
                  district: 'Bengaluru',
                  market: 'Yeshwanthpur',
                  commodity: 'Tomato',
                  variety: 'Hybrid',
                  grade: 'FAQ',
                  min_price: 2500,
                  max_price: 3000,
                  modal_price: 2800,
                  unit: 'Quintal',
                  date: '2026-12-19',
                  price_status: 'recorded',
                },
              ],
              summary: { ...SAMPLE_RATES_PAYLOAD.summary, markets_count: 1, total_results: 1 },
            },
          });
        }
      }
      if (url === '/commodity/alerts') return Promise.resolve({ data: { alerts: [] } });
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={makeStore({ state: 'Karnataka', district: '' })}>
        <MemoryRouter>
          <CommodityPrices />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Select state').value).toBe('Karnataka');
    });

    // Switch district to Bengaluru while initial unfiltered Karnataka request is still in-flight
    fireEvent.change(screen.getByLabelText('Select district'), { target: { value: 'Bengaluru' } });

    await waitFor(() => {
      expect(screen.getByText(/Yeshwanthpur • Bengaluru/i)).toBeTruthy();
    });

    // Now resolve delayed unfiltered response containing Mysuru -> must NOT pollute Bengaluru view
    resolveDelayedKarnataka({
      data: {
        rates: [
          {
            state: 'Karnataka',
            district: 'Mysuru',
            market: 'APMC Bandipalya',
            commodity: 'Tomato',
            variety: 'Local',
            grade: 'FAQ',
            min_price: 2100,
            max_price: 2500,
            modal_price: 2300,
            unit: 'Quintal',
            date: '2026-12-19',
            price_status: 'recorded',
          },
        ],
        summary: { ...SAMPLE_RATES_PAYLOAD.summary, markets_count: 1, total_results: 1 },
      },
    });

    await waitFor(() => {
      expect(screen.getByText(/Yeshwanthpur • Bengaluru/i)).toBeTruthy();
      expect(screen.queryByText(/APMC Bandipalya • Mysuru/i)).toBeNull();
      const options = Array.from(screen.getByLabelText('Select commodity').options).map((o) => o.value);
      expect(options).toContain('Banana');
    });
  });

  it('supports agricultural category filtering, Kannada/Hindi crop search, and Admin sync error logs', async () => {
    const richCatalog = {
      ...SAMPLE_CATALOG_PAYLOAD,
      commodities: ['Arecanut', 'Banana', 'Jasmine', 'Onion', 'Paddy', 'Ragi', 'Tomato', 'Turmeric'],
      categories: ['Cereals', 'Commercial Crops', 'Flowers', 'Fruits', 'Spices', 'Vegetables'],
      commodities_by_state: {
        Karnataka: ['Arecanut', 'Banana', 'Jasmine', 'Onion', 'Paddy', 'Ragi', 'Tomato', 'Turmeric'],
      },
    };
    api.get.mockImplementation((url) => {
      if (url === '/commodity/catalog') return Promise.resolve({ data: richCatalog });
      if (url === '/commodity/commodities') return Promise.resolve({ data: { commodities: richCatalog.commodities } });
      if (url === '/commodity/rates') return Promise.resolve({ data: SAMPLE_RATES_PAYLOAD });
      if (url === '/commodity/alerts') return Promise.resolve({ data: { alerts: [] } });
      return Promise.resolve({ data: {} });
    });

    const { unmount } = render(
      <Provider store={makeStore({ location: 'Bengaluru, Karnataka' })}>
        <MemoryRouter>
          <CommodityPrices />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Select category')).toBeTruthy();
    });

    // Category filter updates available commodities list dynamically
    fireEvent.change(screen.getByLabelText('Select category'), { target: { value: 'Flowers' } });
    await waitFor(() => {
      const catOptions = Array.from(screen.getByLabelText('Select commodity').options).map((o) => o.value);
      expect(catOptions).toContain('Jasmine');
      expect(catOptions).not.toContain('Tomato');
    });

    // Reset category & test Kannada ('ರಾಗಿ') + Hindi ('प्याज') commodity search
    fireEvent.change(screen.getByLabelText('Select category'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Search commodity'), { target: { value: 'ರಾಗಿ' } });
    await waitFor(() => {
      const knOpts = Array.from(screen.getByLabelText('Select commodity').options).map((o) => o.value);
      expect(knOpts).toEqual(expect.arrayContaining(['Ragi']));
    });

    fireEvent.change(screen.getByLabelText('Search commodity'), { target: { value: 'प्याज' } });
    await waitFor(() => {
      const hiOpts = Array.from(screen.getByLabelText('Select commodity').options).map((o) => o.value);
      expect(hiOpts).toEqual(expect.arrayContaining(['Onion']));
    });
    unmount();

    // Admin sync dashboard renders sync history & error log rows cleanly
    render(
      <AdminOverviewModule
        mode="analytics"
        analytics={{
          total_scans: 10,
          charts: { scans_by_disease: [], users_by_role: [] },
          agmarknet_monitoring: {
            data_gov_api_configured: true,
            last_successful_sync_at: '2026-12-19T08:00:00Z',
            counts: { commodities: 8, states: 2, markets: 6, total_records: 500 },
            sync_logs: [
              { timestamp: '2026-12-19T08:00:00Z', status: 'ok', records_synced: 450, pages_fetched: 2 },
              { timestamp: '2026-12-19T07:55:00Z', status: 'error', records_synced: 0, pages_fetched: 0, error: 'HTTP 503' },
            ],
          },
        }}
        aiHealth={{ primaryModel: 'gemini-2.5-flash', diagnostics: { models: {} } }}
        onSyncMarketData={vi.fn()}
        onImportMarketCsv={vi.fn()}
      />
    );

    expect(screen.getByText(/Recent Synchronization Runs & Error Logs/i)).toBeTruthy();
    expect(screen.getByText(/450 records • 2 pages/i)).toBeTruthy();
    expect(screen.getByText(/HTTP 503/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Import Verified CSV/i })).toBeTruthy();
  });

  it('supports NLP search with typos, natural-language phrases, and regional synonyms (aalu, bhindi, tomtao, ಅಡಿಕೆ)', async () => {
    const nlpCatalog = {
      ...SAMPLE_CATALOG_PAYLOAD,
      commodities: [
        'Arecanut(Betelnut/Supari)',
        'Banana',
        'Bhindi(Ladies Finger)',
        'Onion',
        'Potato',
        'Ragi(Finger Millet)',
        'Tomato',
      ],
      categories: ['Cereals', 'Commercial Crops', 'Fruits', 'Vegetables'],
      commodities_by_state: {
        Karnataka: [
          'Arecanut(Betelnut/Supari)',
          'Banana',
          'Bhindi(Ladies Finger)',
          'Onion',
          'Potato',
          'Ragi(Finger Millet)',
          'Tomato',
        ],
      },
    };
    api.get.mockImplementation((url) => {
      if (url === '/commodity/catalog') return Promise.resolve({ data: nlpCatalog });
      if (url === '/commodity/commodities') return Promise.resolve({ data: { commodities: nlpCatalog.commodities } });
      if (url === '/commodity/rates') return Promise.resolve({ data: SAMPLE_RATES_PAYLOAD });
      if (url === '/commodity/alerts') return Promise.resolve({ data: { alerts: [] } });
      return Promise.resolve({ data: {} });
    });

    render(
      <Provider store={makeStore({ location: 'Karnataka' })}>
        <MemoryRouter>
          <CommodityPrices />
        </MemoryRouter>
      </Provider>
    );

    const searchInput = await waitFor(() => screen.getByLabelText('Search commodity'));

    // Natural-language query + Hindi transliteration: "what is aalu price today" -> auto-selects Potato
    fireEvent.change(searchInput, { target: { value: 'what is aalu price today' } });
    await waitFor(() => {
      expect(screen.getByLabelText('Select commodity').value).toBe('Potato');
    });

    // Clear button resets search input cleanly
    fireEvent.click(screen.getByLabelText('Clear commodity search'));
    expect(searchInput.value).toBe('');

    // Transliterated synonym: "bhindi" -> Bhindi(Ladies Finger)
    fireEvent.change(searchInput, { target: { value: 'bhindi' } });
    await waitFor(() => {
      expect(screen.getByLabelText('Select commodity').value).toBe('Bhindi(Ladies Finger)');
    });

    // Typo tolerance: "tomtao" -> ranks Tomato & Enter selects it
    fireEvent.change(searchInput, { target: { value: 'tomtao' } });
    await waitFor(() => {
      const opts = Array.from(screen.getByLabelText('Select commodity').options).map((o) => o.value);
      expect(opts).toContain('Tomato');
    });
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.getByLabelText('Select commodity').value).toBe('Tomato');
    });

    // Kannada phrase: "ಅಡಿಕೆ ದರ ತೋರಿಸು" -> Arecanut(Betelnut/Supari)
    fireEvent.change(searchInput, { target: { value: 'ಅಡಿಕೆ ದರ ತೋರಿಸು' } });
    await waitFor(() => {
      expect(screen.getByLabelText('Select commodity').value).toBe('Arecanut(Betelnut/Supari)');
    });
  });
});
