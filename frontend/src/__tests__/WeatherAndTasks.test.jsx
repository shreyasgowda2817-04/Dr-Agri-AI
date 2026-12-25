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
import PremiumWeatherWidget from '../components/weather/PremiumWeatherWidget';
import Calendar from '../pages/Calendar';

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
        user: { id: 'f1', name: 'Basavaraj', role: 'FARMER', location: 'Mandya', preferred_language: 'en' },
        token: 'tok',
        isAuthenticated: true,
        isInitializing: false,
      },
    },
  });

const buildSampleWeather = ({ rain = 10, wind = 8 } = {}) => {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const hourlyTimes = Array.from({ length: 12 }, (_, idx) => {
    const hr = 6 + idx;
    return `${todayIso}T${String(hr).padStart(2, '0')}:00`;
  });

  return {
    location_name: 'Mandya Plot A',
    source: 'Open-Meteo',
    fetched_at: now.toISOString(),
    is_stale: false,
    current: {
      temperature_2m: 28,
      relative_humidity_2m: 58,
      apparent_temperature: 29,
      wind_speed_10m: wind,
      weather_code: rain > 50 ? 63 : 1,
      is_day: 1,
      precipitation: rain > 50 ? 2 : 0,
    },
    hourly: {
      time: hourlyTimes,
      temperature_2m: hourlyTimes.map((_, i) => 22 + i),
      precipitation_probability: hourlyTimes.map(() => rain),
      weather_code: hourlyTimes.map(() => (rain > 50 ? 63 : 1)),
      wind_speed_10m: hourlyTimes.map((_, i) => (i < 3 ? wind : 20)),
    },
    daily: {
      time: [todayIso, '2026-12-20', '2026-12-21'],
      weather_code: [1, 0, 61],
      temperature_2m_min: [18, 22, 16],
      temperature_2m_max: [30, 26, 34],
      precipitation_probability_max: [rain, 10, 75],
      uv_index_max: [7.2, 7.5, 4.1],
    },
  };
};

describe('Weather Widget & Daily Farming Tasks', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('computes real proportional 7-day temp range bars, spray window, plot switcher, and city search', () => {
    const onSelectPlot = vi.fn();
    const onSelectCity = vi.fn();
    const onRefresh = vi.fn();
    const weather = buildSampleWeather({ rain: 10, wind: 8 });

    render(
      <PremiumWeatherWidget
        weather={weather}
        locationName="Mandya"
        farms={[
          { id: 'p1', name: 'North Plot', location_name: 'Maddur' },
          { id: 'p2', name: 'River Plot', location_name: 'Srirangapatna' },
        ]}
        selectedPlotId=""
        onSelectPlot={onSelectPlot}
        onSelectCity={onSelectCity}
        onRefresh={onRefresh}
      />
    );

    // Proportional bars differ across days (Day 1 min 22..max 26 has larger left offset than Day 2 min 16..max 34)
    const barDay1 = screen.getByTestId('temp-range-bar-1');
    const barDay2 = screen.getByTestId('temp-range-bar-2');
    expect(barDay1.style.left).not.toBe(barDay2.style.left);

    // Both Spray Window card and coordinated Farm Advisory show aligned 6 AM - 9 AM window
    expect(screen.getAllByText(/6 AM – 9 AM/i).length).toBeGreaterThanOrEqual(2);

    // Plot selection triggers handler
    fireEvent.change(screen.getByLabelText(/Select plot weather/i), { target: { value: 'p2' } });
    expect(onSelectPlot).toHaveBeenCalledWith('p2');

    // Manual village/city search submits
    fireEvent.change(screen.getByLabelText(/Search village or town weather/i), { target: { value: 'Hubballi' } });
    fireEvent.click(screen.getByRole('button', { name: /^Update$/i }));
    expect(onSelectCity).toHaveBeenCalledWith('Hubballi');
  });

  it('warns farmers to avoid spraying during storm/high wind and localizes into Kannada', async () => {
    await i18n.changeLanguage('kn');
    const stormWeather = buildSampleWeather({ rain: 85, wind: 24 });

    render(<PremiumWeatherWidget weather={stormWeather} locationName="Mandya" />);

    expect(screen.getByText(/ಇಂದು ಸಿಂಪಡಣೆ ಬೇಡ/i)).toBeTruthy();
    expect(screen.getByText(/ಗಂಟೆಯ ಹವಾಮಾನ ಮತ್ತು ಮಳೆ ಸಾಧ್ಯತೆ/i)).toBeTruthy();
  });

  it('fetches include_completed=true, shows overdue/today KPI counts, snoozes, undoes completion, and runs AI shift', async () => {
    const yesterdayIso = new Date(Date.now() - 86400000).toISOString();
    const todayIso = new Date().toISOString();

    const tasks = [
      {
        id: 't1',
        crop_id: 'c1',
        farm_id: 'p1',
        task_type: 'Water',
        title: 'Irrigate Paddy Nursery',
        scheduled_date: yesterdayIso,
        is_completed: false,
        ai_adjusted: false,
        priority: 'high',
        recurrence: 'daily',
      },
      {
        id: 't2',
        crop_id: 'c1',
        farm_id: 'p1',
        task_type: 'Spray',
        title: 'Neem Spray Plot A',
        scheduled_date: todayIso,
        is_completed: true,
        ai_adjusted: false,
        priority: 'normal',
        recurrence: 'none',
      },
    ];

    api.get.mockImplementation((url) => {
      if (url === '/calendar/tasks') return Promise.resolve({ data: tasks });
      if (url === '/farms') return Promise.resolve({ data: [{ id: 'p1', name: 'Paddy Plot' }] });
      if (url === '/crops') return Promise.resolve({ data: [{ id: 'c1', crop_name: 'Paddy', farm_id: 'p1' }] });
      if (url.startsWith('/weather')) {
        return Promise.resolve({
          data: {
            location_name: 'Paddy Plot',
            temperature: 29,
            rain_probability: 15,
            weather_condition: 'Clear Sky',
            wind_speed: 2.1,
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
    api.put.mockResolvedValue({ data: { id: 't2', is_completed: false } });
    api.post.mockResolvedValue({ data: { message: 'Shifted', tasks_shifted: 1 } });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Calendar embedded viewMode="tasks" />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Irrigate Paddy Nursery')).toBeTruthy();
    });

    // Verifies include_completed=true was sent so completed tasks stay persisted
    expect(api.get).toHaveBeenCalledWith('/calendar/tasks', {
      params: expect.objectContaining({ include_completed: true }),
    });

    // Shows live weather readiness banner & high priority badge
    expect(screen.getByText(/Clear Sky/i)).toBeTruthy();
    expect(screen.getByText(/High Priority/i)).toBeTruthy();

    // Snooze +1 Day triggers PUT /calendar/tasks/t1
    fireEvent.click(screen.getByRole('button', { name: /\+1 Day/i }));
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/calendar/tasks/t1', expect.objectContaining({ scheduled_date: expect.any(String) }));
    });

    // Filter to Done -> completed task t2 appears -> click Undo
    fireEvent.click(screen.getByRole('button', { name: /^Done$/i }));
    await waitFor(() => {
      expect(screen.getByText('Neem Spray Plot A')).toBeTruthy();
    });
    fireEvent.click(screen.getByLabelText('Undo Neem Spray Plot A'));
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/calendar/tasks/t2', { is_completed: false });
    });

    // Trigger AI Schedule & Weather Shift
    fireEvent.click(screen.getByRole('button', { name: /AI Schedule & Weather Shift/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/calendar/predict');
    });
  });
});
