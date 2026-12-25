import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle,
  ChevronRight,
  Heart,
  Info,
  Leaf,
  Loader2,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Star,
  Store,
  ThumbsUp,
  Truck,
  X,
  ZoomIn,
  ZoomOut,
  Flag,
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { addItem, openCart } from '../../store/slices/cartSlice';
import SafeProductImage from '../../components/marketplace/SafeProductImage';
import ProductCard from '../../components/marketplace/ProductCard';
import SponsoredAds from '../../components/ads/SponsoredAds';
import {
  computeProductPricing,
  getCategorySpecifications,
  getProductImages,
  isSubscriptionEligible,
  sanitizeProductDescription,
} from '../../utils/productUtils';

const ProductDetailsPage = () => {
  const { id } = useParams();
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const { user, token } = useSelector((state) => state.auth);
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [recommendations, setRecommendations] = useState({
    based_on_crops: [],
    related_products: [],
    frequently_bought_together: [],
  });

  // Gallery state
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  // Purchase state
  const [selectedVariantId, setSelectedVariantId] = useState(null);
  const [qty, setQty] = useState(1);
  const [purchaseMode, setPurchaseMode] = useState('onetime');
  const [activeTab, setActiveTab] = useState('overview');

  // PIN Serviceability state
  const [pincode, setPincode] = useState(() => {
    const savedAddr = localStorage.getItem('dr_agri_delivery_address') || '';
    const m = savedAddr.match(/\b([1-9]\d{5})\b/);
    return m ? m[1] : '';
  });
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinResult, setPinResult] = useState(null);

  // Wishlist state
  const [wishlist, setWishlist] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('agrivision_wishlist') || '[]');
    } catch {
      return [];
    }
  });

  // Reviews state
  const [reviews, setReviews] = useState([]);
  const [reviewsFilterRating, setReviewsFilterRating] = useState(0);
  const [reviewsVerifiedOnly, setReviewsVerifiedOnly] = useState(false);
  const [reviewsSort, setReviewsSort] = useState('recent');
  const [newReview, setNewReview] = useState({ rating: 5, title: '', comment: '', photos: [] });
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reportingReviewId, setReportingReviewId] = useState(null);

  const loadProduct = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const [detailRes, recRes] = await Promise.all([
        api.get(`/marketplace/supplies/${id}`),
        api.get('/marketplace/recommendations', { params: { product_id: id, limit: 6 } }).catch(() => ({ data: {} })),
      ]);
      const data = detailRes.data;
      setProduct(data);
      const vars = Array.isArray(data.variants) ? data.variants : [];
      setSelectedVariantId(vars.length > 0 ? vars[0].variant_id : null);
      setQty(Number((vars[0] || data).stock_quantity || 0) > 0 ? 1 : 0);
      setPurchaseMode('onetime');
      setSelectedImageIdx(0);
      setZoomed(false);

      if (Array.isArray(data.reviews)) {
        setReviews(data.reviews);
      } else {
        const revRes = await api.get(`/marketplace/products/${id}/reviews`).catch(() => ({ data: [] }));
        setReviews(Array.isArray(revRes.data) ? revRes.data : []);
      }

      setRecommendations({
        based_on_crops: Array.isArray(recRes?.data?.based_on_crops) ? recRes.data.based_on_crops : [],
        related_products: Array.isArray(recRes?.data?.related_products) ? recRes.data.related_products : [],
        frequently_bought_together: Array.isArray(recRes?.data?.frequently_bought_together)
          ? recRes.data.frequently_bought_together
          : [],
      });

      if (token) {
        api.post(`/marketplace/recently-viewed/${id}`).catch(() => {});
      }
    } catch (err) {
      setError(err?.response?.data?.detail || 'Could not load product details.');
    } finally {
      setLoading(false);
    }
  }, [id, token]);

  useEffect(() => {
    loadProduct();
  }, [loadProduct]);

  useEffect(() => {
    if (!product) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && fullscreenOpen) {
        setFullscreenOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [product, fullscreenOpen]);

  const variants = useMemo(() => (Array.isArray(product?.variants) ? product.variants : []), [product]);
  const activeVariant = useMemo(() => {
    if (!variants.length) return null;
    return variants.find((v) => v.variant_id === selectedVariantId) || variants[0];
  }, [variants, selectedVariantId]);

  const effectiveProduct = useMemo(() => {
    if (!product) return null;
    if (!activeVariant) return product;
    return {
      ...product,
      variant_id: activeVariant.variant_id,
      variant_label: activeVariant.label,
      price: activeVariant.price ?? product.price,
      original_price: activeVariant.original_price ?? product.original_price,
      discount_percentage: activeVariant.discount_percentage ?? product.discount_percentage,
      stock_quantity: activeVariant.stock_quantity ?? product.stock_quantity,
      sku: activeVariant.sku || product.sku,
    };
  }, [product, activeVariant]);

  const maxStock = Math.max(0, Number(effectiveProduct?.stock_quantity || 0));
  const outOfStock = maxStock === 0;
  const canSubscribe = isSubscriptionEligible(effectiveProduct);
  const pricing = computeProductPricing(effectiveProduct || {}, outOfStock ? 1 : qty || 1, purchaseMode);
  const images = getProductImages(product);
  const activeImage = images[selectedImageIdx] || null;
  const specs = getCategorySpecifications(effectiveProduct);
  const cleanDescription = sanitizeProductDescription(product?.description, product?.name, product?.category);
  const inWishlist = product ? wishlist.includes(product.id) : false;

  const ratingDistribution = useMemo(() => {
    const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    for (const r of reviews) {
      const k = Math.min(5, Math.max(1, Math.round(Number(r.rating || 0))));
      counts[k] += 1;
    }
    const total = reviews.length || 0;
    return [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: counts[star],
      pct: total > 0 ? Math.round((counts[star] / total) * 100) : 0,
    }));
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    let list = [...reviews];
    if (reviewsVerifiedOnly) list = list.filter((r) => Boolean(r.verified_purchase));
    if (reviewsFilterRating > 0) list = list.filter((r) => Math.round(Number(r.rating || 0)) === reviewsFilterRating);
    if (reviewsSort === 'helpful') {
      list.sort((a, b) => Number(b.helpful_count || 0) - Number(a.helpful_count || 0));
    } else if (reviewsSort === 'rating_high') {
      list.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    } else if (reviewsSort === 'rating_low') {
      list.sort((a, b) => Number(a.rating || 0) - Number(b.rating || 0));
    } else {
      list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    }
    return list;
  }, [reviews, reviewsVerifiedOnly, reviewsFilterRating, reviewsSort]);

  const handleQtyStep = (nextVal) => {
    if (outOfStock) return;
    const bounded = Math.max(1, Math.min(maxStock, Number(nextVal) || 1));
    setQty(bounded);
  };

  const handleToggleWishlist = async () => {
    if (!product) return;
    const next = inWishlist ? wishlist.filter((x) => x !== product.id) : [...wishlist, product.id];
    setWishlist(next);
    localStorage.setItem('agrivision_wishlist', JSON.stringify(next));
    toast.info(inWishlist ? 'Removed from wishlist' : 'Added to wishlist');
    if (token) {
      if (inWishlist) api.delete(`/marketplace/wishlist/${product.id}`).catch(() => {});
      else api.post(`/marketplace/wishlist/${product.id}`).catch(() => {});
    }
  };

  const buildCartPayload = () => ({
    ...effectiveProduct,
    price: pricing.unitPrice,
    original_price: pricing.originalPrice,
    purchase_mode: pricing.isSubscribed ? 'subscribe' : 'onetime',
    quantity: Math.max(1, Math.min(maxStock, qty || 1)),
  });

  const handleAddToCart = () => {
    if (outOfStock) return;
    const payload = buildCartPayload();
    dispatch(addItem(payload));
    dispatch(openCart());
    toast.success(`${product.name} added to cart`);
    if (token) {
      api
        .post('/marketplace/cart/items', {
          product_id: product.id,
          variant_id: activeVariant?.variant_id || undefined,
          quantity: payload.quantity,
          purchase_mode: payload.purchase_mode,
        })
        .catch(() => {});
    }
  };

  const handleBuyNow = () => {
    if (outOfStock) return;
    const payload = buildCartPayload();
    navigate('/marketplace/checkout?buyNow=1', { state: { buyNowItem: payload } });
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

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (!product || reviewSubmitting) return;
    setReviewSubmitting(true);
    try {
      const res = await api.post(`/marketplace/products/${product.id}/reviews`, {
        rating: newReview.rating,
        title: newReview.title.trim() || undefined,
        comment: newReview.comment.trim(),
        photos: newReview.photos,
        variant_label: activeVariant?.label || undefined,
      });
      setReviews((prev) => [res.data, ...prev]);
      setNewReview({ rating: 5, title: '', comment: '', photos: [] });
      toast.success('Review submitted!');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to submit review');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleHelpfulVote = async (rev) => {
    const rid = rev._id || rev.id;
    if (!rid) return;
    try {
      const res = await api.post(`/marketplace/reviews/${rid}/helpful`);
      setReviews((prev) =>
        prev.map((item) =>
          (item._id || item.id) === rid ? { ...item, helpful_count: res.data.helpful_count } : item
        )
      );
    } catch {
      toast.error('Please sign in to mark reviews helpful.');
    }
  };

  const handleReportReview = async (rev) => {
    const rid = rev._id || rev.id;
    if (!rid) return;
    setReportingReviewId(rid);
    try {
      await api.post(`/marketplace/reviews/${rid}/report`, { reason: 'Misleading or abusive content' });
      toast.success('Review reported for moderator inspection.');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not submit report.');
    } finally {
      setReportingReviewId(null);
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 animate-pulse">
        <div className="h-5 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 h-96 bg-slate-200 dark:bg-slate-800 rounded-3xl" />
          <div className="lg:col-span-5 h-96 bg-slate-200 dark:bg-slate-800 rounded-3xl" />
          <div className="lg:col-span-3 h-96 bg-slate-200 dark:bg-slate-800 rounded-3xl" />
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="p-8 rounded-3xl bg-white dark:bg-[#11261E] border border-slate-200 dark:border-[#1E3B2F] space-y-4">
          <AlertCircle size={40} className="mx-auto text-rose-500" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">{error || 'Product not found'}</h1>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={loadProduct}
              className="px-4 py-2 rounded-xl bg-[#047857] text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={15} /> Retry
            </button>
            <Link
              to="/marketplace"
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] text-sm font-bold text-slate-700 dark:text-slate-200"
            >
              Back to Marketplace
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const aiGuidance = product.ai_guidance || {
    recommended: false,
    explanation: t('mkt_ai_no_match', 'No active crop plot or disease scan in your profile matches this item yet.'),
    limitations: t('mkt_ai_limitations', 'Decision support only based on saved records; confirm printed packaging dosage before field use.'),
  };
  const reviewCount = Number(product.review_count || reviews.length || 0);
  const avgRating = Number(product.average_rating || 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-10">
      {/* Breadcrumb Navigation */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        <Link to="/marketplace" className="hover:text-[#047857] font-medium inline-flex items-center gap-1">
          <ArrowLeft size={14} /> Marketplace
        </Link>
        <ChevronRight size={14} />
        <Link to={`/marketplace?category=${encodeURIComponent(product.category)}`} className="hover:text-[#047857] font-medium">
          {product.category}
        </Link>
        <ChevronRight size={14} />
        <span className="font-semibold text-slate-900 dark:text-white truncate max-w-xs sm:max-w-md">{product.name}</span>
      </nav>

      {/* Three-Section Amazon-Inspired Desktop Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT SECTION (4 cols): Gallery, Thumbnails & Zoom */}
        <div className="lg:col-span-4 space-y-3 lg:sticky lg:top-20">
          <div className="relative rounded-3xl bg-white dark:bg-[#11261E] border border-slate-200 dark:border-[#1E3B2F] aspect-square flex items-center justify-center overflow-hidden p-4 group">
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              aria-label={zoomed ? t('mkt_zoom_out', 'Reset zoom') : t('mkt_zoom_in', 'Zoom image')}
              className="w-full h-full flex items-center justify-center cursor-zoom-in focus:outline-none"
            >
              <SafeProductImage
                src={activeImage}
                alt={product.name}
                category={product.category}
                loading="eager"
                className={`max-h-full w-auto object-contain transition-transform duration-300 ${
                  zoomed ? 'scale-150 cursor-zoom-out' : 'group-hover:scale-105'
                }`}
              />
            </button>

            <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/95 dark:bg-[#13261F]/95 border border-slate-200 dark:border-[#1E3B2F] text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-xs cursor-pointer"
              >
                {zoomed ? <ZoomOut size={14} /> : <ZoomIn size={14} />}
                <span>{zoomed ? t('mkt_reset_zoom', 'Reset') : t('mkt_zoom', 'Zoom')}</span>
              </button>
              <button
                type="button"
                aria-label={t('mkt_fullscreen', 'Fullscreen image preview')}
                onClick={() => setFullscreenOpen(true)}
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
                  aria-label={`View image ${idx + 1}`}
                  className={`w-16 h-16 rounded-xl border-2 p-1 bg-white dark:bg-[#11261E] shrink-0 overflow-hidden cursor-pointer ${
                    selectedImageIdx === idx
                      ? 'border-[#047857] ring-2 ring-[#047857]/20'
                      : 'border-slate-200 dark:border-[#1E3B2F] opacity-75 hover:opacity-100'
                  }`}
                >
                  <SafeProductImage src={imgUrl} alt={`${product.name} view ${idx + 1}`} category={product.category} className="w-full h-full object-cover rounded-lg" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* CENTER SECTION (5 cols): Title, Brand/Seller, Variants, Description, Specs & Tabs */}
        <div className="lg:col-span-5 bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 sm:p-6 space-y-5">
          <div className="space-y-2 border-b border-slate-100 dark:border-[#1E3B2F] pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#047857] dark:text-[#D3F881] bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full">
                  {product.category}
                </span>
                {product.is_organic && (
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-700 text-white">Organic Input</span>
                )}
              </div>
              <span className="text-xs text-slate-400 font-medium">SKU: {effectiveProduct?.sku}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white leading-tight">{product.name}</h1>

            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-slate-600 dark:text-slate-300">
                Brand: <strong className="text-slate-900 dark:text-white">{product.brand || product.seller_name}</strong>
              </span>
              {product.seller_id && (
                <Link
                  to={`/marketplace/seller/${product.seller_id}`}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#047857] dark:text-[#D3F881] hover:underline"
                >
                  <Store size={13} /> Visit Seller Store
                </Link>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800">
                <Star size={14} className={avgRating > 0 ? 'text-amber-500 fill-amber-500' : 'text-slate-400'} />
                <span className="font-bold text-sm text-amber-800 dark:text-amber-300">
                  {reviewCount > 0 ? avgRating.toFixed(1) : t('mkt_unrated', 'Unrated')}
                </span>
              </div>
              <a href="#reviews-section" className="text-xs sm:text-sm font-medium text-[#047857] dark:text-[#D3F881] hover:underline">
                {reviewCount} {t('mkt_reviews_word', reviewCount === 1 ? 'Review' : 'Reviews')}
              </a>
            </div>
          </div>

          {/* Variant / Pack Size Selector */}
          {variants.length > 0 && (
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Select Pack Size / Variant
              </span>
              <div className="flex flex-wrap gap-2">
                {variants.map((v) => {
                  const active = activeVariant?.variant_id === v.variant_id;
                  return (
                    <button
                      key={v.variant_id}
                      type="button"
                      onClick={() => {
                        setSelectedVariantId(v.variant_id);
                        setQty(Number(v.stock_quantity || 0) > 0 ? 1 : 0);
                      }}
                      className={`px-3.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                        active
                          ? 'border-[#047857] bg-emerald-50 dark:bg-emerald-950/50 text-[#047857] dark:text-[#D3F881]'
                          : 'border-slate-200 dark:border-[#1E3B2F] text-slate-700 dark:text-slate-300 hover:border-[#047857]'
                      }`}
                    >
                      <div className="text-xs font-bold">{v.label}</div>
                      <div className="text-xs font-extrabold">₹{Number(v.price || 0).toFixed(2)}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Context-Aware AI Banner (ONLY when matched with farmer records) */}
          {aiGuidance.recommended && (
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

          {/* Section Tabs */}
          <div className="flex gap-4 border-b border-slate-200 dark:border-[#1E3B2F] overflow-x-auto" role="tablist">
            {[
              { id: 'overview', label: t('mkt_tab_overview', 'Overview') },
              { id: 'specs', label: t('mkt_tab_specs', 'Specifications') },
              { id: 'ai_guidance', label: t('mkt_tab_ai_guidance', 'AI Guidance') },
              { id: 'safety', label: t('mkt_tab_safety_returns', 'Safety & Returns') },
            ].map((tb) => (
              <button
                key={tb.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tb.id}
                onClick={() => setActiveTab(tb.id)}
                className={`pb-2.5 px-1 text-xs sm:text-sm font-bold whitespace-nowrap border-b-2 transition cursor-pointer ${
                  activeTab === tb.id
                    ? 'border-[#047857] text-[#047857] dark:border-[#D3F881] dark:text-[#D3F881]'
                    : 'border-transparent text-slate-500 dark:text-slate-400'
                }`}
              >
                {tb.label}
              </button>
            ))}
          </div>

          {activeTab === 'overview' && (
            <div className="space-y-4 text-sm text-slate-700 dark:text-slate-300">
              <p className="leading-relaxed">{cleanDescription}</p>
              {product.usage_instructions && (
                <div className="p-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1B15] border border-slate-200 dark:border-[#1E3B2F]">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Field Usage Instructions</p>
                  <p>{product.usage_instructions}</p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'specs' && (
            <div className="divide-y divide-slate-100 dark:divide-[#1E3B2F] border border-slate-200 dark:border-[#1E3B2F] rounded-2xl overflow-hidden">
              {specs.map((row, i) => (
                <div key={`${row.label}-${i}`} className="flex justify-between gap-2 px-4 py-2.5 text-sm bg-white dark:bg-[#0B1B15]">
                  <span className="text-slate-500 dark:text-slate-400">{row.label}</span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">{row.value}</span>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'ai_guidance' && (
            <div className="space-y-3 text-sm">
              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1B15] border border-slate-200 dark:border-[#1E3B2F] space-y-1.5">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sparkles size={15} className="text-[#047857] dark:text-[#D3F881]" />
                  <span>{aiGuidance.recommended ? 'Personalized Crop Compatibility Note' : 'No Active Farm Match Detected'}</span>
                </p>
                <p className="text-slate-600 dark:text-slate-300">{aiGuidance.explanation}</p>
              </div>
              {(product.safety_precautions ||
                ['pesticide', 'fungicide'].includes(String(product.category || '').toLowerCase()) ||
                product.dosage_per_acre) && (
                <div className="p-4 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs space-y-1">
                  <p className="font-bold text-rose-900 dark:text-rose-200">{t('mkt_safety_title', 'Mandatory Safety Precautions')}</p>
                  {product.dosage_per_acre && <p className="font-semibold">Dosage reference: {product.dosage_per_acre}</p>}
                  <p className="text-rose-800 dark:text-rose-300">
                    {product.safety_precautions ||
                      'Wear protective gloves and face mask while mixing or spraying, keep away from children and water sources, and confirm printed label intervals.'}
                  </p>
                </div>
              )}
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                <Info size={14} className="shrink-0 mt-0.5" />
                <span>{aiGuidance.limitations}</span>
              </div>
            </div>
          )}

          {activeTab === 'safety' && (
            <div className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1B15] border border-slate-200 dark:border-[#1E3B2F] space-y-1.5">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <RotateCcw size={15} className="text-[#047857]" /> Return & Replacement Policy
                </p>
                <p className="text-xs leading-relaxed">
                  {Number(product.return_policy_days || 0) > 0
                    ? `Eligible for return or replacement within ${product.return_policy_days} days of delivery if damaged, expired, or incorrect with original seal intact.`
                    : 'Live nursery saplings are perishable and non-returnable after transplantation; transit damage claims accepted with unboxing photos within 24 hours.'}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1B15] border border-slate-200 dark:border-[#1E3B2F] space-y-1 text-xs">
                <p className="font-bold text-slate-900 dark:text-white">Statutory GST & Usage Notice</p>
                <p>Applicable GST rate ({Number(effectiveProduct?.gst_rate ?? 0).toFixed(0)}%) is included in the listed catalog price.</p>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT SECTION (3 cols): Purchase Buy Box */}
        <div className="lg:col-span-3 bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 space-y-4 lg:sticky lg:top-20 shadow-sm">
          <div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-3xl font-extrabold text-slate-900 dark:text-white" data-testid="pdp-selling-price">
                ₹{pricing.sellingPrice.toFixed(2)}
              </span>
              {pricing.originalPrice > pricing.sellingPrice && (
                <span className="text-sm text-slate-400 line-through">₹{pricing.originalPrice.toFixed(2)}</span>
              )}
              {pricing.discountPct > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-xs font-bold">
                  {pricing.discountPct}% OFF
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Inclusive of GST ({Number(effectiveProduct?.gst_rate ?? 0).toFixed(0)}%)
            </p>
          </div>

          <div
            className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full ${
              outOfStock
                ? 'bg-rose-100 text-rose-700'
                : maxStock <= 5
                ? 'bg-amber-100 text-amber-800'
                : 'bg-emerald-100 text-emerald-800'
            }`}
          >
            <CheckCircle size={13} />
            {outOfStock ? t('out_of_stock', 'Out of Stock') : `${maxStock} ${t('mkt_available', 'Available')}`}
          </div>

          {/* PIN Delivery Check */}
          <form onSubmit={handleCheckPincode} className="space-y-2 border-t border-slate-100 dark:border-[#1E3B2F] pt-3">
            <label htmlFor="pdp-pin-input" className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <MapPin size={13} className="text-[#047857]" /> {t('mkt_check_delivery', 'Check Delivery Availability')}
            </label>
            <div className="flex gap-1.5">
              <input
                id="pdp-pin-input"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit PIN"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] text-xs font-semibold text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={pinLoading}
                className="px-3 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {pinLoading ? <Loader2 size={13} className="animate-spin" /> : 'Check'}
              </button>
            </div>
            {pinError && <p className="text-xs text-rose-600">{pinError}</p>}
            {pinResult && (
              pinResult.serviceable ? (
                <div className="text-xs text-emerald-700 dark:text-emerald-300 space-y-0.5">
                  <p className="font-bold flex items-center gap-1">
                    <Truck size={12} />
                    {pinResult.delivery_fee === 0 ? 'Free Delivery' : `Delivery: ₹${pinResult.delivery_fee}`}
                  </p>
                  <p>
                    Est: {pinResult.estimated_delivery_from} to {pinResult.estimated_delivery_to}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-rose-600">{pinResult.reason}</p>
              )
            )}
          </form>

          {/* Subscription Option (Only eligible recurring inputs) */}
          {canSubscribe && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1B15]">
              <button
                type="button"
                onClick={() => setPurchaseMode('onetime')}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-bold cursor-pointer ${
                  purchaseMode === 'onetime' ? 'bg-white dark:bg-[#11261E] text-slate-900 dark:text-white shadow-xs' : 'text-slate-500'
                }`}
              >
                One Time
              </button>
              <button
                type="button"
                onClick={() => setPurchaseMode('subscribe')}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
                  purchaseMode === 'subscribe' ? 'bg-emerald-100 text-[#047857]' : 'text-slate-500'
                }`}
              >
                <Leaf size={11} /> Save 10%
              </button>
            </div>
          )}

          {/* Quantity Stepper */}
          <div className="flex items-center justify-between border-t border-slate-100 dark:border-[#1E3B2F] pt-3">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Quantity</span>
            <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] p-0.5">
              <button
                type="button"
                aria-label={t('mkt_decrease_qty', 'Decrease quantity')}
                disabled={outOfStock || qty <= 1}
                onClick={() => handleQtyStep(qty - 1)}
                className="w-8 h-8 flex items-center justify-center rounded-lg disabled:opacity-40 cursor-pointer"
              >
                <Minus size={14} />
              </button>
              <span className="w-9 text-center text-sm font-bold text-slate-900 dark:text-white" data-testid="pdp-qty-value">
                {qty}
              </span>
              <button
                type="button"
                aria-label={t('mkt_increase_qty', 'Increase quantity')}
                disabled={outOfStock || qty >= maxStock}
                onClick={() => handleQtyStep(qty + 1)}
                className="w-8 h-8 flex items-center justify-center rounded-lg disabled:opacity-40 cursor-pointer"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          <div className="flex justify-between items-baseline">
            <span className="text-xs font-semibold text-slate-500 uppercase">Total</span>
            <span className="text-xl font-extrabold text-slate-900 dark:text-white" data-testid="pdp-total-price">
              ₹{pricing.totalPrice.toFixed(2)}
            </span>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={outOfStock}
              onClick={handleAddToCart}
              className="w-full py-3 rounded-xl border border-[#047857] text-[#047857] dark:text-[#D3F881] dark:border-[#D3F881] font-bold text-sm hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
            >
              <ShoppingCart size={16} />
              <span>{outOfStock ? t('out_of_stock', 'Out of Stock') : t('add_to_cart', 'Add to Cart')}</span>
            </button>

            <button
              type="button"
              disabled={outOfStock}
              onClick={handleBuyNow}
              className="w-full py-3 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white font-bold text-sm shadow-md transition flex items-center justify-center gap-2 disabled:bg-slate-300 cursor-pointer"
            >
              <ShoppingBag size={16} />
              <span>{t('mkt_buy_now', 'Buy Now')}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleWishlist}
              className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-[#1E3B2F] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-rose-300 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Heart size={14} className={inWishlist ? 'text-rose-500 fill-rose-500' : ''} />
              <span>{inWishlist ? 'Saved in Wishlist' : 'Add to Wishlist'}</span>
            </button>
          </div>

          <div className="border-t border-slate-100 dark:border-[#1E3B2F] pt-3 text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <div className="flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-[#047857] shrink-0" />
              <span>Sold by <strong className="text-slate-800 dark:text-slate-200">{product.seller_name}</strong></span>
            </div>
            <p>Fulfilled with tracked logistics and OTP verification.</p>
          </div>
        </div>
      </div>

      {/* Frequently Bought Together */}
      {recommendations.frequently_bought_together.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Frequently Bought Together</h2>
            <span className="text-xs text-slate-500">Complementary Agricultural Inputs</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {recommendations.frequently_bought_together.map((rec) => (
              <ProductCard
                key={rec.id}
                item={rec}
                inWishlist={wishlist.includes(rec.id)}
                onAddToCart={(it) => {
                  dispatch(addItem({ ...it, quantity: 1 }));
                  dispatch(openCart());
                  toast.success(`${it.name} added to cart`);
                }}
              />
            ))}
          </div>
        </section>
      )}

      {/* Related Products */}
      {recommendations.related_products.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Related Agricultural Products</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {recommendations.related_products.slice(0, 4).map((rel) => (
              <ProductCard
                key={rel.id}
                item={rel}
                inWishlist={wishlist.includes(rel.id)}
                onAddToCart={(it) => {
                  dispatch(addItem({ ...it, quantity: 1 }));
                  dispatch(openCart());
                  toast.success(`${it.name} added to cart`);
                }}
              />
            ))}
          </div>
        </section>
      )}

      {/* Customer Reviews + Rating Distribution Histogram */}
      <section id="reviews-section" className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-6 sm:p-8 space-y-6">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Customer Reviews & Ratings</h2>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Rating Distribution Histogram */}
          <div className="lg:col-span-4 space-y-4">
            <div className="flex items-baseline gap-3">
              <span className="text-4xl font-extrabold text-slate-900 dark:text-white">
                {reviewCount > 0 ? avgRating.toFixed(1) : '0.0'}
              </span>
              <div>
                <div className="flex">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star key={s} size={16} className={s <= Math.round(avgRating) ? 'text-amber-400 fill-amber-400' : 'text-slate-300'} />
                  ))}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">{reviewCount} genuine customer ratings</p>
              </div>
            </div>

            <div className="space-y-2">
              {ratingDistribution.map((row) => (
                <button
                  key={row.star}
                  type="button"
                  onClick={() => setReviewsFilterRating((cur) => (cur === row.star ? 0 : row.star))}
                  className={`w-full flex items-center gap-2 text-xs cursor-pointer ${
                    reviewsFilterRating === row.star ? 'font-bold text-[#047857]' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span className="w-8 text-left">{row.star} ★</span>
                  <div className="flex-1 h-2.5 rounded-full bg-slate-100 dark:bg-[#0B1B15] overflow-hidden">
                    <div className="h-full bg-amber-400 rounded-full" style={{ width: `${row.pct}%` }} />
                  </div>
                  <span className="w-10 text-right">{row.count}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Submit + Filtered Reviews */}
          <div className="lg:col-span-8 space-y-5">
            {user && (
              <form onSubmit={handleSubmitReview} className="p-4 sm:p-5 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1B15] border border-slate-200 dark:border-[#1E3B2F] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-900 dark:text-white">Write a Review</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <button
                        key={s}
                        type="button"
                        aria-label={`Rate ${s} stars`}
                        onClick={() => setNewReview((prev) => ({ ...prev, rating: s }))}
                        className="cursor-pointer"
                      >
                        <Star size={20} className={s <= newReview.rating ? 'text-amber-400 fill-amber-400' : 'text-slate-300'} />
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="text"
                  placeholder="Headline (optional)"
                  value={newReview.title}
                  onChange={(e) => setNewReview((prev) => ({ ...prev, title: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E] text-sm"
                />
                <textarea
                  required
                  rows={2}
                  value={newReview.comment}
                  onChange={(e) => setNewReview((prev) => ({ ...prev, comment: e.target.value }))}
                  placeholder="Share real experience with germination, quality, or packaging..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E] text-sm"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={reviewSubmitting}
                    className="px-4 py-2 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {reviewSubmitting ? 'Submitting...' : 'Submit Review'}
                  </button>
                </div>
              </form>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reviewsVerifiedOnly}
                  onChange={(e) => setReviewsVerifiedOnly(e.target.checked)}
                />
                Verified Purchases Only
              </label>

              <select
                value={reviewsSort}
                onChange={(e) => setReviewsSort(e.target.value)}
                aria-label="Sort reviews"
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#0B1B15] text-xs font-semibold"
              >
                <option value="recent">Most Recent</option>
                <option value="helpful">Most Helpful</option>
                <option value="rating_high">Highest Rating</option>
                <option value="rating_low">Lowest Rating</option>
              </select>
            </div>

            {filteredReviews.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 rounded-2xl border border-dashed border-slate-200 dark:border-[#1E3B2F]">
                No reviews match this filter yet.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredReviews.map((rev, idx) => (
                  <div key={rev._id || rev.id || idx} className="p-4 rounded-2xl border border-slate-200/80 dark:border-[#1E3B2F] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{rev.user_name || 'Farmer'}</span>
                        {rev.verified_purchase && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881]">
                            <CheckCircle size={11} /> Verified Purchase
                          </span>
                        )}
                      </div>
                      <div className="flex">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star key={s} size={12} className={s <= rev.rating ? 'text-amber-400 fill-amber-400' : 'text-slate-300'} />
                        ))}
                      </div>
                    </div>
                    {rev.title && <p className="font-bold text-sm text-slate-900 dark:text-white">{rev.title}</p>}
                    <p className="text-sm text-slate-600 dark:text-slate-300">{rev.comment}</p>
                    {rev.seller_reply && (
                      <div className="p-3 rounded-xl bg-emerald-50/50 dark:bg-[#0B1B15] text-xs border border-emerald-200/60">
                        <span className="font-bold text-[#047857] block mb-0.5">Seller Response:</span>
                        <span>{rev.seller_reply}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-4 pt-1 text-xs text-slate-500">
                      <button
                        type="button"
                        onClick={() => handleHelpfulVote(rev)}
                        className="inline-flex items-center gap-1 hover:text-[#047857] font-semibold cursor-pointer"
                      >
                        <ThumbsUp size={12} /> Helpful ({rev.helpful_count || 0})
                      </button>
                      <button
                        type="button"
                        disabled={reportingReviewId === (rev._id || rev.id)}
                        onClick={() => handleReportReview(rev)}
                        className="inline-flex items-center gap-1 hover:text-rose-600 font-semibold cursor-pointer"
                      >
                        <Flag size={12} /> Report
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <SponsoredAds
        placement="pdp"
        layout="banner"
        crop={Array.isArray(product.target_crops) ? product.target_crops[0] || '' : ''}
        state={user?.location || ''}
      />

      {/* Fullscreen Lightbox */}
      {fullscreenOpen && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/95 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen Image Viewer"
          onClick={() => setFullscreenOpen(false)}
        >
          <button
            type="button"
            onClick={() => setFullscreenOpen(false)}
            aria-label="Close fullscreen preview"
            className="absolute top-5 right-5 p-3 rounded-full bg-white/10 text-white cursor-pointer"
          >
            <X size={22} />
          </button>
          <div onClick={(e) => e.stopPropagation()} className="max-w-3xl max-h-[85vh]">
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

export default ProductDetailsPage;
