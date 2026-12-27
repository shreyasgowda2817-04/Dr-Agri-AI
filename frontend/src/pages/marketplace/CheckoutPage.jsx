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
import {
  buildAddressPayload,
  classifyCheckoutError,
  clearCheckoutState,
  createEmptyAddressForm,
  FIELD_LABELS,
  formatDeliveryAddress,
  getLangCode,
  INDIAN_STATES,
  loadCheckoutState,
  msgFor,
  normalizeAddressRecord,
  normalizePinInput,
  saveCheckoutState,
  validateAddressForm,
} from './addressUtils';

const STEPS = [
  { id: 1, label: 'Delivery Address' },
  { id: 2, label: 'Delivery Options' },
  { id: 3, label: 'Payment Method' },
  { id: 4, label: 'Review & Place Order' },
];

const newIdempotencyKey = () =>
  `co-${Date.now()}-${
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  }`;

const DRAFT_ADDR_ID = '__draft__';

const CheckoutPage = () => {
  const { t, i18n } = useTranslation();
  const lang = getLangCode(i18n?.language);
  const copy = (en, kn, hi) => ({ kn, hi }[lang] || en);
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

  const restoredState = useMemo(() => loadCheckoutState(user?.id), [user?.id]);

  const [step, setStep] = useState(() => {
    const s = Number(restoredState?.step || 1);
    return s >= 1 && s <= 4 ? s : 1;
  });

  // Step 1: Addresses (saved + newly entered draft)
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState(() => restoredState?.selectedAddressId || null);
  const [draftAddress, setDraftAddress] = useState(() =>
    restoredState?.draftAddress ? normalizeAddressRecord(restoredState.draftAddress, user) : null
  );
  const [showAddrForm, setShowAddrForm] = useState(() => Boolean(restoredState?.showAddrForm));
  const [addrForm, setAddrForm] = useState(() =>
    restoredState?.addrForm
      ? normalizeAddressRecord(restoredState.addrForm, user)
      : createEmptyAddressForm(user)
  );
  const [saveToBook, setSaveToBook] = useState(true);
  const [addrFieldErrors, setAddrFieldErrors] = useState({});
  const [savingAddr, setSavingAddr] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);

  // Step 2: Delivery Method
  const [deliverySlot, setDeliverySlot] = useState(() => restoredState?.deliverySlot || 'standard');

  // Step 3: Payment & Structured Error State
  const [paymentMethod, setPaymentMethod] = useState(() => restoredState?.paymentMethod || 'card');
  const [checkoutError, setCheckoutError] = useState(null);

  // Step 4: Coupon & Quote & Idempotency Key
  const [couponCode, setCouponCode] = useState(() => sessionStorage.getItem('dr_agri_active_coupon') || '');
  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const idempotencyKeyRef = useRef(restoredState?.idempotencyKey || newIdempotencyKey());
  const selectedIdRef = useRef(selectedAddressId);
  selectedIdRef.current = selectedAddressId;

  useEffect(() => {
    dispatch(closeCart());
  }, [dispatch]);

  // Persist checkout steps & entered delivery address across step transitions and reloads
  useEffect(() => {
    saveCheckoutState(user?.id, {
      step,
      selectedAddressId,
      draftAddress,
      showAddrForm,
      addrForm,
      deliverySlot,
      paymentMethod,
      idempotencyKey: idempotencyKeyRef.current,
    });
  }, [user?.id, step, selectedAddressId, draftAddress, showAddrForm, addrForm, deliverySlot, paymentMethod]);

  const fetchAddresses = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.get('/addresses');
      const rawList = Array.isArray(res?.data?.addresses) ? res.data.addresses : [];
      const list = rawList.map((a) => normalizeAddressRecord(a, user));
      setSavedAddresses(list);
      const currentId = selectedIdRef.current;
      if (currentId === DRAFT_ADDR_ID && draftAddress) {
        return;
      }
      if (list.length > 0) {
        const stillExists = currentId && list.some((a) => a.id === currentId);
        if (!stillExists) {
          const def = list.find((a) => a.is_default) || list[0];
          setSelectedAddressId(def.id);
        }
      } else if (!draftAddress) {
        setShowAddrForm(true);
      }
    } catch {
      if (!draftAddress) setShowAddrForm(true);
    }
  }, [token, user, draftAddress]);

  useEffect(() => {
    fetchAddresses();
  }, [fetchAddresses]);

  const selectedAddress = useMemo(() => {
    if (selectedAddressId === DRAFT_ADDR_ID && draftAddress) {
      return normalizeAddressRecord(draftAddress, user);
    }
    const found = savedAddresses.find((a) => a.id === selectedAddressId);
    return found ? normalizeAddressRecord(found, user) : draftAddress ? normalizeAddressRecord(draftAddress, user) : null;
  }, [savedAddresses, selectedAddressId, draftAddress, user]);

  const loadQuote = useCallback(
    async (couponOverride = couponCode) => {
      if (!items.length || !token) return;
      setQuoteLoading(true);
      try {
        const addrPayload = selectedAddress ? buildAddressPayload(selectedAddress, user) : {};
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
          shipping_address: addrPayload.shipping_address,
          pincode: addrPayload.pincode,
          delivery_lat: addrPayload.delivery_lat,
          delivery_lng: addrPayload.delivery_lng,
        });
        setQuote(res.data);
      } catch {
        setQuote(null);
      } finally {
        setQuoteLoading(false);
      }
    },
    [items, token, couponCode, paymentMethod, deliverySlot, selectedAddress, user]
  );

  useEffect(() => {
    if (items.length > 0) {
      loadQuote();
    }
  }, [items.length, loadQuote]);

  const updateAddrField = (field, value) => {
    setAddrForm((prev) => ({ ...prev, [field]: value }));
    if (addrFieldErrors[field] || checkoutError?.fieldErrors?.[field]) {
      setAddrFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (checkoutError?.category === 'address') {
      setCheckoutError(null);
    }
  };

  const persistOrUseFormAddress = async () => {
    const check = validateAddressForm(addrForm, { lang, requireContact: true });
    if (!check.isValid) {
      setAddrFieldErrors(check.fieldErrors);
      const firstErr = Object.values(check.fieldErrors)[0];
      toast.error(firstErr);
      return null;
    }
    setAddrFieldErrors({});
    const payload = buildAddressPayload(check.normalized, user);

    if (!saveToBook && !addrForm.id) {
      const localAddr = normalizeAddressRecord({ ...payload, id: DRAFT_ADDR_ID }, user);
      setDraftAddress(localAddr);
      setSelectedAddressId(DRAFT_ADDR_ID);
      setShowAddrForm(false);
      toast.success(copy('Delivery address selected', 'ವಿತರಣಾ ವಿಳಾಸ ಆಯ್ಕೆಮಾಡಲಾಗಿದೆ', 'डिलीवरी पता चुना गया'));
      return localAddr;
    }

    setSavingAddr(true);
    try {
      let saved;
      if (addrForm.id && addrForm.id !== DRAFT_ADDR_ID) {
        const res = await api.put(`/addresses/${addrForm.id}`, payload);
        saved = normalizeAddressRecord(res.data, user);
        setSavedAddresses((prev) => prev.map((a) => (a.id === saved.id ? saved : a)));
        toast.success('Address updated');
      } else {
        const res = await api.post('/addresses', {
          ...payload,
          is_default: addrForm.is_default || savedAddresses.length === 0,
        });
        saved = normalizeAddressRecord(res.data, user);
        setSavedAddresses((prev) => [saved, ...prev]);
        toast.success('Address saved');
      }
      setDraftAddress(null);
      setSelectedAddressId(saved.id);
      setShowAddrForm(false);
      return saved;
    } catch (err) {
      const classified = classifyCheckoutError(err, paymentMethod, lang);
      if (Object.keys(classified.fieldErrors).length > 0) {
        setAddrFieldErrors(classified.fieldErrors);
      }
      toast.error(classified.message);
      return null;
    } finally {
      setSavingAddr(false);
    }
  };

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    await persistOrUseFormAddress();
  };

  const handleContinueFromStep1 = async () => {
    setCheckoutError(null);
    if (showAddrForm) {
      const savedOrDraft = await persistOrUseFormAddress();
      if (savedOrDraft) {
        setStep(2);
      }
      return;
    }
    if (!selectedAddress) {
      toast.error(copy('Please select or add a delivery address.', 'ದಯವಿಟ್ಟು ವಿತರಣಾ ವಿಳಾಸವನ್ನು ಆಯ್ಕೆಮಾಡಿ.', 'कृपया डिलीवरी पता चुनें या जोड़ें।'));
      setShowAddrForm(true);
      return;
    }
    const existingCheck = validateAddressForm(selectedAddress, { lang, requireContact: false });
    if (!existingCheck.isValid) {
      setAddrFieldErrors(existingCheck.fieldErrors);
      setAddrForm(normalizeAddressRecord(selectedAddress, user));
      setShowAddrForm(true);
      toast.error(Object.values(existingCheck.fieldErrors)[0]);
      return;
    }
    setStep(2);
  };

  const handleOpenEditAddress = (targetAddr = selectedAddress, fieldErrs = {}) => {
    const editable = targetAddr ? normalizeAddressRecord(targetAddr, user) : createEmptyAddressForm(user);
    setAddrForm(editable);
    setAddrFieldErrors(fieldErrs || {});
    setShowAddrForm(true);
    setCheckoutError(null);
    setStep(1);
  };

  const handleSetDefaultAddress = async (addrId) => {
    try {
      const res = await api.patch(`/addresses/${addrId}/default`);
      const updated = normalizeAddressRecord(res.data, user);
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
      if (addrId === DRAFT_ADDR_ID) {
        setDraftAddress(null);
        setSelectedAddressId(savedAddresses[0]?.id || null);
        return;
      }
      await api.delete(`/addresses/${addrId}`);
      setSavedAddresses((prev) => prev.filter((a) => a.id !== addrId));
      if (selectedAddressId === addrId) setSelectedAddressId(null);
      toast.success('Address removed');
    } catch {
      toast.error('Failed to delete address');
    }
  };

  const review = useCheckoutReview(
    user?.id,
    items,
    (ref) => {
      clearCheckoutState(user?.id);
      if (!buyNowItem) dispatch(clearCart());
      navigate('/order-success/' + encodeURIComponent(ref));
    },
    () => {
      idempotencyKeyRef.current = newIdempotencyKey();
      setCheckoutError({
        category: paymentMethod === 'cod' ? 'general' : 'payment',
        message: copy(
          'Payment failed. Review your order before retrying.',
          'ಪಾವತಿ ವಿಫಲವಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುವ ಮೊದಲು ಆರ್ಡರ್ ಪರಿಶೀಲಿಸಿ.',
          'भुगतान विफल हुआ। फिर से प्रयास करने से पहले ऑर्डर जाँचें।'
        ),
        fieldErrors: {},
        missingFields: [],
        canEditAddress: false,
        canSwitchToCod: paymentMethod !== 'cod',
      });
    }
  );

  const handlePlaceOrder = async () => {
    if (placingOrder || review.reference) return;
    if (!selectedAddress) {
      toast.error(copy('Please select or save a delivery address.', 'ದಯವಿಟ್ಟು ವಿತರಣಾ ವಿಳಾಸವನ್ನು ಆಯ್ಕೆಮಾಡಿ.', 'कृपया डिलीवरी पता चुनें।'));
      setShowAddrForm(true);
      setStep(1);
      return;
    }

    const clientAddrCheck = validateAddressForm(selectedAddress, { lang, requireContact: false });
    if (!clientAddrCheck.isValid) {
      const firstErr = Object.values(clientAddrCheck.fieldErrors)[0];
      toast.error(firstErr);
      setCheckoutError({
        category: 'address',
        message: firstErr,
        fieldErrors: clientAddrCheck.fieldErrors,
        missingFields: clientAddrCheck.missingFields,
        canEditAddress: true,
        canSwitchToCod: false,
      });
      return;
    }

    if (quote?.serviceability_warnings?.length > 0) {
      const warnMsg = quote.serviceability_warnings[0];
      toast.error(warnMsg);
      setCheckoutError({
        category: 'address',
        message: warnMsg,
        fieldErrors: { pincode: warnMsg },
        missingFields: ['pincode'],
        canEditAddress: true,
        canSwitchToCod: false,
      });
      return;
    }

    setCheckoutError(null);
    setPlacingOrder(true);
    try {
      const addrPayload = buildAddressPayload(clientAddrCheck.normalized, user);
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
        ...addrPayload,
        idempotency_key: idempotencyKeyRef.current,
      });

      if (response.data.payment_type === 'cod') {
        sessionStorage.removeItem('dr_agri_active_coupon');
        clearCheckoutState(user?.id);
        if (!buyNowItem) dispatch(clearCart());
        toast.success(response.data.message || 'Order placed!');
        navigate(`/order-success/${response.data.order_ref}`);
        return;
      }

      if (!window.Razorpay || !response.data.razorpay_key_id) {
        setCheckoutError({
          category: 'payment',
          message: copy(
            'Online payment gateway is unavailable in this browser. Switch to Cash on Delivery or refresh and retry.',
            'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಆನ್‌ಲೈನ್ ಪಾವತಿ ಗೇಟ್‌ವೇ ಲಭ್ಯವಿಲ್ಲ. ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿಗೆ ಬದಲಾಯಿಸಿ ಅಥವಾ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
            'इस ब्राउज़र में ऑनलाइन भुगतान गेटवे उपलब्ध नहीं है। कैश ऑन डिलीवरी चुनें या पुनः प्रयास करें।'
          ),
          fieldErrors: {},
          missingFields: [],
          canEditAddress: false,
          canSwitchToCod: true,
        });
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
            clearCheckoutState(user?.id);
            if (!buyNowItem) dispatch(clearCart());
            toast.success('Payment verified and order confirmed!');
            navigate(`/order-success/${response.data.order_ref}`);
          } catch {
            setPlacingOrder(false);
            await review.check(response.data.order_ref);
          }
        },
        prefill: {
          name: addrPayload.recipient_name || user?.name || '',
          email: user?.email || '',
          contact: addrPayload.recipient_phone || user?.phone || '',
        },
        theme: { color: '#047857' },
        modal: {
          ondismiss: () => {
            if (submitted) return;
            setCheckoutError({
              category: 'payment',
              message: copy(
                'Payment window closed before completion. You can retry online payment or choose Cash on Delivery.',
                'ಪಾವತಿ ಪೂರ್ಣಗೊಳ್ಳುವ ಮೊದಲು ವಿಂಡೋ ಮುಚ್ಚಲಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ COD ಆಯ್ಕೆಮಾಡಿ.',
                'भुगतान पूरा होने से पहले विंडो बंद हो गई। ऑनलाइन भुगतान पुनः करें या COD चुनें।'
              ),
              fieldErrors: {},
              missingFields: [],
              canEditAddress: false,
              canSwitchToCod: true,
            });
            setPlacingOrder(false);
          },
        },
      });
      rzp.on('payment.failed', (resp) => {
        if (submitted) return;
        idempotencyKeyRef.current = newIdempotencyKey();
        setCheckoutError({
          category: 'payment',
          message:
            resp?.error?.description ||
            copy(
              'Payment declined by bank/UPI. Retry or choose Cash on Delivery.',
              'ಬ್ಯಾಂಕ್/UPI ಪಾವತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ COD ಆಯ್ಕೆಮಾಡಿ.',
              'बैंक/UPI द्वारा भुगतान अस्वीकृत। पुनः प्रयास करें या COD चुनें।'
            ),
          fieldErrors: {},
          missingFields: [],
          canEditAddress: false,
          canSwitchToCod: true,
        });
        setPlacingOrder(false);
      });
      rzp.open();
    } catch (err) {
      const classified = classifyCheckoutError(err, paymentMethod, lang);
      toast.error(classified.message);
      setCheckoutError(classified);
      setPlacingOrder(false);
    }
  };

  if (review.reference) {
    return (
      <section role="status" className="mx-auto max-w-lg space-y-4 rounded-2xl bg-white dark:bg-slate-900 p-5 text-base">
        <h1 className="text-xl font-bold">{copy('Checking your payment', 'ಪಾವತಿ ಪರಿಶೀಲನೆ', 'भुगतान की जाँच')}</h1>
        <p className="break-all">{review.reference}</p>
        <p>
          {copy(
            'Payment is not confirmed yet. Please do not pay again.',
            'ಪಾವತಿ ಇನ್ನೂ ದೃಢಪಟ್ಟಿಲ್ಲ. ಮತ್ತೆ ಪಾವತಿಸಬೇಡಿ.',
            'भुगतान की पुष्टि बाकी है। दोबारा भुगतान न करें।'
          )}
        </p>
        {review.unavailable && (
          <p>
            {copy(
              'Status unavailable. Contact support with your order number.',
              'ಸ್ಥಿತಿ ಲಭ್ಯವಿಲ್ಲ. ಆರ್ಡರ್ ಸಂಖ್ಯೆಯೊಂದಿಗೆ ಸಹಾಯ ಪಡೆಯಿರಿ.',
              'स्थिति उपलब्ध नहीं है। ऑर्डर नंबर के साथ सहायता लें।'
            )}
          </p>
        )}
        <button
          type="button"
          className="w-full min-h-12 rounded-xl bg-emerald-700 text-white"
          disabled={placingOrder || review.checking}
          onClick={() => review.check()}
        >
          {placingOrder || review.checking ? '…' : copy('Check payment status', 'ಪಾವತಿ ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ', 'भुगतान की स्थिति जाँचें')}
        </button>
        <div className="flex flex-wrap gap-5 text-emerald-700 dark:text-emerald-300 font-bold">
          <Link to="/marketplace/orders">{copy('My orders', 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು', 'मेरे ऑर्डर')}</Link>
          <Link to="/support">{copy('Get help', 'ಸಹಾಯ ಪಡೆಯಿರಿ', 'सहायता लें')}</Link>
        </div>
      </section>
    );
  }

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
  const formattedPreview = formatDeliveryAddress(addrForm);
  const formattedSelected = selectedAddress ? formatDeliveryAddress(selectedAddress) : '';
  const stateOptions = addrForm.state && !INDIAN_STATES.includes(addrForm.state)
    ? [addrForm.state, ...INDIAN_STATES]
    : INDIAN_STATES;
  const labelMap = FIELD_LABELS[lang] || FIELD_LABELS.en;
  const optionalTag = msgFor(lang, 'optional');

  const inputClass = (field) =>
    `w-full px-3 py-2 rounded-xl border text-sm bg-white dark:bg-[#11261E] text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#047857] ${
      addrFieldErrors[field]
        ? 'border-rose-500 ring-1 ring-rose-400'
        : 'border-slate-200 dark:border-[#1E3B2F]'
    }`;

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

      {checkoutError && (
        <div
          role="alert"
          data-testid="checkout-error-banner"
          className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-rose-800 dark:text-rose-200"
        >
          <div className="space-y-1">
            <span className="inline-flex items-center gap-2 font-semibold">
              <AlertTriangle size={18} className="shrink-0" /> {checkoutError.message}
            </span>
            {checkoutError.missingFields?.length > 0 && (
              <div className="pl-6 text-xs space-y-0.5 text-rose-700 dark:text-rose-300">
                <p className="font-semibold">{msgFor(lang, 'address_needs_update')}</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {checkoutError.missingFields.map((fieldKey) => (
                    <li key={fieldKey}>
                      <strong>{labelMap[fieldKey] || fieldKey}:</strong>{' '}
                      {checkoutError.fieldErrors?.[fieldKey] || checkoutError.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {checkoutError.category === 'address' || checkoutError.canEditAddress ? (
              <button
                type="button"
                data-testid="edit-delivery-address-btn"
                onClick={() => handleOpenEditAddress(selectedAddress, checkoutError.fieldErrors)}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#11261E] border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                <Edit3 size={14} /> {msgFor(lang, 'edit_delivery_address')}
              </button>
            ) : checkoutError.canSwitchToCod && paymentMethod !== 'cod' && codAllowed ? (
              <button
                type="button"
                data-testid="switch-to-cod-btn"
                onClick={() => {
                  setPaymentMethod('cod');
                  setCheckoutError(null);
                  setStep(4);
                }}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#11261E] border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-xs font-bold cursor-pointer"
              >
                {msgFor(lang, 'switch_to_cod')}
              </button>
            ) : (
              <button
                type="button"
                data-testid="retry-order-btn"
                onClick={handlePlaceOrder}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#11261E] border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-xs font-bold cursor-pointer"
              >
                {msgFor(lang, 'retry_order')}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* STEP 1: ADDRESS */}
          {step === 1 && (
            <section className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <MapPin size={18} className="text-[#047857]" /> Select Delivery Address
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setAddrFieldErrors({});
                    setAddrForm(createEmptyAddressForm(user));
                    setSaveToBook(true);
                    setShowAddrForm((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881] cursor-pointer"
                >
                  <Plus size={14} /> Add Address
                </button>
              </div>

              {(savedAddresses.length > 0 || draftAddress) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[...(draftAddress ? [draftAddress] : []), ...savedAddresses].map((rawAddr) => {
                    const addr = normalizeAddressRecord(rawAddr, user);
                    const isDraft = addr.id === DRAFT_ADDR_ID;
                    const selected = selectedAddressId === addr.id;
                    const line = formatDeliveryAddress(addr);
                    return (
                      <div
                        key={addr.id}
                        onClick={() => {
                          setSelectedAddressId(addr.id);
                          setShowAddrForm(false);
                          setAddrFieldErrors({});
                        }}
                        className={`p-4 rounded-2xl border-2 cursor-pointer transition space-y-2 ${
                          selected
                            ? 'border-[#047857] bg-emerald-50/40 dark:bg-emerald-950/30'
                            : 'border-slate-200 dark:border-[#1E3B2F] hover:border-[#047857]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#0B1B15] text-slate-700 dark:text-slate-200">
                            {isDraft ? `${addr.label} • New` : `${addr.label} ${addr.is_default ? '• Default' : ''}`}
                          </span>
                          <div className="flex items-center gap-2">
                            {!isDraft && !addr.is_default && (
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
                                handleOpenEditAddress(addr);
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
                        <p className="text-xs text-slate-600 dark:text-slate-300" data-testid={`saved-addr-line-${addr.id}`}>
                          {line}
                        </p>
                        {addr.landmark && <p className="text-[11px] text-slate-500">Landmark: {addr.landmark}</p>}
                        {addr.phone && <p className="text-xs text-slate-500">Mobile: {addr.phone}</p>}
                      </div>
                    );
                  })}
                </div>
              )}

              {showAddrForm && (
                <form
                  noValidate
                  onSubmit={handleSaveAddress}
                  className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1B15] border border-slate-200 dark:border-[#1E3B2F] space-y-3"
                >
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {addrForm.id && addrForm.id !== DRAFT_ADDR_ID ? 'Edit Delivery Address' : 'Add New Delivery Address'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div>
                      <label htmlFor="addr-label" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Address Label
                      </label>
                      <input
                        id="addr-label"
                        placeholder="Label (Home / Farm / Warehouse)"
                        value={addrForm.label}
                        onChange={(e) => updateAddrField('label', e.target.value)}
                        className={inputClass('label')}
                      />
                    </div>
                    <div>
                      <label htmlFor="addr-recipient" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Recipient Name *
                      </label>
                      <input
                        id="addr-recipient"
                        placeholder="Recipient Name"
                        value={addrForm.recipient_name}
                        onChange={(e) => updateAddrField('recipient_name', e.target.value)}
                        aria-invalid={Boolean(addrFieldErrors.recipient_name)}
                        className={inputClass('recipient_name')}
                      />
                      {addrFieldErrors.recipient_name && (
                        <p className="text-xs text-rose-600 mt-1" role="alert">{addrFieldErrors.recipient_name}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="addr-phone" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Mobile Number *
                      </label>
                      <input
                        id="addr-phone"
                        type="tel"
                        inputMode="tel"
                        placeholder="10-Digit Mobile Number"
                        value={addrForm.phone}
                        onChange={(e) => updateAddrField('phone', e.target.value)}
                        aria-invalid={Boolean(addrFieldErrors.phone)}
                        className={inputClass('phone')}
                      />
                      {addrFieldErrors.phone && (
                        <p className="text-xs text-rose-600 mt-1" role="alert">{addrFieldErrors.phone}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="addr-pincode" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        6-Digit PIN Code *
                      </label>
                      <input
                        id="addr-pincode"
                        type="text"
                        inputMode="numeric"
                        placeholder="6-Digit PIN Code (e.g. 571401)"
                        maxLength={6}
                        value={addrForm.pincode}
                        onChange={(e) => updateAddrField('pincode', normalizePinInput(e.target.value))}
                        aria-invalid={Boolean(addrFieldErrors.pincode)}
                        className={inputClass('pincode')}
                      />
                      {addrFieldErrors.pincode && (
                        <p className="text-xs text-rose-600 mt-1" role="alert">{addrFieldErrors.pincode}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="addr-house" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        House / Plot / Survey No.
                      </label>
                      <input
                        id="addr-house"
                        placeholder="House / Plot / Survey No."
                        value={addrForm.house_number}
                        onChange={(e) => updateAddrField('house_number', e.target.value)}
                        aria-invalid={Boolean(addrFieldErrors.house_number || addrFieldErrors.street_address)}
                        className={inputClass('house_number')}
                      />
                      {(addrFieldErrors.house_number || addrFieldErrors.street_address) && (
                        <p className="text-xs text-rose-600 mt-1" role="alert">
                          {addrFieldErrors.house_number || addrFieldErrors.street_address}
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="addr-apartment" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Apartment / Flat No. ({optionalTag})
                      </label>
                      <input
                        id="addr-apartment"
                        placeholder={`Apartment / Flat No. (${optionalTag})`}
                        value={addrForm.apartment_number}
                        onChange={(e) => updateAddrField('apartment_number', e.target.value)}
                        className={inputClass('apartment_number')}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="addr-street-name" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Street / Road / Main Cross ({optionalTag})
                      </label>
                      <input
                        id="addr-street-name"
                        placeholder={`Street / Road Name (${optionalTag} for villages)`}
                        value={addrForm.street_name}
                        onChange={(e) => updateAddrField('street_name', e.target.value)}
                        className={inputClass('street_name')}
                      />
                    </div>

                    <div>
                      <label htmlFor="addr-village" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Village / Town *
                      </label>
                      <input
                        id="addr-village"
                        placeholder="Village / Town / Locality"
                        value={addrForm.village}
                        onChange={(e) => updateAddrField('village', e.target.value)}
                        aria-invalid={Boolean(addrFieldErrors.village)}
                        className={inputClass('village')}
                      />
                      {addrFieldErrors.village && (
                        <p className="text-xs text-rose-600 mt-1" role="alert">{addrFieldErrors.village}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="addr-post-office" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Post Office (PO) ({optionalTag})
                      </label>
                      <input
                        id="addr-post-office"
                        placeholder="Post Office (e.g. Kiragavalu SO)"
                        value={addrForm.post_office}
                        onChange={(e) => updateAddrField('post_office', e.target.value)}
                        className={inputClass('post_office')}
                      />
                    </div>

                    <div>
                      <label htmlFor="addr-taluk" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Taluk / Tehsil
                      </label>
                      <input
                        id="addr-taluk"
                        placeholder="Taluk / Block"
                        value={addrForm.taluk}
                        onChange={(e) => updateAddrField('taluk', e.target.value)}
                        className={inputClass('taluk')}
                      />
                    </div>
                    <div>
                      <label htmlFor="addr-district" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        District *
                      </label>
                      <input
                        id="addr-district"
                        placeholder="District"
                        value={addrForm.district}
                        onChange={(e) => updateAddrField('district', e.target.value)}
                        aria-invalid={Boolean(addrFieldErrors.district)}
                        className={inputClass('district')}
                      />
                      {addrFieldErrors.district && (
                        <p className="text-xs text-rose-600 mt-1" role="alert">{addrFieldErrors.district}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="addr-state" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        State *
                      </label>
                      <select
                        id="addr-state"
                        value={addrForm.state}
                        onChange={(e) => updateAddrField('state', e.target.value)}
                        aria-invalid={Boolean(addrFieldErrors.state)}
                        className={inputClass('state')}
                      >
                        <option value="">Select State</option>
                        {stateOptions.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                      {addrFieldErrors.state && (
                        <p className="text-xs text-rose-600 mt-1" role="alert">{addrFieldErrors.state}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="addr-landmark" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Landmark ({optionalTag})
                      </label>
                      <input
                        id="addr-landmark"
                        placeholder={`Near Temple / Milk Dairy (${optionalTag})`}
                        value={addrForm.landmark}
                        onChange={(e) => updateAddrField('landmark', e.target.value)}
                        className={inputClass('landmark')}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="addr-instructions" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Delivery Instructions ({optionalTag})
                      </label>
                      <input
                        id="addr-instructions"
                        placeholder={`Call on arrival / leave near gate (${optionalTag})`}
                        value={addrForm.delivery_instructions}
                        onChange={(e) => updateAddrField('delivery_instructions', e.target.value)}
                        className={inputClass('delivery_instructions')}
                      />
                    </div>
                  </div>

                  {formattedPreview && (
                    <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 text-xs text-slate-700 dark:text-slate-200">
                      <span className="font-bold text-[#047857] dark:text-[#D3F881]">Address preview: </span>
                      <span data-testid="addr-formatted-preview">{formattedPreview}</span>
                    </div>
                  )}

                  {token && (!addrForm.id || addrForm.id === DRAFT_ADDR_ID) && (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveToBook}
                        onChange={(e) => setSaveToBook(e.target.checked)}
                        className="rounded border-slate-300 text-[#047857] focus:ring-[#047857]"
                      />
                      Save to my address book for future orders
                    </label>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowPinModal(true)}
                      className="px-3 py-2 rounded-xl border border-[#047857]/30 text-xs font-bold text-[#047857] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MapPin size={14} /> {addrForm.lat ? `GPS: ${addrForm.lat}, ${addrForm.lng}` : 'Pin GPS Location (Optional)'}
                    </button>
                    <div className="flex gap-2">
                      {(savedAddresses.length > 0 || draftAddress) && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowAddrForm(false);
                            setAddrFieldErrors({});
                          }}
                          className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={savingAddr}
                        className="px-5 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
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
                  disabled={!selectedAddress && !showAddrForm}
                  onClick={handleContinueFromStep1}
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
                      onClick={() => {
                        setPaymentMethod(m.id);
                        setCheckoutError(null);
                      }}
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
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-400 uppercase">Delivering To</span>
                    <button
                      type="button"
                      onClick={() => handleOpenEditAddress(selectedAddress)}
                      className="text-[11px] font-bold text-[#047857] hover:underline cursor-pointer inline-flex items-center gap-1"
                    >
                      <Edit3 size={11} /> Edit
                    </button>
                  </div>
                  <p className="font-bold text-slate-900 dark:text-white">{selectedAddress?.recipient_name || user?.name}</p>
                  <p className="text-slate-600 dark:text-slate-300" data-testid="review-delivery-address">
                    {formattedSelected}
                  </p>
                  {selectedAddress?.landmark && (
                    <p className="text-slate-500">Landmark: {selectedAddress.landmark}</p>
                  )}
                  {selectedAddress?.phone && (
                    <p className="text-slate-500">Mobile: {selectedAddress.phone}</p>
                  )}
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
