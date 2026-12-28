import React, {createRef} from 'react';
import {afterEach, expect, it, vi} from 'vitest';
import {render, cleanup, screen, fireEvent} from '@testing-library/react';
import {CallSurface, IncomingCall, SelfView} from '../components/consultation/CallSurface';

afterEach(cleanup);

it('preserves media and restores page scrolling when minimized', () => {
  const root = createRef();
  const previous = document.body.style.overflow;
  const call = compact => <CallSurface root={root} compact={compact}><video /></CallSurface>;
  const view = render(call(false));
  const video = screen.getByRole('dialog').querySelector('video');
  expect(document.body.style.overflow).toBe('hidden');
  view.rerender(call(true));
  expect(screen.getByRole('region').querySelector('video')).toBe(video);
  expect(document.body.style.overflow).toBe(previous);
  view.rerender(call(false));
  expect(screen.getByRole('dialog').querySelector('video')).toBe(video);
  view.unmount();
  expect(document.body.style.overflow).toBe(previous);
});

it('clamps keyboard movement and resets the preview in waiting mode', () => {
  const view = render(<SelfView draggable />);
  const preview = screen.getByLabelText(/Your video/);
  fireEvent.keyDown(preview, {key:'ArrowRight'});
  expect(preview.style.transform).toContain('-100%');
  fireEvent.keyDown(preview, {key:'ArrowLeft'});
  expect(preview.style.transform).toBe('translate(0%, 0%)');
  view.rerender(<SelfView draggable={false} />);
  expect(preview.style.transform).toBe('');
});

it('blocks repeat accepts and lets the expert retry a failed request', async () => {
  const call = {id:'a', farmerName:'Ravi', callType:'audio'};
  const accept = vi.fn().mockRejectedValue(new Error('offline'));
  render(<IncomingCall call={call} queue={[call]} accept={accept} />);
  const button = screen.getByRole('button', {name:/Accept Consultation/});
  fireEvent.click(button);
  fireEvent.click(button);
  expect(accept).toHaveBeenCalledTimes(1);
  expect(accept).toHaveBeenCalledWith('a');
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(button.disabled).toBe(false);
});
