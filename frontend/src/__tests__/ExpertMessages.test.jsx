import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import ExpertMessages from '../components/consultation/ExpertMessages';
import api from '../services/api';

vi.mock('../services/api', () => ({default: {get:vi.fn(), post:vi.fn()}}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });
describe('Expert inbox', () => {
  it('loads a message and retries a lost acknowledgement without duplicating a reply', async () => {
    const time = new Date().toISOString();
    api.get.mockResolvedValue({data:{version:1,messages:[{id:'old',role:'farmer',text:'Ragi',time}]}});
    api.post.mockResolvedValueOnce({data:{version:1}}).mockRejectedValueOnce(new Error('reset')).mockImplementation(async (_, msg) =>
      ({data:{...msg,id:'expert:' + msg.id,role:'expert',time}}));
    const inbox = { thread: {id:'abc',name:'Farmer'}, open:vi.fn() };
    render(<ExpertMessages inbox={inbox} role="expert"/>);
    await screen.findByText('Ragi');
    fireEvent.change(screen.getByLabelText('Message'), {target:{value:'Hello'}});
    fireEvent.click(screen.getByLabelText('Send message'));
    await screen.findByRole('alert');
    expect(screen.queryByText('Hello')).toBeNull();
    fireEvent.click(screen.getByLabelText('Send message'));
    await screen.findByText('Hello');
    expect(api.post.mock.calls[1]).toEqual(api.post.mock.calls[2]);
    fireEvent.click(screen.getByLabelText('Back to messages'));
    expect(inbox.open).toHaveBeenCalledWith(null);
  });
});

it('confirms forwarding to another conversation and never forwards a reply chain', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const inbox = { thread: {id:'first',name:'Specialist'}, open:vi.fn() };
  api.get.mockImplementation(async url => ({data:url.endsWith('/conversations')?
    [{id:'first',name:'Specialist'},{id:'next',name:'Another expert'}]:
    {version:1,messages:[{id:'farmer:1',role:'farmer',text:'Ragi',reply_to:'private',time:new Date().toISOString()}]}}));
  api.post.mockImplementation(async (_,body)=>({data:{id:'farmer:'+body.id}}));
  render(<ExpertMessages inbox={inbox} role="farmer"/>);
  fireEvent.click(await screen.findByLabelText('Message actions'));
  fireEvent.click(screen.getByText('Forward'));
  fireEvent.click(await screen.findByText('Another expert'));
  expect(api.post.mock.calls.some(([url])=>url.endsWith('/next'))).toBe(false);
  fireEvent.click(screen.getByText('Another expert'));
  expect(api.post).toHaveBeenCalledWith('/consultations/conversations/next',
    expect.objectContaining({text:'Ragi',reply_to:null,forwarded:true}),expect.anything());
  await screen.findByRole('alert');
  confirm.mockRestore();
});

it('keeps received advice read-only and requests a call only after confirmation', async () => {
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const onCall=vi.fn();
  const inbox={thread:{id:'another',name:'Specialist'},open:vi.fn()};
  api.get.mockResolvedValue({data:{version:1,messages:[{id:'expert:1',role:'expert',text:'Advice',time:new Date().toISOString()}]}});
  render(<ExpertMessages inbox={inbox} role="farmer" onCall={onCall}/>);
  fireEvent.click(await screen.findByLabelText('Message actions'));
  for (const name of ['Edit','Delete','Forward']) expect(screen.queryByText(name)).toBeNull();
  fireEvent.click(screen.getByLabelText('Voice call'));
  expect(onCall).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('Video call'));
  expect(onCall).toHaveBeenCalledWith(inbox.thread,'video');
  confirm.mockRestore();
});
