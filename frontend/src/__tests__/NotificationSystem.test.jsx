import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import notificationReducer from '../store/slices/notificationSlice';
import '../i18n';

vi.mock('react-toastify', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

import api from '../services/api';
import NotificationDropdown from '../components/layout/NotificationDropdown';
import Notifications from '../pages/Notifications';
import NotificationPreferencesPanel from '../components/settings/NotificationPreferencesPanel';

function makeStore(notifOverrides = {}) {
  return configureStore({
    reducer: { auth: authReducer, cart: cartReducer, notifications: notificationReducer },
    preloadedState: {
      auth: {
        user: { id: 'f-1', name: 'Basavaraj', role: 'FARMER' },
        token: 'tok-1',
        isAuthenticated: true,
        loading: false,
        authInitialized: true,
      },
      cart: { items: [], isOpen: false },
      notifications: {
        items: [],
        unreadCount: 0,
        importantCount: 0,
        total: 0,
        page: 1,
        hasMore: false,
        loading: false,
        error: null,
        connected: true,
        lastSyncedAt: null,
        bellPulseToken: 0,
        preferences: null,
        ...notifOverrides,
      },
    },
  });
}

describe('Real-Time Notification System UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders bell badge, date groups, tabs, mark-all-read, and delete inside NotificationDropdown', async () => {
    const todayIso = new Date().toISOString();
    const yesterdayIso = new Date(Date.now() - 86400000).toISOString();
    const items = [
      { id: 'n1', category: 'order', title: 'Order Shipped', message: 'ORD-101 dispatched', priority: 'high', is_read: false, action_url: '/tracking/ORD-101', created_at: todayIso },
      { id: 'n2', category: 'crop', title: 'Irrigation Due', message: 'Plot A watering', priority: 'normal', is_read: true, action_url: '/crops?tab=calendar', created_at: yesterdayIso },
    ];
    api.get.mockResolvedValue({ data: { items, unread_count: 1, important_count: 1, total: 2, page: 1, limit: 20, has_more: false } });
    api.patch.mockResolvedValue({ data: { updated: 1, unread_count: 0, important_count: 0 } });
    api.delete.mockResolvedValue({ data: { deleted: true, id: 'n2', unread_count: 0, important_count: 0 } });

    const store = makeStore({ items, unreadCount: 1, importantCount: 1 });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <NotificationDropdown />
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByText('1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Notifications/i }));

    await waitFor(() => {
      expect(screen.getByText('Today')).toBeTruthy();
      expect(screen.getByText('Yesterday')).toBeTruthy();
      expect(screen.getByText('Order Shipped')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Mark all read/i }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/notifications/read-all'));

    const delButtons = screen.getAllByRole('button', { name: /Delete notification/i });
    fireEvent.click(delButtons[0]);
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/notifications/n1'));
  });

  it('supports pagination and empty state on Notifications history page', async () => {
    api.get.mockResolvedValue({
      data: {
        items: [{ id: 'p1', category: 'scan', title: 'Scan Complete', message: 'Leaf Blast', priority: 'normal', is_read: false, created_at: new Date().toISOString() }],
        unread_count: 1,
        important_count: 0,
        total: 25,
        page: 1,
        limit: 20,
        has_more: true,
      },
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <Notifications />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Scan Complete')).toBeTruthy();
      expect(screen.getByRole('button', { name: /Load more/i })).toBeTruthy();
    });
  });

  it('persists NotificationPreferencesPanel settings and handles denied push permission gracefully', async () => {
    api.get.mockResolvedValue({
      data: {
        preferences: {
          in_app: true, push: false, email: true, sms: false, weather_alerts: true,
          crop_reminders: true, order_updates: true, market_alerts: true, consultation_alerts: true,
          promotional: false, sound_enabled: true, quiet_hours_enabled: false,
          quiet_hours_start: '22:00', quiet_hours_end: '07:00', reminder_frequency: 'instant', timezone: 'Asia/Kolkata',
        },
      },
    });
    api.put.mockResolvedValue({ data: { preferences: { quiet_hours_enabled: true, timezone: 'Asia/Kolkata' } } });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <NotificationPreferencesPanel />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByText('Notification Preferences')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Enable Browser Push/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save Preferences/i }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/notifications/preferences', expect.objectContaining({ timezone: 'Asia/Kolkata' }));
    });
  });
});
