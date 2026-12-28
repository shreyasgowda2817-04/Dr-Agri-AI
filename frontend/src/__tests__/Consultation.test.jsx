import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import authReducer, { setUser } from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import Consultation from '../pages/Consultation';
import api from '../services/api';
import { toast } from 'react-toastify';
import '../i18n';

// Mock API
vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

// Mock react-toastify
vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

describe('Consultation Component (Farmer Portal)', () => {
  let store;

  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, '', '/consult');

    store = configureStore({
      reducer: {
        auth: authReducer,
        cart: cartReducer,
      },
      preloadedState: {
        auth: {
          isAuthenticated: true,
          user: {
            id: 'farmer-123',
            name: 'Farmer Ramesh',
            role: 'FARMER',
          },
        },
        cart: {
          items: [],
          isOpen: false,
        },
      },
    });

    api.get.mockImplementation((url) => {
      if (url === '/consultations/experts') {
        return Promise.resolve({
          data: [
            {
              id: 'exp-1',
              name: 'Dr. Swaminathan',
              title: 'Chief Agronomist',
              rating: 4.9,
              is_available: true,
              price: 0,
              verified: true,
              lang: 'Hindi, English, Kannada',
              img: 'https://example.com/expert.jpg',
            },
          ],
        });
      }
      if (url === '/consultations/prescriptions') {
        return Promise.resolve({
          data: [
            {
              _id: 'rx-1',
              diagnosis: 'Tomato Early Blight',
              notes: 'Spray copper fungicide weekly',
              created_at: new Date().toISOString(),
              prescribed_products: ['prod-fungicide-1'],
            },
          ],
        });
      }
      if (url === '/marketplace/supplies') {
        return Promise.resolve({
          data: [
            {
              id: 'prod-fungicide-1',
              name: 'Organic Copper Fungicide',
              price: 450,
              stock_quantity: 20,
              image_url: '',
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });
  });

  it.each(['FARMER', 'SELLER', 'NURSERY_MANAGER'])('renders available experts and own prescriptions for %s', async (role) => {
    store.dispatch(setUser({...store.getState().auth.user, role}));
    render(
      <Provider store={store}>
        <Consultation />
      </Provider>
    );

    // Should load and display the expert
    await waitFor(() => {
      expect(screen.getByText('Dr. Swaminathan')).toBeTruthy();
      expect(screen.getByText('Chief Agronomist')).toBeTruthy();
    });

    // Should display the prescription
    await waitFor(() => {
      expect(screen.getByText('Tomato Early Blight')).toBeTruthy();
      expect(screen.getByText('"Spray copper fungicide weekly"')).toBeTruthy();
      expect(screen.getByText('Organic Copper Fungicide')).toBeTruthy();
    });
  });

  it.each(['FARMER', 'SELLER', 'NURSERY_MANAGER'])('initiates a video call as %s and renders the WebRTC room', async (role) => {
    store.dispatch(setUser({...store.getState().auth.user, role}));
    api.post.mockResolvedValueOnce({
      data: {
        room_name: 'dragriaiexp1farmer123timestamp',
        call_id: 'call-999',
      },
    });

    render(
      <Provider store={store}>
        <Consultation />
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Dr. Swaminathan')).toBeTruthy();
    });

    // Find and click the Video call button
    const videoButton = screen.getByRole('button', { name: /^video$/i });
    fireEvent.click(videoButton);

    expect(api.post).toHaveBeenCalledWith('/consultations/call', expect.objectContaining({
      expert_id: 'exp-1', call_type: 'video', dispatch_queue: false, max_fee: 0,
    }));

    // Active call screen with Jitsi should be rendered
    await waitFor(() => {
      expect(screen.getByTestId('jitsi-meeting-mock')).toBeTruthy();
      expect(screen.getByTestId('jitsi-room-name').textContent).toBe('dragriaiexp1farmer123timestamp');
      expect(screen.getByTestId('jitsi-user-name').textContent).toBe('Farmer Ramesh');
    });
  });

  it('does not enter a room when the server rejects a consultation', async () => {
    api.post.mockRejectedValueOnce({response:{data:{detail:'No available expert'}}});
    render(<Provider store={store}><Consultation /></Provider>);
    await waitFor(() => expect(screen.getByText('Dr. Swaminathan')).toBeTruthy());
    fireEvent.click(screen.getByRole('button',{name:/^video$/i}));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(screen.queryByTestId('jitsi-meeting-mock')).toBeNull();
  });

  it('allows farmer to fulfill prescription into shopping cart', async () => {
    render(
      <Provider store={store}>
        <Consultation />
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Tomato Early Blight')).toBeTruthy();
    });

    const fulfillButton = screen.getByRole('button', { name: /fulfill prescription/i });
    fireEvent.click(fulfillButton);

    const currentCartState = store.getState().cart;
    expect(currentCartState.items.length).toBe(1);
    expect(currentCartState.items[0].id).toBe('prod-fungicide-1');
    expect(currentCartState.isOpen).toBe(true);
  });

  it.each([
    ['AGRONOMY_EXPERT', {}, '/expert-dashboard'],
    ['ADMIN', {}, '/admin'],
    ['SUPER_ADMIN', {}, '/admin'],
    ['DELIVERY_PARTNER', {}, null],
    ['FARMER', { is_guest: true }, null],
    ['SELLER', { is_guest: true }, null],
    ['NURSERY_MANAGER', { is_guest: true }, null],
    ['SELLER', { is_active: false }, null],
    ['NURSERY_MANAGER', { is_active: false }, null],
    ['ADVERTISER', {}, null],
    ['FARMER', { is_active: false }, null],
    [null, null, '/login'],
  ])('does not send farmer API requests for %s (%j)', async (role, flags, dashboard) => {
    store.dispatch(setUser(role ? { id: 'other', role, ...flags } : null));
    render(<Provider store={store}><Consultation /></Provider>);
    await screen.findByText('Dr. Swaminathan');
    expect(screen.getByText('Farmer or seller account required to request a consultation')).toBeTruthy();
    expect(api.get.mock.calls.map(([url]) => url)).toEqual(['/consultations/experts']);
    for (const name of ['Voice', 'Video', 'Message expert', 'Schedule Appointment']) {
      const button = screen.getByRole('button', {name});
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.queryByText('Tomato Early Blight')).toBeNull();
    expect(screen.queryByText('Consultation History')).toBeNull();
    expect(screen.queryByText('Find a free expert (chat)')).toBeNull();
    if (dashboard) expect(screen.getByRole('link').getAttribute('href')).toBe(dashboard);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each(['Farmer account required', 'Farmer or seller account required'])('shows a single persistent role warning for %s', async (detail) => {
    const original = api.get.getMockImplementation();
    const denial = { response: { status: 403, data: { detail } } };
    api.get.mockImplementation(url => ['/consultations/prescriptions', '/consultations/my-history'].includes(url)
      ? Promise.reject(denial) : original(url));
    render(<Provider store={store}><Consultation /></Provider>);
    await screen.findByText('Dr. Swaminathan');
    await screen.findByText('Your server session does not allow consultations. Sign out and sign in again. Contact support if the problem continues.');
    expect(screen.getAllByText('Farmer or seller account required to request a consultation')).toHaveLength(1);
    expect(screen.getByRole('button', {name: 'Video'}).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', {name: 'Video'}));
    expect(api.post).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByText('Tomato Early Blight')).toBeNull();
  });

  it('stops further attempts when a farmer-only call returns a role error', async () => {
    api.post.mockRejectedValueOnce({ response: {status: 403, data: {detail: 'Farmer account required'}} });
    render(<Provider store={store}><Consultation /></Provider>);
    await screen.findByText('Dr. Swaminathan');
    fireEvent.click(screen.getByRole('button', {name: 'Video'}));
    await screen.findByText('Your server session does not allow consultations. Sign out and sign in again. Contact support if the problem continues.');
    const button = screen.getByRole('button', {name: 'Video'});
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.get.mock.calls.filter(([url]) => url === '/consultations/my-active-call')).toHaveLength(1);
    expect(screen.queryByTestId('jitsi-meeting-mock')).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('clears private farmer records immediately after switching to an expert account', async () => {
    render(<Provider store={store}><Consultation /></Provider>);
    await screen.findByText('Tomato Early Blight');
    api.get.mockClear();
    act(() => store.dispatch(setUser({ id: 'expert-1', role: 'AGRONOMY_EXPERT' })));
    await screen.findByText('Dr. Swaminathan');
    expect(screen.queryByText('Tomato Early Blight')).toBeNull();
    expect(screen.getByRole('link', {name: 'Open Expert Dashboard'})).toBeTruthy();
    expect(api.get.mock.calls.map(([url]) => url)).toEqual(['/consultations/experts']);
  });


  it('keeps farmer-only deep links read-only for an expert account', async () => {
    const previousUrl = window.location.href;
    window.history.replaceState({}, '', '?tab=appointments');
    try {
      store.dispatch(setUser({ id: 'expert-1', role: 'AGRONOMY_EXPERT' }));
      render(<Provider store={store}><Consultation /></Provider>);
      await screen.findByText('Dr. Swaminathan');
      expect(screen.queryByText('Scheduled Appointments')).toBeNull();
      expect(api.get.mock.calls.map(([url]) => url)).toEqual(['/consultations/experts']);
    } finally {
      window.history.replaceState({}, '', previousUrl);
    }
  });

  it.each(['FARMER', 'SELLER', 'NURSERY_MANAGER'])('allows %s to book a server-confirmed appointment', async (role) => {
    store.dispatch(setUser({...store.getState().auth.user, role}));
    const original = api.get.getMockImplementation();
    const scheduledTime = '2027-01-01T08:30:00Z';
    api.get.mockImplementation(url => url === '/consultations/experts/exp-1/slots'
      ? Promise.resolve({data: {slots: [scheduledTime]}}) : original(url));
    api.post.mockResolvedValueOnce({data: {scheduled_time: scheduledTime}});
    render(<Provider store={store}><Consultation /></Provider>);
    await screen.findByText('Dr. Swaminathan');
    fireEvent.click(screen.getByRole('button', {name: 'Schedule Appointment'}));
    const option = await screen.findByRole('option', {name: new Date(scheduledTime).toLocaleString()});
    fireEvent.change(option.parentElement, {target: {value: scheduledTime}});
    fireEvent.click(screen.getByRole('button', {name: 'Confirm Slot'}));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Appointment booked. No payment collected.'));
    expect(api.post).toHaveBeenCalledWith('/consultations/book', expect.objectContaining({expert_id: 'exp-1', scheduled_time: scheduledTime}));
  });

  it.each(['SELLER', 'NURSERY_MANAGER'])('requests free expert text chat without altering the %s account role', async (role) => {
    store.dispatch(setUser({...store.getState().auth.user, role}));
    api.post.mockResolvedValueOnce({data: {id: 'confirmed-thread', name: 'Specialist'}});
    render(<Provider store={store}><Consultation /></Provider>);
    await screen.findByText('Dr. Swaminathan');
    fireEvent.change(screen.getByRole('textbox', {name: 'Crop or topic'}), {target: {value: 'Ragi'}});
    fireEvent.click(screen.getByRole('button', {name: 'Find a free expert (chat)'}));
    expect(api.post).toHaveBeenCalledWith('/consultations/conversations', expect.objectContaining({expert_id: 'auto', crop_issue: 'Ragi'}));
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('farmer_id');
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('role');
    expect(store.getState().auth.user.role).toBe(role);
    expect((await screen.findByLabelText('Message')).value).toBe('Ragi');
    expect(screen.queryByTestId('jitsi-meeting-mock')).toBeNull();
  });

  it.each([['Free voice call','audio'],['Free video call','video']])('enforces zero cost and consent defaults for %s', async (label,type)=>{
    api.post.mockRejectedValueOnce({response:{status:409,data:{detail:'No free experts'}}});
    render(<Provider store={store}><Consultation /></Provider>);
    await screen.findByText('Dr. Swaminathan');
    fireEvent.change(screen.getByLabelText('Crop or topic'),{target:{value:'ರಾಗಿ'}});
    fireEvent.change(screen.getByLabelText('Filter experts by language'),{target:{value:'kannada'}});
    fireEvent.click(screen.getByRole('button',{name:label}));
    await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/consultations/call',expect.objectContaining({
      expert_id:'auto', max_fee:0, dispatch_queue:true, call_type:type, crop_issue:'ರಾಗಿ',
      preferred_language:'kannada', consent_share_reports:false,
    })));
    expect(screen.queryByTestId('jitsi-meeting-mock')).toBeNull();
  });

  it('refreshes a taken slot without submitting a replacement',async()=>{
    const original = api.get.getMockImplementation();
    const slots = ['2030-06-01T08:30:00Z','2030-06-02T09:00:00Z'];
    let index = 0;
    api.get.mockImplementation(url=>url.endsWith('/slots') ? Promise.resolve({data:{slots:[slots[index++]]}}) : original(url));
    api.post.mockRejectedValueOnce({response:{status:409}});
    render(<Provider store={store}><Consultation /></Provider>);
    fireEvent.click(await screen.findByText('Schedule Appointment'));
    const select=await screen.findByLabelText('All available times');
    fireEvent.change(select,{target:{value:slots[0]}});
    fireEvent.click(screen.getByText('Confirm Slot'));
    await screen.findByRole('option',{name:new Date(slots[1]).toLocaleString()});
    expect(screen.getByText('Confirm Slot').disabled).toBe(true);
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});
