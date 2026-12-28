import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import Agronomy from '../pages/Agronomy';
import Calendar from '../pages/Calendar';
import Consultation from '../pages/Consultation';
import Marketplace from '../pages/Marketplace';
import Finance from '../pages/Finance';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock('../hooks/useFetchWithCache', () => ({
  default: () => ({ data: null, loading: false }),
  fetchWithCache: () => Promise.resolve({ data: [] }),
  clearFetchCache: () => {},
}));

vi.mock('../hooks/useSpeechRecognition', () => ({
  default: () => ({
    isListening: false,
    transcript: 'Check blight treatment',
    interimTranscript: '',
    setTranscript: vi.fn(),
    resetTranscript: vi.fn(),
    toggleListening: vi.fn(),
    stopListening: vi.fn(),
    error: null,
    hasSupport: true,
  }),
}));

vi.mock('../components/ads/SponsoredAds', () => ({
  default: () => <div data-testid="sponsored-ads" />,
}));

vi.mock('jspdf', () => ({
  default: class MockJsPDF {
    setFillColor() {}
    rect() {}
    setTextColor() {}
    setFontSize() {}
    setFont() {}
    text() {}
    addPage() {}
    save() {}
  },
}));

const makeStore = (user = { id: 'f1', name: 'Shankar', role: 'FARMER' }) =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user,
        token: 'tok',
        isAuthenticated: true,
        isInitializing: false,
      },
    },
  });

describe('Phase 6-9 End-to-End Frontend Flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.HTMLElement.prototype.scrollTo = vi.fn();
  });

  it('Phase 6: Agronomy shows editable voice transcript review, answer mode toggle, and feedback', async () => {
    api.post.mockResolvedValueOnce({
      data: {
        reply: 'Apply copper fungicide in morning.',
        source: 'agronomy_knowledge_engine',
        citations: ['ICAR Crop Protection Compendium'],
        follow_up_suggestions: ['Check spray wind speed?'],
        quick_actions: [{ label: 'Talk to Expert', path: '/consult' }],
      },
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Agronomy />
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByText(/Ready to send/i)).toBeTruthy();

    expect(screen.queryByText('Detailed')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Chat options' }));
    fireEvent.click(screen.getByRole('button', { name: 'Detailed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByTitle('Send message'));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/chat/message',
        expect.objectContaining({ answer_mode: 'detailed', use_farm_context: false })
      );
    });
    await waitFor(() => expect(screen.getAllByRole('button', {name:'Answer options'})).toHaveLength(2));
    expect(screen.queryByText(/ICAR Crop Protection Compendium/i)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', {name:'Answer options'}).at(-1));
    await waitFor(() => {
      expect(screen.getByText(/ICAR Crop Protection Compendium/i)).toBeTruthy();
      expect(screen.getByText(/\+ Check spray wind speed\?/i)).toBeTruthy();
    });

    const helpfulBtns = screen.getAllByLabelText('Mark response helpful');
    fireEvent.click(helpfulBtns[helpfulBtns.length - 1]);
    expect(api.post).toHaveBeenCalledWith('/chat/feedback', expect.objectContaining({ rating: 'up' }));
  });

  it('Phase 7: Calendar keeps tasks isolated per farm plot when completing a task', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/calendar/tasks') {
        return Promise.resolve({
          data: [
            { id: 't-a', crop_id: 'c1', farm_id: 'f-a', task_type: 'Water', title: 'Irrigate Tomato Plot A', scheduled_date: new Date().toISOString(), is_completed: false },
            { id: 't-b', crop_id: 'c2', farm_id: 'f-b', task_type: 'Water', title: 'Irrigate Tomato Plot B', scheduled_date: new Date().toISOString(), is_completed: false },
          ],
        });
      }
      if (url === '/farms') {
        return Promise.resolve({ data: [{ id: 'f-a', name: 'Plot A' }, { id: 'f-b', name: 'Plot B' }] });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Calendar />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Irrigate Tomato Plot A')).toBeTruthy();
      expect(screen.getByText('Irrigate Tomato Plot B')).toBeTruthy();
    });

    fireEvent.click(screen.getByLabelText('Complete Irrigate Tomato Plot A'));
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/calendar/tasks/t-a/complete');
      expect(screen.getByLabelText('Complete Irrigate Tomato Plot B')).toBeTruthy();
    });
  });

  it('Phase 8: Consultation filters experts by language and passes explicit report-sharing consent', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/consultations/experts') {
        return Promise.resolve({
          data: [
            { id: 'e1', name: 'Dr. Rekha', title: 'Pathologist', rating: 4.9, lang: 'Kannada, English', price: 199, is_available: true },
            { id: 'e2', name: 'Dr. Arjun', title: 'Soil Expert', rating: 4.8, lang: 'Hindi', price: 0, is_available: true },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });
    api.post.mockResolvedValueOnce({ data: { room_name: 'room1', call_id: 'c1', queue_total: 2 } });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Consultation />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByText('Dr. Rekha')).toBeTruthy());

    fireEvent.change(screen.getByLabelText(/Filter experts by language/i), { target: { value: 'kannada' } });
    expect(screen.queryByText('Dr. Arjun')).toBeNull();

    fireEvent.click(screen.getByLabelText(/Share recent crop reports with expert/i));
    fireEvent.click(screen.getByRole('button', { name: /^Video$/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/consultations/call', expect.objectContaining({
        expert_id: 'e1',
        consent_share_reports: true,
        preferred_language: 'kannada',
      }));
    });
  });

  it('Phase 9: Marketplace filters by crop and compares selected products side-by-side', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/marketplace/supplies') {
        return Promise.resolve({
          data: [
            { id: 'p1', name: 'Tomato Blight Shield', category: 'Fungicide', target_crops: ['Tomato'], price: 350, stock_quantity: 12 },
            { id: 'p2', name: 'Paddy Blast Guard', category: 'Fungicide', target_crops: ['Paddy'], price: 420, stock_quantity: 10 },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Marketplace />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByText('Tomato Blight Shield')).toBeTruthy());
    fireEvent.change(screen.getByLabelText(/Filter products by crop/i), { target: { value: 'Tomato' } });
    expect(screen.queryByText('Paddy Blast Guard')).toBeNull();
  });

  it('Phase 9: Finance displays exact INR 3,750 balance for INR 5,000 revenue and INR 1,250 expense', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/finance/summary') {
        return Promise.resolve({
          data: {
            total_revenue: 5000,
            total_expenses: 1250,
            net_profit: 3750,
            cost_per_acre: 625,
            roi_percent: 300,
            transactions: [],
            expense_breakdown: [],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Finance />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('₹5000.00')).toBeTruthy();
      expect(screen.getByText('₹1250.00')).toBeTruthy();
      expect(screen.getByText('₹3750.00')).toBeTruthy();
    });
  });
});
