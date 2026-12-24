import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle,
  Heart,
  Info,
  Leaf,
  Loader2,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Star,
  Truck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import SafeProductImage from './SafeProductImage';
import {
  computeProductPricing,
  getCategorySpecifications,
  getProductImages,
  isSubscriptionEligible,
  sanitizeProductDescription,
} from '../../utils/productUtils';

const ProductDetailsModal = ({
  product,
  detailLoading = false,
  detailError = null,
  onRetryDetail = null,
  onClose,
  wishlist = [],
  onToggleWishlist,
  onAddToCart,
  onBuyNow,
  reviews = [],
  reviewsLoading = false,
  newReview,
  onChangeReview,
  onSubmitReview,
  reviewSubmitting = false,
  savedPincode = '',
}) => {
  const { t } = useTranslation();
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [qty, setQty] = useState(1);
  const [purchaseMode, setPurchaseMode] = useState('onetime');

  const [pincode, setPincode] = useState(() => {
    const clean = String(savedPincode || '').replace(/\D/g, '');
    return clean.length === 6 ? clean : '';
  });
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinResult, setPinResult] = useState(null);

  const prevProductIdRef = useRef(null);
  const productId = product?.id || null;
  const productStock = Number(product?.stock_quantity || 0);

  useEffect(() => {
    if (!productId || prevProductIdRef.current === productId) return;
    prevProductIdRef.current = productId;
    setSelectedImageIdx(0);
    setZoomed(false);
    setFullscreenOpen(false);
    setActiveTab('overview');
    setQty(productStock > 0 ? 1 : 0);
    setPurchaseMode('onetime');
    setPinResult(null);
    setPinError('');
  }, [productId, productStock]);

  useEffect(() => {
    const clean = String(savedPincode || '').replace(/\D/g, '');
    if (/^[1-9]\d{5}$/.test(clean)) {
      setPincode((prev) => (prev ? prev : clean));
    }
  }, [savedPincode]);

  useEffect(() => {
    if (!product) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (fullscreenOpen) {
          setFullscreenOpen(false);
        } else {
          onClose?.();
        }
      } else if (e.key === 'ArrowRight' && getProductImages(product).length > 1) {
        setSelectedImageIdx((idx) => (idx + 1) % getProductImages(product).length);
        setZoomed(false);
      } else if (e.key === 'ArrowLeft' && getProductImages(product).length > 1) {
        const len = getProductImages(product).length;
        setSelectedImageIdx((idx) => (idx - 1 + len) % len);
        setZoomed(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [product, fullscreenOpen, onClose]);

  if (!product) return null;

  const images = getProductImages(product);
  const activeImage = images[selectedImageIdx] || null;
  const maxStock = Math.max(0, Number(product.stock_quantity || 0));
  const outOfStock = maxStock === 0;
  const canSubscribe = isSubscriptionEligible(product);
  const pricing = computeProductPricing(product, outOfStock ? 1 : qty, purchaseMode);
  const specs = getCategorySpecifications(product);
  const cleanDescription = sanitizeProductDescription(product.description, product.name, product.category);
  const inWishlist = wishlist.includes(product.id);
  const reviewCount = Number(product.review_count || reviews.length || 0);
  const avgRating = Number(product.average_rating || 0);
  const aiGuidance = product.ai_guidance || {
    recommended: false,
    explanation: t('mkt_ai_no_match', 'No active crop plot or disease scan in your profile matches this item yet.'),
    limitations: t('mkt_ai_limitations', 'Decision support only based on saved records; confirm printed packaging dosage before field use.'),
  };

  const handleQtyStep = (nextVal) => {
    if (outOfStock) return;
    const bounded = Math.max(1, Math.min(maxStock, Number(nextVal) || 1));
    setQty(bounded);
  };

  const handleCheckPincode = async (e) => {
    e?.preventDefault?.();
    const cleanPin = pincode.trim();
    if (!/^[1-9]\d{5}$/.test(cleanPin)) {
      setPinError(t('mkt_invalid_pin', 'Please enter a valid 6-digit Indian PIN code.'));
      setPinResult(null);
      return;
    }
    setPinLoading(true);
    setPinError('');
    try {
      const res = await api.get('/shipping/serviceability', {
        params: {
          pincode: cleanPin,
          subtotal: pricing.totalPrice,
          category: product.category,
        },
      });
      setPinResult(res.data);
    } catch (err) {
      setPinResult(null);
      setPinError(err?.response?.data?.detail || t('mkt_pin_check_failed', 'Unable to verify PIN code right now.'));
    } finally {
      setPinLoading(false);
    }
  };

  const buildCartPayload = () => ({
    ...product,
    price: pricing.unitPrice,
    original_price: pricing.originalPrice,
    purchase_mode: pricing.isSubscribed ? 'subscribe' : 'onetime',
    quantity: Math.max(1, Math.min(maxStock, qty || 1)),
  });

  const tabs = [
    { id: 'overview', label: t('mkt_tab_overview', 'Overview') },
    { id: 'specs', label: t('mkt_tab_specs', 'Specifications') },
    { id: 'ai_guidance', label: t('mkt_tab_ai_guidance', 'AI Guidance') },
    { id: 'reviews', label: `${t('mkt_tab_reviews', 'Reviews')} (${reviewCount})` },
  ];

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-0 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
    >
      <div
        className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 bg-white dark:bg-[#0B1B15] text-slate-900 dark:text-slate-100 w-full h-full md:h-[88vh] md:max-w-5xl md:rounded-3xl shadow-2xl border border-slate-200 dark:border-[#1E3B2F] grid grid-cols-1 md:grid-cols-12 overflow-hidden">
        {/* Left Pane: Product Gallery */}
        <div className="md:col-span-5 bg-[#F8FAFC] dark:bg-[#081510] border-b md:border-b-0 md:border-r border-slate-200 dark:border-[#1E3B2F] p-4 sm:p-6 flex flex-col justify-between gap-4 min-h-0">
          <div className="flex items-center justify-between md:hidden">
            <span className="text-xs font-bold uppercase tracking-wider text-[#047857] dark:text-[#D3F881]">
              {product.category}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('close', 'Close')}
              className="p-2 rounded-full bg-white dark:bg-[#13261F] border border-slate-200 dark:border-[#1E3B2F] text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <div
            className="relative flex-1 min-h-[200px] sm:min-h-[260px] md:min-h-[340px] rounded-2xl bg-white dark:bg-[#11261E] border border-slate-200/80 dark:border-[#1E3B2F] flex items-center justify-center overflow-hidden group"
          >
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="w-full h-full flex items-center justify-center p-4 cursor-zoom-in focus:outline-none"
              aria-label={zoomed ? t('mkt_zoom_out', 'Reset image zoom') : t('mkt_zoom_in', 'Zoom product image')}
            >
              <SafeProductImage
                src={activeImage}
                alt={product.name}
                category={product.category}
                loading="eager"
                className={`max-h-[230px] sm:max-h-[300px] md:max-h-[380px] w-auto object-contain transition-transform duration-300 ${
                  zoomed ? 'scale-150 cursor-zoom-out' : 'group-hover:scale-105'
                }`}
              />
            </button>

            <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                aria-label={zoomed ? t('mkt_zoom_out', 'Zoom out') : t('mkt_zoom_in', 'Zoom in')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/95 dark:bg-[#13261F]/95 border border-slate-200 dark:border-[#1E3B2F] text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-xs cursor-pointer"
              >
                {zoomed ? <ZoomOut size={14} /> : <ZoomIn size={14} />}
                <span>{zoomed ? t('mkt_reset_zoom', 'Reset') : t('mkt_zoom', 'Zoom')}</span>
              </button>
              <button
                type="button"
                onClick={() => setFullscreenOpen(true)}
                aria-label={t('mkt_fullscreen', 'Fullscreen image preview')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/95 dark:bg-[#13261F]/95 border border-slate-200 dark:border-[#1E3B2F] text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-xs cursor-pointer"
              >
                <Maximize2 size={14} />
              </button>
            </div>
          </div>

          {images.length > 0 && (
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
              {images.map((imgUrl, idx) => (
                <button
                  key={`${imgUrl}-${idx}`}
                  type="button"
                  onClick={() => {
                    setSelectedImageIdx(idx);
                    setZoomed(false);
                  }}
                  aria-label={`${product.name} thumbnail ${idx + 1}`}
                  aria-pressed={selectedImageIdx === idx}
                  className={`w-14 h-14 sm:w-16 sm:h-16 rounded-xl border-2 p-1 bg-white dark:bg-[#11261E] shrink-0 overflow-hidden transition cursor-pointer ${
                    selectedImageIdx === idx
                      ? 'border-[#047857] ring-2 ring-[#047857]/20'
                      : 'border-slate-200 dark:border-[#1E3B2F] opacity-75 hover:opacity-100'
                  }`}
                >
                  <SafeProductImage
                    src={imgUrl}
                    alt={`${product.name} view ${idx + 1}`}
                    category={product.category}
                    className="w-full h-full object-cover rounded-lg"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Pane: Header + Scrollable Details + Docked Non-Overlapping Footer */}
        <div className="md:col-span-7 flex flex-col h-full min-h-0 bg-white dark:bg-[#0B1B15]">
          {/* Fixed Compact Header */}
          <div className="shrink-0 px-5 sm:px-7 pt-5 pb-4 border-b border-slate-100 dark:border-[#1E3B2F] space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#047857] dark:text-[#D3F881] bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full">
                    {product.category}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                    {product.seller_verified && <ShieldCheck size={13} className="text-[#047857] dark:text-[#D3F881]" />}
                    {product.seller_name || 'Dr Agri Catalog Partner'}
                  </span>
                </div>
                <h2 id="product-modal-title" className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1.5 leading-snug">
                  {product.name}
                </h2>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleWishlist?.(product.id)}
                  aria-label={inWishlist ? t('mkt_remove_wishlist', 'Remove from wishlist') : t('mkt_add_wishlist', 'Add to wishlist')}
                  className={`p-2 rounded-full border transition cursor-pointer ${
                    inWishlist
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-600'
                      : 'bg-slate-50 dark:bg-[#13261F] border-slate-200 dark:border-[#1E3B2F] text-slate-500 dark:text-slate-300 hover:text-rose-500'
                  }`}
                >
                  <Heart size={18} fill={inWishlist ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('close', 'Close')}
                  className="hidden md:flex p-2 rounded-full bg-slate-50 dark:bg-[#13261F] border border-slate-200 dark:border-[#1E3B2F] text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E3B2F] cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-sm">
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800">
                <Star size={13} className={avgRating > 0 ? 'text-amber-500 fill-amber-500' : 'text-slate-400'} />
                <span className="font-bold text-amber-800 dark:text-amber-300">
                  {reviewCount > 0 ? avgRating.toFixed(1) : t('mkt_unrated', 'Unrated')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('reviews')}
                className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-[#047857] underline underline-offset-4 cursor-pointer"
              >
                {reviewCount} {t('mkt_reviews_word', reviewCount === 1 ? 'Review' : 'Reviews')}
              </button>
              <span
                className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                  outOfStock
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    : maxStock <= 5
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                }`}
              >
                {outOfStock
                  ? t('out_of_stock', 'Out of Stock')
                  : `${maxStock} ${t('mkt_available', 'Available')}`}
              </span>
            </div>
          </div>

          {/* Independently Scrollable Content Region (never obscured by footer) */}
          <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 py-5 space-y-5">
            {detailError && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                <span className="inline-flex items-center gap-1.5">
                  <AlertCircle size={14} /> {detailError}
                </span>
                {onRetryDetail && (
                  <button type="button" onClick={onRetryDetail} className="font-bold underline cursor-pointer">
                    {t('retry', 'Retry')}
                  </button>
                )}
              </div>
            )}

            {/* Price & Stock Strip */}
            <div className="flex flex-wrap items-baseline justify-between gap-3 bg-[#F8FAFC] dark:bg-[#13261F] p-4 rounded-2xl border border-slate-200/80 dark:border-[#1E3B2F]">
              <div>
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
                    ₹{pricing.sellingPrice.toFixed(2)}
                  </span>
                  {pricing.originalPrice > pricing.sellingPrice && (
                    <span className="text-sm text-slate-400 line-through">
                      ₹{pricing.originalPrice.toFixed(2)}
                    </span>
                  )}
                  {pricing.discountPct > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold">
                      {pricing.discountPct}% OFF
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {product.unit ? `${t('mkt_unit_label', 'Unit')}: ${product.unit}` : t('mkt_incl_taxes', 'Verified catalog price')}
                </p>
              </div>

              {/* Quantity Stepper inside scroll container — never overlapped */}
              <div className="flex flex-col items-end gap-1" data-testid="qty-stepper">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t('mkt_quantity', 'Quantity')}
                </span>
                <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#0B1B15] p-0.5">
                  <button
                    type="button"
                    disabled={outOfStock || qty <= 1}
                    onClick={() => handleQtyStep(qty - 1)}
                    aria-label={t('mkt_decrease_qty', 'Decrease quantity')}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#13261F] disabled:opacity-40 cursor-pointer"
                  >
                    <Minus size={15} />
                  </button>
                  <input
                    type="number"
                    aria-label={t('mkt_quantity_input', 'Product quantity')}
                    min={outOfStock ? 0 : 1}
                    max={maxStock}
                    disabled={outOfStock}
                    value={qty}
                    onChange={(e) => handleQtyStep(e.target.value)}
                    className="w-12 text-center text-sm font-bold bg-transparent text-slate-900 dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={outOfStock || qty >= maxStock}
                    onClick={() => handleQtyStep(qty + 1)}
                    aria-label={t('mkt_increase_qty', 'Increase quantity')}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#13261F] disabled:opacity-40 cursor-pointer"
                  >
                    <Plus size={15} />
                  </button>
                </div>
              </div>
            </div>

            {/* Context-Aware AI Banner (Rendered ONLY when backed by real crop/scan match) */}
            {aiGuidance?.recommended && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-start gap-2.5 text-xs">
                <Sparkles size={16} className="text-[#047857] dark:text-[#D3F881] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-emerald-900 dark:text-emerald-200">
                    {t('mkt_ai_matched_banner', 'Matches Your Farm Profile')}
                  </p>
                  <p className="text-emerald-800 dark:text-emerald-300 mt-0.5">{aiGuidance.explanation}</p>
                </div>
              </div>
            )}

            {/* PIN Code Delivery Availability Checker */}
            <form
              onSubmit={handleCheckPincode}
              className="p-4 rounded-2xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#13261F] space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="product-pincode-input" className="text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                  <MapPin size={14} className="text-[#047857] dark:text-[#D3F881]" />
                  {t('mkt_check_delivery', 'Check Delivery Availability')}
                </label>
                {pinResult?.serviceable && (
                  <span className="text-xs font-semibold text-[#047857] dark:text-[#D3F881] inline-flex items-center gap-1">
                    <Truck size={13} />
                    {pinResult.delivery_fee === 0
                      ? t('mkt_free_delivery', 'Free Delivery')
                      : `${t('mkt_shipping_fee', 'Shipping')}: ₹${pinResult.delivery_fee}`}
                  </span>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  id="product-pincode-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={t('mkt_enter_pincode', 'Enter 6-digit PIN (e.g. 560001)')}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#047857]"
                />
                <button
                  type="submit"
                  disabled={pinLoading}
                  className="px-4 py-2 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white text-xs font-bold disabled:opacity-60 cursor-pointer inline-flex items-center gap-1.5"
                >
                  {pinLoading && <Loader2 size={13} className="animate-spin" />}
                  {t('mkt_check_btn', 'Check')}
                </button>
              </div>

              {pinError && <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{pinError}</p>}
              {pinResult && (
                pinResult.serviceable ? (
                  <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5 pt-1">
                    <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                      {t('mkt_est_delivery', 'Estimated delivery')}:{' '}
                      {pinResult.estimated_delivery_from} to {pinResult.estimated_delivery_to} ({pinResult.estimated_days_min}–{pinResult.estimated_days_max} days)
                    </p>
                    <p>
                      {pinResult.region_hint}
                      {pinResult.cod_available ? ` • ${t('mkt_cod_avail', 'Cash on Delivery available')}` : ''}
                      {pinResult.free_delivery_above > 0 && pinResult.delivery_fee > 0
                        ? ` • Free above ₹${pinResult.free_delivery_above}`
                        : ''}
                    </p>
                    {pinResult.perishable_note && (
                      <p className="text-amber-700 dark:text-amber-300">{pinResult.perishable_note}</p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium pt-1">
                    {pinResult.reason || t('mkt_pin_not_serviceable', 'Not currently serviceable for this PIN code.')}
                  </p>
                )
              )}
            </form>

            {/* Navigation Tabs */}
            <div className="flex gap-2 sm:gap-4 border-b border-slate-200 dark:border-[#1E3B2F] overflow-x-auto" role="tablist">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`pb-2.5 px-1 text-xs sm:text-sm font-bold whitespace-nowrap border-b-2 transition cursor-pointer ${
                    activeTab === tab.id
                      ? 'border-[#047857] text-[#047857] dark:border-[#D3F881] dark:text-[#D3F881]'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Active Tab Body */}
            {detailLoading ? (
              <div className="space-y-3 animate-pulse">
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
                <div className="h-20 bg-slate-200 dark:bg-slate-800 rounded" />
              </div>
            ) : activeTab === 'overview' ? (
              <div className="space-y-4">
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{cleanDescription}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#13261F] border border-slate-200/80 dark:border-[#1E3B2F]">
                    <p className="font-bold text-slate-900 dark:text-white">{t('mkt_supply_source', 'Seller & Dispatch')}</p>
                    <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                      {product.seller_name || 'Dr Agri Catalog Partner'} •{' '}
                      {product.seller_verified ? t('mkt_verified_seller', 'Verified Account') : t('mkt_standard_listing', 'Catalog Listing')}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#13261F] border border-slate-200/80 dark:border-[#1E3B2F]">
                    <p className="font-bold text-slate-900 dark:text-white">{t('mkt_input_classification', 'Input Details')}</p>
                    <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                      {product.certification_label || product.category}
                    </p>
                  </div>
                </div>
              </div>
            ) : activeTab === 'specs' ? (
              <div className="divide-y divide-slate-100 dark:divide-[#1E3B2F] border border-slate-200 dark:border-[#1E3B2F] rounded-2xl overflow-hidden">
                {specs.map((row, idx) => (
                  <div key={`${row.label}-${idx}`} className="flex flex-col sm:flex-row sm:justify-between gap-1 px-4 py-3 bg-white dark:bg-[#13261F] text-sm">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">{row.label}</span>
                    <span className="font-bold text-slate-900 dark:text-white sm:text-right">{row.value}</span>
                  </div>
                ))}
              </div>
            ) : activeTab === 'ai_guidance' ? (
              <div className="space-y-3">
                <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#13261F] border border-slate-200 dark:border-[#1E3B2F] space-y-2 text-sm">
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                    <Sparkles size={16} className="text-[#047857] dark:text-[#D3F881]" />
                    <span>
                      {aiGuidance.recommended
                        ? t('mkt_ai_supported', 'Personalized Crop Compatibility Note')
                        : t('mkt_ai_not_triggered', 'No Active Farm Match Detected')}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{aiGuidance.explanation}</p>
                </div>

                {(product.safety_precautions ||
                  ['pesticide', 'fungicide'].includes(String(product.category || '').toLowerCase()) ||
                  product.dosage_per_acre) && (
                  <div className="p-4 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-1.5 text-xs">
                    <p className="font-bold text-rose-900 dark:text-rose-200">
                      {t('mkt_safety_title', 'Mandatory Safety Precautions')}
                    </p>
                    {product.dosage_per_acre && (
                      <p className="font-semibold text-rose-800 dark:text-rose-300">
                        {t('mkt_dosage_reference', 'Dosage reference')}: {product.dosage_per_acre}
                      </p>
                    )}
                    <p className="text-rose-800 dark:text-rose-300 leading-relaxed">
                      {product.safety_precautions ||
                        t(
                          'mkt_safety_body',
                          'Wear protective gloves and face mask while mixing or spraying, keep away from children and water sources, and follow printed packaging instructions before harvest.'
                        )}
                    </p>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                  <Info size={15} className="shrink-0 mt-0.5" />
                  <span>{aiGuidance.limitations}</span>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <form onSubmit={onSubmitReview} className="p-4 rounded-2xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#13261F] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">{t('rate_this_product', 'Rate this product')}</span>
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => onChangeReview?.({ ...newReview, rating: s })}
                          aria-label={`Rate ${s} stars`}
                          className="cursor-pointer"
                        >
                          <Star size={20} className={s <= (newReview?.rating || 5) ? 'text-amber-400 fill-amber-400' : 'text-slate-300 dark:text-slate-600'} />
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    required
                    rows={2}
                    value={newReview?.comment || ''}
                    onChange={(e) => onChangeReview?.({ ...newReview, comment: e.target.value })}
                    placeholder={t('mkt_review_placeholder', 'Share genuine field experience with quality, germination, or packaging...')}
                    className="w-full rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#0B1B15] p-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#047857]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={reviewSubmitting}
                      className="px-4 py-2 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                    >
                      {reviewSubmitting ? t('posting', 'Posting...') : t('post_review', 'Post Review')}
                    </button>
                  </div>
                </form>

                {reviewsLoading ? (
                  <p className="text-xs text-slate-500 text-center py-4">{t('loading', 'Loading reviews...')}</p>
                ) : reviews.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400 bg-[#F8FAFC] dark:bg-[#13261F] rounded-2xl border border-dashed border-slate-200 dark:border-[#1E3B2F]">
                    {t('be_the_first_to_revi', 'Be the first farmer to review this product.')}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {reviews.map((r, idx) => (
                      <div key={r._id || idx} className="p-4 rounded-2xl border border-slate-100 dark:border-[#1E3B2F] bg-white dark:bg-[#13261F] space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-slate-900 dark:text-white">{r.user_name || 'Farmer'}</span>
                            {r.verified_purchase && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881]">
                                <CheckCircle size={11} /> {t('mkt_verified_buyer', 'Verified Buyer')}
                              </span>
                            )}
                          </div>
                          <div className="flex">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star key={s} size={12} className={s <= r.rating ? 'text-amber-400 fill-amber-400' : 'text-slate-300 dark:text-slate-600'} />
                            ))}
                          </div>
                        </div>
                        <p className="text-sm text-slate-600 dark:text-slate-300">{r.comment}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Docked Footer — Strictly Separate Flex Item so It Never Overlaps Content */}
          <div className="shrink-0 border-t border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#0D211A] px-5 sm:px-7 py-4 space-y-3">
            {canSubscribe && (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#13261F]">
                <button
                  type="button"
                  onClick={() => setPurchaseMode('onetime')}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                    purchaseMode === 'onetime'
                      ? 'bg-white dark:bg-[#0B1B15] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {t('one_time_purchase', 'One Time Purchase')}
                </button>
                <button
                  type="button"
                  onClick={() => setPurchaseMode('subscribe')}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    purchaseMode === 'subscribe'
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881] shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Leaf size={13} />
                  <span>{t('subscribe___save_10_', 'Subscribe & Save 10%')}</span>
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white" data-testid="modal-total-price">
                    ₹{pricing.totalPrice.toFixed(2)}
                  </span>
                  {pricing.isSubscribed && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881] text-[11px] font-bold">
                      {t('mkt_sub_savings', '10% Sub Savings')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  {t('total_price', 'Total Price')} ({qty} × ₹{pricing.unitPrice.toFixed(2)})
                </p>
              </div>

              <div className="flex items-center gap-2.5 flex-1 sm:flex-none justify-end">
                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={() => onAddToCart?.(buildCartPayload(), Math.max(1, qty))}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 rounded-xl border border-[#047857] text-[#047857] dark:text-[#D3F881] dark:border-[#D3F881] font-bold text-sm hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ShoppingCart size={16} />
                  <span>{outOfStock ? t('out_of_stock', 'Out of Stock') : t('add_to_cart', 'Add to Cart')}</span>
                </button>
                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={() => onBuyNow?.(buildCartPayload(), Math.max(1, qty))}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-3 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white font-bold text-sm transition shadow-md disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ShoppingBag size={16} />
                  <span>{t('mkt_buy_now', 'Buy Now')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen Image Lightbox */}
      {fullscreenOpen && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/95 flex items-center justify-center p-4 sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label={t('mkt_fullscreen_viewer', 'Fullscreen Product Preview')}
          onClick={() => setFullscreenOpen(false)}
        >
          <button
            type="button"
            onClick={() => setFullscreenOpen(false)}
            aria-label={t('close', 'Close fullscreen preview')}
            className="absolute top-5 right-5 p-3 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X size={22} />
          </button>
          <div className="max-w-3xl max-h-[85vh] flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
            <SafeProductImage
              src={activeImage}
              alt={`${product.name} fullscreen`}
              category={product.category}
              loading="eager"
              className="max-h-[82vh] w-auto object-contain rounded-2xl bg-white p-4"
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductDetailsModal;
