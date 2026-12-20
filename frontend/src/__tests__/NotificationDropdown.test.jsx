import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import notificationReducer from '../store/slices/notificationSlice';
import '../i18n';
import NotificationDropdown from '../components/layout/NotificationDropdown';
import { MemoryRouter } from 'react-router-dom';

const makeStore = () =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer, notifications: notificationReducer },
  });

describe('NotificationDropdown Component', () => {
  it('renders notification bell button', () => {
    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <NotificationDropdown />
        </MemoryRouter>
      </Provider>
    );

    const button = screen.getByRole('button');
    expect(button).toBeTruthy();
  });

  it('toggles dropdown when clicked', () => {
    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <NotificationDropdown />
        </MemoryRouter>
      </Provider>
    );

    const button = screen.getByRole('button');
    fireEvent.click(button);

    expect(screen.getByText(/Notifications/i)).toBeTruthy();
  });
});
