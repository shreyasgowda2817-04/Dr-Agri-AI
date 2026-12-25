import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Heart,
  HelpCircle,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Star,
  Store,
  ThumbsUp,
  Truck,
  X,
  ZoomIn,
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { addItem, openCart } from '../../store/slices/cartSlice';
import SafeProductImage from '../../components/marketplace/SafeProductImage';
import SponsoredAds from '../../components/ads/SponsoredAds';
import {
  computeProductPricing,
  getCategorySpecifications,
  getProductImages,
  getReviewPlaceholderByCategory,
  isSubscriptionEligible,
  sanitizeProductDescription,
} from '../../utils/productUtils';

const fmtInr = (val) =>
  Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const ProductDetailsPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { t } = useTranslation();

  const { user } = useSelector((state) => state.auth);
  const cartItems = useSelector((state) => state.cart.items || []);
  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
    [cartItems]
  );

  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedVariant, setSelectedVariant] = useState(null);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [fullscreenImageOpen, setFullscreenImageOpen] = useState(false);
  const [fullscreenZoomed, setFullscreenZoomed] = useState(false);
  const touchStartX = useRef(null);

  const [qty, setQty] = useState(1);
  const [purchaseMode, setPurchaseMode] = useState('onetime');
  const [actionBusy, setActionBusy] = useState(false);

  const [inWishlist, setInWishlist] = useState(false);
  const [pincode, setPincode] = useState('');
  const [deliveryInfo, setDeliveryInfo] = useState(null);
  const [checkingPincode, setCheckingPincode] = useState(false);

  // Accessible Accordions (Overview open by default; all others collapsed on mobile & desktop)
  const [openAccordions, setOpenAccordions] = useState(() => new Set(['overview']));

  // Reviews & Bottom-Sheet Review Modal (0 stars default — never preselected!)
  const [reviews, setReviews] = useState([]);
  const [verifiedReviewsOnly, setVerifiedReviewsOnly] = useState(false);
  const [reviewSort, setReviewSort] = useState('helpful');
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [newReview, setNewReview] = useState({ rating: 0, comment: '' });
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  // Recommendations (strictly inventory & safety validated from backend)
  const [recommendations, setRecommendations] = useState({
    related_products: [],
    frequently_bought_together: [],
  });
  const [fbtSelected, setFbtSelected] = useState({});

  const handleBackNavigation = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/marketplace');
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    let active = true;
    setLoading(true);
    setError(null);
    setActiveImgIdx(0);
    setQty(1);
    setPurchaseMode('onetime');
    setOpenAccordions(new Set(['overview']));
    setReviewModalOpen(false);
    setNewReview({ rating: 0, comment: '' });

    Promise.all([
      api.get(`/marketplace/supplies/${id}`),
      api.get(`/marketplace/products/${id}/reviews`).catch(() => ({ data: [] })),
      api.get('/marketplace/recommendations', { params: { product_id: id, limit: 8 } }).catch(() => ({ data: {} })),
      user ? api.get('/marketplace/wishlist').catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
    ])
      .then(([prodRes, revRes, recRes, wlRes]) => {
        if (!active) return;
        const p = prodRes.data;
        setProduct(p);
        const variants = Array.isArray(p?.variants) ? p.variants : [];
        const firstInStock = variants.find((v) => Number(v.stock_quantity || 0) > 0) || variants[0] || null;
        setSelectedVariant(firstInStock);

        const initialReviews = Array.isArray(revRes.data) && revRes.data.length > 0 ? revRes.data : p?.reviews || [];
        setReviews(initialReviews);

        const recData = recRes.data || {};
        const fbt = Array.isArray(recData.frequently_bought_together)
          ? recData.frequently_bought_together.filter((x) => Number(x.stock_quantity || 0) > 0)
          : [];
        const rel = Array.isArray(recData.related_products)
          ? recData.related_products.filter((x) => Number(x.stock_quantity || 0) > 0)
          : [];
        setRecommendations({
          related_products: rel,
          frequently_bought_together: fbt,
        });
        const fbtMap = {};
        fbt.forEach((item) => {
          fbtMap[item.id] = true;
        });
        setFbtSelected(fbtMap);

        const wlIds = wlRes?.data?.product_ids || [];
        try {
          const localWl = JSON.parse(localStorage.getItem('agrivision_wishlist') || '[]');
          setInWishlist(wlIds.includes(p.id) || localWl.includes(p.id));
        } catch {
          setInWishlist(wlIds.includes(p.id));
        }

        if (user) {
          api.post(`/marketplace/recently-viewed/${p.id}`).catch(() => {});
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err.response?.data?.detail || 'Product could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, user]);

  // Pre-fill saved location PIN if present
  useEffect(() => {
    try {
      const savedPin = localStorage.getItem('dr_agri_delivery_pincode') || '';
      if (/^[1-9]\d{5}$/.test(savedPin)) {
        setPincode((prev) => prev || savedPin);
      }
    } catch {}
  }, []);

  const effectiveProduct = useMemo(() => {
    if (!product) return null;
    if (!selectedVariant) return product;
    return {
      ...product,
      variant_id: selectedVariant.variant_id,
      variant_label: selectedVariant.label,
      pack_size: selectedVariant.label || product.pack_size,
      sku: selectedVariant.sku || product.sku,
      price: selectedVariant.price,
      original_price: selectedVariant.original_price ?? product.original_price,
      mrp: selectedVariant.mrp ?? product.mrp,
      discount_percentage: selectedVariant.discount_percentage ?? product.discount_percentage,
      stock_quantity: selectedVariant.stock_quantity,
      gst_rate: selectedVariant.gst_rate ?? product.gst_rate,
      mrp_verified:
        selectedVariant.original_price && Number(selectedVariant.original_price) > Number(selectedVariant.price)
          ? true
          : product.mrp_verified,
    };
  }, [product, selectedVariant]);

  const gallery = useMemo(() => {
    const base = getProductImages(product);
    if (selectedVariant?.image_url) {
      const vUrl = String(selectedVariant.image_url).trim();
      if (vUrl && !base.includes(vUrl)) {
        return [vUrl, ...base];
      }
      if (vUrl && base.includes(vUrl)) {
        return [vUrl, ...base.filter((u) => u !== vUrl)];
      }
    }
    return base;
  }, [product, selectedVariant]);

  const pricing = useMemo(
    () => computeProductPricing(effectiveProduct, qty, purchaseMode),
    [effectiveProduct, qty, purchaseMode]
  );
  const specs = useMemo(() => getCategorySpecifications(effectiveProduct), [effectiveProduct]);
  const subscribeAllowed = useMemo(() => isSubscriptionEligible(effectiveProduct), [effectiveProduct]);
  const cleanDesc = useMemo(
    () => sanitizeProductDescription(product?.description, product?.name, product?.category),
    [product]
  );

  const effectiveStock = Number(effectiveProduct?.stock_quantity ?? 0);
  const outOfStock = effectiveStock <= 0;
  const maxSelectableQty = Math.max(1, effectiveStock);

  const manufacturerDisplay = useMemo(() => {
    if (!product) return null;
    if (product.manufacturer) return product.manufacturer;
    if (
      product.brand_verified !== false &&
      product.brand &&
      product.brand !== 'Dr Agri Catalog Partner'
    ) {
      return product.brand;
    }
    return null;
  }, [product]);

  const showVerifiedMrp =
    Boolean(effectiveProduct?.mrp_verified !== false) &&
    pricing.originalPrice > pricing.unitPrice &&
    Math.round(pricing.discountPct) > 0;

  const packSizeLabel =
    selectedVariant?.label ||
    product?.pack_size ||
    product?.weight ||
    product?.unit ||
    null;

  const hasReviews = reviews.length > 0;
  const avgRatingDisplay = useMemo(() => {
    if (!hasReviews) return 0;
    if (Number(product?.average_rating || 0) > 0) return Number(product.average_rating);
    const total = reviews.reduce((s, r) => s + Number(r.rating || 0), 0);
    return total / reviews.length;
  }, [hasReviews, product?.average_rating, reviews]);

  const visibleReviews = useMemo(() => {
    let list = [...reviews];
    if (verifiedReviewsOnly) {
      list = list.filter((r) => Boolean(r.verified_purchase));
    }
    if (reviewSort === 'highest') {
      list.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    } else if (reviewSort === 'helpful') {
      list.sort((a, b) => Number(b.helpful_count || 0) - Number(a.helpful_count || 0));
    }
    return list;
  }, [reviews, verifiedReviewsOnly, reviewSort]);

  const ratingDistribution = useMemo(() => {
    const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    reviews.forEach((r) => {
      const k = Math.min(5, Math.max(1, Math.round(Number(r.rating || 5))));
      counts[k] = (counts[k] || 0) + 1;
    });
    return [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: counts[star] || 0,
      pct: reviews.length > 0 ? Math.round(((counts[star] || 0) / reviews.length) * 100) : 0,
    }));
  }, [reviews]);

  const toggleAccordion = (key) => {
    setOpenAccordions((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleToggleWishlist = async () => {
    if (!product) return;
    const next = !inWishlist;
    setInWishlist(next);
    try {
      const localWl = JSON.parse(localStorage.getItem('agrivision_wishlist') || '[]');
      const updated = next
        ? Array.from(new Set([...localWl, product.id]))
        : localWl.filter((x) => x !== product.id);
      localStorage.setItem('agrivision_wishlist', JSON.stringify(updated));
    } catch {}
    toast.info(next ? t('mkt_added_wishlist', 'Saved to wishlist') : t('mkt_removed_wishlist', 'Removed from wishlist'));
    if (user) {
      try {
        if (next) await api.post(`/marketplace/wishlist/${product.id}`);
        else await api.delete(`/marketplace/wishlist/${product.id}`);
      } catch {}
    }
  };

  const handleShare = async () => {
    const url = window.location.href;
    const title = product?.name || 'Dr Agri Marketplace';
    try {
      if (navigator.share) {
        await navigator.share({ title, text: `${title} on Dr Agri Marketplace`, url });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        toast.success(t('pdp_share_copied', 'Product link copied to clipboard'));
        return;
      }
    } catch {
      return;
    }
    toast.info(url);
  };

  const handleCheckPincode = async () => {
    const cleaned = pincode.trim();
    if (!/^[1-9]\d{5}$/.test(cleaned)) {
      toast.error('Please enter a valid 6-digit Indian PIN code.');
      return;
    }
    setCheckingPincode(true);
    try {
      const { data } = await api.get('/shipping/serviceability', {
        params: { pincode: cleaned, subtotal: pricing.totalPrice },
      });
      setDeliveryInfo(data);
      try {
        localStorage.setItem('dr_agri_delivery_pincode', cleaned);
      } catch {}
    } catch {
      toast.error('Unable to verify PIN code delivery right now.');
    } finally {
      setCheckingPincode(false);
    }
  };

  const handleAddToCart = async (openDrawer = true) => {
    if (!effectiveProduct || outOfStock || actionBusy) return;
    setActionBusy(true);
    try {
      dispatch(
        addItem({
          ...effectiveProduct,
          price: pricing.unitPrice,
          quantity: qty,
          purchase_mode: subscribeAllowed ? purchaseMode : 'onetime',
          _openDrawer: openDrawer,
        })
      );
      if (openDrawer) dispatch(openCart());
      toast.success(`${product.name} ${t('mkt_added_to_cart_short', 'added to cart')}`);
      if (user) {
        try {
          await api.post('/marketplace/cart/items', {
            product_id: String(product.id),
            variant_id: selectedVariant?.variant_id || undefined,
            quantity: qty,
          });
        } catch (err) {
          if (err?.response) {
            toast.warning(err.response?.data?.detail || 'Server stock check updated.');
          }
        }
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleBuyNow = async () => {
    if (!effectiveProduct || outOfStock || actionBusy) return;
    setActionBusy(true);
    try {
      dispatch(
        addItem({
          ...effectiveProduct,
          price: pricing.unitPrice,
          quantity: qty,
          purchase_mode: subscribeAllowed ? purchaseMode : 'onetime',
          _openDrawer: false,
        })
      );
      if (user) {
        await api
          .post('/marketplace/cart/items', {
            product_id: String(product.id),
            variant_id: selectedVariant?.variant_id || undefined,
            quantity: qty,
          })
          .catch(() => {});
      }
      navigate('/marketplace/checkout');
    } finally {
      setActionBusy(false);
    }
  };

  const handleBundleAdd = async () => {
    const selectedItems = recommendations.frequently_bought_together.filter(
      (item) => fbtSelected[item.id] && Number(item.stock_quantity || 0) > 0
    );
    if (!effectiveProduct || outOfStock) return;
    dispatch(addItem({ ...effectiveProduct, price: pricing.unitPrice, quantity: qty, _openDrawer: true }));
    for (const item of selectedItems) {
      dispatch(addItem({ ...item, quantity: 1, _openDrawer: true }));
    }
    toast.success(`Added ${1 + selectedItems.length} item(s) to cart.`);
    if (user) {
      try {
        await api.post('/marketplace/cart/items', {
          product_id: String(product.id),
          variant_id: selectedVariant?.variant_id,
          quantity: qty,
        });
        for (const item of selectedItems) {
          await api.post('/marketplace/cart/items', { product_id: String(item.id), quantity: 1 });
        }
      } catch {}
    }
    dispatch(openCart());
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (!user) {
      toast.info('Please log in to submit a review.');
      return;
    }
    if (Number(newReview.rating || 0) < 1) {
      toast.error(t('pdp_select_rating_hint', 'Please select a star rating before submitting.'));
      return;
    }
    if (!newReview.comment.trim() || newReview.comment.trim().length < 5) {
      toast.error('Please enter at least 5 characters.');
      return;
    }
    setReviewSubmitting(true);
    try {
      const { data } = await api.post(`/marketplace/products/${product.id}/reviews`, {
        rating: Number(newReview.rating),
        comment: newReview.comment.trim(),
      });
      setReviews((prev) => [data, ...prev]);
      setNewReview({ rating: 0, comment: '' });
      setReviewModalOpen(false);
      toast.success('Thank you! Your review has been published.');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not submit review.');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleHelpful = async (revId) => {
    if (!user) {
      toast.info('Sign in to mark reviews helpful.');
      return;
    }
    try {
      const { data } = await api.post(`/marketplace/reviews/${revId}/helpful`);
      setReviews((prev) =>
        prev.map((r) => (r._id === revId || r.id === revId ? { ...r, helpful_count: data.helpful_count } : r))
      );
    } catch {
      toast.error('Could not record helpful vote.');
    }
  };

  const handleReportReview = async (revId) => {
    if (!user) {
      toast.info('Sign in to report reviews.');
      return;
    }
    try {
      await api.post(`/marketplace/reviews/${revId}/report`, { reason: 'Misleading or off-topic content' });
      toast.success('Review flagged for moderation.');
    } catch {
      toast.error('Could not submit report.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAF8] dark:bg-[#071A14]">
        <div className="h-14 bg-white dark:bg-[#0B1F17] border-b border-[#E5E7EB] dark:border-[#1E3B2F] px-4 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-5 w-36 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
        <div className="max-w-[1280px] mx-auto px-4 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
          <div className="lg:col-span-5 h-[260px] lg:h-[400px] bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F]" />
          <div className="lg:col-span-7 space-y-4">
            <div className="h-8 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
            <div className="h-6 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
            <div className="h-36 bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F]" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="min-h-screen bg-[#F8FAF8] dark:bg-[#071A14]">
        <header className="sticky top-0 z-30 h-14 bg-white dark:bg-[#0B1F17] border-b border-[#E5E7EB] dark:border-[#1E3B2F] px-3 sm:px-6 flex items-center gap-3">
          <button
            type="button"
            onClick={handleBackNavigation}
            aria-label={t('back', 'Back')}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#111827] dark:text-white hover:bg-[#F8FAF8] dark:hover:bg-[#132E24] cursor-pointer"
          >
            <ArrowLeft size={20} />
          </button>
          <span className="font-bold text-base text-[#111827] dark:text-white">
            {t('pdp_header_title', 'Product Details')}
          </span>
        </header>
        <div className="max-w-xl mx-auto my-12 bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-8 text-center space-y-4">
          <AlertTriangle size={40} className="text-amber-500 mx-auto" />
          <h2 className="text-xl font-bold text-[#111827] dark:text-white">Product Unavailable</h2>
          <p className="text-sm text-[#64748B] dark:text-slate-400">{error || 'Requested product was not found.'}</p>
          <Link
            to="/marketplace"
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#00875A] text-white rounded-xl text-sm font-semibold hover:bg-[#006B45]"
          >
            <ArrowLeft size={16} /> Back to Marketplace
          </Link>
        </div>
      </div>
    );
  }

  const gstRateNum = Number(effectiveProduct?.gst_rate ?? 0);
  const returnDays = Number(product.return_policy_days ?? 0);
  const hasSellerProfile =
    Boolean(product.seller_profile_present !== false && product.seller_name && product.seller_name !== 'Dr Agri Catalog Partner');
  const categoryLower = String(product.category || '').toLowerCase();

  const accordions = [
    {
      key: 'overview',
      title: t('pdp_acc_overview', 'Product Overview'),
      content: (
        <div className="space-y-3 text-[15px] leading-relaxed text-[#111827] dark:text-slate-200">
          <p>{cleanDesc}</p>
          {product.certification_label && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E8F5E9] dark:bg-[#133528] text-[#006B45] dark:text-[#D3F881] text-xs font-semibold">
              <CheckCircle2 size={14} /> {product.certification_label}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'specs',
      title: t('pdp_acc_specs', 'Specifications'),
      content: (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {specs.map((row) => (
            <div
              key={row.label}
              className="flex flex-col justify-between p-3 rounded-xl bg-[#F8FAF8] dark:bg-[#0B1F17] border border-[#E5E7EB] dark:border-[#1E3B2F]"
            >
              <dt className="text-xs font-semibold uppercase tracking-wide text-[#64748B] dark:text-slate-400">
                {row.label}
              </dt>
              <dd className="text-sm font-bold text-[#111827] dark:text-white mt-0.5 break-words">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      ),
    },
    {
      key: 'crops',
      title: t('pdp_acc_crops', 'Suitable Crops'),
      content: (
        <div className="text-sm text-[#111827] dark:text-slate-200">
          {Array.isArray(product.target_crops) && product.target_crops.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {product.target_crops.map((crop) => (
                <span
                  key={crop}
                  className="px-3 py-1.5 rounded-full bg-[#E8F5E9] dark:bg-[#133528] text-[#006B45] dark:text-[#D3F881] text-xs font-bold"
                >
                  {crop}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              {t('pdp_crops_missing', 'Suitable crops are not specified by the seller. Confirm crop compatibility on the physical package label before use.')}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'usage',
      title: t('pdp_acc_usage', 'Usage Instructions'),
      content: (
        <div className="space-y-2 text-sm leading-relaxed text-[#111827] dark:text-slate-200">
          {product.usage_instructions || product.dosage_per_acre ? (
            <>
              {product.dosage_per_acre && (
                <p>
                  <strong>Verified Dosage per Acre:</strong> {product.dosage_per_acre}
                </p>
              )}
              {product.usage_instructions && <p>{product.usage_instructions}</p>}
            </>
          ) : (
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              {t('pdp_usage_missing', 'Usage and dosage instructions were not provided by the seller. Read the printed manufacturer leaflet carefully or consult an agronomist before application.')}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'safety',
      title: t('pdp_acc_safety', 'Safety Information'),
      content: (
        <div className="space-y-2 text-sm leading-relaxed text-[#111827] dark:text-slate-200">
          {product.safety_precautions || product.pre_harvest_interval_days ? (
            <>
              {product.pre_harvest_interval_days && (
                <p>
                  <strong>Pre-Harvest Interval:</strong> {product.pre_harvest_interval_days} days
                </p>
              )}
              {product.safety_precautions && (
                <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl p-3">
                  <ShieldAlert size={17} className="shrink-0 mt-0.5 text-amber-600" />
                  <p>{product.safety_precautions}</p>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              {categoryLower.includes('pesticide') || categoryLower.includes('fungicide') || categoryLower.includes('fertilizer')
                ? t('pdp_safety_chem_missing', 'Manufacturer safety instructions are missing from this digital listing. Always follow the statutory toxicity warning and label precautions printed on the physical container.')
                : t('pdp_safety_missing', 'No specific handling warnings provided by the seller.')}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'storage',
      title: t('pdp_acc_storage', 'Storage Instructions'),
      content: (
        <p className="text-sm text-[#111827] dark:text-slate-200 leading-relaxed">
          {product.storage_instructions || (
            <span className="text-[#64748B] dark:text-slate-400">
              {t('pdp_storage_missing', 'Storage instructions not provided by seller. Check package print for moisture, shade, and temperature limits.')}
            </span>
          )}
        </p>
      ),
    },
    {
      key: 'manufacturer',
      title: t('pdp_acc_manufacturer', 'Manufacturer Information'),
      content: (
        <div className="text-sm text-[#111827] dark:text-slate-200 space-y-1">
          {manufacturerDisplay ? (
            <p>
              <strong>Manufacturer / Brand:</strong> {manufacturerDisplay}
            </p>
          ) : (
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              {t('pdp_mfg_missing', 'Manufacturer details are not specified by the seller in this listing.')}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'returns',
      title: t('pdp_acc_returns', 'Return and Refund Policy'),
      content: (
        <p className="text-sm text-[#111827] dark:text-slate-200 leading-relaxed">
          {returnDays > 0
            ? `Eligible for ${returnDays}-day sealed-pack return or replacement if damaged, expired, or incorrect at delivery.`
            : 'Perishable live plants / restricted items are non-returnable after dispatch except for transit damage reported with photo evidence within 24 hours of delivery.'}
        </p>
      ),
    },
    {
      key: 'seller',
      title: t('pdp_acc_seller', 'Seller Information'),
      content: (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-sm font-bold text-[#111827] dark:text-white flex items-center gap-1.5">
              <Store size={15} className="text-[#00875A]" />
              <span>{hasSellerProfile ? product.seller_name : t('pdp_not_specified_seller', 'Not specified by seller')}</span>
              {product.seller_verified && (
                <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#E8F5E9] text-[#006B45]">
                  <ShieldCheck size={12} /> Verified
                </span>
              )}
            </p>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              {hasSellerProfile
                ? product.seller_verified
                  ? 'Verified agricultural supplier on Dr Agri Marketplace.'
                  : 'Seller KYC verification pending.'
                : 'Sold via Dr Agri catalog — seller account record not linked yet.'}
            </p>
          </div>
          {product.seller_id && (
            <Link
              to={`/marketplace/seller/${product.seller_id}`}
              className="px-3.5 py-2 rounded-xl border border-[#00875A]/30 bg-[#E8F5E9]/60 dark:bg-[#133528] text-xs font-bold text-[#006B45] dark:text-[#D3F881] hover:bg-[#00875A] hover:text-white transition-colors"
            >
              Visit Storefront
            </Link>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAF8] dark:bg-[#071A14] pb-28 lg:pb-12">
      {/* Dedicated Crisp White Shopping Header (Mobile & Desktop) */}
      <header className="sticky top-0 z-30 h-14 bg-white dark:bg-[#0B1F17] border-b border-[#E5E7EB] dark:border-[#1E3B2F] px-2 sm:px-6 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleBackNavigation}
            aria-label={t('back', 'Back')}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-[#111827] dark:text-white hover:bg-[#F8FAF8] dark:hover:bg-[#132E24] transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft size={19} />
          </button>
          <h1 className="text-[15px] min-[375px]:text-base sm:text-lg font-bold text-[#111827] dark:text-white whitespace-nowrap truncate">
            {t('pdp_header_title', 'Product Details')}
          </h1>
        </div>

        <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
          <Link
            to="/support"
            aria-label={t('mkt_help_support', 'Help and Support')}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-[#64748B] dark:text-slate-300 hover:bg-[#F8FAF8] dark:hover:bg-[#132E24] hover:text-[#00875A]"
            title={t('mkt_help_support', 'Help and Support')}
          >
            <HelpCircle size={18} />
          </Link>

          <button
            type="button"
            onClick={handleShare}
            aria-label="Share product"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-[#64748B] dark:text-slate-300 hover:bg-[#F8FAF8] dark:hover:bg-[#132E24] hover:text-[#00875A] cursor-pointer"
          >
            <Share2 size={18} />
          </button>

          <button
            type="button"
            onClick={handleToggleWishlist}
            aria-label={inWishlist ? 'Remove from wishlist' : 'Save to wishlist'}
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              inWishlist
                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600'
                : 'text-[#64748B] dark:text-slate-300 hover:bg-[#F8FAF8] dark:hover:bg-[#132E24]'
            }`}
          >
            <Heart size={18} fill={inWishlist ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            onClick={() => dispatch(openCart())}
            aria-label={`Shopping cart (${cartCount})`}
            className="relative h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl bg-[#00875A] hover:bg-[#006B45] text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <ShoppingCart size={18} />
            {cartCount > 0 && (
              <span className="text-xs font-bold tabular-nums">{cartCount}</span>
            )}
          </button>
        </div>
      </header>

      <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-6">
        {/* Desktop-only Breadcrumbs (hidden cleanly on mobile) */}
        <nav aria-label="Breadcrumb" className="hidden lg:flex items-center gap-2 text-xs text-[#64748B] dark:text-slate-400">
          <Link to="/marketplace" className="hover:text-[#00875A] font-medium">
            Marketplace
          </Link>
          <span>/</span>
          <Link
            to={`/marketplace?category=${encodeURIComponent(product.category || '')}`}
            className="hover:text-[#00875A] font-medium"
          >
            {product.category}
          </Link>
          <span>/</span>
          <span className="text-[#111827] dark:text-slate-200 font-semibold truncate max-w-md">
            {product.name}
          </span>
        </nav>

        {/* Main Two-Column Desktop Layout (Gallery Left + Info & Controls Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
          {/* LEFT: Compact Swipeable Image Gallery */}
          <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-3">
            <div
              onTouchStart={(e) => {
                touchStartX.current = e.touches?.[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                if (touchStartX.current === null || gallery.length <= 1) return;
                const endX = e.changedTouches?.[0]?.clientX ?? touchStartX.current;
                const delta = touchStartX.current - endX;
                if (Math.abs(delta) > 40) {
                  setActiveImgIdx((prev) =>
                    delta > 0 ? (prev + 1) % gallery.length : (prev - 1 + gallery.length) % gallery.length
                  );
                }
                touchStartX.current = null;
              }}
              onClick={() => {
                if (gallery.length > 0) {
                  setFullscreenZoomed(false);
                  setFullscreenImageOpen(true);
                }
              }}
              className="relative bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] h-[260px] sm:h-[320px] lg:h-[400px] flex items-center justify-center p-4 overflow-hidden cursor-zoom-in select-none"
            >
              <SafeProductImage
                src={gallery[activeImgIdx] || null}
                alt={product.name}
                category={product.category}
                loading="eager"
                className="max-h-full max-w-full object-contain"
              />

              {gallery.length > 0 && (
                <span className="absolute bottom-3 right-3 px-2.5 py-1.5 rounded-xl bg-white/95 dark:bg-[#0B1F17]/90 border border-[#E5E7EB] dark:border-[#1E3B2F] text-[#64748B] dark:text-slate-300 text-xs font-semibold inline-flex items-center gap-1 shadow-xs">
                  <ZoomIn size={14} /> Zoom
                </span>
              )}

              {gallery.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous image"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveImgIdx((prev) => (prev - 1 + gallery.length) % gallery.length);
                    }}
                    className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/95 border border-[#E5E7EB] text-[#111827] items-center justify-center shadow-xs hover:border-[#00875A] cursor-pointer"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label="Next image"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveImgIdx((prev) => (prev + 1) % gallery.length);
                    }}
                    className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/95 border border-[#E5E7EB] text-[#111827] items-center justify-center shadow-xs hover:border-[#00875A] cursor-pointer"
                  >
                    <ChevronRight size={18} />
                  </button>
                </>
              )}
            </div>

            {/* Indicators & Thumbnails ONLY when multiple genuine images exist */}
            {gallery.length > 1 && (
              <>
                <div className="flex items-center justify-center gap-1.5">
                  {gallery.map((_, idx) => (
                    <button
                      key={`dot-${idx}`}
                      type="button"
                      aria-label={`View image ${idx + 1} of ${gallery.length}`}
                      onClick={() => setActiveImgIdx(idx)}
                      className={`h-2 rounded-full transition-all cursor-pointer ${
                        activeImgIdx === idx ? 'w-5 bg-[#00875A]' : 'w-2 bg-slate-300 dark:bg-slate-700'
                      }`}
                    />
                  ))}
                  <span className="ml-2 text-xs font-semibold text-[#64748B]">
                    {activeImgIdx + 1} / {gallery.length}
                  </span>
                </div>

                <div className="flex gap-2 overflow-x-auto pb-1">
                  {gallery.map((imgUrl, idx) => (
                    <button
                      key={`${imgUrl}-${idx}`}
                      type="button"
                      onClick={() => setActiveImgIdx(idx)}
                      className={`w-16 h-16 rounded-xl border-2 p-1 bg-white dark:bg-[#0F2920] shrink-0 overflow-hidden cursor-pointer ${
                        activeImgIdx === idx
                          ? 'border-[#00875A]'
                          : 'border-[#E5E7EB] dark:border-[#1E3B2F]'
                      }`}
                    >
                      <SafeProductImage
                        src={imgUrl}
                        alt={`${product.name} thumbnail ${idx + 1}`}
                        category={product.category}
                        className="w-full h-full object-contain"
                      />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* RIGHT: Core Product Information + Variants + Delivery + Accordions */}
          <div className="lg:col-span-7 space-y-4">
            {/* Title, Brand & Ratings Header Card */}
            <section className="bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wide px-2.5 py-1 rounded-lg bg-[#E8F5E9] dark:bg-[#133528] text-[#006B45] dark:text-[#D3F881]">
                  {product.category}
                </span>
                {product.is_organic && (
                  <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-[#00875A] text-white">
                    {t('mkt_organic_badge', 'Organic')}
                  </span>
                )}
              </div>

              <h2 className="text-[22px] sm:text-[26px] font-bold text-[#111827] dark:text-white leading-snug break-words">
                {product.name}
              </h2>

              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="text-[#64748B] dark:text-slate-300">
                  Manufacturer / Brand:{' '}
                  <strong className="text-[#111827] dark:text-white font-semibold">
                    {manufacturerDisplay || t('pdp_not_specified_seller', 'Not specified by seller')}
                  </strong>
                </p>

                {hasReviews && (
                  <a
                    href="#pdp-reviews"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#E8F5E9] dark:bg-[#133528] text-[#006B45] dark:text-[#D3F881] text-xs font-bold"
                  >
                    <Star size={13} className="fill-current" />
                    <span>{avgRatingDisplay.toFixed(1)}</span>
                    <span className="font-medium text-[#64748B] dark:text-slate-300">
                      ({reviews.length})
                    </span>
                  </a>
                )}
              </div>

              {/* Selling Price, Verified MRP, Pack Size, Tax & Stock */}
              <div className="pt-3 border-t border-[#E5E7EB]/80 dark:border-[#1E3B2F] space-y-2.5">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <span
                    className="text-[26px] sm:text-[30px] font-extrabold text-[#111827] dark:text-white tabular-nums"
                    data-testid="pdp-selling-price"
                  >
                    ₹{fmtInr(pricing.unitPrice)}
                  </span>

                  {showVerifiedMrp && (
                    <>
                      <span className="text-base text-[#64748B] dark:text-slate-400 line-through tabular-nums">
                        ₹{fmtInr(pricing.originalPrice)}
                      </span>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-[#EA580C] text-white">
                        {Math.round(pricing.discountPct)}% {t('mkt_off_short', 'OFF')}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`font-bold px-2.5 py-1 rounded-lg ${
                      outOfStock
                        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                        : effectiveStock <= 5
                        ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'bg-[#E8F5E9] text-[#006B45] dark:bg-[#133528] dark:text-[#D3F881]'
                    }`}
                  >
                    {outOfStock
                      ? t('out_of_stock', 'Out of Stock')
                      : effectiveStock <= 5
                      ? `Low Stock (${effectiveStock} left)`
                      : `In Stock (${effectiveStock} available)`}
                  </span>

                  <span className="px-2.5 py-1 rounded-lg bg-[#F8FAF8] dark:bg-[#0B1F17] border border-[#E5E7EB] dark:border-[#1E3B2F] font-semibold text-[#111827] dark:text-slate-200">
                    Pack: {packSizeLabel || t('pdp_not_specified_seller', 'Not specified by seller')}
                  </span>

                  <span className="text-[#64748B] dark:text-slate-400">
                    {product.tax_verified
                      ? gstRateNum === 0
                        ? 'Exempt (0% GST)'
                        : `Incl. ${gstRateNum}% GST`
                      : `Estimated category tax: ${gstRateNum}% GST (pending seller tax confirmation)`}
                  </span>
                </div>
              </div>

              {/* Selectable Pack-Size Variant Chips (strictly from backend) */}
              {Array.isArray(product.variants) && product.variants.length > 0 && (
                <div className="pt-3 border-t border-[#E5E7EB]/80 dark:border-[#1E3B2F] space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    Pack Size
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {product.variants.map((v) => {
                      const active = selectedVariant?.variant_id === v.variant_id;
                      const vOos = Number(v.stock_quantity || 0) <= 0;
                      return (
                        <button
                          key={v.variant_id}
                          type="button"
                          onClick={() => {
                            setSelectedVariant(v);
                            setQty(1);
                            setActiveImgIdx(0);
                          }}
                          className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                            active
                              ? 'border-[#00875A] bg-[#E8F5E9] dark:bg-[#133528] text-[#006B45] dark:text-[#D3F881] ring-1 ring-[#00875A]'
                              : 'border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-[#111827] dark:text-slate-200 hover:border-[#00875A]/60'
                          } ${vOos ? 'opacity-60' : ''}`}
                        >
                          <div className="text-xs font-bold leading-tight">{v.label}</div>
                          <div className="text-[11px] opacity-85 tabular-nums">
                            ₹{fmtInr(v.price)} {vOos ? '· OOS' : ''}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Purchase Options, Quantity, Delivery Check & Desktop Buttons */}
            <section className="bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-4 sm:p-5 space-y-4">
              {subscribeAllowed && !outOfStock && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPurchaseMode('onetime')}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                      purchaseMode === 'onetime'
                        ? 'border-[#00875A] bg-[#E8F5E9] dark:bg-[#133528] text-[#006B45] dark:text-[#D3F881]'
                        : 'border-[#E5E7EB] dark:border-[#1E3B2F] text-[#64748B]'
                    }`}
                  >
                    One-Time Order
                  </button>
                  <button
                    type="button"
                    onClick={() => setPurchaseMode('subscribe')}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                      purchaseMode === 'subscribe'
                        ? 'border-[#00875A] bg-[#E8F5E9] dark:bg-[#133528] text-[#006B45] dark:text-[#D3F881]'
                        : 'border-[#E5E7EB] dark:border-[#1E3B2F] text-[#64748B]'
                    }`}
                  >
                    Subscribe (10% Off)
                  </button>
                </div>
              )}

              {/* Quantity Selector */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-[#111827] dark:text-white">Quantity</span>
                  <div className="inline-flex items-center rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17]">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      disabled={outOfStock || qty <= 1}
                      aria-label="Decrease quantity"
                      className="w-10 h-10 flex items-center justify-center text-[#111827] dark:text-white disabled:opacity-40 cursor-pointer"
                    >
                      <Minus size={15} />
                    </button>
                    <span className="px-3 text-sm font-bold tabular-nums">{qty}</span>
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.min(maxSelectableQty, q + 1))}
                      disabled={outOfStock || qty >= maxSelectableQty}
                      aria-label="Increase quantity"
                      className="w-10 h-10 flex items-center justify-center text-[#111827] dark:text-white disabled:opacity-40 cursor-pointer"
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                </div>

                <div className="text-right">
                  <p className="text-xs text-[#64748B] dark:text-slate-400">Item Total</p>
                  <p className="text-lg font-extrabold text-[#111827] dark:text-white tabular-nums">
                    ₹{fmtInr(pricing.totalPrice)}
                  </p>
                </div>
              </div>

              {/* PIN Delivery Serviceability Check */}
              <div className="pt-3 border-t border-[#E5E7EB]/80 dark:border-[#1E3B2F] space-y-2">
                <label
                  htmlFor="pdp-pincode-input"
                  className="text-xs font-bold text-[#111827] dark:text-slate-200 flex items-center gap-1.5"
                >
                  <MapPin size={14} className="text-[#00875A]" /> Check Delivery Availability
                </label>
                <div className="flex gap-2">
                  <input
                    id="pdp-pincode-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 6-digit PIN code"
                    className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-sm text-[#111827] dark:text-white outline-none focus:ring-2 focus:ring-[#00875A]"
                  />
                  <button
                    type="button"
                    onClick={handleCheckPincode}
                    disabled={checkingPincode}
                    className="min-h-[44px] px-4 rounded-xl bg-[#111827] dark:bg-[#00875A] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {checkingPincode ? '...' : 'Check'}
                  </button>
                </div>
                {deliveryInfo && (
                  <p
                    className={`text-xs font-medium flex items-start gap-1.5 ${
                      deliveryInfo.serviceable ? 'text-[#006B45] dark:text-[#D3F881]' : 'text-rose-600'
                    }`}
                  >
                    <Truck size={14} className="shrink-0 mt-0.5" />
                    <span>
                      {deliveryInfo.serviceable
                        ? `Delivery ${deliveryInfo.delivery_fee === 0 ? 'FREE' : `₹${deliveryInfo.delivery_fee}`} · Est. ${deliveryInfo.estimated_window}`
                        : deliveryInfo.reason || 'Delivery not available to this PIN code.'}
                    </span>
                  </p>
                )}
              </div>

              {/* Desktop Action Buttons (Equal Width, Minimum 48px Height) */}
              <div className="hidden lg:grid lg:grid-cols-2 lg:gap-3 pt-2">
                <button
                  type="button"
                  disabled={outOfStock || actionBusy}
                  onClick={() => handleAddToCart(true)}
                  className="min-h-[48px] px-4 rounded-xl border-2 border-[#00875A] text-[#006B45] dark:text-[#D3F881] hover:bg-[#E8F5E9] dark:hover:bg-[#133528] font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  <ShoppingCart size={17} />
                  <span>{outOfStock ? t('out_of_stock', 'Out of Stock') : 'Add to Cart'}</span>
                </button>
                <button
                  type="button"
                  disabled={outOfStock || actionBusy}
                  onClick={handleBuyNow}
                  className="min-h-[48px] px-4 rounded-xl bg-[#00875A] hover:bg-[#006B45] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  {actionBusy && <Loader2 size={16} className="animate-spin" />}
                  <span>Buy Now</span>
                </button>
              </div>
            </section>

            {/* Transparent AI Relevance Banner (only shown when grounded in user's crops/scans) */}
            {product.ai_guidance?.recommended && (
              <div className="bg-[#E8F5E9]/70 dark:bg-[#102E22] border border-[#00875A]/25 rounded-2xl p-4 space-y-1.5">
                <p className="text-xs font-bold text-[#006B45] dark:text-[#D3F881] flex items-center gap-1.5">
                  <Sparkles size={14} /> Farm Crop Relevance
                </p>
                <p className="text-sm font-medium text-[#111827] dark:text-slate-100">
                  {product.ai_guidance.explanation}
                </p>
                {product.ai_guidance.limitations && (
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    {product.ai_guidance.limitations}
                  </p>
                )}
              </div>
            )}

            {/* Expandable Accessible Product Information Accordions */}
            <section
              aria-label="Detailed Product Information"
              className="bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] divide-y divide-[#E5E7EB] dark:divide-[#1E3B2F] overflow-hidden"
            >
              {accordions.map((sec) => {
                const isOpen = openAccordions.has(sec.key);
                return (
                  <div key={sec.key}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={`pdp-acc-${sec.key}`}
                      onClick={() => toggleAccordion(sec.key)}
                      className="w-full min-h-[52px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAF8] dark:hover:bg-[#132E24] transition-colors cursor-pointer"
                    >
                      <span className="text-[15px] font-bold text-[#111827] dark:text-white">
                        {sec.title}
                      </span>
                      <ChevronDown
                        size={18}
                        className={`text-[#64748B] shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-[#00875A]' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div id={`pdp-acc-${sec.key}`} className="px-4 sm:px-5 pb-4 pt-1">
                        {sec.content}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          </div>
        </div>

        {/* Frequently Bought Together (strictly hidden when no verified in-stock pairs exist) */}
        {recommendations.frequently_bought_together.length > 0 && (
          <section className="bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold text-[#111827] dark:text-white">
                Frequently Bought Together
              </h2>
              <span className="text-xs text-[#64748B]">Matched to your selected crop & stock</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {recommendations.frequently_bought_together.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-3 p-3 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(fbtSelected[item.id])}
                    onChange={(e) => setFbtSelected((prev) => ({ ...prev, [item.id]: e.target.checked }))}
                    className="w-4 h-4 accent-[#00875A]"
                  />
                  <SafeProductImage
                    src={item.image_url}
                    alt={item.name}
                    category={item.category}
                    className="w-12 h-12 rounded-lg object-contain bg-white border border-[#E5E7EB] shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <Link
                      to={`/marketplace/product/${item.id}`}
                      className="text-sm font-bold text-[#111827] dark:text-white hover:text-[#00875A] line-clamp-1"
                    >
                      {item.name}
                    </Link>
                    <p className="text-xs font-bold text-[#006B45] dark:text-[#D3F881] tabular-nums">
                      ₹{fmtInr(item.price)}
                    </p>
                  </div>
                </label>
              ))}
            </div>
            <button
              type="button"
              onClick={handleBundleAdd}
              disabled={outOfStock}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#00875A] hover:bg-[#006B45] text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
            >
              Add Selected to Cart
            </button>
          </section>
        )}

        {/* Related In-Stock Products (Mobile horizontal carousel -> Tablet/Desktop grid) */}
        {recommendations.related_products.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-base sm:text-lg font-bold text-[#111827] dark:text-white">
              Related Products
            </h2>
            <div className="flex gap-3 overflow-x-auto pb-2 snap-x sm:grid sm:grid-cols-2 lg:grid-cols-4 sm:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {recommendations.related_products.slice(0, 4).map((rp) => (
                <Link
                  key={rp.id}
                  to={`/marketplace/product/${rp.id}`}
                  className="w-[46%] min-w-[164px] sm:w-auto snap-start shrink-0 bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-3 hover:border-[#00875A] transition-colors flex flex-col gap-2"
                >
                  <div className="h-32 rounded-xl bg-[#F8FAF8] dark:bg-[#0B1F17] flex items-center justify-center p-2">
                    <SafeProductImage
                      src={rp.image_url}
                      alt={rp.name}
                      category={rp.category}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <p className="text-xs font-semibold text-[#64748B] truncate">{rp.category}</p>
                  <p className="text-sm font-bold text-[#111827] dark:text-white line-clamp-2 leading-snug">
                    {rp.name}
                  </p>
                  <p className="text-sm font-extrabold text-[#111827] dark:text-white mt-auto tabular-nums">
                    ₹{fmtInr(rp.price)}
                  </p>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Customer Reviews (hides 0.0 rating & empty bars cleanly when 0 reviews exist) */}
        <section
          id="pdp-reviews"
          className="bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base sm:text-lg font-bold text-[#111827] dark:text-white">
              Customer Reviews & Ratings
            </h2>

            <button
              type="button"
              onClick={() => setReviewModalOpen(true)}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#E8F5E9] dark:bg-[#133528] text-[#006B45] dark:text-[#D3F881] border border-[#00875A]/25 text-xs sm:text-sm font-bold hover:bg-[#00875A] hover:text-white transition-colors cursor-pointer"
            >
              {t('pdp_write_review', 'Write a Review')}
            </button>
          </div>

          {!hasReviews ? (
            <div className="py-4 text-center sm:text-left">
              <p className="text-sm font-medium text-[#64748B] dark:text-slate-400">
                {t('pdp_no_reviews_yet', 'No reviews yet')}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Genuine Rating Summary + Breakdown Bars + Filters */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center pb-4 border-b border-[#E5E7EB] dark:border-[#1E3B2F]">
                <div className="md:col-span-4 flex items-center gap-3">
                  <div className="px-3.5 py-2.5 rounded-2xl bg-[#E8F5E9] dark:bg-[#133528] text-center">
                    <p className="text-2xl font-extrabold text-[#006B45] dark:text-[#D3F881] tabular-nums">
                      {avgRatingDisplay.toFixed(1)}
                    </p>
                    <p className="text-[11px] font-semibold text-[#64748B] dark:text-slate-300">
                      {reviews.length} review{reviews.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <div className="flex items-center gap-0.5 text-amber-500">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        size={16}
                        className={s <= Math.round(avgRatingDisplay) ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}
                      />
                    ))}
                  </div>
                </div>

                <div className="md:col-span-5 space-y-1">
                  {ratingDistribution.map((row) => (
                    <div key={row.star} className="flex items-center gap-2 text-xs">
                      <span className="w-7 font-semibold text-[#64748B]">{row.star}★</span>
                      <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div className="h-full bg-[#00875A] rounded-full" style={{ width: `${row.pct}%` }} />
                      </div>
                      <span className="w-7 text-right text-[#64748B] tabular-nums">{row.count}</span>
                    </div>
                  ))}
                </div>

                <div className="md:col-span-3 flex flex-col gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#111827] dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={verifiedReviewsOnly}
                      onChange={(e) => setVerifiedReviewsOnly(e.target.checked)}
                      className="w-4 h-4 accent-[#00875A]"
                    />
                    <span>Verified Purchases Only</span>
                  </label>

                  <select
                    value={reviewSort}
                    onChange={(e) => setReviewSort(e.target.value)}
                    aria-label="Sort reviews"
                    className="agri-select-clean min-h-[38px] px-3 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-xs font-semibold text-[#111827] dark:text-white"
                  >
                    <option value="helpful">Most Helpful</option>
                    <option value="highest">Highest Rated</option>
                  </select>
                </div>
              </div>

              {/* Reviews List */}
              {visibleReviews.length === 0 ? (
                <p className="text-sm text-[#64748B] py-4">No reviews match the selected filter.</p>
              ) : (
                <div className="space-y-3">
                  {visibleReviews.map((rev, idx) => {
                    const rid = rev._id || rev.id || idx;
                    return (
                      <article
                        key={rid}
                        className="p-3.5 rounded-xl bg-[#F8FAF8] dark:bg-[#0B1F17] border border-[#E5E7EB] dark:border-[#1E3B2F] space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#111827] dark:text-white">
                              {rev.user_name || 'Verified Farmer'}
                            </span>
                            {rev.verified_purchase && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#E8F5E9] text-[#006B45]">
                                Verified Purchase
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                size={13}
                                className={s <= Number(rev.rating || 5) ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}
                              />
                            ))}
                          </div>
                        </div>
                        <p className="text-sm text-[#111827] dark:text-slate-200 leading-relaxed">{rev.comment}</p>
                        <div className="flex items-center gap-4 text-xs text-[#64748B]">
                          <button
                            type="button"
                            onClick={() => handleHelpful(rev._id || rev.id)}
                            className="inline-flex items-center gap-1 hover:text-[#00875A] cursor-pointer"
                          >
                            <ThumbsUp size={13} /> Helpful ({rev.helpful_count || 0})
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReportReview(rev._id || rev.id)}
                            className="hover:text-rose-600 cursor-pointer"
                          >
                            Report
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Sponsored Placements */}
        <SponsoredAds placement="marketplace" layout="banner" />
      </div>

      {/* Fixed Mobile Bottom Purchase Bar (Replaces BottomNav on PDP cleanly) */}
      <div
        data-testid="pdp-mobile-purchase-bar"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white dark:bg-[#0B1F17] border-t border-[#E5E7EB] dark:border-[#1E3B2F] px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-6px_20px_rgba(15,23,42,0.06)]"
      >
        <div className="grid grid-cols-2 gap-2.5 max-w-md mx-auto">
          <button
            type="button"
            disabled={outOfStock || actionBusy}
            onClick={() => handleAddToCart(true)}
            className="min-h-[48px] px-3 rounded-xl border-2 border-[#00875A] bg-white dark:bg-[#0B1F17] text-[#006B45] dark:text-[#D3F881] font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
          >
            <ShoppingCart size={17} />
            <span>{outOfStock ? t('out_of_stock', 'Out of Stock') : 'Add to Cart'}</span>
          </button>

          <button
            type="button"
            disabled={outOfStock || actionBusy}
            onClick={handleBuyNow}
            className="min-h-[48px] px-3 rounded-xl bg-[#00875A] hover:bg-[#006B45] text-white font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
          >
            {actionBusy && <Loader2 size={16} className="animate-spin" />}
            <span>Buy Now · ₹{fmtInr(pricing.totalPrice)}</span>
          </button>
        </div>
      </div>

      {/* Bottom Sheet / Modal: Write a Review (Starts at 0 Stars — Never Preselected) */}
      {reviewModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('pdp_write_review', 'Write a Review')}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white dark:bg-[#0F2920] rounded-t-3xl sm:rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#111827] dark:text-white">
                {t('pdp_write_review', 'Write a Review')}
              </h3>
              <button
                type="button"
                aria-label="Close review modal"
                onClick={() => setReviewModalOpen(false)}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-[#64748B] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitReview} className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-[#64748B] dark:text-slate-300 mb-2">
                  {t('pdp_select_rating_hint', 'Tap a star to rate (required)')}
                </p>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                      onClick={() => setNewReview((prev) => ({ ...prev, rating: star }))}
                      className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                    >
                      <Star
                        size={26}
                        className={
                          star <= newReview.rating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-300 dark:text-slate-600'
                        }
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="pdp-review-comment" className="sr-only">
                  Review comment
                </label>
                <textarea
                  id="pdp-review-comment"
                  rows={4}
                  value={newReview.comment}
                  onChange={(e) => setNewReview((prev) => ({ ...prev, comment: e.target.value }))}
                  placeholder={getReviewPlaceholderByCategory(product.category, t)}
                  className="w-full px-3.5 py-3 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-sm text-[#111827] dark:text-white outline-none focus:ring-2 focus:ring-[#00875A]"
                />
              </div>

              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setReviewModalOpen(false)}
                  className="flex-1 min-h-[46px] rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] text-sm font-semibold text-[#64748B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reviewSubmitting}
                  className="flex-1 min-h-[46px] rounded-xl bg-[#00875A] hover:bg-[#006B45] text-white text-sm font-bold disabled:opacity-60 cursor-pointer"
                >
                  {reviewSubmitting ? 'Submitting...' : t('pdp_submit_review', 'Submit Review')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Pinch/Tap Zoom Image Lightbox */}
      {fullscreenImageOpen && gallery.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen product image preview"
          className="fixed inset-0 z-50 bg-black/92 flex flex-col items-center justify-center p-4"
        >
          <div className="w-full max-w-4xl flex items-center justify-between text-white pb-3">
            <span className="text-sm font-semibold truncate">{product.name}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFullscreenZoomed((z) => !z)}
                className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
              >
                {fullscreenZoomed ? '1x Fit' : '2x Zoom'}
              </button>
              <button
                type="button"
                aria-label="Close fullscreen preview"
                onClick={() => {
                  setFullscreenImageOpen(false);
                  setFullscreenZoomed(false);
                }}
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="relative flex-1 w-full max-w-4xl overflow-auto flex items-center justify-center">
            <SafeProductImage
              src={gallery[activeImgIdx] || null}
              alt={product.name}
              category={product.category}
              className={`max-h-[78vh] w-auto object-contain transition-transform duration-200 ${
                fullscreenZoomed ? 'scale-150 sm:scale-175' : 'scale-100'
              }`}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductDetailsPage;
