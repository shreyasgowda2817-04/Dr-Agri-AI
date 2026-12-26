import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import useLauncherPosition, { launcherOffset } from '../hooks/useLauncherPosition';
import ListenButton from '../components/ui/ListenButton';
import { speakText, stopSpeaking } from '../utils/languageUtils';
vi.mock('../utils/languageUtils', () => ({speakText:vi.fn(), stopSpeaking:vi.fn()}));

it('moves away from right controls and lifts above a full-width action', () => {
  const control = {top:650,bottom:695,left:265,right:350};
  expect(launcherOffset(348,704,56,360,[control])[0]).toBe(-280);
  expect(launcherOffset(348,704,56,360,[{...control,left:10}])[1]).toBe(-60);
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
