import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import useLauncherPosition from '../hooks/useLauncherPosition';
import ListenButton from '../components/ui/ListenButton';
import { speakText, stopSpeaking } from '../utils/languageUtils';
vi.mock('../utils/languageUtils', () => ({speakText:vi.fn(), stopSpeaking:vi.fn()}));

it('keeps Mitra anchored above mobile navigation while controls scroll past', async () => {
  function Harness() {
    const ref = useRef(null);
    useLauncherPosition(ref, true);
    return (
      <>
        <main><button>Open report</button></main>
        <nav aria-label="Mobile Bottom Navigation" />
        <div><button ref={ref}>Mitra</button></div>
      </>
    );
  }
  const view = render(<Harness />);
  try {
    const bar = screen.getByRole('navigation');
    bar.getBoundingClientRect = () => ({
      width: 390, height: 72, top: window.innerHeight - 72, bottom: window.innerHeight,
    });
    const button = screen.getByText('Mitra');
    const measure = vi.spyOn(screen.getByText('Open report'), 'getBoundingClientRect');
    fireEvent.resize(window);
    await waitFor(() => {
      expect(button.parentElement.style.getPropertyValue('--mitra-bar-height')).toBe('72px');
    });
    fireEvent.scroll(window);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(measure).not.toHaveBeenCalled();
    expect(button.style.translate || '').toBe('');
  } finally {
    view.unmount();
  }
});

it('reads only when requested and stops on a language change', () => {
  const view = render(<ListenButton language="kn" text="ಸಲಹೆ"/>);
  expect(speakText).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('ಆಲಿಸಿ'));
  expect(speakText).toHaveBeenCalledWith('ಸಲಹೆ','kn',expect.any(Object));
  view.rerender(<ListenButton language="hi" text="सलाह"/>);
  expect(stopSpeaking).toHaveBeenCalled();
  expect(screen.getByText('सुनें')).toBeTruthy();
  view.unmount();
});

it('hides floating launcher when a modal dialog is open on mobile', async () => {
  const origWidth = window.innerWidth;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
  function Harness() {
    const ref = useRef(null);
    useLauncherPosition(ref, true);
    return (
      <>
        <div role="dialog" aria-modal="true" style={{ width: 300, height: 300 }}>Modal</div>
        <div>
          <button ref={ref} data-testid="launcher">Mitra</button>
        </div>
      </>
    );
  }
  const origGetRect = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = () => ({ width: 300, height: 200, top: 100, bottom: 300, left: 20, right: 320 });
  try {
    render(<Harness />);
    const btn = screen.getByTestId('launcher');
    await waitFor(() => {
      expect(btn.style.visibility).toBe('hidden');
      expect(btn.style.pointerEvents).toBe('none');
    });
  } finally {
    HTMLElement.prototype.getBoundingClientRect = origGetRect;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: origWidth });
  }
});
