import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ExpertMessages from '../components/consultation/ExpertMessages';
import api from '../services/api';

vi.mock('../services/api', () => ({default: {get:vi.fn(), post:vi.fn()}}));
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
