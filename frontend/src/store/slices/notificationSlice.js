import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import api from '../../services/api';

const initialState = {
  items: [],
  unreadCount: 0,
  importantCount: 0,
  total: 0,
  page: 1,
  hasMore: false,
  loading: false,
  error: null,
  connected: false,
  lastSyncedAt: null,
  bellPulseToken: 0,
  preferences: null,
};

export const fetchNotifications = createAsyncThunk(
  'notifications/fetch',
  async ({ tab = 'all', category = 'all', page = 1, limit = 20, append = false } = {}, { rejectWithValue }) => {
    try {
      const params = new URLSearchParams({ tab, page: String(page), limit: String(limit) });
      if (category && category !== 'all') params.set('category', category);
      const res = await api.get(`/notifications?${params.toString()}`);
      return { ...res.data, append };
    } catch (err) {
      return rejectWithValue(err?.response?.data?.detail || 'Failed to load notifications');
    }
  }
);

export const fetchMissedNotifications = createAsyncThunk(
  'notifications/fetchMissed',
  async (since, { rejectWithValue }) => {
    try {
      const qs = since ? `?since=${encodeURIComponent(since)}` : '';
      const res = await api.get(`/notifications/missed${qs}`);
      return res.data;
    } catch (err) {
      return rejectWithValue(err?.response?.data?.detail || 'Failed to sync notifications');
    }
  }
);

export const markNotificationRead = createAsyncThunk(
  'notifications/markRead',
  async (id, { rejectWithValue }) => {
    try {
      const res = await api.patch(`/notifications/${id}/read`);
      return res.data;
    } catch (err) {
      return rejectWithValue(err?.response?.data?.detail || 'Could not mark notification read');
    }
  }
);

export const markAllNotificationsRead = createAsyncThunk(
  'notifications/markAllRead',
  async (_, { rejectWithValue }) => {
    try {
      const res = await api.patch('/notifications/read-all');
      return res.data;
    } catch (err) {
      return rejectWithValue(err?.response?.data?.detail || 'Could not mark all read');
    }
  }
);

export const deleteNotification = createAsyncThunk(
  'notifications/deleteOne',
  async (id, { rejectWithValue }) => {
    try {
      const res = await api.delete(`/notifications/${id}`);
      return res.data;
    } catch (err) {
      return rejectWithValue(err?.response?.data?.detail || 'Could not delete notification');
    }
  }
);

export const clearReadNotifications = createAsyncThunk(
  'notifications/clearRead',
  async (_, { rejectWithValue }) => {
    try {
      const res = await api.delete('/notifications/clear-read');
      return res.data;
    } catch (err) {
      return rejectWithValue(err?.response?.data?.detail || 'Could not clear read notifications');
    }
  }
);

export const fetchNotificationPreferences = createAsyncThunk(
  'notifications/fetchPrefs',
  async (_, { rejectWithValue }) => {
    try {
      const res = await api.get('/notifications/preferences');
      return res.data?.preferences || null;
    } catch (err) {
      return rejectWithValue(err?.response?.data?.detail || 'Failed to load preferences');
    }
  }
);

export const saveNotificationPreferences = createAsyncThunk(
  'notifications/savePrefs',
  async (payload, { rejectWithValue }) => {
    try {
      const res = await api.put('/notifications/preferences', payload);
      return res.data?.preferences || payload;
    } catch (err) {
      return rejectWithValue(err?.response?.data?.detail || 'Failed to save preferences');
    }
  }
);

const dedupById = (list) => {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
};

const notificationSlice = createSlice({
  name: 'notifications',
  initialState,
  reducers: {
    setWsConnected(state, action) {
      state.connected = Boolean(action.payload);
    },
    pushLiveNotification(state, action) {
      const { notification, unread_count, important_count } = action.payload || {};
      if (notification?.id) {
        const already = state.items.some((n) => n.id === notification.id);
        state.items = dedupById([notification, ...state.items]);
        if (!already) state.bellPulseToken += 1;
      }
      if (typeof unread_count === 'number') state.unreadCount = unread_count;
      if (typeof important_count === 'number') state.importantCount = important_count;
      state.lastSyncedAt = new Date().toISOString();
    },
    applyRemoteRead(state, action) {
      const { id, unread_count, important_count } = action.payload || {};
      state.items = state.items.map((n) => (n.id === id ? { ...n, is_read: true } : n));
      if (typeof unread_count === 'number') state.unreadCount = unread_count;
      if (typeof important_count === 'number') state.importantCount = important_count;
    },
    applyRemoteReadAll(state) {
      state.items = state.items.map((n) => ({ ...n, is_read: true }));
      state.unreadCount = 0;
      state.importantCount = 0;
    },
    applyRemoteDelete(state, action) {
      const { id, unread_count, important_count } = action.payload || {};
      if (id) state.items = state.items.filter((n) => n.id !== id);
      if (typeof unread_count === 'number') state.unreadCount = unread_count;
      if (typeof important_count === 'number') state.importantCount = important_count;
    },
    applyRemoteClearRead(state, action) {
      const { unread_count, important_count } = action.payload || {};
      state.items = state.items.filter((n) => !n.is_read);
      if (typeof unread_count === 'number') state.unreadCount = unread_count;
      if (typeof important_count === 'number') state.importantCount = important_count;
    },
    resetNotifications() {
      return { ...initialState };
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchNotifications.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchNotifications.fulfilled, (state, action) => {
        state.loading = false;
        const { items = [], unread_count, important_count, total, page, has_more, append } = action.payload || {};
        state.items = append ? dedupById([...state.items, ...items]) : dedupById(items);
        if (typeof unread_count === 'number') state.unreadCount = unread_count;
        if (typeof important_count === 'number') state.importantCount = important_count;
        if (typeof total === 'number') state.total = total;
        if (typeof page === 'number') state.page = page;
        state.hasMore = Boolean(has_more);
        state.lastSyncedAt = new Date().toISOString();
      })
      .addCase(fetchNotifications.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || 'Failed to load notifications';
      })
      .addCase(fetchMissedNotifications.fulfilled, (state, action) => {
        const { items = [], unread_count, important_count } = action.payload || {};
        if (items.length > 0) {
          state.items = dedupById([...items, ...state.items]);
        }
        if (typeof unread_count === 'number') state.unreadCount = unread_count;
        if (typeof important_count === 'number') state.importantCount = important_count;
        state.lastSyncedAt = new Date().toISOString();
      })
      .addCase(markNotificationRead.fulfilled, (state, action) => {
        const { id, unread_count, important_count } = action.payload || {};
        state.items = state.items.map((n) => (n.id === id ? { ...n, is_read: true } : n));
        if (typeof unread_count === 'number') state.unreadCount = unread_count;
        if (typeof important_count === 'number') state.importantCount = important_count;
      })
      .addCase(markAllNotificationsRead.fulfilled, (state) => {
        state.items = state.items.map((n) => ({ ...n, is_read: true }));
        state.unreadCount = 0;
        state.importantCount = 0;
      })
      .addCase(deleteNotification.fulfilled, (state, action) => {
        const { id, unread_count, important_count } = action.payload || {};
        state.items = state.items.filter((n) => n.id !== id);
        if (typeof unread_count === 'number') state.unreadCount = unread_count;
        if (typeof important_count === 'number') state.importantCount = important_count;
      })
      .addCase(clearReadNotifications.fulfilled, (state, action) => {
        const { unread_count, important_count } = action.payload || {};
        state.items = state.items.filter((n) => !n.is_read);
        if (typeof unread_count === 'number') state.unreadCount = unread_count;
        if (typeof important_count === 'number') state.importantCount = important_count;
      })
      .addCase(fetchNotificationPreferences.fulfilled, (state, action) => {
        state.preferences = action.payload;
      })
      .addCase(saveNotificationPreferences.fulfilled, (state, action) => {
        state.preferences = action.payload;
      });
  },
});

export const {
  setWsConnected,
  pushLiveNotification,
  applyRemoteRead,
  applyRemoteReadAll,
  applyRemoteDelete,
  applyRemoteClearRead,
  resetNotifications,
} = notificationSlice.actions;

export default notificationSlice.reducer;
