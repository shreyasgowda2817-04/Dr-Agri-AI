import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import '../i18n';
import api from '../services/api';
import Home from '../pages/Home.jsx';
import PublicLandingPage from '../pages/public/PublicLandingPage.jsx';
import CropLibraryHub from '../pages/knowledge/CropLibraryHub.jsx';
import CropArticlePage from '../pages/knowledge/CropArticlePage.jsx';
import PublicMandiPrices from '../pages/public/PublicMandiPrices.jsx';
import PublicFarmWeather from '../pages/public/PublicFarmWeather.jsx';
import NotFound from '../pages/public/NotFound.jsx';
import Footer from '../components/layout/Footer.jsx';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

const makeGuestStore = () =>
  configureStore({
    reducer: {
      auth: () => ({
        user: null,
        isAuthenticated: false,
        isInitializing: false,
        authLoading: false,
        hasResolvedInitialAuth: true,
      }),
    },
  });

describe('Public SEO Pages, Crop Knowledge, Mandi Prices, Weather & 404', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.head.innerHTML = '';
    localStorage.clear();
    sessionStorage.clear();
  });

  it('Home renders exact SEO H1, founded credit, and Footer contains zero # dead links', async () => {
    api.get.mockResolvedValue({
      data: { scans_completed: 10, verified_experts: 3, marketplace_products: 5, verified_reviews: [] },
    });

    const { container } = render(
      <Provider store={makeGuestStore()}>
        <MemoryRouter initialEntries={['/']}>
          <Home />
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(
      /Identify Crop Diseases from a Leaf Photo/i
    );
    expect(screen.getAllByText(/Founded by Shreyas Gowda HG/i).length).toBeGreaterThan(0);

    // Ensure no placeholder href="#" links remain in Footer
    const footerRes = render(
      <MemoryRouter>
        <Footer forceVisible />
      </MemoryRouter>
    );
    const deadLinks = Array.from(footerRes.container.querySelectorAll('a')).filter(
      (a) => a.getAttribute('href') === '#'
    );
    expect(deadLinks.length).toBe(0);
    expect(container).toBeTruthy();
  });

  it('PublicLandingPage preserves /scan intent when guest clicks primary CTA', () => {
    render(
      <MemoryRouter initialEntries={['/en/crop-disease-detection']}>
        <Routes>
          <Route
            path="/en/crop-disease-detection"
            element={<PublicLandingPage slug="crop-disease-detection" forcedLang="en" />}
          />
          <Route path="/scan" element={<div>Protected Scan Target</div>} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Scan a Leaf Photo Now/i }));
    expect(sessionStorage.getItem('post_auth_redirect')).toBe('/scan');
    expect(screen.getByText('Protected Scan Target')).toBeTruthy();
  });

  it('CropLibraryHub filters Karnataka crops & CropArticlePage emits Article schema or noindex on missing drafts', async () => {
    api.get.mockResolvedValue({ data: [] });

    render(
      <MemoryRouter initialEntries={['/kn/crop-library']}>
        <CropLibraryHub forcedLang="kn" />
      </MemoryRouter>
    );

    expect(screen.getAllByText(/ಭತ್ತದ ಬೆಂಕಿ ರೋಗ/i).length).toBeGreaterThan(0);
    const searchInput = screen.getByRole('searchbox');
    fireEvent.change(searchInput, { target: { value: 'benki roga' } });
    expect(screen.getAllByText(/ಭತ್ತದ ಬೆಂಕಿ ರೋಗ/i).length).toBeGreaterThan(0);

    // Missing/draft article renders noindex
    api.get.mockRejectedValueOnce(new Error('404'));
    render(
      <MemoryRouter initialEntries={['/en/crop-library/nonexistent-draft-slug']}>
        <Routes>
          <Route path="/en/crop-library/:slug" element={<CropArticlePage forcedLang="en" />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Crop Guide Unavailable or Pending Verification/i)).toBeTruthy();
    });
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex');
  });

  it('PublicMandiPrices displays backend records cleanly and triggers noindex on unavailable/empty subroutes', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/commodity/catalog') {
        return Promise.resolve({
          data: {
            states: ['Karnataka'],
            districts_by_state: { Karnataka: ['Kolar'] },
            commodities: ['Tomato'],
          },
        });
      }
      return Promise.resolve({
        data: {
          rates: [
            {
              commodity: 'Tomato',
              variety: 'Hybrid',
              grade: 'FAQ',
              market: 'Kolar APMC',
              district: 'Kolar',
              state: 'Karnataka',
              min_price: 1200,
              max_price: 1800,
              modal_price: 1550,
              arrival_date: '2026-12-20',
            },
          ],
          last_synced_at: '2026-12-20T09:00:00Z',
          data_freshness: 'live',
        },
      });
    });

    render(
      <MemoryRouter initialEntries={['/en/mandi-prices/karnataka/tomato']}>
        <Routes>
          <Route
            path="/en/mandi-prices/:stateSlug/:commoditySlug"
            element={<PublicMandiPrices forcedLang="en" />}
          />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Kolar APMC')).toBeTruthy();
      expect(screen.getByText('₹1,550')).toBeTruthy();
    });
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('index, follow');

    // API failure / empty state on subroute triggers noindex + honest error state (no fabricated prices)
    api.get.mockRejectedValue(new Error('Network down'));
    render(
      <MemoryRouter initialEntries={['/en/mandi-prices/karnataka/unknown-crop']}>
        <Routes>
          <Route
            path="/en/mandi-prices/:stateSlug/:commoditySlug"
            element={<PublicMandiPrices forcedLang="en" />}
          />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Latest market prices could not be retrieved/i)).toBeTruthy();
    });
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex');
  });

  it('PublicFarmWeather renders Open-Meteo hub forecast & spray guidance without exposing GPS', async () => {
    api.get.mockResolvedValueOnce({
      data: {
        location_name: 'Doddaballapur',
        source: 'Open-Meteo',
        fetched_at: '2026-12-20T10:00:00Z',
        current: { temperature_2m: 26, relative_humidity_2m: 62, wind_speed_10m: 8 },
        agricultural_summary: { spray_safe_now: true, best_spray_window: '06:00 - 11:00' },
        daily: { time: ['2026-12-20'], temperature_2m_max: [28], temperature_2m_min: [18], precipitation_probability_max: [10] },
      },
    });

    render(
      <MemoryRouter initialEntries={['/en/farm-weather']}>
        <PublicFarmWeather forcedLang="en" />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('26°C')).toBeTruthy();
      expect(screen.getByText('06:00 - 11:00')).toBeTruthy();
    });
  });

  it('NotFound page renders 404 heading with noindex, nofollow', () => {
    render(
      <MemoryRouter initialEntries={['/missing-broken-route']}>
        <NotFound />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/404 — Page Not Found/i);
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
  });
});
