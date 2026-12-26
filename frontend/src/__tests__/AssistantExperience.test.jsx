import React from 'react';
import { it, expect, vi, afterEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import api from '../services/api';
import { Cards, QuickActionButton } from '../components/chat/Cards';
import { MarkdownRenderer } from '../components/chat/MarkdownRenderer';
import {
  plainText,
  locale,
  readReply,
  hydrate,
  translate,
} from '../components/chat/actions';
vi.mock('../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn() },
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it('formats old bullet lists, GFM tables and multilingual replies safely', () => {
  const text =
    '### Health\n\n• **Direct Support:** ಕೇಳಿ\n• *सहायता*\n\n1. Check\n2. Review\n\n|A|B|\n|---|---|\n|₹50|3 × 4|\n\n[unsafe](javascript:alert) [safe](https://example.org)\n\n<script>x</script> ![x](https://evil.invalid/t)';
  const { container } = render(<MarkdownRenderer content={text} />);
  expect(container.querySelector('strong').textContent).toBe('Direct Support:');
  expect(container.querySelectorAll('li')).toHaveLength(4);
  expect(container.querySelector('table')).toBeTruthy();
  expect(container.querySelectorAll('a')).toHaveLength(1);
  expect(container.querySelector('img,script')).toBeNull();
  expect(container.textContent).not.toContain('**');
  expect(plainText('**Crop**: 3 × 5')).toBe('Crop: 3 × 5');
});
it('withholds incomplete markdown and arbitrary navigation', () => {
  const { container } = render(
    <MemoryRouter>
      <MarkdownRenderer
        pending
        content={'A complete line\n**still streaming'}
      />
      <QuickActionButton action="javascript:alert" lang={translate('en')} />
    </MemoryRouter>,
  );
  expect(container.textContent).toBe('A complete line');
  expect(container.querySelector('a')).toBeNull();
});
it('recognizes native and mixed queries', () => {
  expect(locale('ನನ್ನ ಆರ್ಡರ್', 'en')).toBe('kn-IN');
  expect(locale('Nanna tomato gida yellow agide', 'en')).toBe('kn-IN');
  expect(locale('meri fasal', 'en')).toBe('hi-IN');
  expect(locale('फसल', 'en')).toBe('hi-IN');
});
it('handles partial Unicode packets and recovers if live data fails', async () => {
  const bytes = new TextEncoder().encode(
    '{"delta":"ಬೆಳೆ"}\n{"answer":{"reply":"Done"}}\n',
  );
  const chunks = [bytes.slice(0, 12), bytes.slice(12)];
  const seen = vi.fn();
  const reader = {
    read: async () =>
      chunks.length ? { value: chunks.shift() } : { done: true },
    releaseLock: vi.fn(),
  };
  expect((await readReply({ getReader: () => reader }, seen)).reply).toBe(
    'Done',
  );
  expect(seen).toHaveBeenCalledWith('ಬೆಳೆ');
  api.get.mockRejectedValueOnce(new Error('offline'));
  expect((await hydrate({ intent: 'prices' })).state).toBe('unavailable');
});
const store = configureStore({
  reducer: { auth: () => ({ user: { id: '1' } }) },
});
function cards(msg) {
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <Cards
          active
          member
          msg={msg}
          lang={translate('en')}
          transcript="Private"
        />
      </MemoryRouter>
    </Provider>,
  );
}
it('uses product data and waits for the cart button', async () => {
  api.post.mockResolvedValue({ data: { items: [] } });
  cards({
    id: 'a',
    intent: 'products',
    rows: [{ id: '1', name: 'Seed pack', price: 35, stock_quantity: 2 }],
  });
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Add to cart'));
  await waitFor(() => expect(screen.getByText('Added')).toBeTruthy());
  expect(api.post).toHaveBeenCalledWith('/chat/cart', {
    key: 'a',
    product_id: '1',
    confirmed: true,
  });
});
it('requires confirmation for finance entries', async () => {
  api.post.mockResolvedValue({ data: {} });
  cards({
    id: 'test',
    intent: 'finance',
    query: 'Add ₹500 fertilizer expense',
    params: { entry_review:true },
  });
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Confirm and record'));
  await screen.findByText('Entry saved');
  expect(api.post).toHaveBeenCalledWith(
    '/finance/expenses',
    expect.objectContaining({ amount: 500, idempotency_key: 'test' }),
  );
});
it('keeps payment, order and scan navigation on the approved paths', () => {
  const a = cards({
    intent: 'orders',
    rows: [{ order_ref: 'ORD-ONE', delivery_status: 'In transit' }],
    actions: ['orders', 'payment', 'http://fake'],
  });
  expect(a.container.querySelector('a').pathname).toBe('/marketplace/orders');
  expect(api.post).not.toHaveBeenCalled();
  a.unmount();
  cards({
    intent: 'history',
    rows: [{ id: 'abc', is_uncertain: true, disease_name: 'Do not guess' }],
  });
  expect(screen.queryByText('Do not guess')).toBeNull();
  expect(screen.getByRole('link').pathname).toBe('/reports/abc');
});

it('requires a separate amount for ambiguous voice drafts and a crop for income', async () => {
  api.post.mockResolvedValue({data:{}});
  cards({id:'income', intent:'finance', params:{entry_review:true},query:'Record income 2 bags ₹800'});
  const amount = screen.getByLabelText('Amount in rupees');
  expect(amount.value).toBe('');
  const confirm = screen.getByText('Confirm and record');
  fireEvent.change(amount,{target:{value:'800'}});
  expect(confirm.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Crop'),{target:{value:'Ragi'}});
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await screen.findByText('Entry saved');
  expect(api.post).toHaveBeenCalledWith('/finance/revenues',expect.objectContaining({amount:800,crop_name:'Ragi'}));
});
