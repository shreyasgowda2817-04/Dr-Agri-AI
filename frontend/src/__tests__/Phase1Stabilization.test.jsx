import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import OwnerReport from '../pages/OwnerReport';
import Dashboard from '../pages/Dashboard';
import ChatbotWidget from '../components/chat/ChatbotWidget';
import api from '../services/api';
import { clearFetchCache } from '../hooks/useFetchWithCache';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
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

const makeStore = (user = { id: 'f1', name: 'Shreyas Gowda', role: 'FARMER', is_onboarded: true, district: 'Bengaluru Rural', location: 'Karnataka' }) =>
  configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        user,
        token: 'tok-p1',
        isAuthenticated: true,
        isInitializing: false,
        authLoading: false,
      },
    },
  });

describe('Phase 1 Stabilization — Reports, Canonical Net Balance, Task Alerts & Greeting Dismissal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearFetchCache();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('BUG-01: loads authenticated owner report on /reports/:id and supports expiry sharing', async () => {
    api.get.mockResolvedValueOnce({
      data: {
        id: 'rep-101',
        crop_name: 'Tomato',
        disease_name: 'Early Blight',
        confidence_score: 88.4,
        severity: 'Medium',
        diagnostic_status: 'confirmed',
        is_public: false,
        created_at: '2026-12-24T10:00:00Z',
        evidence_notes: 'Concentric target spots observed on lower foliage.',
      },
    });
    api.post.mockResolvedValueOnce({
      data: {
        is_public: true,
        share_token: 'abc-7d',
        share_expires_at: '2026-12-31T10:00:00Z',
      },
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/reports/rep-101']}>
          <Routes>
            <Route path="/reports/:id" element={<OwnerReport />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Tomato')).toBeTruthy();
      expect(screen.getByText('Early Blight')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Share Privately \(7d\)/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/reports/rep-101/share',
        expect.objectContaining({ is_public: true, expires_in_days: 7 })
      );
    });
  });

  it('BUG-02 & BUG-08: Dashboard uses total_expenses for net balance and flags overdue tasks instead of All Clear', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/finance/summary') {
        return Promise.resolve({
          data: { total_revenue: 103629, total_expenses: 18086, net_profit: 85543 },
        });
      }
      if (url === '/calendar/tasks') {
        return Promise.resolve({
          data: [
            {
              id: 't1',
              title: 'Irrigate Maize Plot',
              scheduled_date: '2026-12-20T08:00:00Z',
              is_completed: false,
            },
          ],
        });
      }
      if (String(url).startsWith('/reports/history')) {
        return Promise.resolve({
          data: [{ id: 'r-1', crop_name: 'Tomato', disease_name: 'Healthy', severity: 'Low', created_at: '2026-12-24T09:00:00Z' }],
        });
      }
      if (url === '/notifications/unread-count') {
        return Promise.resolve({ data: { unread_count: 1 } });
      }
      if (url === '/health-score') {
        return Promise.resolve({ data: { score: 800, tier: 'Healthy', description: 'Stable' } });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Dashboard />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/₹85,543/)).toBeTruthy();
      expect(screen.getAllByText(/Irrigate Maize Plot/i).length).toBeGreaterThan(0);
      expect(screen.queryByText('All Clear')).toBeNull();
    });
    expect(screen.getAllByText(/overdue/i).length).toBeGreaterThan(0);
  });

  it('BUG-12: ChatbotWidget remembers dismissed greeting popup across remounts in sessionStorage', async () => {
    const store = makeStore();
    const { unmount } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <ChatbotWidget />
        </MemoryRouter>
      </Provider>
    );

    const dismissBtn = await waitFor(
      () => screen.getByLabelText(/Dismiss greeting/i),
      { timeout: 4000 }
    );
    fireEvent.click(dismissBtn);
    expect(sessionStorage.getItem('chatbot_greeting_dismissed')).toBe('true');
    unmount();

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/marketplace']}>
          <ChatbotWidget />
        </MemoryRouter>
      </Provider>
    );
    await new Promise((r) => setTimeout(r, 2200));
    expect(screen.queryByLabelText(/Dismiss greeting/i)).toBeNull();
  }, 10000);
});
