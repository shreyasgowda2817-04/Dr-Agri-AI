import {useRef, useState} from 'react';
import api from '../services/api';

// Keep only the order reference. Never persist payment credentials.
export default function useCheckoutReview(owner, items, onPaid, onFailed) {
  const basket = items.map(i => JSON.stringify([i.id || i.product_id,i.variant_id,i.quantity,i.purchase_mode])).sort();
  const key = owner && 'payment-review:' + JSON.stringify([owner,basket]);
  const [reference, setReference] = useState(() => {
    try { return key && sessionStorage.getItem(key); } catch { return null; }
  });
  const [checking,setChecking] = useState(false);
  const [unavailable,setUnavailable] = useState(false);
  const busy = useRef(false);
  function remember(ref) {
    setReference(ref);
    try {
      if (!key) return;
      if (ref) sessionStorage.setItem(key,ref);
      else sessionStorage.removeItem(key);
    } catch { /* Keep the in-memory lock if storage is disabled. */ }
  }
  async function check(ref = reference) {
    if (!ref || busy.current) return;
    busy.current = true;
    setChecking(true);
    setUnavailable(false);
    try {
      const { data } = await api.get('/payments/orders/' + encodeURIComponent(ref));
      if (data?.order_ref !== ref) throw Error();
      if (data.payment_status === 'paid') {
        remember(null);
        onPaid(ref);
      } else if (data.payment_status === 'failed') {
        remember(null);
        onFailed();
      } else if (data.payment_status !== 'pending') setUnavailable(true);
    } catch {
      setUnavailable(true);
    } finally {
      busy.current = false;
      setChecking(false);
    }
  }
  return {reference,remember,check,checking,unavailable};
}
