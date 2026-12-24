import { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle,
  Heart,
  Minus,
  Plus,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../../services/api';
import SafeProductImage from '../../components/marketplace/SafeProductImage';
import {
  getCartLineKey,
  moveToCart,
  removeItem,
  removeSavedItem,
  saveForLater,
  updateQuantity,
} from '../../store/slices/cartSlice';

const ShoppingCartPage = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const { items = [], savedForLater = [], totalAmount = 0 } = useSelector((state) => state.cart);
  const { token } = useSelector((state) => state.auth);

  const [couponCode, setCouponCode] = useState(() => sessionStorage.getItem('dr_agri_active_coupon') || '');
  const [couponResult, setCouponResult] = useState(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [availableOffers, setAvailableOffers] = useState([]);
  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  const fetchOffers = useCallback(async () => {
    try {
      const res = await api.get('/marketplace/offers');
      setAvailableOffers(Array.isArray(res?.data?.coupons) ? res.data.coupons : []);
    } catch {
      setAvailableOffers([]);
    }
  }, []);

  const refreshServerQuote = useCallback(
    async (activeCoupon = couponCode) => {
      if (!items.length || !token) {
        setQuote(null);
        return;
      }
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
          coupon_code: activeCoupon?.trim() || undefined,
          payment_method: 'card',
          delivery_slot: 'standard',
        });
        setQuote(res.data);
        if (activeCoupon?.trim() && res.data?.coupon_valid) {
          setCouponResult({
            valid: true,
            code: activeCoupon.trim().toUpperCase(),
            discount_amount: res.data.discount_applied,
          });
        }
      } catch {
        setQuote(null);
      } finally {
        setQuoteLoading(false);
      }
    },
    [items, token, couponCode]
  );

  useEffect(() => {
    fetchOffers();
  }, [fetchOffers]);

  useEffect(() => {
    refreshServerQuote();
  }, [refreshServerQuote]);

  const handleApplyCoupon = async (codeOverride = null) => {
    const code = String(codeOverride ?? couponCode).trim().toUpperCase();
    if (!code) return;
    setValidatingCoupon(true);
    try {
      const res = await api.post('/payments/coupons/validate', {
        code,
        items: items.map((it) => ({
          id: String(it.id || it.product_id),
          product_id: String(it.id || it.product_id),
          variant_id: it.variant_id || undefined,
          purchase_mode: it.purchase_mode || 'onetime',
          name: it.name,
          price: Number(it.price || 0),
          quantity: Math.max(1, Number(it.quantity || 1)),
        })),
      });
      setCouponCode(code);
      setCouponResult(res.data);
      sessionStorage.setItem('dr_agri_active_coupon', code);
      toast.success(`Coupon ${code} applied (-₹${Number(res.data.discount_amount || 0).toFixed(2)})`);
      refreshServerQuote(code);
    } catch (err) {
      setCouponResult({ valid: false, error: err?.response?.data?.detail || 'Invalid coupon code' });
      toast.error(err?.response?.data?.detail || 'Invalid coupon code');
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleClearCoupon = () => {
    setCouponCode('');
    setCouponResult(null);
    sessionStorage.removeItem('dr_agri_active_coupon');
    refreshServerQuote('');
  };

  const handleMoveToWishlist = async (item) => {
    const pid = String(item.id || item.product_id);
    try {
      const saved = JSON.parse(localStorage.getItem('agrivision_wishlist') || '[]');
      const next = Array.from(new Set([...saved, pid]));
      localStorage.setItem('agrivision_wishlist', JSON.stringify(next));
      if (token) {
        await api.post(`/marketplace/wishlist/${pid}`).catch(() => {});
      }
      dispatch(removeItem(getCartLineKey(item)));
      toast.success(`${item.name} moved to Wishlist`);
    } catch {
      dispatch(removeItem(getCartLineKey(item)));
    }
  };

  const subtotalVal = Number(quote?.subtotal ?? totalAmount ?? 0);
  const discountVal = Number(quote?.discount_applied ?? (couponResult?.valid ? couponResult.discount_amount : 0));
  const deliveryVal = quote ? Number(quote.delivery_fee || 0) : subtotalVal >= 999 || subtotalVal === 0 ? 0 : 40;
  const freeAbove = Number(quote?.free_delivery_above ?? 999);
  const gstVal = Number(quote?.gst_total ?? 0);
  const finalTotal = Number(quote?.total_amount ?? Math.max(0, subtotalVal - discountVal + deliveryVal));
  const freeProgress = freeAbove > 0 ? Math.min(100, Math.round((Math.max(0, subtotalVal - discountVal) / freeAbove) * 100)) : 100;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mb-1">
            <Link to="/marketplace" className="hover:text-[#047857]">Marketplace</Link>
            <span>/</span>
            <span className="text-slate-800 dark:text-slate-200 font-semibold">{t('mkt_shopping_cart', 'Shopping Cart')}</span>
          </nav>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <ShoppingCart className="text-[#047857] dark:text-[#D3F881]" size={28} />
            <span>{t('mkt_shopping_cart', 'Shopping Cart')} ({items.reduce((s, i) => s + Number(i.quantity || 1), 0)})</span>
          </h1>
        </div>

        <Link
          to="/marketplace"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-[#047857]"
        >
          <ArrowLeft size={16} />
          {t('continue_shopping', 'Continue Shopping')}
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-12 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-[#047857] dark:text-[#D3F881]">
            <ShoppingBag size={32} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">{t('your_cart_is_empty_', 'Your cart is empty')}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {t('mkt_empty_cart_desc', 'Browse certified seeds, nursery saplings, crop nutrition, and farming tools tailored to Indian farms.')}
          </p>
          <Link
            to="/marketplace"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white font-bold text-sm"
          >
            {t('mkt_browse_catalog', 'Explore Agricultural Inputs')}
            <ArrowRight size={16} />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Items & Saved for Later */}
          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] divide-y divide-slate-100 dark:divide-[#1E3B2F] overflow-hidden">
              {items.map((item) => {
                const lineKey = getCartLineKey(item);
                const maxStock = Number(item.stock_quantity) > 0 ? Number(item.stock_quantity) : 500;
                const qty = Number(item.quantity || 1);
                return (
                  <div key={lineKey} className="p-4 sm:p-6 flex flex-col sm:flex-row gap-4 sm:items-center justify-between">
                    <div className="flex gap-4 items-start min-w-0">
                      <Link
                        to={`/marketplace/product/${item.id}`}
                        className="w-24 h-24 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1B15] border border-slate-200 dark:border-[#1E3B2F] overflow-hidden shrink-0 flex items-center justify-center"
                      >
                        <SafeProductImage src={item.image_url} alt={item.name} category={item.category} className="w-full h-full object-cover" />
                      </Link>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#047857] dark:text-[#D3F881]">
                            {item.category}
                          </span>
                          {item.variant_label && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1E3B2F] text-slate-600 dark:text-slate-300">
                              {item.variant_label}
                            </span>
                          )}
                          {item.purchase_mode === 'subscribe' && (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881]">
                              10% Sub Applied
                            </span>
                          )}
                        </div>
                        <Link
                          to={`/marketplace/product/${item.id}`}
                          className="font-bold text-base sm:text-lg text-slate-900 dark:text-white hover:text-[#047857] line-clamp-1"
                        >
                          {item.name}
                        </Link>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {item.brand || item.seller_name || 'Dr Agri Catalog Partner'} •{' '}
                          {maxStock < 500 ? `${maxStock} available` : 'In stock'}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              dispatch(saveForLater(lineKey));
                              toast.info(`${item.name} saved for later`);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#047857] cursor-pointer"
                          >
                            <Bookmark size={13} /> Save for Later
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveToWishlist(item)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-600 cursor-pointer"
                          >
                            <Heart size={13} /> Move to Wishlist
                          </button>
                          <button
                            type="button"
                            onClick={() => dispatch(removeItem(lineKey))}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-3 shrink-0">
                      <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] p-1">
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${item.name}`}
                          onClick={() =>
                            dispatch(updateQuantity({ id: item.id, variant_id: item.variant_id, item_key: lineKey, quantity: qty - 1 }))
                          }
                          className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white dark:hover:bg-[#13261F] text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          <Minus size={14} />
                        </button>
                        <span className="w-9 text-center font-bold text-sm text-slate-900 dark:text-white" data-testid={`cart-qty-${lineKey}`}>
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${item.name}`}
                          disabled={qty >= maxStock}
                          onClick={() =>
                            dispatch(updateQuantity({ id: item.id, variant_id: item.variant_id, item_key: lineKey, quantity: qty + 1 }))
                          }
                          className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white dark:hover:bg-[#13261F] text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                        >
                          <Plus size={14} />
                        </button>
                      </div>

                      <div className="text-right">
                        <p className="text-lg font-extrabold text-slate-900 dark:text-white">
                          ₹{(Number(item.price || 0) * qty).toFixed(2)}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          ₹{Number(item.price || 0).toFixed(2)} each
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Coupon & Order Summary */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 sm:p-6 space-y-5">
              {/* Free shipping meter */}
              <div className="p-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1B15] border border-slate-200/80 dark:border-[#1E3B2F] space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Truck size={15} className="text-[#047857] dark:text-[#D3F881]" />
                  {deliveryVal === 0 ? (
                    <span>You qualify for Free Delivery</span>
                  ) : (
                    <span>Add ₹{Math.max(0, freeAbove - Math.max(0, subtotalVal - discountVal)).toFixed(0)} more for Free Delivery</span>
                  )}
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-[#1E3B2F] overflow-hidden">
                  <div className="h-full bg-[#047857] transition-all" style={{ width: `${freeProgress}%` }} />
                </div>
              </div>

              {/* Coupon Box */}
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Tag size={13} /> {t('mkt_promo_coupon', 'Apply Coupon')}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    placeholder="Enter coupon code"
                    className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] text-sm font-semibold text-slate-900 dark:text-white"
                  />
                  {couponResult?.valid ? (
                    <button
                      type="button"
                      onClick={handleClearCoupon}
                      className="px-4 py-2.5 rounded-xl border border-rose-200 text-rose-600 text-xs font-bold cursor-pointer"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={validatingCoupon || !couponCode.trim()}
                      onClick={() => handleApplyCoupon()}
                      className="px-4 py-2.5 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      {validatingCoupon ? 'Checking...' : 'Apply'}
                    </button>
                  )}
                </div>
                {availableOffers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {availableOffers.slice(0, 3).map((c) => (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => handleApplyCoupon(c.code)}
                        className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881] border border-[#047857]/20 cursor-pointer"
                      >
                        {c.code}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Price Breakdown */}
              <div className="space-y-2.5 text-sm border-t border-slate-100 dark:border-[#1E3B2F] pt-4">
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>{t('subtotal', 'Items Subtotal')}</span>
                  <span className="font-semibold text-slate-900 dark:text-white">₹{subtotalVal.toFixed(2)}</span>
                </div>
                {discountVal > 0 && (
                  <div className="flex justify-between text-[#047857] dark:text-[#D3F881]">
                    <span>Coupon Discount</span>
                    <span className="font-bold">-₹{discountVal.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Delivery Charges</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {deliveryVal === 0 ? 'Free' : `₹${deliveryVal.toFixed(2)}`}
                  </span>
                </div>
                {gstVal > 0 && (
                  <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Included GST Component</span>
                    <span>₹{gstVal.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline border-t border-slate-200 dark:border-[#1E3B2F] pt-3">
                  <span className="font-bold text-slate-900 dark:text-white">{t('total_price', 'Total Amount')}</span>
                  <span className="text-2xl font-extrabold text-slate-900 dark:text-white" data-testid="cart-final-total">
                    {quoteLoading ? '...' : `₹${finalTotal.toFixed(2)}`}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate('/marketplace/checkout')}
                className="w-full py-3.5 px-6 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white font-bold text-sm shadow-md transition inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <CheckCircle size={17} />
                <span>{t('mkt_proceed_checkout', 'Proceed to Checkout')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saved for Later */}
      {savedForLater.length > 0 && (
        <div className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 sm:p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Saved for Later ({savedForLater.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {savedForLater.map((item) => {
              const lineKey = getCartLineKey(item);
              return (
                <div key={lineKey} className="p-4 rounded-2xl border border-slate-200 dark:border-[#1E3B2F] flex gap-3 items-center justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <SafeProductImage src={item.image_url} alt={item.name} category={item.category} className="w-16 h-16 rounded-xl object-cover shrink-0" />
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm text-slate-900 dark:text-white truncate">{item.name}</h3>
                      <p className="text-sm font-bold text-[#047857] dark:text-[#D3F881]">₹{Number(item.price || 0).toFixed(2)}</p>
                      <div className="flex items-center gap-3 mt-1.5">
                        <button
                          type="button"
                          onClick={() => dispatch(moveToCart(lineKey))}
                          className="text-xs font-bold text-[#047857] hover:underline cursor-pointer"
                        >
                          Move to Cart
                        </button>
                        <button
                          type="button"
                          onClick={() => dispatch(removeSavedItem(lineKey))}
                          className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default ShoppingCartPage;
