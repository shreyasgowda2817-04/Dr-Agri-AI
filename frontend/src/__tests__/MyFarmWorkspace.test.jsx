import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import CropManager from '../pages/CropManager';
import FarmManager from '../pages/FarmManager';
import PageTabBar from '../components/ui/PageTabBar';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    patch: vi.fn().mockResolvedValue({ data: {} }),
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

describe('My Farm Workspace (/crops) Improvements', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('computes real KPI totals from plots & crops and supports search + stage filtering + ISO edit dates', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/farms') {
        return Promise.resolve({
          data: [
            { id: 'f1', name: 'North Field', area_acres: 4.5, crop: 'Paddy', status: 'Active' },
            { id: 'f2', name: 'East Garden', area_acres: 2.0, crop: 'Tomato', status: 'Active' },
          ],
        });
      }
      if (url.startsWith('/crops')) {
        return Promise.resolve({
          data: [
            {
              id: 'c1',
              farm_id: 'f1',
              crop_name: 'Paddy',
              variety: 'Pusa Basmati',
              crop_stage: 'Flowering',
              planting_date: '2026-08-10T00:00:00+00:00',
              expected_harvest_date: '2027-01-20T00:00:00+00:00',
              area_acres: 3.0,
              is_active: true,
              images: [],
            },
            {
              id: 'c2',
              farm_id: 'f2',
              crop_name: 'Tomato',
              variety: 'Arka Rakshak',
              crop_stage: 'Seedling',
              planting_date: '2026-12-01T00:00:00+00:00',
              expected_harvest_date: '2026-11-10T00:00:00+00:00',
              is_harvest_overdue: true,
              days_overdue: 12,
              needs_stage_reconciliation: true,
              area_acres: 1.5,
              is_active: true,
              images: [],
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={['/crops']}>
        <CropManager />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Paddy')).toBeTruthy();
      expect(screen.getByText('Tomato')).toBeTruthy();
    });

    // Total Land = 4.5 + 2.0 = 6.5 ac
    expect(screen.getByText(/6\.5/)).toBeTruthy();

    // Search filter narrows cards immediately
    fireEvent.change(screen.getByLabelText('Search crops'), { target: { value: 'basmati' } });
    expect(screen.getByText('Paddy')).toBeTruthy();
    expect(screen.queryByText('Tomato')).toBeNull();

    // Clear search and test stage filter
    fireEvent.change(screen.getByLabelText('Search crops'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Filter by growth stage'), { target: { value: 'ATTENTION' } });
    expect(screen.getByText('Tomato')).toBeTruthy();
    expect(screen.queryByText('Paddy')).toBeNull();

    // Opening Edit Crop preserves clean YYYY-MM-DD value for date inputs
    fireEvent.change(screen.getByLabelText('Filter by growth stage'), { target: { value: 'ALL' } });
    const editButtons = screen.getAllByRole('button', { name: /Edit/i });
    fireEvent.click(editButtons[0]);
    const dateInputs = document.querySelectorAll('input[type="date"]');
    expect(dateInputs[0].value).toBe('2026-08-10');
    expect(dateInputs[1].value).toBe('2027-01-20');
  });

  it('guides farmers to create a Farm Plot when none exist inside empty state and Register Crop modal', async () => {
    api.get.mockResolvedValue({ data: [] });

    render(
      <MemoryRouter initialEntries={['/crops']}>
        <CropManager />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Add Your First Farm Plot/i })).toBeTruthy();
    });

    // Open Register Crop modal with 0 plots -> shows shortcut to Farm Plots
    fireEvent.click(screen.getByRole('button', { name: /Register Crop/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Go to Farm Plots/i })).toBeTruthy();
    });
  });

  it('PageTabBar uses mobile 2-column grid for 4+ tabs and respects custom ariaLabel', () => {
    render(
      <PageTabBar
        ariaLabel="My Farm sections"
        tabs={[
          { id: 'crops', label: 'Registered Crops' },
          { id: 'plots', label: 'Farm Plots' },
          { id: 'tasks', label: 'Daily Tasks' },
          { id: 'finance', label: 'Farm Finance' },
        ]}
        activeTab="crops"
        onChange={() => {}}
      />
    );
    const tablist = screen.getByRole('tablist', { name: 'My Farm sections' });
    expect(tablist.className).toContain('grid-cols-2');
    expect(tablist.className).not.toContain('overflow-x-auto');
  });

  it('FarmManager renders embedded <h2> heading, mobile switcher, and persisted Satellite/Map/Hybrid layer toggle', async () => {
    localStorage.clear();
    api.get.mockResolvedValueOnce({ data: [] });

    render(
      <MemoryRouter>
        <FarmManager embedded />
      </MemoryRouter>
    );

    await waitFor(() => {
      const heading = screen.getByRole('heading', { name: /Farm Plots/i });
      expect(heading.tagName).toBe('H2');
    });
    expect(screen.getByRole('button', { name: /Plot List/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Map View/i })).toBeTruthy();

    const satBtn = screen.getByRole('button', { name: /Satellite/i });
    const mapBtn = screen.getByRole('button', { name: /^Map$/i });
    const hybridBtn = screen.getByRole('button', { name: /Hybrid/i });
    expect(satBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(hybridBtn);
    expect(hybridBtn.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('dr_agri_plot_map_layer')).toBe('hybrid');

    fireEvent.click(mapBtn);
    expect(mapBtn.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('dr_agri_plot_map_layer')).toBe('street');
  });

  it('FarmManager does not mount MapContainer while Plot List is active on 390px mobile and switches cleanly to Map View', async () => {
    const origWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    api.get.mockResolvedValueOnce({ data: [] });

    try {
      render(
        <MemoryRouter>
          <FarmManager embedded />
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Plot List/i })).toBeTruthy();
      });
      // MapContainer is hidden on initial mobile Plot List view so Leaflet never projects 0x0 NaN bounds
      expect(screen.queryByRole('group', { name: 'Map view mode' })).toBeTruthy();
      expect(document.querySelector('.leaflet-container')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /Map View/i }));
      expect(document.querySelector('.leaflet-container')).toBeTruthy();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origWidth });
    }
  });
});
