import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import '../i18n';

import Scan from '../pages/Scan';
import DiseaseOverview from '../components/scan/DiseaseOverview';
import AIInsights from '../components/scan/AIInsights';
import AnalysisCard from '../components/scan/AnalysisCard';
import api from '../services/api';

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

const makeStore = () =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'f1', name: 'Basavaraj', role: 'FARMER', preferred_language: 'en' },
        token: 'tok',
        isAuthenticated: true,
        isInitializing: false,
      },
    },
  });

const mockMetaGet = ({ status = 'available', recent = [], previous = null } = {}) => {
  api.get.mockImplementation((url) => {
    if (url === '/farms') return Promise.resolve({ data: [{ id: 'plot-1', name: 'North Field', area_acres: 2 }] });
    if (url === '/ml/quota') return Promise.resolve({ data: { is_premium: false, scans_used: 1, limit: 5 } });
    if (url === '/reports/history') return Promise.resolve({ data: recent });
    if (url === '/ml/status') return Promise.resolve({ data: { status } });
    if (url.includes('/previous')) return Promise.resolve({ data: previous });
    return Promise.resolve({ data: [] });
  });
};

describe('AI Scan Honesty & Redesign', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:mock-preview');
    }
  });

  it('removes duplicate top-right Scan History button and renders 60/40 guide layout with empty state', async () => {
    mockMetaGet({ status: 'available', recent: [] });
    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/scan']}>
          <Scan />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/No saved scans yet/i)).toBeTruthy();
    });

    // Exactly ONE "Scan History" tab (and zero duplicate top-right buttons)
    expect(screen.getAllByRole('tab', { name: /Scan History/i }).length).toBe(1);
    expect(screen.queryAllByRole('button', { name: /Scan History/i }).length).toBe(0);

    // Core upload & guide controls
    expect(screen.getByRole('button', { name: /Open Camera/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Upload from Gallery/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Analyse My Crop/i })).toBeTruthy();
    expect(screen.getByText(/Photo Quality Guide/i)).toBeTruthy();
    expect(screen.getByText(/Supported Crops/i)).toBeTruthy();

    // Toggle guide Good <-> Avoid
    fireEvent.click(screen.getByRole('button', { name: /^Avoid$/i }));
    expect(screen.getByText(/Blurry \/ Dark Photo/i)).toBeTruthy();
  });

  it('shows honest outage banner when /ml/status reports unavailable', async () => {
    mockMetaGet({ status: 'unavailable', recent: [] });
    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/scan']}>
          <Scan />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/AI photo analysis is temporarily unavailable right now/i)).toBeTruthy();
    });
  });

  it('shows honest error card (not fake diagnosis) on 503 API failure', async () => {
    const origImage = globalThis.Image;
    globalThis.Image = class {
      set src(_v) {
        setTimeout(() => this.onerror?.(), 0);
      }
    };
    try {
      mockMetaGet({ status: 'available', recent: [] });
      api.post.mockRejectedValueOnce({
        response: {
          status: 503,
          data: { detail: { code: 'ANALYSIS_UNAVAILABLE', message: 'Analysis is temporarily unavailable. Please try again.' } },
        },
      });

      const { container } = render(
        <Provider store={makeStore()}>
          <MemoryRouter initialEntries={['/scan']}>
            <Scan />
          </MemoryRouter>
        </Provider>
      );

      const fileInput = container.querySelector('input[type="file"][multiple]');
      const file = new File(['leaf-bytes'], 'tomato.jpg', { type: 'image/jpeg' });
      fireEvent.change(fileInput, { target: { files: [file] } });

      fireEvent.change(screen.getByLabelText(/Crop Name/i), { target: { value: 'Tomato' } });
      fireEvent.change(screen.getByLabelText(/Describe Symptoms/i), { target: { value: 'brown spots' } });

      const analyzeBtn = screen.getByRole('button', { name: /Analyse My Crop/i });
      await waitFor(() => expect(analyzeBtn.disabled).toBe(false));
      fireEvent.click(analyzeBtn);

      await waitFor(() => {
        expect(screen.getByText(/Could Not Complete Analysis/i)).toBeTruthy();
        expect(screen.getByText(/Analysis is temporarily unavailable\. Please try again\./i)).toBeTruthy();
      });
      expect(screen.queryByText(/Potential Foliar Stress/i)).toBeNull();
      expect(screen.queryByText(/42%/)).toBeNull();
    } finally {
      globalThis.Image = origImage;
    }
  });

  it('renders full-width 6-tab report, expandable technical details, and honest inconclusive recovery comparison', async () => {
    const prevReport = {
      id: 'rep-prev',
      crop_name: 'Tomato',
      disease_name: 'Unknown',
      is_uncertain: true,
      is_validated_severity: false,
      image_url: 'https://cdn.example/prev.jpg',
      created_at: new Date(Date.now() - 86400000 * 7).toISOString(),
    };
    const currReport = {
      id: 'rep-curr',
      scan_id: 'SCAN-20261219-ABC123',
      crop_name: 'Tomato',
      disease_name: 'Early Blight',
      diagnostic_status: 'preliminary',
      is_uncertain: false,
      is_validated_severity: true,
      severity: 'Moderate',
      confidence_score: 86,
      affected_area_percentage: null,
      image_url: 'https://cdn.example/curr.jpg',
      recommended_treatment: {
        organic_remedies: ['Remove lower spotted leaves'],
        pesticides: [],
        fertilizers: [],
        preventive_measures: ['Water soil, not leaves'],
      },
      recommended_products: [],
      model_info: { provider: 'Google Gemini', model_id: 'gemini-2.5-flash' },
      created_at: new Date().toISOString(),
    };

    mockMetaGet({ status: 'available', recent: [currReport], previous: prevReport });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/scan']}>
          <Scan />
        </MemoryRouter>
      </Provider>
    );

    // Open recent saved report
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Early Blight/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Early Blight/i }));

    await waitFor(() => {
      expect(screen.getByText('Early Blight')).toBeTruthy();
    });

    // No technical label exposed outside Technical Details
    expect(screen.queryByText(/Visual biomarker similarity/i)).toBeNull();
    expect(screen.queryByText(/SCAN-20261219-ABC123/)).toBeNull();

    // Expand Technical Details
    fireEvent.click(screen.getByRole('button', { name: /Technical Details/i }));
    await waitFor(() => {
      expect(screen.getByText('SCAN-20261219-ABC123')).toBeTruthy();
    });

    // All 6 report tabs present
    expect(screen.getByRole('button', { name: /^Overview$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Symptoms & Causes/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Treatment$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Prevention$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Recommended Products/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Recovery Tracking/i })).toBeTruthy();

    // Recovery Tracking tab shows honest inconclusive note (no fake improvement %)
    fireEvent.click(screen.getByRole('button', { name: /Recovery Tracking/i }));
    await waitFor(() => {
      expect(screen.getByText(/Recovery cannot be reliably measured because one of these scans is inconclusive/i)).toBeTruthy();
    });

    // All 6 report action buttons present
    expect(screen.getByRole('button', { name: /Listen to Report/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Download PDF/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Save Report/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Share Report/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Consult Expert/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Scan Another Crop/i })).toBeTruthy();
  });

  it('keeps DiseaseOverview and AIInsights free of fabricated defaults when data missing', () => {
    render(
      <>
        <DiseaseOverview result={{ crop_name: 'Tomato', disease_name: 'Unknown' }} />
        <AIInsights result={{ crop_name: 'Tomato' }} />
      </>
    );

    expect(screen.getByText(/Symptoms and causes could not be confirmed from this photo/i)).toBeTruthy();
    expect(screen.getByText(/Field Weather Unavailable/i)).toBeTruthy();
    expect(screen.queryByText(/Pathogen Dynamics/i)).toBeNull();
  });

  it('renders clear unclear-photo guidance without fake confidence or severity in AnalysisCard', () => {
    render(
      <AnalysisCard
        result={{
          status: 'unsupported_image',
          crop_detected: false,
          diagnostic_status: 'needs_retake',
          is_uncertain: true,
          is_validated_severity: false,
          crop_name: 'Unknown',
          disease_name: 'Unknown',
          confidence_score: null,
          severity: null,
        }}
      />
    );

    expect(screen.getByText(/We could not clearly identify your crop\. Please take another photo in natural daylight\./i)).toBeTruthy();
    expect(screen.getByText('Not assessed')).toBeTruthy();
    expect(screen.getByText('Not measured')).toBeTruthy();
    expect(screen.queryByText(/Visual biomarker similarity/i)).toBeNull();
  });
});
