import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import '../i18n';

import DemoScan from '../pages/DemoScan';
import ProtectedRoute from '../components/layout/ProtectedRoute';
import Login from '../pages/Login';
import PremiumWeatherWidget from '../components/weather/PremiumWeatherWidget';
import AnalysisCard from '../components/scan/AnalysisCard';
import RecommendedProducts from '../components/scan/RecommendedProducts';
import PublicReport from '../pages/PublicReport';
import Dashboard from '../pages/Dashboard';
import Settings from '../pages/Settings';
import {
  enqueueOfflineScan,
  getQueuedScans,
  removeQueuedScan,
  clearQueuedScans
} from '../utils/offlineScanQueue';
import api from '../services/api';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: {} }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock('../hooks/useFetchWithCache', () => ({
  default: (url) => {
    if (url === '/reports/history') {
      return {
        data: [
          {
            id: 'rep-1',
            crop_name: 'Tomato',
            disease_name: 'Early Blight',
            severity: 'Medium',
            created_at: new Date().toISOString(),
          },
        ],
        loading: false,
      };
    }
    if (url === '/crops') {
      return { data: [{ id: 'c-1', crop_name: 'Tomato', area_acres: 2 }], loading: false };
    }
    return { data: [], loading: false };
  },
  fetchWithCache: () => Promise.resolve({ data: [] }),
  clearFetchCache: () => {},
}));

vi.mock('../components/dashboard/SmartFarmAlerts', () => ({
  default: () => <div data-testid="alerts-mock">Alerts</div>,
}));
vi.mock('../components/GovernmentSchemes', () => ({
  default: () => <div data-testid="schemes-mock">Schemes</div>,
}));
vi.mock('../components/ads/SponsoredAds', () => ({
  default: () => <div data-testid="ads-mock">Ads</div>,
}));

const makeStore = (user = null) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user,
        token: user ? 'tok_test' : null,
        isAuthenticated: Boolean(user),
        isInitializing: false,
        loading: false,
        error: null,
      },
    },
  });

describe('Phase 3-5 Core Flows', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    await clearQueuedScans('u1');
  });

  it('renders DemoScan interactive sample toggle and scan CTA', () => {
    render(
      <MemoryRouter>
        <DemoScan />
      </MemoryRouter>
    );

    expect(screen.getByText(/Explore How Dr Agri AI Reports Work/i)).toBeTruthy();
    fireEvent.click(screen.getByText(/Blurry \/ Unclear Photo Demo/i));
    expect(screen.getByText(/Image Could Not Be Assessed/i)).toBeTruthy();
    expect(screen.getByText(/Product recommendations are withheld when the cause is unclear/i)).toBeTruthy();
  });

  it('preserves intended /scan destination across ProtectedRoute into Login and redirects back on sign-in', async () => {
    api.post.mockResolvedValueOnce({
      data: {
        access_token: 'tok_123',
        user: { id: 'u1', name: 'Asha', role: 'FARMER', is_onboarded: true },
      },
    });

    const store = makeStore(null);
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/scan']}>
          <Routes>
            <Route element={<ProtectedRoute />}>
              <Route path="/scan" element={<div>TARGET SCAN PAGE</div>} />
            </Route>
            <Route path="/login" element={<Login />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(sessionStorage.getItem('post_auth_redirect')).toBe('/scan');

    fireEvent.change(screen.getByPlaceholderText(/Enter your email/i), {
      target: { value: 'asha@farm.in' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Enter your password/i), {
      target: { value: 'StrongPass123' },
    });
    fireEvent.submit(screen.getByRole('button', { name: /Sign In/i }).closest('form'));

    await waitFor(() => {
      expect(screen.getByText('TARGET SCAN PAGE')).toBeTruthy();
    });
  });

  it('shows stale badge, fetched timestamp, hourly strip, and supports manual village search in Weather Widget', () => {
    const onSelectCity = vi.fn();
    const weatherPayload = {
      fetched_at: new Date().toISOString(),
      is_stale: true,
      location_name: 'Mandya',
      source: 'Open-Meteo',
      current: {
        temperature_2m: 29,
        relative_humidity_2m: 84,
        apparent_temperature: 31,
        wind_speed_10m: 9,
        weather_code: 61,
        is_day: 1,
      },
      hourly: {
        time: [new Date(Date.now() + 3600000).toISOString(), new Date(Date.now() + 7200000).toISOString()],
        temperature_2m: [29, 27],
        precipitation_probability: [65, 70],
        weather_code: [61, 63],
      },
      daily: {
        time: [new Date().toISOString()],
        weather_code: [61],
        temperature_2m_max: [31],
        temperature_2m_min: [22],
        precipitation_probability_max: [70],
      },
    };

    render(<PremiumWeatherWidget weather={weatherPayload} locationName="Mandya" onSelectCity={onSelectCity} />);

    expect(screen.getByText(/Stale \/ Cached Data/i)).toBeTruthy();
    expect(screen.getByText(/Hourly Forecast & Rain Probability/i)).toBeTruthy();

    const searchInput = screen.getByLabelText(/Search village or town weather/i);
    fireEvent.change(searchInput, { target: { value: 'Srirangapatna' } });
    fireEvent.submit(searchInput.closest('form'));
    expect(onSelectCity).toHaveBeenCalledWith('Srirangapatna');
  });

  it('loads real /health-score in Dashboard and persists widget customization', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/health-score') {
        return Promise.resolve({
          data: { score: 830, max_score: 1000, details: ['Farm plots registered (+50)'] },
        });
      }
      if (url === '/calendar/tasks') {
        return Promise.resolve({ data: [] });
      }
      if (url === '/consultations/experts') {
        return Promise.resolve({ data: [] });
      }
      if (url === '/notifications/unread-count') {
        return Promise.resolve({ data: { unread_count: 2 } });
      }
      return Promise.resolve({ data: {} });
    });

    const store = makeStore({ id: 'f1', name: 'Kavitha Rao', role: 'FARMER', location: 'Mandya' });
    const { unmount } = render(
      <Provider store={store}>
        <MemoryRouter>
          <Dashboard />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('830')).toBeTruthy();
    });
    // Dashboard header no longer cluttered with Customize button
    expect(screen.queryByText(/Customize Widgets/i)).toBeNull();
    unmount();

    // Widget preferences are persisted cleanly under Settings -> Preferences
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/settings?tab=preferences']}>
          <Settings />
        </MemoryRouter>
      </Provider>
    );
    const kpiToggles = await screen.findAllByText(/KPI Summary Cards/i);
    fireEvent.click(kpiToggles[0]);

    const savedPrefs = JSON.parse(localStorage.getItem('dr_agri_dashboard_widgets') || '{}');
    expect(savedPrefs.kpis).toBe(false);
  });

  it('withholds RecommendedProducts on uncertain scans while exposing Retake & Expert escalation in AnalysisCard', () => {
    const store = makeStore({ id: 'u1', name: 'Farmer', role: 'FARMER' });
    const uncertainResult = {
      id: 'rep-unsure',
      crop_name: 'Unconfirmed Crop',
      disease_name: 'Uncertain Leaf Image',
      diagnostic_status: 'needs_retake',
      is_uncertain: true,
      is_validated_severity: false,
      confidence_score: 42,
      severity: 'Unconfirmed',
      uncertainty_warning: 'Image too dark to confirm spots.',
      recommended_products: [{ id: 'p-1', name: 'Should Not Show Fungicide', price: 320 }],
    };

    const onRetake = vi.fn();
    const onRequestExpert = vi.fn();

    render(
      <Provider store={store}>
        <MemoryRouter>
          <AnalysisCard result={uncertainResult} onRetake={onRetake} onRequestExpert={onRequestExpert} />
          <RecommendedProducts result={uncertainResult} />
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByText(/Diagnosis Uncertain — Product Recommendations Withheld/i)).toBeTruthy();
    expect(screen.queryByText(/Should Not Show Fungicide/i)).toBeNull();

    fireEvent.click(screen.getByText(/Retake Leaf Photo/i));
    expect(onRetake).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText(/Request Expert Review/i));
    expect(onRequestExpert).toHaveBeenCalledTimes(1);
  });

  it('renders RecommendedProducts Add to Cart when scan diagnosis is validated', () => {
    const store = makeStore({ id: 'u1', name: 'Farmer', role: 'FARMER' });
    const confirmedResult = {
      id: 'rep-ok',
      crop_name: 'Tomato',
      disease_name: 'Early Blight',
      diagnostic_status: 'preliminary',
      is_uncertain: false,
      is_validated_severity: true,
      confidence_score: 88,
      severity: 'Medium',
      recommended_products: [{ id: 'p-1', name: 'Mancozeb Bio Shield', price: 299, dosage_per_acre: '500g / acre' }],
    };

    render(
      <Provider store={store}>
        <MemoryRouter>
          <RecommendedProducts result={confirmedResult} />
        </MemoryRouter>
      </Provider>
    );

    const addBtn = screen.getByRole('button', { name: /Add to Cart/i });
    fireEvent.click(addBtn);
    expect(store.getState().cart.items.length).toBe(1);
    expect(store.getState().cart.items[0].name).toBe('Mancozeb Bio Shield');
  });

  it('enforces explicit user consent in offlineScanQueue', async () => {
    const fakeFile = new File(['leaf'], 'leaf.jpg', { type: 'image/jpeg' });
    await expect(
      enqueueOfflineScan({ files: [fakeFile], consentGranted: false })
    ).rejects.toThrow(/consent is required/i);

    const entry = await enqueueOfflineScan({
      owner: 'u1',
      files: [fakeFile],
      cropHint: 'Tomato',
      plotId: 'plot-1',
      consentGranted: true,
    });
    expect(entry.consentGranted).toBe(true);

    expect(await getQueuedScans('second-farmer')).toEqual([]);
    await removeQueuedScan(entry.id, 'second-farmer');
    const queued = await getQueuedScans('u1');
    expect(queued.length).toBe(1);
    await removeQueuedScan(entry.id, 'u1');
    expect((await getQueuedScans('u1')).length).toBe(0);
  });

  it('renders clear private report notice on 403 from PublicReport', async () => {
    api.get.mockRejectedValueOnce({ response: { status: 403 } });

    render(
      <MemoryRouter initialEntries={['/report/private-123']}>
        <Routes>
          <Route path="/report/:id" element={<PublicReport />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Private Report/i)).toBeTruthy();
      expect(screen.getByText(/private and has not been shared by the owner/i)).toBeTruthy();
    });
  });
});
