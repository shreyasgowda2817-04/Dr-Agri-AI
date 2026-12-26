import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { launcherOffset } from '../hooks/useLauncherPosition';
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
