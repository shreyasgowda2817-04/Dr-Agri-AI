import { useTranslation } from "react-i18next";
import { useState, useEffect, useCallback, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Trash2, Plus, Minus, ShoppingCart, CreditCard, Banknote, QrCode, Tag, MapPin, ChevronDown, ChevronUp, BookmarkPlus, ArrowRight } from 'lucide-react';
import { closeCart, removeItem, updateQuantity, clearCart, getCartLineKey } from '../../store/slices/cartSlice';
import SafeProductImage from '../marketplace/SafeProductImage';
import api from '../../services/api';
import { toast } from 'react-toastify';
import { useNavigate } from 'react-router-dom';
import AddressPinPickerModal from './AddressPinPickerModal';
import {
  buildAddressPayload,
  classifyCheckoutError,
  formatDeliveryAddress,
  getLangCode,
  isValidIndianPin,
  msgFor,
  normalizePinInput,
} from '../../pages/marketplace/addressUtils';

const CartSidebar = () => {
  const { t, i18n } = useTranslation();
  const lang = getLangCode(i18n?.language);

  const { items, totalAmount, isOpen } = useSelector((state) => state.cart);
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [paymentMethod, setPaymentMethod] = useState('card');
  const [couponCode, setCouponCode] = useState('');
  const [loading, setLoading] = useState(false);

  const { user, token } = useSelector((state) => state.auth);
  const [shippingAddress, setShippingAddress] = useState(
    () => localStorage.getItem('dr_agri_delivery_address') || user?.location || ''
  );
  const [village, setVillage] = useState(user?.village || '');
  const [postOffice, setPostOffice] = useState('');
  const [taluk, setTaluk] = useState('');
  const [district, setDistrict] = useState(user?.district || '');
  const [stateName, setStateName] = useState('Karnataka');
  const [pincode, setPincode] = useState(() => localStorage.getItem('dr_agri_delivery_pincode') || '');
  const [landmark, setLandmark] = useState('');
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [showAddressDetails, setShowAddressDetails] = useState(false);
  const [confirmedPin, setConfirmedPin] = useState(null);
  const [showPinModal, setShowPinModal] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [showSaveLabel, setShowSaveLabel] = useState(false);
  const [addressLabel, setAddressLabel] = useState('Home');
  const [savingAddress, setSavingAddress] = useState(false);
  const idempotencyKeyRef = useRef(`cs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  const applySavedAddress = useCallback((addr) => {
    setSelectedAddressId(addr.id);
    setShippingAddress(addr.street_address || '');
    setVillage(addr.village || '');
    setPostOffice(addr.post_office || '');
    setTaluk(addr.taluk || '');
    setDistrict(addr.district || '');
    setStateName(addr.state || 'Karnataka');
    setPincode(normalizePinInput(addr.pincode || ''));
    setLandmark(addr.landmark || '');
    setDeliveryInstructions(addr.delivery_instructions || '');
    setConfirmedPin(addr.has_coordinates ? { lat: addr.lat, lng: addr.lng } : null);
  }, []);

  const fetchSavedAddresses = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.get('/addresses');
      const list = Array.isArray(res?.data?.addresses) ? res.data.addresses : [];
      setSavedAddresses(list);
      const def = list.find((a) => a.is_default) || list[0];
      if (def && !shippingAddress.trim()) {
        applySavedAddress(def);
      }
    } catch {
      // Keep manual checkout entry available even if saved addresses cannot be fetched
    }
  }, [token, shippingAddress, applySavedAddress]);

  useEffect(() => {
    if (isOpen && token) {
      fetchSavedAddresses();
    }
  }, [isOpen, token, fetchSavedAddresses]);

  const handleSaveCurrentAddress = async () => {
    const cleanStreet =
      shippingAddress.trim() || formatDeliveryAddress({ village, post_office: postOffice, taluk, district });
    if (!cleanStreet || cleanStreet.length < 2) {
      toast.error(msgFor(lang, 'missing_location'));
      return;
    }
    if (pincode.trim() && !isValidIndianPin(pincode.trim())) {
      toast.error(msgFor(lang, 'invalid_pin'));
      return;
    }
    setSavingAddress(true);
    try {
      const payload = buildAddressPayload(
        {
          label: addressLabel.trim() || 'Home',
          street_address: cleanStreet,
          village: village.trim(),
          post_office: postOffice.trim(),
          taluk: taluk.trim(),
          district: district.trim(),
          state: stateName.trim() || 'Karnataka',
          pincode: pincode.trim(),
          landmark: landmark.trim(),
          delivery_instructions: deliveryInstructions.trim(),
          lat: confirmedPin?.lat ?? null,
          lng: confirmedPin?.lng ?? null,
          is_default: savedAddresses.length === 0,
        },
        user
      );
      const res = await api.post('/addresses', {
        label: payload.label,
        street_address: payload.street_address,
        village: payload.village,
        post_office: payload.post_office,
        taluk: payload.taluk,
        district: payload.district,
        state: payload.state,
        pincode: payload.pincode,
        landmark: payload.landmark,
        delivery_instructions: payload.delivery_instructions,
        lat: payload.lat,
        lng: payload.lng,
        is_default: payload.is_default,
      });
      const created = res.data;
      setSavedAddresses((prev) => [created, ...prev.filter((a) => a.id !== created.id)]);
      setSelectedAddressId(created.id);
      setShowSaveLabel(false);
      toast.success(`Saved "${created.label}" to your address book`);
    } catch (err) {
      toast.error(classifyCheckoutError(err, paymentMethod, lang).message);
    } finally {
      setSavingAddress(false);
    }
  };

  const handleDeleteSavedAddress = async (addrId) => {
    try {
      await api.delete(`/addresses/${addrId}`);
      setSavedAddresses((prev) => prev.filter((a) => a.id !== addrId));
      if (selectedAddressId === addrId) setSelectedAddressId(null);
      toast.success('Address removed');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not delete address.');
    }
  };

  const handleCheckout = async () => {
    if (items.length === 0 || loading) return;
    const formattedLine = formatDeliveryAddress({
      street_address: shippingAddress,
      village,
      post_office: postOffice,
      taluk,
      district,
      state: stateName,
      pincode,
    });
    const cleanAddress = shippingAddress.trim() || formattedLine;
    if (cleanAddress.replace(/[\s,;-]+/g, '').length < 5) {
      toast.error(msgFor(lang, 'missing_location'));
      setShowAddressDetails(true);
      return;
    }
    const trimmedPin = pincode.trim();
    if (!trimmedPin || !isValidIndianPin(trimmedPin)) {
      toast.error(msgFor(lang, 'invalid_pin'));
      setShowAddressDetails(true);
      return;
    }

    const processPayment = async (addressPayload, coords = null) => {
      try {
        const response = await api.post('/payments/create-checkout-session', { 
          items,
          payment_method: paymentMethod,
          coupon_code: couponCode,
          shipping_address: formattedLine || addressPayload,
          street_address: shippingAddress.trim() || undefined,
          village: village.trim() || undefined,
          post_office: postOffice.trim() || undefined,
          taluk: taluk.trim() || undefined,
          district: district.trim() || undefined,
          state: stateName.trim() || 'Karnataka',
          pincode: trimmedPin,
          landmark: landmark.trim() || undefined,
          delivery_instructions: deliveryInstructions.trim() || undefined,
          delivery_lat: coords?.lat ?? undefined,
          delivery_lng: coords?.lng ?? undefined,
          idempotency_key: idempotencyKeyRef.current,
        });
        
        if (response.data.payment_type === 'cod') {
          dispatch(clearCart());
          dispatch(closeCart());
          toast.success(response.data.message);
          navigate(`/order-success/${response.data.order_ref}`);
          return;
        }

        if (!window.Razorpay || !response.data.razorpay_key_id) {
          toast.error('Online payment gateway is currently unavailable. Please choose Cash on Delivery or configure Razorpay keys.');
          setLoading(false);
          return;
        }

        // Razorpay Flow
        const options = {
          key: response.data.razorpay_key_id,
          amount: response.data.total * 100, // paisa
          currency: "INR",
          name: "Dr Agri AI",
          description: "Marketplace Purchase",
          order_id: response.data.razorpay_order_id,
          handler: async function (payment_response) {
            try {
              // Verify payment on backend
              await api.post('/payments/verify-payment', {
                razorpay_payment_id: payment_response.razorpay_payment_id,
                razorpay_order_id: payment_response.razorpay_order_id,
                razorpay_signature: payment_response.razorpay_signature,
                order_ref: response.data.order_ref
              });
              
              dispatch(clearCart());
              dispatch(closeCart());
              toast.success("Payment successful!");
              navigate(`/order-success/${response.data.order_ref}`);
            } catch (err) {
              console.error("Verification failed", err);
              toast.error("Payment verification failed.");
            }
          },
          prefill: {
            name: user?.name || "",
            email: user?.email || "",
            contact: user?.phone || ""
          },
          theme: {
            color: "#059669"
          },
          modal: {
            ondismiss: function() {
              setLoading(false);
            }
          }
        };

        const rzp = new window.Razorpay(options);
        rzp.on('payment.failed', function (resp) {
          idempotencyKeyRef.current = `cs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          toast.error(resp.error.description);
          setLoading(false);
        });
        rzp.open();

      } catch (error) {
        console.error(error);
        toast.error(classifyCheckoutError(error, paymentMethod, lang).message);
        setLoading(false);
      }
    };

    if (cleanAddress) {
      localStorage.setItem('dr_agri_delivery_address', formattedLine || cleanAddress);
      localStorage.setItem('dr_agri_delivery_pincode', trimmedPin);
      setLoading(true);
      await processPayment(formattedLine || cleanAddress, confirmedPin);
      return;
    }

    toast.error("Please enter your delivery address (village, district, PIN) before placing the order.");
    setShowAddressDetails(true);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            key="cart-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.5 }}
            exit={{ opacity: 0 }}
            onClick={() => dispatch(closeCart())}
            className="fixed inset-0 bg-black z-50"
          />

          {/* Sidebar */}
          <motion.div
            key="cart-drawer"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed top-0 right-0 h-full w-full sm:w-96 bg-white shadow-2xl z-50 flex flex-col"
          >
            {/* Header */}
            <div className="p-5 border-b border-gray-100 dark:border-[#1E3B2F] flex justify-between items-center bg-gray-50/50 dark:bg-[#0B1B15]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <ShoppingCart className="text-[#047857] dark:text-[#D3F881]" />{t("your_cart")}</h2>
              <button 
                onClick={() => dispatch(closeCart())}
                aria-label={t('close', 'Close')}
                className="p-2 hover:bg-gray-100 dark:hover:bg-[#13261F] rounded-full transition"
              >
                <X size={20} className="text-gray-500 dark:text-slate-300" />
              </button>
            </div>

            {/* Cart Items */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-gray-400">
                  <ShoppingCart size={48} className="mb-4 opacity-20" />
                  <p>{t("your_cart_is_empty_")}</p>
                </div>
              ) : (
                items.map((item) => {
                  const lineKey = getCartLineKey(item);
                  const maxStock = Number(item.stock_quantity) > 0 ? Number(item.stock_quantity) : 500;
                  return (
                    <div key={lineKey} className="flex gap-4 p-3 border border-gray-100 dark:border-[#1E3B2F] rounded-2xl bg-white dark:bg-[#11261E] shadow-sm">
                      <SafeProductImage
                        src={item.image_url}
                        alt={item.name}
                        category={item.category}
                        className="w-20 h-20 object-cover rounded-xl bg-gray-50 shrink-0"
                      />

                      <div className="flex-1 flex flex-col justify-between py-0.5 min-w-0">
                        <div>
                          <h3 className="font-bold text-gray-900 dark:text-white text-sm leading-tight line-clamp-2">{item.name}</h3>
                          {item.variant_label && (
                            <span className="inline-block text-[11px] font-medium text-slate-500 dark:text-slate-300 mt-0.5">
                              {item.variant_label}
                            </span>
                          )}
                          <p className="text-[#047857] dark:text-[#D3F881] font-bold mt-1">₹{Number(item.price || 0).toFixed(2)}</p>
                        </div>

                        <div className="flex justify-between items-center mt-2">
                          <div className="flex items-center gap-2 bg-gray-50 dark:bg-[#0B1B15] rounded-lg p-1 border border-gray-100 dark:border-[#1E3B2F]">
                            <button
                              type="button"
                              aria-label="Decrease quantity"
                              onClick={() =>
                                dispatch(
                                  updateQuantity({
                                    id: item.id,
                                    variant_id: item.variant_id,
                                    item_key: lineKey,
                                    quantity: Number(item.quantity || 1) - 1,
                                  })
                                )
                              }
                              className="p-1 hover:bg-white dark:hover:bg-[#13261F] rounded shadow-sm text-gray-600 dark:text-slate-300 transition cursor-pointer"
                            >
                              <Minus size={14} />
                            </button>
                            <span className="font-bold text-sm min-w-[20px] text-center text-gray-900 dark:text-white">{item.quantity}</span>
                            <button
                              type="button"
                              aria-label="Increase quantity"
                              disabled={Number(item.quantity || 1) >= maxStock}
                              onClick={() =>
                                dispatch(
                                  updateQuantity({
                                    id: item.id,
                                    variant_id: item.variant_id,
                                    item_key: lineKey,
                                    quantity: Number(item.quantity || 1) + 1,
                                  })
                                )
                              }
                              className="p-1 hover:bg-white dark:hover:bg-[#13261F] rounded shadow-sm text-gray-600 dark:text-slate-300 transition disabled:opacity-40 cursor-pointer"
                            >
                              <Plus size={14} />
                            </button>
                          </div>

                          <button
                            type="button"
                            aria-label={`Remove ${item.name}`}
                            onClick={() => dispatch(removeItem(lineKey))}
                            className="text-red-400 hover:text-red-600 transition p-1 cursor-pointer"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Checkout Area */}
            {items.length > 0 && (
              <div className="p-5 border-t border-gray-100 bg-gray-50 flex flex-col gap-4">
                
                {/* Structured Delivery Address & Map Pin */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide">Delivery Address</label>
                    <div className="flex items-center gap-2">
                      {token && (
                        <button
                          type="button"
                          onClick={() => setShowSaveLabel((v) => !v)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 hover:text-[#047857] cursor-pointer"
                        >
                          <BookmarkPlus size={13} /> Save
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowAddressDetails((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#047857] cursor-pointer"
                      >
                        Details {showAddressDetails ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                    </div>
                  </div>
                  {savedAddresses.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {savedAddresses.map((addr, idx) => (
                        <div
                          key={addr.id || addr._id || `addr-${idx}`}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                            selectedAddressId === addr.id
                              ? 'border-[#047857] bg-emerald-50 text-[#047857]'
                              : 'border-gray-200 bg-white text-gray-700 hover:border-[#047857]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => applySavedAddress(addr)}
                            className="cursor-pointer max-w-[140px] truncate"
                            title={addr.street_address}
                          >
                            {addr.label}{addr.is_default ? ' • Default' : ''}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete address ${addr.label}`}
                            onClick={() => handleDeleteSavedAddress(addr.id)}
                            className="text-gray-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {showSaveLabel && (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        placeholder="Label (e.g. Home, North Farm)"
                        value={addressLabel}
                        onChange={(e) => setAddressLabel(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 bg-white text-gray-900 border border-gray-200 rounded-lg text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingAddress}
                        onClick={handleSaveCurrentAddress}
                        className="px-3 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {savingAddress ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  )}
                  <input
                    type="text"
                    placeholder="Street / Farm Plot / House No."
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    className="w-full px-3 py-2 bg-white text-gray-900 placeholder-gray-400 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-green-500 outline-none"
                  />
                  {showAddressDetails && (
                    <div className="grid grid-cols-2 gap-2">
                      <input type="text" placeholder="Village" value={village} onChange={(e) => setVillage(e.target.value)} className="px-2.5 py-1.5 bg-white text-gray-900 border border-gray-200 rounded-lg text-xs" />
                      <input type="text" placeholder="Post Office (Optional)" value={postOffice} onChange={(e) => setPostOffice(e.target.value)} className="px-2.5 py-1.5 bg-white text-gray-900 border border-gray-200 rounded-lg text-xs" />
                      <input type="text" placeholder="Taluk" value={taluk} onChange={(e) => setTaluk(e.target.value)} className="px-2.5 py-1.5 bg-white text-gray-900 border border-gray-200 rounded-lg text-xs" />
                      <input type="text" placeholder="District" value={district} onChange={(e) => setDistrict(e.target.value)} className="px-2.5 py-1.5 bg-white text-gray-900 border border-gray-200 rounded-lg text-xs" />
                      <input type="text" inputMode="numeric" maxLength={6} placeholder="PIN Code *" value={pincode} onChange={(e) => setPincode(normalizePinInput(e.target.value))} className="px-2.5 py-1.5 bg-white text-gray-900 border border-gray-200 rounded-lg text-xs" />
                      <input type="text" placeholder="State" value={stateName} onChange={(e) => setStateName(e.target.value)} className="px-2.5 py-1.5 bg-white text-gray-900 border border-gray-200 rounded-lg text-xs" />
                      <input type="text" placeholder="Landmark (Optional)" value={landmark} onChange={(e) => setLandmark(e.target.value)} className="col-span-2 px-2.5 py-1.5 bg-white text-gray-900 border border-gray-200 rounded-lg text-xs" />
                      <input type="text" placeholder="Delivery instructions (e.g. call on arrival)" value={deliveryInstructions} onChange={(e) => setDeliveryInstructions(e.target.value)} className="col-span-2 px-2.5 py-1.5 bg-white text-gray-900 border border-gray-200 rounded-lg text-xs" />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPinModal(true)}
                    className={`w-full py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      confirmedPin ? 'border-[#047857] bg-emerald-50 text-[#047857]' : 'border-gray-200 bg-white text-gray-700 hover:border-[#047857]'
                    }`}
                  >
                    <MapPin size={14} />
                    {confirmedPin ? `Pinned: ${confirmedPin.lat}, ${confirmedPin.lng}` : 'Pin Exact Location on Map (Optional)'}
                  </button>
                </div>

                {/* Coupon Code */}
                <div className="relative">
                  <Tag className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                  <input 
                    type="text" 
                    placeholder="Coupon Code" 
                    value={couponCode}
                    onChange={e => setCouponCode(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-green-500 outline-none"
                  />
                </div>

                {/* Payment Methods */}
                <div>
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">{t("payment_method")}</p>
                  <div className="grid grid-cols-3 gap-2">
                    <button onClick={() => setPaymentMethod('card')} className={`flex flex-col items-center gap-1.5 p-2 rounded-xl border text-xs font-semibold transition ${paymentMethod === 'card' ? 'border-green-500 bg-green-50 text-green-700' : 'border-gray-200 bg-white text-gray-600 hover:border-green-300'}`}>
                      <CreditCard size={18} />{t("card")}</button>
                    <button onClick={() => setPaymentMethod('upi')} className={`flex flex-col items-center gap-1.5 p-2 rounded-xl border text-xs font-semibold transition ${paymentMethod === 'upi' ? 'border-green-500 bg-green-50 text-green-700' : 'border-gray-200 bg-white text-gray-600 hover:border-green-300'}`}>
                      <QrCode size={18} />{t("upi")}</button>
                    <button onClick={() => setPaymentMethod('cod')} className={`flex flex-col items-center gap-1.5 p-2 rounded-xl border text-xs font-semibold transition ${paymentMethod === 'cod' ? 'border-green-500 bg-green-50 text-green-700' : 'border-gray-200 bg-white text-gray-600 hover:border-green-300'}`}>
                      <Banknote size={18} />{t("cod")}</button>
                  </div>
                </div>

                {/* Subtotal & Navigation */}
                <div className="flex justify-between items-center pt-2">
                  <span className="text-gray-500 font-medium">{t("subtotal")}</span>
                  <span className="text-2xl font-black text-gray-900">₹{Number(totalAmount || 0).toFixed(2)}</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      dispatch(closeCart());
                      navigate('/marketplace/cart');
                    }}
                    className="py-2.5 px-3 rounded-xl border border-gray-200 bg-white text-gray-700 text-xs font-bold hover:border-[#047857] hover:text-[#047857] transition cursor-pointer"
                  >
                    {t('mkt_view_cart', 'View Full Cart')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      dispatch(closeCart());
                      navigate('/marketplace/checkout');
                    }}
                    className="py-2.5 px-3 rounded-xl bg-emerald-50 border border-[#047857]/30 text-[#047857] text-xs font-bold hover:bg-emerald-100 transition inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <span>{t('mkt_step_checkout', 'Full Checkout')}</span>
                    <ArrowRight size={13} />
                  </button>
                </div>

                <button 
                  onClick={handleCheckout}
                  disabled={loading}
                  className="w-full bg-[#047857] text-white py-3.5 rounded-xl font-bold hover:bg-[#065f46] transition shadow-lg flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
                >
                  {loading ? 'Processing...' : 'Place Order'}
                </button>
              </div>
            )}
          </motion.div>
        </>
      )}
      <AddressPinPickerModal
        isOpen={showPinModal}
        initialCoords={confirmedPin}
        onClose={() => setShowPinModal(false)}
        onConfirm={(coords) => {
          setConfirmedPin(coords);
          setShowPinModal(false);
          toast.success(`Delivery pin saved (${coords.lat}, ${coords.lng})`);
        }}
      />
    </AnimatePresence>
  );
};

export default CartSidebar;
