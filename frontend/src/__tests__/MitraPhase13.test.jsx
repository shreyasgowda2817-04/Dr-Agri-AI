import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import FarmBriefing, { BriefingButtons } from '../components/chat/FarmBriefing';
import MitraProactiveSettings from '../components/chat/MitraProactiveSettings';
import api from '../services/api';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() } }));
const lang = s => s.split('|')[0];

describe('Mitra Phase 13', () => {
  beforeEach(() => vi.clearAllMocks());
  it('uses an exact localized briefing command rather than a navigation shortcut', () => {
    const ask = vi.fn();
    render(<BriefingButtons language="kn" onAsk={ask} />);
    fireEvent.click(screen.getByRole('button', { name: 'ಇಂದಿನ ಕೃಷಿ ಸಾರಾಂಶ' }));
    expect(ask).toHaveBeenCalledWith('ಇಂದಿನ ಕೃಷಿ ಸಾರಾಂಶ');
  });
  it('does not show a made-up price for missing verified market data', () => {
    render(<FarmBriefing lang={lang} data={{ kind: 'market', as_of: '2026-12-26T05:00:00Z',
      records: [{ id: 'watch', crop: 'Tomato', market: 'Mandi', target: 100, quote: null }] }} />);
    expect(screen.getByText('No verified rate reported today.')).toBeTruthy();
  });
  it('does not show success unless opt-in is confirmed by the backend', async () => {
    api.get.mockResolvedValue({ data: { preferences: { mitra_proactive: false } } });
    api.put.mockRejectedValue(new Error('offline'));
    render(<MitraProactiveSettings language="en" />);
    const input = screen.getByRole('checkbox');
    await waitFor(() => expect(input.disabled).toBe(false));
    fireEvent.click(input);
    await screen.findByRole('alert');
    expect(input.checked).toBe(false);
    expect(api.put).toHaveBeenCalledWith('/notifications/preferences', { mitra_proactive: true });
  });
});
