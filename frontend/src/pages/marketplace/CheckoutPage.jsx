import useCheckoutReview from '../../hooks/useCheckoutReview';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  CheckCircle,
  CreditCard,
  Edit3,
  Loader2,
  MapPin,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { clearCart, closeCart, getCartLineKey } from '../../store/slices/cartSlice';
import SafeProductImage from '../../components/marketplace/SafeProductImage';
import AddressPinPickerModal from '../../components/cart/AddressPinPickerModal';

const STEPS = [
  { id: 1, label: 'Delivery Address' },
  { id: 2, label: 'Delivery Options' },
  { id: 3, label: 'Payment Method' },
  { id: 4, label: 'Review & Place Order' },
];

const emptyAddressForm = (user) => ({
  id: null,
  label: 'Farm',
  address_type: 'Farm',
  recipient_name: user?.name || '',
  phone: user?.phone || '',
  street_address: '',
  village: user?.village || '',
  taluk: '',
  district: user?.district || '',
  state: 'Karnataka',
  pincode: '',
  landmark: '',
  delivery_instructions: '',
  lat: null,
  lng: null,
  is_default: false,
});

const CheckoutPage = () => {
  const { t, i18n } = useTranslation();
  const copy = (en,kn,hi) => ({kn,hi})[i18n?.language?.slice(0,2)] || en;
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const buyNowItem = location.state?.buyNowItem || null;
  const { items: cartItems = [], totalAmount: cartTotal = 0 } = useSelector((state) => state.cart);
  const items = useMemo(() => (buyNowItem ? [buyNowItem] : cartItems), [buyNowItem, cartItems]);
  const totalAmount = buyNowItem
    ? Number(buyNowItem.price || 0) * Math.max(1, Number(buyNowItem.quantity || 1))
    : cartTotal;
  const { user, token } = useSelector((state) => state.auth);

  const [step, setStep] = useState(1);

  // Step 1: Addresses
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [addrForm, setAddrForm] = useState(() => emptyAddressForm(user));
  const [savingAddr, setSavingAddr] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);

  // Step 2: Delivery Method
  const [deliverySlot, setDeliverySlot] = useState('standard');

  // Step 3: Payment & Failure Recovery
  const [paymentMethod, setPaymentMethod] = useState('card');
  const [paymentFailureMsg, setPaymentFailureMsg] = useState('');

  // Step 4: Coupon & Quote & Idempotency Key
  const [couponCode, setCouponCode] = useState(() => sessionStorage.getItem('dr_agri_active_coupon') || '');
  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const idempotencyKeyRef = useRef(`co-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  useEffect(() => {
    dispatch(closeCart());
  }, [dispatch]);

  const fetchAddresses = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.get('/addresses');
      const list = Array.isArray(res?.data?.addresses) ? res.data.addresses : [];
      setSavedAddresses(list);
      if (list.length > 0 && !selectedAddressId) {
        const def = list.find((a) => a.is_default) || list[0];
        setSelectedAddressId(def.id);
      } else if (list.length === 0) {
        setShowAddrForm(true);
      }
    } catch {
      setShowAddrForm(true);
    }
  }, [token, selectedAddressId]);

  useEffect(() => {
    fetchAddresses();
  }, [fetchAddresses]);

  const selectedAddress = useMemo(
    () => savedAddresses.find((a) => a.id === selectedAddressId) || null,
    [savedAddresses, selectedAddressId]
  );

  const loadQuote = useCallback(
    async (couponOverride = couponCode) => {
      if (!items.length || !token) return;
      setQuoteLoading(true);
      try {
        const res = await api.post('/payments/checkout/quote', {
          items: items.map((it) => ({
            id: String(it.id || it.product_id),
            product_id: String(it.id || it.product_id),
            variant_id: it.variant_id || undefined,
            purchase_mode: it.purchase_mode || 'onetime',
            name: it.name,
            price: Number(it.price || 0),
            quantity: Math.max(1, Number(it.quantity || 1)),
          })),
          coupon_code: couponOverride?.trim() || undefined,
          payment_method: paymentMethod,
          delivery_slot: deliverySlot,
          shipping_address: selectedAddress?.street_address,
          pincode: selectedAddress?.pincode,
          delivery_lat: selectedAddress?.lat,
          delivery_lng: selectedAddress?.lng,
        });
        setQuote(res.data);
      } catch {
        setQuote(null);
      } finally {
        setQuoteLoading(false);
      }
    },
    [items, token, couponCode, paymentMethod, deliverySlot, selectedAddress]
  );

  useEffect(() => {
    if (items.length > 0) {
      loadQuote();
    }
  }, [items.length, loadQuote]);

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    if (!addrForm.street_address || addrForm.street_address.trim().length < 2) {
      toast.error('Please enter your street, house number, or farm plot.');
      return;
    }
    if (addrForm.pincode && !/^[1-9]\d{5}$/.test(addrForm.pincode.trim())) {
      toast.error('Please enter a valid 6-digit Indian PIN code.');
      return;
    }
    setSavingAddr(true);
    try {
      const payload = {
        label: addrForm.label.trim() || 'Farm',
        address_type: addrForm.address_type,
        recipient_name: addrForm.recipient_name.trim() || user?.name,
        phone: addrForm.phone.trim() || user?.phone,
        street_address: addrForm.street_address.trim(),
        village: addrForm.village.trim() || undefined,
        taluk: addrForm.taluk.trim() || undefined,
        district: addrForm.district.trim() || undefined,
        state: addrForm.state.trim() || 'Karnataka',
        pincode: addrForm.pincode.trim() || undefined,
        landmark: addrForm.landmark.trim() || undefined,
        delivery_instructions: addrForm.delivery_instructions.trim() || undefined,
        lat: addrForm.lat ?? undefined,
        lng: addrForm.lng ?? undefined,
        is_default: addrForm.is_default || savedAddresses.length === 0,
      };
      let saved;
      if (addrForm.id) {
        const res = await api.put(`/addresses/${addrForm.id}`, payload);
        saved = res.data;
        setSavedAddresses((prev) => prev.map((a) => (a.id === saved.id ? saved : a)));
        toast.success('Address updated');
      } else {
        const res = await api.post('/addresses', payload);
        saved = res.data;
        setSavedAddresses((prev) => [saved, ...prev]);
        toast.success('Address saved');
      }
      setSelectedAddressId(saved.id);
      setShowAddrForm(false);
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to save address.');
    } finally {
      setSavingAddr(false);
    }
  };

  const handleSetDefaultAddress = async (addrId) => {
    try {
      const res = await api.patch(`/addresses/${addrId}/default`);
      const updated = res.data;
      setSavedAddresses((prev) =>
        prev.map((a) => (a.id === addrId ? updated : { ...a, is_default: false }))
      );
      setSelectedAddressId(addrId);
      toast.success('Default delivery address updated');
    } catch {
      toast.error('Could not update default address.');
    }
  };

  const handleDeleteAddress = async (addrId) => {
    try {
      await api.delete(`/addresses/${addrId}`);
      setSavedAddresses((prev) => prev.filter((a) => a.id !== addrId));
      if (selectedAddressId === addrId) setSelectedAddressId(null);
      toast.success('Address removed');
    } catch {
      toast.error('Failed to delete address');
    }
  };

  const review = useCheckoutReview(user?.id, items, ref => {
    if (!buyNowItem) dispatch(clearCart());
    navigate('/order-success/' + encodeURIComponent(ref));
  }, () => {
    idempotencyKeyRef.current = 'co-' + crypto.randomUUID();
    setPaymentFailureMsg(copy('Payment failed. Review your order before retrying.', 'ಪಾವತಿ ವಿಫಲವಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುವ ಮೊದಲು ಆರ್ಡರ್ ಪರಿಶೀಲಿಸಿ.', 'भुगतान विफल हुआ। फिर से प्रयास करने से पहले ऑर्डर जाँचें।'));
  });
  const handlePlaceOrder = async () => {
    if (placingOrder || review.reference) return;
    if (!selectedAddress) {
      toast.error('Please select or save a delivery address.');
      setStep(1);
      return;
    }
    if (quote?.serviceability_warnings?.length > 0) {
      toast.error(quote.serviceability_warnings[0]);
      return;
    }
    setPaymentFailureMsg('');
    setPlacingOrder(true);
    try {
      const response = await api.post('/payments/create-checkout-session', {
        items: items.map((it) => ({
          id: String(it.id || it.product_id),
          product_id: String(it.id || it.product_id),
          variant_id: it.variant_id || undefined,
          purchase_mode: it.purchase_mode || 'onetime',
          name: it.name,
          price: Number(it.price || 0),
          quantity: Math.max(1, Number(it.quantity || 1)),
        })),
        coupon_code: couponCode?.trim() || undefined,
        payment_method: paymentMethod,
        delivery_slot: deliverySlot,
        shipping_address: selectedAddress.street_address,
        recipient_name: selectedAddress.recipient_name || user?.name,
        recipient_phone: selectedAddress.phone || user?.phone,
        village: selectedAddress.village,
        taluk: selectedAddress.taluk,
        district: selectedAddress.district,
        state: selectedAddress.state,
        pincode: selectedAddress.pincode,
        landmark: selectedAddress.landmark,
        delivery_instructions: selectedAddress.delivery_instructions,
        delivery_lat: selectedAddress.lat,
        delivery_lng: selectedAddress.lng,
        idempotency_key: idempotencyKeyRef.current,
      });

      if (response.data.payment_type === 'cod') {
        sessionStorage.removeItem('dr_agri_active_coupon');
        if (!buyNowItem) dispatch(clearCart());
        toast.success(response.data.message || 'Order placed!');
        navigate(`/order-success/${response.data.order_ref}`);
        return;
      }

      if (!window.Razorpay || !response.data.razorpay_key_id) {
        setPaymentFailureMsg(
          'Online payment gateway script is unavailable in this browser. Switch to Cash on Delivery or refresh and retry.'
        );
        setPlacingOrder(false);
        return;
      }

      let submitted = false;
      const rzp = new window.Razorpay({
        key: response.data.razorpay_key_id,
        amount: Math.round(Number(response.data.total || 0) * 100),
        currency: 'INR',
        name: 'Dr Agri AI',
        description: `Order ${response.data.order_ref}`,
        order_id: response.data.razorpay_order_id,
        handler: async (payResp) => {
          if (submitted) return;
          submitted = true;
          review.remember(response.data.order_ref);
          try {
            await api.post('/payments/verify-payment', {
              razorpay_payment_id: payResp.razorpay_payment_id,
              razorpay_order_id: payResp.razorpay_order_id,
              razorpay_signature: payResp.razorpay_signature,
              order_ref: response.data.order_ref,
            });
            review.remember(null);
            sessionStorage.removeItem('dr_agri_active_coupon');
            if (!buyNowItem) dispatch(clearCart());
            toast.success('Payment verified and order confirmed!');
            navigate(`/order-success/${response.data.order_ref}`);
          } catch {
            setPlacingOrder(false);
            await review.check(response.data.order_ref);
          }
        },
        prefill: {
          name: selectedAddress.recipient_name || user?.name || '',
          email: user?.email || '',
          contact: selectedAddress.phone || user?.phone || '',
        },
        theme: { color: '#047857' },
        modal: {
          ondismiss: () => {
            if (submitted) return;
            setPaymentFailureMsg('Payment window closed before completion. You can retry online payment or choose Cash on Delivery.');
            setPlacingOrder(false);
          },
        },
      });
      rzp.on('payment.failed', (resp) => {
        if (submitted) return;
        setPaymentFailureMsg(resp?.error?.description || 'Payment declined by bank/UPI. Retry or choose COD.');
        setPlacingOrder(false);
      });
      rzp.open();
    } catch (err) {
      const msg = err?.response?.data?.detail || 'Could not place order. Please review your details.';
      toast.error(msg);
      setPaymentFailureMsg(msg);
      setPlacingOrder(false);
    }
  };

  if (review.reference) return (
    <section role="status" className="mx-auto max-w-lg space-y-4 rounded-2xl bg-white dark:bg-slate-900 p-5 text-base">
      <h1 className="text-xl font-bold">{copy('Checking your payment','ಪಾವತಿ ಪರಿಶೀಲನೆ','भुगतान की जाँच')}</h1>
      <p className="break-all">{review.reference}</p>
      <p>{copy('Payment is not confirmed yet. Please do not pay again.', 'ಪಾವತಿ ಇನ್ನೂ ದೃಢಪಟ್ಟಿಲ್ಲ. ಮತ್ತೆ ಪಾವತಿಸಬೇಡಿ.', 'भुगतान की पुष्टि बाकी है। दोबारा भुगतान न करें।')}</p>
      {review.unavailable && <p>{copy('Status unavailable. Contact support with your order number.','ಸ್ಥಿತಿ ಲಭ್ಯವಿಲ್ಲ. ಆರ್ಡರ್ ಸಂಖ್ಯೆಯೊಂದಿಗೆ ಸಹಾಯ ಪಡೆಯಿರಿ.','स्थिति उपलब्ध नहीं है। ऑर्डर नंबर के साथ सहायता लें।')}</p>}
      <button type="button" className="w-full min-h-12 rounded-xl bg-emerald-700 text-white" disabled={placingOrder || review.checking} onClick={() => review.check()}>
        {placingOrder || review.checking ? '…' : copy('Check payment status','ಪಾವತಿ ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ','भुगतान की स्थिति जाँचें')}
      </button>
      <div className="flex flex-wrap gap-5 text-emerald-700 dark:text-emerald-300 font-bold">
        <Link to="/marketplace/orders">{copy('My orders','ನನ್ನ ಆರ್ಡರ್‌ಗಳು','मेरे ऑर्डर')}</Link>
        <Link to="/support">{copy('Get help','ಸಹಾಯ ಪಡೆಯಿರಿ','सहायता लें')}</Link>
      </div>
    </section>
  );

  if (items.length === 0) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="p-10 rounded-3xl bg-white dark:bg-[#11261E] border border-slate-200 dark:border-[#1E3B2F] space-y-4">
          <ShoppingBag size={40} className="mx-auto text-[#047857]" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Your checkout cart is empty</h1>
          <Link
            to="/marketplace"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#047857] text-white text-sm font-bold"
          >
            Return to Marketplace
          </Link>
        </div>
      </div>
    );
  }

  const subtotalVal = Number(quote?.subtotal ?? totalAmount ?? 0);
  const discountVal = Number(quote?.discount_applied ?? 0);
  const deliveryVal = Number(quote?.delivery_fee ?? (deliverySlot === 'express' ? 75 : subtotalVal >= 999 ? 0 : 40));
  const gstVal = Number(quote?.gst_total ?? 0);
  const finalTotal = Number(quote?.total_amount ?? Math.max(0, subtotalVal - discountVal + deliveryVal));
  const codAllowed = quote ? Boolean(quote.cod_eligible) : finalTotal <= 15000;

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/marketplace/cart" className="text-xs font-semibold text-[#047857] inline-flex items-center gap-1 hover:underline mb-1">
            <ArrowLeft size={13} /> Back to Shopping Cart
          </Link>
          <h1 className="text-[20px] sm:text-2xl font-bold text-slate-900 dark:text-white">
            {t('mkt_checkout_title', 'Structured Checkout')}
          </h1>
        </div>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-[#D3F881] bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1.5 rounded-full">
          <ShieldCheck size={14} /> Server-Verified Pricing & Encrypted Payment
        </div>
      </div>

      {/* Stepper Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {STEPS.map((st) => {
          const active = step === st.id;
          const completed = step > st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => {
                if (st.id <= step || (st.id <= 4 && selectedAddress)) setStep(st.id);
              }}
              className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                active
                  ? 'border-[#047857] bg-emerald-50 dark:bg-emerald-950/50 text-[#047857] dark:text-[#D3F881]'
                  : completed
                  ? 'border-emerald-200 dark:border-emerald-900 bg-white dark:bg-[#11261E] text-emerald-700'
                  : 'border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E] text-slate-400'
              }`}
            >
              <div className="text-[11px] font-bold uppercase tracking-wider">Step {st.id}</div>
              <div className="text-xs sm:text-sm font-bold truncate mt-0.5">{st.label}</div>
            </button>
          );
        })}
      </div>

      {paymentFailureMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex flex-wrap items-center justify-between gap-3 text-sm text-rose-800 dark:text-rose-200">
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertTriangle size={18} className="shrink-0" /> {paymentFailureMsg}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setPaymentMethod('cod');
                setStep(4);
              }}
              className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-700 text-xs font-bold cursor-pointer"
            >
              Switch to COD
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* STEP 1: ADDRESS */}
          {step === 1 && (
            <section className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <MapPin size={18} className="text-[#047857]" /> Select Delivery Address
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setAddrForm(emptyAddressForm(user));
                    setShowAddrForm((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881] cursor-pointer"
                >
                  <Plus size={14} /> Add Address
                </button>
              </div>

              {savedAddresses.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {savedAddresses.map((addr) => {
                    const selected = selectedAddressId === addr.id;
                    return (
                      <div
                        key={addr.id}
                        onClick={() => setSelectedAddressId(addr.id)}
                        className={`p-4 rounded-2xl border-2 cursor-pointer transition space-y-2 ${
                          selected
                            ? 'border-[#047857] bg-emerald-50/40 dark:bg-emerald-950/30'
                            : 'border-slate-200 dark:border-[#1E3B2F] hover:border-[#047857]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#0B1B15] text-slate-700 dark:text-slate-200">
                            {addr.label} {addr.is_default ? '• Default' : ''}
                          </span>
                          <div className="flex items-center gap-2">
                            {!addr.is_default && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSetDefaultAddress(addr.id);
                                }}
                                className="text-[11px] font-semibold text-[#047857] hover:underline"
                              >
                                Set Default
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Edit ${addr.label}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setAddrForm({ ...emptyAddressForm(user), ...addr });
                                setShowAddrForm(true);
                              }}
                              className="text-slate-400 hover:text-slate-700"
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${addr.label}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteAddress(addr.id);
                              }}
                              className="text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                        <p className="font-bold text-sm text-slate-900 dark:text-white">{addr.recipient_name || user?.name}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {[addr.street_address, addr.village, addr.taluk, addr.district, addr.state, addr.pincode]
                            .filter(Boolean)
                            .join(', ')}
                        </p>
                        {addr.phone && <p className="text-xs text-slate-500">Mobile: {addr.phone}</p>}
                      </div>
                    );
                  })}
                </div>
              )}

              {showAddrForm && (
                <form onSubmit={handleSaveAddress} className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1B15] border border-slate-200 dark:border-[#1E3B2F] space-y-3">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {addrForm.id ? 'Edit Delivery Address' : 'Add New Delivery Address'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <input required placeholder="Label (Home / Farm / Warehouse)" value={addrForm.label} onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                    <input required placeholder="Recipient Name" value={addrForm.recipient_name} onChange={(e) => setAddrForm({ ...addrForm, recipient_name: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                    <input required placeholder="Mobile Number" value={addrForm.phone} onChange={(e) => setAddrForm({ ...addrForm, phone: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                    <input required placeholder="6-Digit PIN Code" maxLength={6} value={addrForm.pincode} onChange={(e) => setAddrForm({ ...addrForm, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                    <input required placeholder="House / Plot / Street Address" value={addrForm.street_address} onChange={(e) => setAddrForm({ ...addrForm, street_address: e.target.value })} className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                    <input placeholder="Village / Locality" value={addrForm.village} onChange={(e) => setAddrForm({ ...addrForm, village: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                    <input placeholder="Taluk" value={addrForm.taluk} onChange={(e) => setAddrForm({ ...addrForm, taluk: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                    <input placeholder="District" value={addrForm.district} onChange={(e) => setAddrForm({ ...addrForm, district: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                    <input placeholder="State" value={addrForm.state} onChange={(e) => setAddrForm({ ...addrForm, state: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                    <input placeholder="Landmark" value={addrForm.landmark} onChange={(e) => setAddrForm({ ...addrForm, landmark: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                    <input placeholder="Delivery Instructions" value={addrForm.delivery_instructions} onChange={(e) => setAddrForm({ ...addrForm, delivery_instructions: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E]" />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowPinModal(true)}
                      className="px-3 py-2 rounded-xl border border-[#047857]/30 text-xs font-bold text-[#047857] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MapPin size={14} /> {addrForm.lat ? `GPS: ${addrForm.lat}, ${addrForm.lng}` : 'Pin GPS Location (Optional)'}
                    </button>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setShowAddrForm(false)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">
                        Cancel
                      </button>
                      <button type="submit" disabled={savingAddr} className="px-5 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold cursor-pointer disabled:opacity-60">
                        {savingAddr ? 'Saving...' : 'Save Address'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {quote?.serviceability_warnings?.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold">
                  {quote.serviceability_warnings.join(' ')}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!selectedAddress}
                  onClick={() => setStep(2)}
                  className="px-6 py-3 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-40 cursor-pointer"
                >
                  Continue to Delivery Options <ArrowRight size={16} />
                </button>
              </div>
            </section>
          )}

          {/* STEP 2: DELIVERY OPTIONS */}
          {step === 2 && (
            <section className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 sm:p-6 space-y-5">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Truck size={18} className="text-[#047857]" /> Choose Delivery Speed & Handling
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  {
                    id: 'standard',
                    title: 'Standard Agro-Courier (2–4 Days)',
                    desc: 'Free on orders ₹999+ or standard calculated hub fee.',
                  },
                  {
                    id: 'express',
                    title: 'Priority Hub Dispatch (1–2 Days)',
                    desc: 'Prioritized hub dispatch (+₹35 express surcharge).',
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDeliverySlot(opt.id)}
                    className={`p-4 rounded-2xl border-2 text-left transition cursor-pointer ${
                      deliverySlot === opt.id
                        ? 'border-[#047857] bg-emerald-50/40 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-[#1E3B2F]'
                    }`}
                  >
                    <p className="font-bold text-sm text-slate-900 dark:text-white">{opt.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{opt.desc}</p>
                  </button>
                ))}
              </div>

              {quote?.estimated_delivery_from && (
                <p className="text-xs font-semibold text-emerald-700 dark:text-[#D3F881]">
                  Estimated delivery window: {quote.estimated_delivery_from} to {quote.estimated_delivery_to}
                </p>
              )}

              <div className="flex justify-between">
                <button type="button" onClick={() => setStep(1)} className="px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer">
                  Back
                </button>
                <button type="button" onClick={() => setStep(3)} className="px-6 py-3 rounded-xl bg-[#047857] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer">
                  Continue to Payment <ArrowRight size={16} />
                </button>
              </div>
            </section>
          )}

          {/* STEP 3: PAYMENT METHOD */}
          {step === 3 && (
            <section className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 sm:p-6 space-y-5">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Select Payment Method</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { id: 'upi', label: 'UPI (GPay / PhonePe)', icon: QrCode },
                  { id: 'card', label: 'Cards / Netbanking', icon: CreditCard },
                  { id: 'cod', label: 'Cash on Delivery', icon: Banknote, disabled: !codAllowed },
                ].map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={m.disabled}
                      onClick={() => setPaymentMethod(m.id)}
                      className={`p-4 rounded-2xl border-2 flex flex-col items-start gap-2 text-left transition cursor-pointer disabled:opacity-40 ${
                        paymentMethod === m.id
                          ? 'border-[#047857] bg-emerald-50/40 dark:bg-emerald-950/30 text-[#047857]'
                          : 'border-slate-200 dark:border-[#1E3B2F] text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Icon size={20} />
                      <span className="font-bold text-sm">{m.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-between">
                <button type="button" onClick={() => setStep(2)} className="px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer">
                  Back
                </button>
                <button type="button" onClick={() => setStep(4)} className="px-6 py-3 rounded-xl bg-[#047857] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer">
                  Review Order <ArrowRight size={16} />
                </button>
              </div>
            </section>
          )}

          {/* STEP 4: REVIEW ORDER */}
          {step === 4 && (
            <section className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 sm:p-6 space-y-5">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Review Your Order</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-[#F8FAFC] dark:bg-[#0B1B15] p-4 rounded-2xl border border-slate-200 dark:border-[#1E3B2F]">
                <div>
                  <span className="font-bold text-slate-400 uppercase block mb-1">Delivering To</span>
                  <p className="font-bold text-slate-900 dark:text-white">{selectedAddress?.recipient_name || user?.name}</p>
                  <p className="text-slate-600 dark:text-slate-300">
                    {[selectedAddress?.street_address, selectedAddress?.village, selectedAddress?.district, selectedAddress?.pincode]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
                <div>
                  <span className="font-bold text-slate-400 uppercase block mb-1">Payment & Dispatch</span>
                  <p className="font-bold text-slate-900 dark:text-white uppercase">{paymentMethod}</p>
                  <p className="text-slate-600 dark:text-slate-300 capitalize">{deliverySlot} delivery</p>
                </div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-[#1E3B2F] border border-slate-200 dark:border-[#1E3B2F] rounded-2xl">
                {items.map((it) => (
                  <div key={getCartLineKey(it)} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <SafeProductImage src={it.image_url} alt={it.name} category={it.category} className="w-12 h-12 rounded-xl object-cover shrink-0" />
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-900 dark:text-white truncate">{it.name}</p>
                        <p className="text-xs text-slate-500">
                          Qty: {it.quantity} {it.variant_label ? `• ${it.variant_label}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="font-bold text-sm text-slate-900 dark:text-white">
                      ₹{(Number(it.price || 0) * Number(it.quantity || 1)).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex justify-between items-center pt-2">
                <button type="button" onClick={() => setStep(3)} className="px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer">
                  Back
                </button>
                <button
                  type="button"
                  disabled={placingOrder}
                  onClick={handlePlaceOrder}
                  data-testid="place-order-btn"
                  className="px-7 py-3.5 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white font-bold text-sm shadow-md inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {placingOrder ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={17} />}
                  <span>{placingOrder ? 'Submitting...' : `Place Order (₹${finalTotal.toFixed(2)})`}</span>
                </button>
              </div>
            </section>
          )}
        </div>

        {/* Sticky Order Price Breakdown */}
        <div className="lg:col-span-4 bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 space-y-4 lg:sticky lg:top-20">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Order Summary</h3>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Tag size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="Coupon code"
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] text-xs font-semibold"
              />
            </div>
            <button
              type="button"
              onClick={() => loadQuote(couponCode)}
              className="px-3 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold cursor-pointer"
            >
              Apply
            </button>
          </div>
          {quote?.coupon_error && <p className="text-xs text-rose-600">{quote.coupon_error}</p>}

          <div className="space-y-2 text-sm border-t border-slate-100 dark:border-[#1E3B2F] pt-3">
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>Items Subtotal</span>
              <span className="font-semibold text-slate-900 dark:text-white">₹{subtotalVal.toFixed(2)}</span>
            </div>
            {discountVal > 0 && (
              <div className="flex justify-between text-[#047857]">
                <span>Discount</span>
                <span className="font-bold">-₹{discountVal.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>Delivery Fee</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {deliveryVal === 0 ? 'Free' : `₹${deliveryVal.toFixed(2)}`}
              </span>
            </div>
            {gstVal > 0 && (
              <div className="flex justify-between text-xs text-slate-500">
                <span>Included GST</span>
                <span>₹{gstVal.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between items-baseline border-t border-slate-200 dark:border-[#1E3B2F] pt-3">
              <span className="font-bold text-slate-900 dark:text-white">Payable Total</span>
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white" data-testid="checkout-total">
                {quoteLoading ? '...' : `₹${finalTotal.toFixed(2)}`}
              </span>
            </div>
          </div>
        </div>
      </div>

      <AddressPinPickerModal
        isOpen={showPinModal}
        initialCoords={addrForm.lat && addrForm.lng ? { lat: addrForm.lat, lng: addrForm.lng } : null}
        onClose={() => setShowPinModal(false)}
        onConfirm={(coords) => {
          setAddrForm((prev) => ({ ...prev, lat: coords.lat, lng: coords.lng }));
          setShowPinModal(false);
        }}
      />
    </div>
  );
};

export default CheckoutPage;
