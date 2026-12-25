import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle,
  ChevronDown,
  ClipboardList,
  Clock,
  FileText,
  Handshake,
  Heart,
  MapPin,
  Menu,
  Navigation,
  Package,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Store,
  TrendingUp,
  X,
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';
import { addItem, getCartLineKey, openCart, removeItem, updateQuantity } from '../store/slices/cartSlice';
import { LogoIcon } from '../components/common/AppLogo';
import WorkspaceSwitcher from '../components/layout/WorkspaceSwitcher';
import SponsoredAds from '../components/ads/SponsoredAds';
import SafeProductImage from '../components/marketplace/SafeProductImage';
import ProductCard from '../components/marketplace/ProductCard';
import ProductDetailsModal from '../components/marketplace/ProductDetailsModal';
import MarketplacePromoBanner from '../components/marketplace/MarketplacePromoBanner';
import LocationPickerModal from '../components/marketplace/LocationPickerModal';
import MarketplaceMenuDrawer from '../components/marketplace/MarketplaceMenuDrawer';
import {
  DesktopFilterSidebar,
  MobileFilterBottomSheet,
} from '../components/marketplace/MarketplaceFilterPanel';

const VISUAL_CATEGORIES = [
  {
    id: 'all',
    labelKey: 'mkt_all_categories',
    defaultLabel: 'All Categories',
    value: 'all',
    bgClass: 'bg-[#E8F5E9] dark:bg-[#133528]',
    thumb: '/products/tomato_f1_hybrid.jpg',
  },
  {
    id: 'seeds',
    labelKey: 'mkt_cat_seeds',
    defaultLabel: 'Seeds',
    value: 'Seeds',
    bgClass: 'bg-[#ECFDF5] dark:bg-[#102E22]',
    thumb: '/products/wheat_hd_2967.jpg',
  },
  {
    id: 'fertilizers',
    labelKey: 'mkt_cat_fertilizers',
    defaultLabel: 'Fertilizers',
    value: 'Fertilizers',
    bgClass: 'bg-[#F0FDF4] dark:bg-[#102D20]',
    thumb: '/products/npk_19_19_19.jpg',
  },
  {
    id: 'protection',
    labelKey: 'mkt_cat_protection',
    defaultLabel: 'Crop Protection',
    value: 'Crop Protection',
    bgClass: 'bg-[#FFF7ED] dark:bg-[#2A1D12]',
    thumb: '/products/imidacloprid_17_8_sl.jpg',
  },
  {
    id: 'tools',
    labelKey: 'mkt_cat_tools',
    defaultLabel: 'Farming Tools',
    value: 'Farming Tools',
    bgClass: 'bg-[#EFF6FF] dark:bg-[#12243A]',
    thumb: '/products/pruning_shears.jpg',
  },
  {
    id: 'irrigation',
    labelKey: 'mkt_cat_irrigation',
    defaultLabel: 'Irrigation',
    value: 'Irrigation',
    bgClass: 'bg-[#ECFEFF] dark:bg-[#102D34]',
    thumb: '/products/drip_irrigation_kit_1_acre.jpg',
  },
  {
    id: 'organic',
    labelKey: 'mkt_cat_organic',
    defaultLabel: 'Organic Products',
    value: 'Organic Products',
    bgClass: 'bg-[#F7FEE7] dark:bg-[#1D2B12]',
    thumb: '/products/vermicompost_base.jpg',
  },
  {
    id: 'machinery',
    labelKey: 'mkt_cat_machinery',
    defaultLabel: 'Machinery',
    value: 'Machinery',
    bgClass: 'bg-[#F1F5F9] dark:bg-[#1A242D]',
    thumb: '/products/rotavator_blade_set.jpg',
  },
  {
    id: 'nursery',
    labelKey: 'mkt_cat_nursery',
    defaultLabel: 'Nursery',
    value: 'Nursery',
    bgClass: 'bg-[#ECFDF5] dark:bg-[#102E22]',
    thumb: '/products/mango_sapling_alphonso.jpg',
  },
];

const SORT_OPTIONS = [
  { labelKey: 'mkt_sort_relevance', defaultLabel: 'Relevance', value: 'relevance' },
  { labelKey: 'mkt_sort_popularity', defaultLabel: 'Popularity', value: 'popularity' },
  { labelKey: 'mkt_sort_price_asc', defaultLabel: 'Price Low to High', value: 'price_asc' },
  { labelKey: 'mkt_sort_price_desc', defaultLabel: 'Price High to Low', value: 'price_desc' },
  { labelKey: 'mkt_sort_rating', defaultLabel: 'Highest Rated', value: 'rating' },
  { labelKey: 'mkt_sort_newest', defaultLabel: 'Newest Products', value: 'newest' },
];

const BATCH_SIZE = 12;

function matchesCategoryFilter(product, selectedCat) {
  const sel = String(selectedCat || 'all').trim().toLowerCase();
  if (!sel || sel === 'all') return true;
  const cat = String(product?.category || '').trim().toLowerCase();
  const hay = `${product?.name || ''} ${product?.description || ''} ${cat}`.toLowerCase();

  if (cat === sel) return true;
  if (sel === 'fertilizers') return cat.includes('fertilizer') || cat.includes('manure');
  if (sel === 'crop protection') {
    return ['pesticide', 'fungicide', 'treatment', 'crop protection', 'herbicide'].includes(cat);
  }
  if (sel === 'farming tools') {
    return cat === 'equipment' || cat === 'tools' || /shears|sprayer|meter|tarpaulin/.test(hay);
  }
  if (sel === 'irrigation') {
    return cat === 'irrigation' || /drip|irrigation|sprinkler|sprayer|pump/.test(hay);
  }
  if (sel === 'organic products') {
    return Boolean(product?.is_organic) || cat.includes('organic') || cat.includes('bio');
  }
  if (sel === 'machinery') {
    return cat === 'machinery' || (cat === 'equipment' && /rotavator|drill|cutter|machine|tractor|sprayer/.test(hay));
  }
  return false;
}

const Marketplace = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const recentlyViewedRef = useRef(null);

  const user = useSelector((state) => state.auth.user);
  const token = useSelector((state) => state.auth.token);
  const cartItems = useSelector((state) => state.cart.items || []);
  const cartTotal = useSelector((state) => state.cart.totalAmount || 0);
  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
    [cartItems]
  );

  const validMarketTabs = ['supplies', 'wholesale', 'wishlist', 'orders'];
  const urlTab = searchParams.get('tab');
  const [activeTab, setActiveTabState] = useState(
    validMarketTabs.includes(urlTab)
      ? urlTab
      : validMarketTabs.includes(location.state?.tab)
      ? location.state.tab
      : 'supplies'
  );

  useEffect(() => {
    if (urlTab && validMarketTabs.includes(urlTab)) {
      setActiveTabState(urlTab);
    }
  }, [urlTab]);

  // Discovery filter states initialized from URL params so PDP -> Back restores exact filters
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [category, setCategory] = useState(() => searchParams.get('category') || 'all');
  const [cropFilter, setCropFilter] = useState(() => searchParams.get('crop') || 'all');
  const [brandFilter, setBrandFilter] = useState(() => searchParams.get('brand') || 'all');
  const [minPrice, setMinPrice] = useState(() => searchParams.get('min_price') || '');
  const [maxPrice, setMaxPrice] = useState(() => searchParams.get('max_price') || '');
  const [minRating, setMinRating] = useState(() => Number(searchParams.get('min_rating') || 0));
  const [inStockOnly, setInStockOnly] = useState(() => searchParams.get('in_stock') === '1');
  const [organicOnly, setOrganicOnly] = useState(() => searchParams.get('organic') === '1');
  const [verifiedOnly, setVerifiedOnly] = useState(() => searchParams.get('verified') === '1');
  const [discountedOnly, setDiscountedOnly] = useState(() => searchParams.get('discount') === '1');
  const [sort, setSort] = useState(() => searchParams.get('sort') || 'relevance');
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);

  // Catalog & Secondary state
  const [supplies, setSupplies] = useState([]);
  const [listings, setListings] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [recommendations, setRecommendations] = useState({ based_on_crops: [] });
  const [recentlyViewed, setRecentlyViewed] = useState([]);
  const [activeOffers, setActiveOffers] = useState([]);
  const [deliveryOffer, setDeliveryOffer] = useState(null);

  // Viewport detection (render single filter container cleanly)
  const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);

  // Location state
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [deliveryLocation, setDeliveryLocation] = useState(() => {
    try {
      return localStorage.getItem('dr_agri_delivery_address') || '';
    } catch {
      return '';
    }
  });
  const [deliveryPincode, setDeliveryPincode] = useState(() => {
    try {
      const p = localStorage.getItem('dr_agri_delivery_pincode') || '';
      if (/^[1-9]\d{5}$/.test(p)) return p;
      const addr = localStorage.getItem('dr_agri_delivery_address') || '';
      const m = addr.match(/\b([1-9]\d{5})\b/);
      return m ? m[1] : '';
    } catch {
      return '';
    }
  });
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [showMenuDrawer, setShowMenuDrawer] = useState(false);

  // Search autocomplete
  const [autocompleteSuggestions, setAutocompleteSuggestions] = useState([]);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [recentSearches, setRecentSearches] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('dr_agri_recent_searches') || '[]');
    } catch {
      return [];
    }
  });

  // Wishlist, Compare & Inline Cart busy map
  const [wishlist, setWishlist] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('agrivision_wishlist') || '[]');
    } catch {
      return [];
    }
  });
  const [busyCartIds, setBusyCartIds] = useState({});
  const [compareMode, setCompareMode] = useState(false);
  const [compareIds, setCompareIds] = useState([]);
  const [showCompareModal, setShowCompareModal] = useState(false);

  // Product detail modal & review state
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [newReview, setNewReview] = useState({ rating: 5, comment: '' });

  // Orders & Wholesale state
  const [downloadingInvoiceRef, setDownloadingInvoiceRef] = useState(null);
  const [cancellingOrderRef, setCancellingOrderRef] = useState(null);
  const [wholesaleView, setWholesaleView] = useState('market');
  const [showListingModal, setShowListingModal] = useState(false);
  const [listingForm, setListingForm] = useState({ crop_name: '', quantity_tons: '', asking_price_per_ton: '', location: '' });
  const [showBidModal, setShowBidModal] = useState(false);
  const [activeListingId, setActiveListingId] = useState(null);
  const [bidAmount, setBidAmount] = useState('');
  const [activeBids, setActiveBids] = useState([]);
  const [showBidsModal, setShowBidsModal] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => setIsDesktopViewport(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Sync active filters into URL search params without clobbering history stack
  useEffect(() => {
    const next = new URLSearchParams();
    if (activeTab && activeTab !== 'supplies') next.set('tab', activeTab);
    if (search.trim()) next.set('q', search.trim());
    if (category !== 'all') next.set('category', category);
    if (cropFilter !== 'all') next.set('crop', cropFilter);
    if (brandFilter !== 'all') next.set('brand', brandFilter);
    if (minPrice) next.set('min_price', minPrice);
    if (maxPrice) next.set('max_price', maxPrice);
    if (minRating > 0) next.set('min_rating', String(minRating));
    if (inStockOnly) next.set('in_stock', '1');
    if (organicOnly) next.set('organic', '1');
    if (verifiedOnly) next.set('verified', '1');
    if (discountedOnly) next.set('discount', '1');
    if (sort !== 'relevance') next.set('sort', sort);
    setSearchParams(next, { replace: true });
  }, [
    activeTab,
    search,
    category,
    cropFilter,
    brandFilter,
    minPrice,
    maxPrice,
    minRating,
    inStockOnly,
    organicOnly,
    verifiedOnly,
    discountedOnly,
    sort,
    setSearchParams,
  ]);

  const setActiveTab = (tabId) => {
    const normalized = validMarketTabs.includes(tabId) ? tabId : 'supplies';
    setActiveTabState(normalized);
  };

  useEffect(() => {
    if (selectedProduct || showListingModal || showBidModal || showCompareModal) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [selectedProduct, showListingModal, showBidModal, showCompareModal]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setFetchError('');
    try {
      if (activeTab === 'supplies' || activeTab === 'wishlist') {
        if (activeTab === 'supplies' || supplies.length === 0) {
          const [supRes, recRes, offRes, rvRes] = await Promise.all([
            api.get('/marketplace/supplies'),
            api.get('/marketplace/recommendations', { params: { limit: 4 } }).catch(() => ({ data: {} })),
            api.get('/marketplace/offers').catch(() => ({ data: {} })),
            user ? api.get('/marketplace/recently-viewed').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
          ]);
          const list = Array.isArray(supRes?.data) ? supRes.data : supRes?.data?.items || [];
          setSupplies(list);
          setRecommendations({
            based_on_crops: Array.isArray(recRes?.data?.based_on_crops) ? recRes.data.based_on_crops : [],
          });
          setActiveOffers(Array.isArray(offRes?.data?.coupons) ? offRes.data.coupons : []);
          setDeliveryOffer(offRes?.data?.delivery_offer || null);
          setRecentlyViewed(Array.isArray(rvRes?.data) ? rvRes.data : []);
        }
      } else if (activeTab === 'wholesale') {
        const res = await api.get('/marketplace/listings');
        setListings(Array.isArray(res?.data) ? res.data : []);
      } else if (activeTab === 'orders') {
        const [ordersRes, suppliesRes] = await Promise.all([
          api.get('/payments/orders'),
          supplies.length === 0 ? api.get('/marketplace/supplies') : Promise.resolve({ data: supplies }),
        ]);
        setOrders(Array.isArray(ordersRes?.data) ? ordersRes.data : []);
        if (supplies.length === 0) {
          const sList = Array.isArray(suppliesRes?.data) ? suppliesRes.data : suppliesRes?.data?.items || [];
          setSupplies(sList);
        }
      }
    } catch {
      setFetchError(t('mkt_retry_fetch', 'Could not load marketplace catalog. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [activeTab, user, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Restore scroll position cleanly when returning Back from a Product Details page
  useEffect(() => {
    if (loading || supplies.length === 0) return;
    try {
      const savedY = sessionStorage.getItem('dr_agri_mkt_scroll_y');
      if (savedY !== null) {
        sessionStorage.removeItem('dr_agri_mkt_scroll_y');
        const yNum = Number(savedY);
        if (Number.isFinite(yNum) && yNum > 0) {
          requestAnimationFrame(() => window.scrollTo({ top: yNum, behavior: 'auto' }));
        }
      }
    } catch {}
  }, [loading, supplies.length]);

  // Hydrate authenticated wishlist & saved delivery addresses once
  useEffect(() => {
    if (!user || !token) return;
    let mounted = true;
    (async () => {
      try {
        const [wlRes, addrRes] = await Promise.all([
          api.get('/marketplace/wishlist').catch(() => null),
          api.get('/addresses').catch(() => null),
        ]);
        if (!mounted) return;
        const remoteIds = wlRes?.data?.product_ids;
        if (Array.isArray(remoteIds)) {
          setWishlist((prev) => {
            const merged = Array.from(new Set([...remoteIds, ...prev]));
            try {
              localStorage.setItem('agrivision_wishlist', JSON.stringify(merged));
            } catch {}
            return merged;
          });
        }
        const addrs = addrRes?.data?.addresses;
        if (Array.isArray(addrs) && addrs.length > 0) {
          setSavedAddresses(addrs);
          const defAddr = addrs.find((a) => a.is_default) || addrs[0];
          const label = [defAddr.village || defAddr.district, defAddr.pincode].filter(Boolean).join(' · ') || defAddr.label;
          setDeliveryLocation((prev) => prev || label);
          if (defAddr.pincode) setDeliveryPincode((prev) => prev || defAddr.pincode);
        } else if (!deliveryLocation && user.location) {
          setDeliveryLocation(user.location);
        }
      } catch {}
    })();
    return () => {
      mounted = false;
    };
  }, [user, token]);

  const toggleWishlist = async (id) => {
    const exists = wishlist.includes(id);
    const next = exists ? wishlist.filter((w) => w !== id) : [...wishlist, id];
    setWishlist(next);
    try {
      localStorage.setItem('agrivision_wishlist', JSON.stringify(next));
    } catch {}
    toast.info(exists ? t('mkt_removed_wishlist', 'Removed from wishlist') : t('mkt_added_wishlist', 'Saved to wishlist'));
    if (user && token) {
      try {
        if (exists) {
          await api.delete(`/marketplace/wishlist/${id}`);
        } else {
          await api.post(`/marketplace/wishlist/${id}`);
        }
      } catch {}
    }
  };

  const getProductCartQty = useCallback(
    (item) => {
      const targetKey = getCartLineKey(item);
      const match = cartItems.find(
        (c) => getCartLineKey(c) === targetKey || String(c.id || c.product_id) === String(item.id)
      );
      return Number(match?.quantity || 0);
    },
    [cartItems]
  );

  const handleCardAddToCart = async (item, quantity = 1) => {
    const stock = Number(item.stock_quantity ?? 0);
    if (stock <= 0) {
      toast.error(t('out_of_stock', 'Out of stock'));
      return;
    }
    const prevQty = getProductCartQty(item);
    const key = getCartLineKey(item);
    dispatch(addItem({ ...item, quantity, _openDrawer: false }));
    toast.success(`${item.name} ${t('mkt_added_to_cart_short', 'added to cart')}`);

    if (user && token) {
      setBusyCartIds((prev) => ({ ...prev, [item.id]: true }));
      try {
        await api.post('/marketplace/cart/items', {
          product_id: String(item.id),
          variant_id: item.variant_id || undefined,
          quantity,
        });
      } catch (err) {
        if (err?.response) {
          if (prevQty === 0) dispatch(removeItem(key));
          else dispatch(updateQuantity({ id: item.id, item_key: key, quantity: prevQty }));
          toast.error(err.response?.data?.detail || t('mkt_cart_update_failed', 'Could not update cart. Please try again.'));
        }
      } finally {
        setBusyCartIds((prev) => ({ ...prev, [item.id]: false }));
      }
    }
  };

  const handleCardUpdateCartQty = async (item, nextQty) => {
    const stock = Number(item.stock_quantity ?? 0);
    if (nextQty > stock && stock > 0) {
      toast.info(`${t('mkt_only_stock_left', 'Only')} ${stock} ${t('mkt_available', 'available')}`);
      nextQty = stock;
    }
    const prevQty = getProductCartQty(item);
    const key = getCartLineKey(item);

    if (nextQty <= 0) {
      dispatch(removeItem(key));
    } else {
      dispatch(updateQuantity({ id: item.id, variant_id: item.variant_id, item_key: key, quantity: nextQty }));
    }

    if (user && token) {
      setBusyCartIds((prev) => ({ ...prev, [item.id]: true }));
      try {
        if (nextQty <= 0) {
          await api.delete(`/marketplace/cart/items/${key}`);
        } else {
          await api.patch(`/marketplace/cart/items/${key}`, { quantity: nextQty });
        }
      } catch (err) {
        if (err?.response) {
          if (prevQty <= 0) dispatch(removeItem(key));
          else dispatch(updateQuantity({ id: item.id, item_key: key, quantity: prevQty }));
          toast.error(err.response?.data?.detail || t('mkt_cart_update_failed', 'Could not update cart. Please try again.'));
        }
      } finally {
        setBusyCartIds((prev) => ({ ...prev, [item.id]: false }));
      }
    }
  };

  const handleModalAddToCart = (item, quantity = 1) => {
    dispatch(addItem({ ...item, quantity }));
    dispatch(openCart());
    toast.success(`${item.name} ${t('mkt_added_to_cart_short', 'added to cart')}`);
    setSelectedProduct(null);
  };

  const handleBuyNow = (item, quantity = 1) => {
    dispatch(addItem({ ...item, quantity }));
    dispatch(openCart());
    setSelectedProduct(null);
  };

  const fetchReviews = async (productId) => {
    setReviewsLoading(true);
    try {
      const res = await api.get(`/marketplace/products/${productId}/reviews`);
      setReviews(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setReviews([]);
    } finally {
      setReviewsLoading(false);
    }
  };

  const loadProductDetail = async (item) => {
    if (!item?.id) return;
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await api.get(`/marketplace/supplies/${item.id}`);
      const detail = res?.data;
      if (detail && !Array.isArray(detail) && detail.id) {
        setSelectedProduct((prev) => (prev && prev.id === item.id ? { ...prev, ...detail } : prev));
        if (Array.isArray(detail.reviews)) setReviews(detail.reviews);
      }
    } catch {
      setDetailError(t('mkt_detail_fetch_error', 'Could not refresh latest catalog details.'));
    } finally {
      setDetailLoading(false);
    }
  };

  const handleOpenProduct = (item) => {
    setSelectedProduct(item);
    setDetailError(null);
    fetchReviews(item.id);
    loadProductDetail(item);
  };

  const submitReview = async (e) => {
    e.preventDefault();
    if (!selectedProduct?.id) return;
    setReviewSubmitting(true);
    try {
      const res = await api.post(`/marketplace/products/${selectedProduct.id}/reviews`, newReview);
      toast.success('Review submitted!');
      setNewReview({ rating: 5, comment: '' });
      setReviews((prev) => [res.data, ...prev]);

      const nextCount = (selectedProduct.review_count || 0) + 1;
      const updatedProduct = {
        ...selectedProduct,
        review_count: nextCount,
        average_rating: selectedProduct.average_rating
          ? ((selectedProduct.average_rating * (selectedProduct.review_count || 0)) + res.data.rating) / nextCount
          : res.data.rating,
      };
      setSelectedProduct(updatedProduct);
      setSupplies((prev) => prev.map((p) => (p.id === updatedProduct.id ? updatedProduct : p)));
    } catch {
      toast.error('Failed to submit review');
    } finally {
      setReviewSubmitting(false);
    }
  };

  // Debounced Autocomplete
  useEffect(() => {
    const q = search.trim();
    if (!q) {
      setAutocompleteSuggestions([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/marketplace/autocomplete', { params: { q } });
        setAutocompleteSuggestions(Array.isArray(res?.data?.suggestions) ? res.data.suggestions : []);
      } catch {
        setAutocompleteSuggestions([]);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [search]);

  const recordSearchTerm = (term) => {
    const clean = String(term || '').trim();
    if (!clean) return;
    const next = [clean, ...recentSearches.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
    setRecentSearches(next);
    try {
      localStorage.setItem('dr_agri_recent_searches', JSON.stringify(next));
    } catch {}
  };

  // Dynamic catalog-supported facets (never fake options)
  const facets = useMemo(() => {
    const categories = Array.from(
      new Set(supplies.map((p) => String(p.category || '').trim()).filter(Boolean))
    ).sort();
    const brands = Array.from(
      new Set(supplies.map((p) => String(p.brand || p.seller_name || '').trim()).filter(Boolean))
    ).sort();
    const crops = Array.from(
      new Set(supplies.flatMap((p) => p.target_crops || []).map((c) => String(c || '').trim()).filter(Boolean))
    ).sort();
    const prices = supplies.map((p) => Number(p.price || 0)).filter((n) => Number.isFinite(n));
    return {
      categories,
      brands,
      crops,
      priceMin: prices.length ? Math.floor(Math.min(...prices)) : 0,
      priceMax: prices.length ? Math.ceil(Math.max(...prices)) : 0,
      hasRated: supplies.some((p) => Number(p.average_rating || 0) > 0 && Number(p.review_count || 0) > 0),
      hasOrganic: supplies.some((p) => Boolean(p.is_organic)),
      hasVerified: supplies.some((p) => Boolean(p.seller_verified)),
      hasDiscounts: supplies.some(
        (p) => Number(p.discount_percentage || 0) > 0 || Number(p.original_price || 0) > Number(p.price || 0)
      ),
    };
  }, [supplies]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (category !== 'all') count += 1;
    if (brandFilter !== 'all') count += 1;
    if (cropFilter !== 'all') count += 1;
    if (minPrice !== '') count += 1;
    if (maxPrice !== '') count += 1;
    if (minRating > 0) count += 1;
    if (inStockOnly) count += 1;
    if (organicOnly) count += 1;
    if (verifiedOnly) count += 1;
    if (discountedOnly) count += 1;
    return count;
  }, [category, brandFilter, cropFilter, minPrice, maxPrice, minRating, inStockOnly, organicOnly, verifiedOnly, discountedOnly]);

  const filtered = useMemo(() => {
    let list = [...supplies];
    if (category !== 'all') {
      list = list.filter((p) => matchesCategoryFilter(p, category));
    }
    if (brandFilter !== 'all') {
      list = list.filter((p) => String(p.brand || p.seller_name || '').trim() === brandFilter);
    }
    if (cropFilter !== 'all') {
      const cf = cropFilter.toLowerCase();
      list = list.filter(
        (p) =>
          (p.target_crops || []).some((tc) => tc.toLowerCase().includes(cf)) ||
          p.description?.toLowerCase().includes(cf) ||
          p.name?.toLowerCase().includes(cf)
      );
    }
    if (minPrice !== '' && !Number.isNaN(Number(minPrice))) {
      list = list.filter((p) => Number(p.price || 0) >= Number(minPrice));
    }
    if (maxPrice !== '' && !Number.isNaN(Number(maxPrice))) {
      list = list.filter((p) => Number(p.price || 0) <= Number(maxPrice));
    }
    if (minRating > 0) {
      list = list.filter((p) => Number(p.average_rating || 0) >= minRating);
    }
    if (inStockOnly) {
      list = list.filter((p) => Number(p.stock_quantity || 0) > 0);
    }
    if (organicOnly) {
      list = list.filter((p) => Boolean(p.is_organic));
    }
    if (verifiedOnly) {
      list = list.filter((p) => Boolean(p.seller_verified));
    }
    if (discountedOnly) {
      list = list.filter(
        (p) => Number(p.discount_percentage || 0) > 0 || Number(p.original_price || 0) > Number(p.price || 0)
      );
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name?.toLowerCase().includes(q) ||
          p.description?.toLowerCase().includes(q) ||
          p.brand?.toLowerCase().includes(q) ||
          p.category?.toLowerCase().includes(q) ||
          (p.target_crops || []).some((tc) => String(tc).toLowerCase().includes(q))
      );
    }

    switch (sort) {
      case 'popularity':
        list.sort(
          (a, b) =>
            Number(b.order_count || 0) - Number(a.order_count || 0) ||
            Number(b.review_count || 0) - Number(a.review_count || 0) ||
            Number(b.average_rating || 0) - Number(a.average_rating || 0)
        );
        break;
      case 'price_asc':
        list.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
        break;
      case 'price_desc':
        list.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
        break;
      case 'rating':
        list.sort(
          (a, b) =>
            Number(b.average_rating || 0) - Number(a.average_rating || 0) ||
            Number(b.review_count || 0) - Number(a.review_count || 0)
        );
        break;
      case 'newest':
        list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        break;
      default:
        break;
    }
    return list;
  }, [
    supplies,
    category,
    brandFilter,
    cropFilter,
    minPrice,
    maxPrice,
    minRating,
    inStockOnly,
    organicOnly,
    verifiedOnly,
    discountedOnly,
    search,
    sort,
  ]);

  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
  }, [category, brandFilter, cropFilter, minPrice, maxPrice, minRating, inStockOnly, organicOnly, verifiedOnly, discountedOnly, search, sort]);

  const visibleSupplies = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );

  const resetAllFilters = () => {
    setCategory('all');
    setBrandFilter('all');
    setCropFilter('all');
    setMinPrice('');
    setMaxPrice('');
    setMinRating(0);
    setInStockOnly(false);
    setOrganicOnly(false);
    setVerifiedOnly(false);
    setDiscountedOnly(false);
    setSearch('');
    setSort('relevance');
  };

  const toggleCompare = (id) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) {
        toast.info('Compare up to 3 products at a time.');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleApplyLocation = ({ label, pincode: pin }) => {
    if (label) {
      setDeliveryLocation(label);
      try {
        localStorage.setItem('dr_agri_delivery_address', label);
      } catch {}
    }
    if (pin !== undefined) {
      setDeliveryPincode(pin);
      try {
        localStorage.setItem('dr_agri_delivery_pincode', pin);
      } catch {}
    }
    toast.success(t('mkt_location_updated', 'Delivery location updated'));
  };

  const handleDownloadInvoice = async (orderRef) => {
    setDownloadingInvoiceRef(orderRef);
    try {
      const res = await api.get(`/invoices/${orderRef}/pdf`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Invoice_${orderRef}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
    } catch {
      toast.error('Failed to download invoice PDF.');
    } finally {
      setDownloadingInvoiceRef(null);
    }
  };

  const handleCancelOrder = async (orderRef) => {
    setCancellingOrderRef(orderRef);
    try {
      await api.post(`/payments/orders/${orderRef}/cancel`, { reason: 'Cancelled by farmer from Orders tab' });
      setOrders((prev) => prev.map((o) => (o.order_ref === orderRef ? { ...o, status: 'cancelled' } : o)));
      toast.success(`Order ${orderRef} cancelled & stock restored.`);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Order cannot be cancelled.');
    } finally {
      setCancellingOrderRef(null);
    }
  };

  const handleCreateListing = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/marketplace/listings', {
        ...listingForm,
        quantity_tons: parseFloat(listingForm.quantity_tons),
        asking_price_per_ton: parseFloat(listingForm.asking_price_per_ton),
      });
      setShowListingModal(false);
      setListings((prev) => [res.data, ...prev]);
      toast.success('Harvest listed for sale!');
    } catch {
      toast.error('Failed to create listing');
    }
  };

  const handleBid = async (e) => {
    e.preventDefault();
    try {
      await api.post('/marketplace/bids', { listing_id: activeListingId, bid_amount_per_ton: parseFloat(bidAmount) });
      toast.success('Bid placed successfully!');
      setShowBidModal(false);
      setBidAmount('');
    } catch {
      toast.error('Failed to place bid');
    }
  };

  const fetchBids = async (listingId) => {
    setActiveListingId(listingId);
    try {
      const res = await api.get(`/marketplace/listings/${listingId}/bids`);
      setActiveBids(res.data);
      setShowBidsModal(true);
    } catch {
      toast.error('Failed to load bids');
    }
  };

  const handleAcceptBid = async (bidId) => {
    try {
      await api.post(`/marketplace/bids/${bidId}/accept`);
      toast.success('Bid accepted successfully!');
      setShowBidsModal(false);
      setListings((prev) => prev.map((l) => (l.id === activeListingId ? { ...l, status: 'Sold' } : l)));
    } catch {
      toast.error('Failed to accept bid');
    }
  };

  const filterPanelProps = {
    isOpen: showFiltersPanel,
    onClose: () => setShowFiltersPanel(false),
    facets,
    category,
    onChangeCategory: setCategory,
    brandFilter,
    onChangeBrand: setBrandFilter,
    cropFilter,
    onChangeCrop: setCropFilter,
    minPrice,
    onChangeMinPrice: setMinPrice,
    maxPrice,
    onChangeMaxPrice: setMaxPrice,
    minRating,
    onChangeMinRating: setMinRating,
    inStockOnly,
    onChangeInStock: setInStockOnly,
    organicOnly,
    onChangeOrganic: setOrganicOnly,
    verifiedOnly,
    onChangeVerified: setVerifiedOnly,
    discountedOnly,
    onChangeDiscounted: setDiscountedOnly,
    onReset: resetAllFilters,
  };

  const locationDisplay = deliveryLocation || (deliveryPincode ? `PIN ${deliveryPincode}` : '');

  return (
    <div className="min-h-screen w-full bg-[#F8FAF8] dark:bg-[#071A14] text-[#111827] dark:text-slate-100">
      {/* ─── Compact White Header (Single unified DOM tree across Mobile & Desktop) ─── */}
      <header className="bg-white dark:bg-[#0F2920] border-b border-[#E5E7EB] dark:border-[#1E3B2F] sticky top-0 z-30 w-full">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-6 py-2.5 xl:py-3 grid grid-cols-[1fr_auto] xl:grid-cols-[auto_minmax(240px,1fr)_auto] items-center gap-x-3 gap-y-2">
          {/* Brand Title */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 order-1">
            <LogoIcon size={28} className="shrink-0" />
            <h1 className="text-[13.5px] min-[360px]:text-[15.5px] sm:text-xl font-bold tracking-tight text-[#111827] dark:text-white leading-tight whitespace-nowrap truncate">
              {t('dr_agri_marketplace', 'Dr Agri Marketplace')}
            </h1>
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-1 sm:gap-2 justify-self-end order-2 xl:order-3 shrink-0">
            <WorkspaceSwitcher currentPortal="farmer" />
            {/* Desktop Delivery Location Button */}
            <button
              type="button"
              onClick={() => setShowLocationModal(true)}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-xs font-semibold text-[#111827] dark:text-slate-200 hover:border-[#00875A] max-w-[200px] cursor-pointer"
              aria-label={t('mkt_change_delivery_loc', 'Change delivery location')}
            >
              <MapPin size={14} className="text-[#00875A] shrink-0" />
              <span className="truncate">
                {locationDisplay || t('mkt_select_location', 'Select delivery location')}
              </span>
              <ChevronDown size={13} className="text-[#64748B] shrink-0" />
            </button>

            {/* Wishlist Button (hide 0 badge cleanly) */}
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'wishlist' ? 'supplies' : 'wishlist')}
              aria-label={`Wishlist (${wishlist.length})`}
              className={`relative min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] px-2 rounded-xl border flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeTab === 'wishlist'
                  ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 text-rose-600'
                  : 'bg-[#F8FAF8] dark:bg-[#0B1F17] border-[#E5E7EB] dark:border-[#1E3B2F] text-[#111827] dark:text-slate-200 hover:border-rose-300'
              }`}
            >
              <Heart size={18} fill={wishlist.length > 0 ? 'currentColor' : 'none'} className={wishlist.length > 0 ? 'text-rose-500' : ''} />
              {wishlist.length > 0 && (
                <span className="text-xs font-bold tabular-nums">{wishlist.length}</span>
              )}
            </button>

            {/* Desktop Orders Shortcut */}
            <Link
              to="/marketplace/orders"
              className="hidden lg:inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-xs font-semibold text-[#111827] dark:text-slate-200 hover:border-[#00875A]"
            >
              <ClipboardList size={16} className="text-[#00875A]" />
              <span>{t('my_orders', 'My Orders')}</span>
            </Link>

            {/* Shopping Cart Button (hide 0 badge cleanly) */}
            <button
              type="button"
              onClick={() => dispatch(openCart())}
              aria-label={`Shopping cart (${cartCount})`}
              className="relative min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] px-2.5 sm:px-3 rounded-xl bg-[#00875A] hover:bg-[#006B45] text-white flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <ShoppingCart size={17} />
              {cartCount > 0 && (
                <span className="text-xs font-bold tabular-nums" data-testid="mkt-header-cart-count">
                  {cartCount}
                </span>
              )}
              {cartTotal > 0 && (
                <span className="hidden sm:inline text-xs font-bold pl-1 border-l border-white/25 tabular-nums">
                  ₹{Math.round(cartTotal).toLocaleString('en-IN')}
                </span>
              )}
            </button>

            {/* Marketplace Menu Trigger */}
            <button
              type="button"
              onClick={() => setShowMenuDrawer(true)}
              aria-label="Marketplace menu"
              className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] px-2 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-white dark:bg-[#0B1F17] text-[#111827] dark:text-slate-200 hover:border-[#00875A] flex items-center justify-center cursor-pointer"
            >
              <Menu size={19} />
            </button>
          </div>

          {/* Mobile Delivery Location Strip (Hidden on Desktop where location pill sits in header) */}
          <div className="col-span-full md:hidden order-3 flex items-center justify-between border-t border-[#E5E7EB]/70 dark:border-[#1E3B2F] pt-2">
            <button
              type="button"
              onClick={() => setShowLocationModal(true)}
              className="flex items-center gap-1.5 text-left min-w-0 flex-1 py-0.5 cursor-pointer"
              aria-label={t('mkt_change_delivery_loc', 'Change delivery location')}
            >
              <MapPin size={15} className="text-[#00875A] shrink-0" />
              <span className="text-xs font-medium text-[#64748B] dark:text-slate-400 shrink-0">
                {t('mkt_deliver_to', 'Deliver to')}
              </span>
              <span className="text-xs sm:text-sm font-bold text-[#111827] dark:text-white truncate">
                {locationDisplay || t('mkt_select_location', 'Select delivery location')}
              </span>
              <ChevronDown size={14} className="text-[#64748B] shrink-0" />
            </button>
          </div>

          {/* Search Bar (Sticky on Mobile/Tablet as full row, Centered on XL Desktop) */}
          <div className="col-span-full xl:col-span-1 order-4 xl:order-2 xl:max-w-xl xl:w-full xl:justify-self-center relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B]" size={18} />
            <input
              type="text"
              value={search}
              onFocus={() => setShowSearchDropdown(true)}
              onBlur={() => setTimeout(() => setShowSearchDropdown(false), 180)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  recordSearchTerm(search);
                  setShowSearchDropdown(false);
                }
              }}
              onChange={(e) => {
                setSearch(e.target.value);
                if (activeTab !== 'supplies') setActiveTab('supplies');
              }}
              placeholder={t('mkt_search_placeholder', 'Search farm supplies')}
              aria-label={t('mkt_search_placeholder', 'Search farm supplies')}
              className="w-full h-11 pl-10 pr-10 rounded-full bg-[#F8FAF8] dark:bg-[#081611] text-[#111827] dark:text-white placeholder-[#64748B] border border-[#E5E7EB] dark:border-[#1E3B2F] text-sm sm:text-base outline-none focus:ring-2 focus:ring-[#00875A] focus:bg-white dark:focus:bg-[#0B1F17] transition-colors"
            />
            {search && (
              <button
                type="button"
                aria-label={t('clear_text', 'Clear search')}
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[#64748B] hover:text-[#111827] dark:hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            )}

            {/* Autocomplete / Recent Search Popover */}
            {showSearchDropdown && (autocompleteSuggestions.length > 0 || recentSearches.length > 0) && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white dark:bg-[#0F2920] border border-[#E5E7EB] dark:border-[#1E3B2F] rounded-2xl shadow-lg overflow-hidden">
                {autocompleteSuggestions.length > 0 ? (
                  <div className="divide-y divide-[#E5E7EB]/60 dark:divide-[#1E3B2F]">
                    {autocompleteSuggestions.map((sug, i) => (
                      <button
                        key={`${sug.type}-${sug.label}-${i}`}
                        type="button"
                        onMouseDown={() => {
                          if (sug.type === 'category') {
                            setCategory(sug.category || sug.label);
                          } else if (sug.type === 'crop') {
                            setCropFilter(sug.label);
                          } else {
                            setSearch(sug.label);
                            recordSearchTerm(sug.label);
                          }
                          setActiveTab('supplies');
                          setShowSearchDropdown(false);
                        }}
                        className="w-full px-4 py-2.5 text-left text-sm hover:bg-[#E8F5E9]/60 dark:hover:bg-[#133528] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-medium text-[#111827] dark:text-slate-100 truncate">{sug.label}</span>
                        <span className="text-[11px] font-bold uppercase text-[#00875A] dark:text-[#D3F881] shrink-0">
                          {sug.type}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="p-3 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] px-1">
                      {t('mkt_recent_searches', 'Recent Searches')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {recentSearches.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onMouseDown={() => {
                            setSearch(term);
                            setActiveTab('supplies');
                            setShowSearchDropdown(false);
                          }}
                          className="px-3 py-1 rounded-full bg-[#F8FAF8] dark:bg-[#0B1F17] border border-[#E5E7EB] dark:border-[#1E3B2F] text-xs font-semibold text-[#111827] dark:text-slate-200 cursor-pointer"
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ─── Main Container (max-w 1440px, tight compact spacing + mobile nav clearance) ─── */}
      <div className="max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-6 pt-2 sm:pt-3.5 pb-28 md:pb-12 space-y-2.5 sm:space-y-4">
        {activeTab === 'supplies' && (
          <>
            {/* Compact Promo Banner (64–88px) */}
            <MarketplacePromoBanner deliveryOffer={deliveryOffer} coupons={activeOffers} />

            {/* Horizontally Scrollable Visual Category Cards */}
            <section aria-label={t('mkt_category_label', 'Category')}>
              <div className="flex gap-2 overflow-x-auto pb-1 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {VISUAL_CATEGORIES.map((cat) => {
                  const isActive = category === cat.value;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory((prev) => (prev === cat.value && cat.value !== 'all' ? 'all' : cat.value))}
                      className={`min-w-[82px] w-[calc((100%-24px)/4)] sm:w-28 snap-start shrink-0 rounded-2xl p-1.5 sm:p-2 flex flex-col items-center text-center gap-1 border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#E8F5E9] dark:bg-[#133528] border-[#00875A] ring-1 ring-[#00875A]'
                          : 'bg-white dark:bg-[#0F2920] border-[#E5E7EB] dark:border-[#1E3B2F] hover:border-[#00875A]/50'
                      }`}
                    >
                      <div className={`w-11 h-11 sm:w-14 sm:h-14 rounded-xl p-1 overflow-hidden flex items-center justify-center ${cat.bgClass}`}>
                        <SafeProductImage
                          src={cat.thumb}
                          alt=""
                          category={cat.value === 'all' ? 'Seeds' : cat.value}
                          loading="eager"
                          className="w-full h-full object-contain rounded-lg"
                        />
                      </div>
                      <span
                        className={`text-[11px] sm:text-[13px] font-bold leading-tight line-clamp-2 break-words ${
                          isActive ? 'text-[#006B45] dark:text-[#D3F881]' : 'text-[#111827] dark:text-slate-100'
                        }`}
                      >
                        {t(cat.labelKey, cat.defaultLabel)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Single Horizontal Row: [ Filters ] [ Sort ] [ All Crops ▼ ] */}
            <div className="flex items-center gap-2 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button
                type="button"
                onClick={() => setShowFiltersPanel((v) => !v)}
                className={`min-h-[42px] px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                  showFiltersPanel || activeFilterCount > 0
                    ? 'bg-[#E8F5E9] dark:bg-[#133528] border-[#00875A] text-[#006B45] dark:text-[#D3F881]'
                    : 'bg-white dark:bg-[#0F2920] border-[#E5E7EB] dark:border-[#1E3B2F] text-[#111827] dark:text-slate-100'
                }`}
              >
                <SlidersHorizontal size={14} />
                <span>{t('mkt_filters', 'Filters')}</span>
                {activeFilterCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#00875A] text-white text-[11px] font-bold leading-none">
                    {activeFilterCount}
                  </span>
                )}
              </button>

              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label="Sort products"
                className="min-h-[42px] px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-white dark:bg-[#0F2920] text-xs sm:text-sm font-semibold text-[#111827] dark:text-slate-100 outline-none focus:ring-2 focus:ring-[#00875A] max-w-[144px] sm:max-w-none truncate cursor-pointer shrink-0"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.labelKey, opt.defaultLabel)}
                  </option>
                ))}
              </select>

              <select
                value={cropFilter}
                onChange={(e) => setCropFilter(e.target.value)}
                aria-label="Filter products by crop"
                className="min-h-[42px] px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-white dark:bg-[#0F2920] text-xs sm:text-sm font-semibold text-[#111827] dark:text-slate-100 outline-none focus:ring-2 focus:ring-[#00875A] max-w-[140px] sm:max-w-none truncate cursor-pointer shrink-0"
              >
                <option value="all">{t('mkt_all_crops', 'All Crops')}</option>
                {facets.crops.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              {compareMode && (
                <div className="flex items-center gap-2 shrink-0">
                  {compareIds.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => setShowCompareModal(true)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#00875A] text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Scale size={14} />
                      <span>{t('mkt_compare', 'Compare')} ({compareIds.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCompareMode(false);
                      setCompareIds([]);
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white dark:bg-[#0F2920] text-xs font-semibold text-[#64748B] cursor-pointer"
                  >
                    Exit Compare
                  </button>
                </div>
              )}
            </div>

            {/* Desktop Split Layout: Collapsible Left Sidebar + Right Product Grid */}
            <div className="flex items-start gap-5">
              {isDesktopViewport && <DesktopFilterSidebar {...filterPanelProps} />}

              <div className="flex-1 min-w-0 space-y-5">
                {/* Recommendations based on farmer crops (only when genuine matches returned & unfiltered) */}
                {recommendations.based_on_crops?.length > 0 && category === 'all' && !search && activeFilterCount === 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base sm:text-lg font-bold text-[#111827] dark:text-white flex items-center gap-2">
                        <Sparkles size={17} className="text-[#00875A]" />
                        <span>Recommended for Your Crops</span>
                      </h2>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                      {recommendations.based_on_crops.slice(0, 4).map((item) => (
                        <ProductCard
                          key={`rec-${item.id}`}
                          item={item}
                          inWishlist={wishlist.includes(item.id)}
                          isCompared={compareIds.includes(item.id)}
                          cartQuantity={getProductCartQty(item)}
                          isBusy={Boolean(busyCartIds[item.id])}
                          onToggleWishlist={toggleWishlist}
                          onToggleCompare={compareMode ? toggleCompare : undefined}
                          onAddToCart={handleCardAddToCart}
                          onUpdateCartQuantity={handleCardUpdateCartQty}
                          onQuickView={handleOpenProduct}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Results Count + Active Clear */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-[#64748B] dark:text-slate-300">
                    <strong className="text-[#111827] dark:text-white font-bold">{filtered.length}</strong>{' '}
                    {t('products', 'products')}
                    {category !== 'all' && (
                      <>
                        {' '}in <strong className="text-[#111827] dark:text-white">{category}</strong>
                      </>
                    )}
                    {search.trim() && (
                      <>
                        {' '}for “<strong className="text-[#111827] dark:text-white">{search.trim()}</strong>”
                      </>
                    )}
                  </p>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="text-xs font-semibold text-[#00875A] hover:underline cursor-pointer"
                    >
                      {t('mkt_clear_all', 'Clear All')}
                    </button>
                  )}
                </div>

                {/* Loading / Error / Empty / Product Grid */}
                {loading ? (
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 sm:gap-4">
                    {[...Array(10)].map((_, i) => (
                      <div
                        key={i}
                        className="bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-3 animate-pulse space-y-2.5"
                      >
                        <div className="aspect-[4/3] rounded-xl bg-slate-200 dark:bg-slate-800" />
                        <div className="h-3 w-1/2 rounded bg-slate-200 dark:bg-slate-800" />
                        <div className="h-4 w-5/6 rounded bg-slate-200 dark:bg-slate-800" />
                        <div className="h-9 rounded-xl bg-slate-200 dark:bg-slate-800" />
                      </div>
                    ))}
                  </div>
                ) : fetchError ? (
                  <div className="bg-white dark:bg-[#0F2920] rounded-2xl border border-rose-200 dark:border-rose-900 p-8 text-center space-y-3">
                    <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
                    <p className="text-base font-semibold text-[#111827] dark:text-white">{fetchError}</p>
                    <button
                      type="button"
                      onClick={fetchData}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#00875A] hover:bg-[#006B45] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <RefreshCw size={16} />
                      <span>{t('retry', 'Retry')}</span>
                    </button>
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="bg-white dark:bg-[#0F2920] rounded-2xl border border-dashed border-[#E5E7EB] dark:border-[#1E3B2F] py-14 px-4 text-center space-y-3">
                    <Package className="w-12 h-12 text-[#64748B]/50 mx-auto" />
                    <h3 className="text-lg font-bold text-[#111827] dark:text-white">
                      {t('no_products_found', 'No products found')}
                    </h3>
                    <p className="text-sm text-[#64748B] dark:text-slate-400">
                      {t('try_a_different_sear', 'Try adjusting your search or filter criteria.')}
                    </p>
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#00875A] hover:bg-[#006B45] text-white text-sm font-semibold cursor-pointer"
                    >
                      {t('mkt_clear_all', 'Clear All')}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div
                      className={`grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 ${
                        showFiltersPanel
                          ? 'lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'
                          : 'lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
                      }`}
                    >
                      {visibleSupplies.map((item) => (
                        <ProductCard
                          key={item.id}
                          item={item}
                          inWishlist={wishlist.includes(item.id)}
                          isCompared={compareIds.includes(item.id)}
                          cartQuantity={getProductCartQty(item)}
                          isBusy={Boolean(busyCartIds[item.id])}
                          onToggleWishlist={toggleWishlist}
                          onToggleCompare={compareMode ? toggleCompare : undefined}
                          onAddToCart={handleCardAddToCart}
                          onUpdateCartQuantity={handleCardUpdateCartQty}
                          onQuickView={handleOpenProduct}
                        />
                      ))}
                    </div>

                    {visibleCount < filtered.length && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          onClick={() => setVisibleCount((prev) => prev + BATCH_SIZE)}
                          className="min-h-[48px] px-6 py-3 rounded-xl bg-white dark:bg-[#0F2920] border border-[#00875A] text-[#00875A] dark:text-[#D3F881] hover:bg-[#E8F5E9] dark:hover:bg-[#133528] text-sm font-semibold transition-colors cursor-pointer"
                        >
                          {t('mkt_load_more', 'Load More')} ({filtered.length - visibleCount})
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Sponsored Ad Banner (Placed below catalog strip so product cards appear first above the fold) */}
                <SponsoredAds
                  placement="marketplace"
                  layout="banner"
                  crop={cropFilter !== 'all' ? cropFilter : ''}
                />

                {/* Recently Viewed Strip */}
                {recentlyViewed.length > 0 && category === 'all' && !search && (
                  <section ref={recentlyViewedRef} className="pt-4 space-y-2.5">
                    <h2 className="text-base sm:text-lg font-bold text-[#111827] dark:text-white flex items-center gap-2">
                      <Clock size={17} className="text-[#00875A]" />
                      <span>{t('mkt_recently_viewed', 'Recently Viewed')}</span>
                    </h2>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
                      {recentlyViewed.slice(0, 5).map((rv) => (
                        <ProductCard
                          key={`rv-${rv.id}`}
                          item={rv}
                          inWishlist={wishlist.includes(rv.id)}
                          isCompared={compareIds.includes(rv.id)}
                          cartQuantity={getProductCartQty(rv)}
                          isBusy={Boolean(busyCartIds[rv.id])}
                          onToggleWishlist={toggleWishlist}
                          onToggleCompare={compareMode ? toggleCompare : undefined}
                          onAddToCart={handleCardAddToCart}
                          onUpdateCartQuantity={handleCardUpdateCartQty}
                          onQuickView={handleOpenProduct}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </div>

            {!isDesktopViewport && <MobileFilterBottomSheet {...filterPanelProps} />}
          </>
        )}

        {/* ─── Wishlist Tab ─── */}
        {activeTab === 'wishlist' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <button
                  type="button"
                  onClick={() => setActiveTab('supplies')}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#00875A] mb-1 cursor-pointer"
                >
                  <ArrowLeft size={16} />
                  <span>{t('mkt_back_to_shop', 'Back to Shop')}</span>
                </button>
                <h2 className="text-xl sm:text-2xl font-bold text-[#111827] dark:text-white flex items-center gap-2">
                  <Heart className="text-rose-500" size={22} />
                  <span>Saved Wishlist ({wishlist.length})</span>
                </h2>
              </div>
            </div>

            {supplies.filter((s) => wishlist.includes(s.id)).length === 0 ? (
              <div className="text-center py-16 bg-white dark:bg-[#0F2920] rounded-2xl border border-dashed border-[#E5E7EB] dark:border-[#1E3B2F] space-y-3">
                <Heart className="w-12 h-12 text-slate-300 mx-auto" />
                <h3 className="text-lg font-bold text-[#111827] dark:text-white">Your wishlist is empty</h3>
                <p className="text-sm text-[#64748B] dark:text-slate-400">
                  Tap the heart icon on any farm supply to save it for later.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('supplies')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#00875A] text-white font-semibold text-sm hover:bg-[#006B45] cursor-pointer"
                >
                  {t('mkt_back_to_shop', 'Back to Shop')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
                {supplies
                  .filter((s) => wishlist.includes(s.id))
                  .map((item) => (
                    <ProductCard
                      key={item.id}
                      item={item}
                      inWishlist
                      cartQuantity={getProductCartQty(item)}
                      isBusy={Boolean(busyCartIds[item.id])}
                      onToggleWishlist={toggleWishlist}
                      onAddToCart={handleCardAddToCart}
                      onUpdateCartQuantity={handleCardUpdateCartQty}
                      onQuickView={handleOpenProduct}
                    />
                  ))}
              </div>
            )}
          </div>
        )}

        {/* ─── Wholesale Tab (Mobile cards + Desktop table) ─── */}
        {activeTab === 'wholesale' && (
          <div className="space-y-5">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div>
                <button
                  type="button"
                  onClick={() => setActiveTab('supplies')}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#00875A] mb-1 cursor-pointer"
                >
                  <ArrowLeft size={16} />
                  <span>{t('mkt_back_to_shop', 'Back to Shop')}</span>
                </button>
                <h2 className="text-xl sm:text-2xl font-bold text-[#111827] dark:text-white">
                  {t('wholesale_harvest_ma', 'Wholesale Harvest Market')}
                </h2>
                <p className="text-sm text-[#64748B] dark:text-slate-400">
                  {t('connect_directly_wit', 'Connect directly with bulk buyers for farm harvests.')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                <div className="bg-white dark:bg-[#0F2920] border border-[#E5E7EB] dark:border-[#1E3B2F] p-1 rounded-xl flex shrink-0">
                  <button
                    type="button"
                    onClick={() => setWholesaleView('market')}
                    className={`px-4 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                      wholesaleView === 'market' ? 'bg-[#00875A] text-white' : 'text-[#64748B]'
                    }`}
                  >
                    {t('market', 'Market')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWholesaleView('mine')}
                    className={`px-4 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                      wholesaleView === 'mine' ? 'bg-[#00875A] text-white' : 'text-[#64748B]'
                    }`}
                  >
                    {t('my_harvests', 'My Harvests')}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowListingModal(true)}
                  className="min-h-[44px] bg-[#00875A] hover:bg-[#006B45] text-white px-5 py-2.5 rounded-xl font-semibold flex items-center gap-2 transition cursor-pointer"
                >
                  <Plus size={18} />
                  <span>{t('post_harvest', 'Post Harvest')}</span>
                </button>
              </div>
            </div>

            {(() => {
              const displayListings =
                wholesaleView === 'mine'
                  ? listings.filter((l) => l.farmer_id === user?.id)
                  : listings.filter((l) => l.farmer_id !== user?.id && l.status === 'Active');

              if (displayListings.length === 0) {
                return (
                  <div className="bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-12 text-center text-[#64748B]">
                    {t('no_listings_found_in', 'No wholesale listings available right now.')}
                  </div>
                );
              }

              return (
                <>
                  {/* Mobile cards */}
                  <div className="grid grid-cols-1 gap-3 md:hidden">
                    {displayListings.map((list) => (
                      <div
                        key={list._id || list.id}
                        className="bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-bold text-base text-[#111827] dark:text-white">{list.crop_name}</h3>
                            <p className="text-xs text-[#64748B]">{list.location}</p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-xs font-bold ${
                              list.status === 'Active' ? 'bg-[#E8F5E9] text-[#006B45]' : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {list.status}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-semibold text-[#64748B]">
                            {list.quantity_tons} {t('tons', 'tons')}
                          </span>
                          <span className="font-bold text-[#00875A]">
                            ₹{list.asking_price_per_ton?.toLocaleString()}{t('__ton', '/ton')}
                          </span>
                        </div>
                        {wholesaleView === 'mine' ? (
                          <button
                            type="button"
                            onClick={() => fetchBids(list._id)}
                            className="w-full min-h-[44px] bg-[#F8FAF8] dark:bg-[#0B1F17] border border-[#E5E7EB] dark:border-[#1E3B2F] rounded-xl text-sm font-semibold"
                          >
                            {t('view_bids', 'View Bids')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveListingId(list._id);
                              setShowBidModal(true);
                            }}
                            className="w-full min-h-[44px] bg-[#00875A] text-white rounded-xl text-sm font-semibold"
                          >
                            {t('place_bid', 'Place Bid')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden md:block bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F8FAF8] dark:bg-[#0B1F17] border-b border-[#E5E7EB] dark:border-[#1E3B2F] text-xs text-[#64748B] uppercase tracking-wide">
                          <th className="p-4 font-semibold">{t('crop')}</th>
                          <th className="p-4 font-semibold">{t('location')}</th>
                          <th className="p-4 font-semibold">{t('quantity')}</th>
                          <th className="p-4 font-semibold">{t('asking_price')}</th>
                          <th className="p-4 font-semibold">{t('status')}</th>
                          <th className="p-4 font-semibold text-right">{t('action')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayListings.map((list) => (
                          <tr key={list._id || list.id} className="border-b border-[#E5E7EB]/60 dark:border-[#1E3B2F]">
                            <td className="p-4 font-bold text-[#111827] dark:text-white">{list.crop_name}</td>
                            <td className="p-4 text-[#64748B] text-sm">{list.location}</td>
                            <td className="p-4 text-sm font-semibold">{list.quantity_tons} {t('tons')}</td>
                            <td className="p-4 font-bold text-[#00875A]">
                              ₹{list.asking_price_per_ton?.toLocaleString()}{t('__ton')}
                            </td>
                            <td className="p-4">
                              <span className="px-2 py-1 rounded text-xs font-bold bg-[#E8F5E9] text-[#006B45]">
                                {list.status}
                              </span>
                            </td>
                            <td className="p-4 text-right">
                              {wholesaleView === 'mine' ? (
                                <button
                                  type="button"
                                  onClick={() => fetchBids(list._id)}
                                  className="px-4 py-2 rounded-xl border border-[#E5E7EB] text-sm font-semibold cursor-pointer"
                                >
                                  {t('view_bids')}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveListingId(list._id);
                                    setShowBidModal(true);
                                  }}
                                  className="px-4 py-2 rounded-xl bg-[#00875A] text-white text-sm font-semibold cursor-pointer"
                                >
                                  {t('place_bid')}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {/* ─── My Orders Deep-Link Tab ─── */}
        {activeTab === 'orders' && (
          <div className="space-y-5">
            <div>
              <button
                type="button"
                onClick={() => setActiveTab('supplies')}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#00875A] mb-1 cursor-pointer"
              >
                <ArrowLeft size={16} />
                <span>{t('mkt_back_to_shop', 'Back to Shop')}</span>
              </button>
              <h2 className="text-xl sm:text-2xl font-bold text-[#111827] dark:text-white flex items-center gap-2">
                <ClipboardList className="text-[#00875A]" />
                <span>{t('order_history', 'Order History')}</span>
              </h2>
            </div>

            {loading ? (
              <div className="flex justify-center py-10">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#00875A]" />
              </div>
            ) : orders.length === 0 ? (
              <div className="text-center py-16 bg-white dark:bg-[#0F2920] rounded-2xl border border-dashed border-[#E5E7EB] dark:border-[#1E3B2F]">
                <Package className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h3 className="text-lg font-bold text-[#111827] dark:text-white mb-1">{t('no_orders_found')}</h3>
                <p className="text-sm text-[#64748B]">{t('you_haven_t_placed_a')}</p>
              </div>
            ) : (
              <div className="grid gap-4">
                {orders.map((order) => (
                  <div
                    key={order.id}
                    className="bg-white dark:bg-[#0F2920] border border-[#E5E7EB] dark:border-[#1E3B2F] rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row gap-5"
                  >
                    <div className="flex-1 space-y-3">
                      <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB]/70 dark:border-[#1E3B2F]">
                        <div>
                          <span className="text-[11px] font-bold text-[#64748B] uppercase">{t('order_reference')}</span>
                          <h3 className="text-base font-bold text-[#111827] dark:text-white">{order.order_ref}</h3>
                        </div>
                        <div className="text-right">
                          <span className="text-[11px] font-bold text-[#64748B] uppercase">{t('order_date')}</span>
                          <p className="text-xs font-semibold text-[#111827] dark:text-slate-200">
                            {new Date(order.created_at).toLocaleDateString()}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {order.items.map((item, idx) => {
                          const product = supplies.find((s) => s.id === item.id) || item;
                          return (
                            <div key={idx} className="flex justify-between items-center gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-12 h-12 rounded-xl bg-[#F8FAF8] border border-[#E5E7EB] overflow-hidden shrink-0">
                                  <SafeProductImage
                                    src={product.image_url}
                                    alt={item.name}
                                    category={product.category || item.category}
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <h4 className="font-semibold text-sm text-[#111827] dark:text-white truncate">{item.name}</h4>
                                  <p className="text-xs text-[#64748B]">
                                    {t('qty_')}{item.quantity} × ₹{item.price.toFixed(2)}
                                  </p>
                                </div>
                              </div>
                              <span className="font-bold text-sm text-[#111827] dark:text-white shrink-0">
                                ₹{(item.price * item.quantity).toFixed(2)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="w-full md:w-64 bg-[#F8FAF8] dark:bg-[#0B1F17] p-4 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] flex flex-col justify-between gap-3">
                      <div>
                        <p className="text-xl font-bold text-[#111827] dark:text-white mb-2">
                          ₹{order.total_amount?.toFixed(2)}
                        </p>
                        <div className="inline-flex items-center gap-1.5 bg-[#E8F5E9] text-[#006B45] px-2.5 py-1 rounded-full text-xs font-bold uppercase mb-2">
                          <CheckCircle size={13} /> {order.delivery_status || order.status}
                        </div>
                        {order.delivery_otp?.code && (
                          <div className="p-2 rounded-lg bg-[#E8F5E9] border border-[#00875A]/30">
                            <span className="text-[11px] font-semibold text-[#006B45] block">Delivery OTP</span>
                            <span className="text-base font-bold tracking-[0.2em] text-[#006B45]">{order.delivery_otp.code}</span>
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <Link
                          to={`/tracking/${order.order_ref}`}
                          className="w-full min-h-[44px] bg-[#00875A] hover:bg-[#006B45] text-white rounded-xl font-semibold text-sm flex items-center justify-center gap-2"
                        >
                          <Navigation size={16} />
                          <span>{t('track_package')}</span>
                        </Link>
                        <button
                          type="button"
                          disabled={downloadingInvoiceRef === order.order_ref}
                          onClick={() => handleDownloadInvoice(order.order_ref)}
                          className="w-full min-h-[44px] bg-white dark:bg-[#0F2920] border border-[#E5E7EB] dark:border-[#1E3B2F] text-[#111827] dark:text-slate-100 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <FileText size={16} />
                          <span>{downloadingInvoiceRef === order.order_ref ? 'Downloading...' : t('download_invoice')}</span>
                        </button>
                        {(order.can_cancel !== undefined
                          ? order.can_cancel
                          : !['cancelled', 'delivered', 'refunded', 'picked up', 'out for delivery'].includes(
                              String(order.delivery_status || order.status || '').toLowerCase()
                            )) && (
                          <button
                            type="button"
                            disabled={cancellingOrderRef === order.order_ref}
                            onClick={() => handleCancelOrder(order.order_ref)}
                            className="w-full py-2 rounded-xl border border-rose-200 text-rose-600 text-xs font-bold hover:bg-rose-50 cursor-pointer"
                          >
                            {cancellingOrderRef === order.order_ref ? 'Cancelling...' : 'Cancel Order & Refund'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ─── Secondary Modals & Drawers ─── */}
      <LocationPickerModal
        isOpen={showLocationModal}
        onClose={() => setShowLocationModal(false)}
        savedAddresses={savedAddresses}
        currentLocation={deliveryLocation}
        currentPincode={deliveryPincode}
        onApplyLocation={handleApplyLocation}
      />

      <MarketplaceMenuDrawer
        isOpen={showMenuDrawer}
        onClose={() => setShowMenuDrawer(false)}
        user={user}
        wishlistCount={wishlist.length}
        compareMode={compareMode}
        compareCount={compareIds.length}
        recentlyViewedCount={recentlyViewed.length}
        onOpenOrders={() => setActiveTab('orders')}
        onOpenWishlist={() => setActiveTab('wishlist')}
        onOpenWholesale={() => setActiveTab('wholesale')}
        onToggleCompareMode={() => {
          setCompareMode((m) => !m);
          if (compareMode) setCompareIds([]);
        }}
        onOpenRecentlyViewed={() => {
          setActiveTab('supplies');
          setTimeout(() => recentlyViewedRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        }}
      />

      {selectedProduct && (
        <ProductDetailsModal
          product={selectedProduct}
          detailLoading={detailLoading}
          detailError={detailError}
          onRetryDetail={() => loadProductDetail(selectedProduct)}
          onClose={() => setSelectedProduct(null)}
          wishlist={wishlist}
          onToggleWishlist={toggleWishlist}
          onAddToCart={handleModalAddToCart}
          onBuyNow={handleBuyNow}
          reviews={reviews}
          reviewsLoading={reviewsLoading}
          newReview={newReview}
          onChangeReview={setNewReview}
          onSubmitReview={submitReview}
          reviewSubmitting={reviewSubmitting}
          savedPincode={deliveryPincode}
        />
      )}

      {showCompareModal && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F2920] rounded-2xl max-w-3xl w-full p-6 shadow-2xl max-h-[85vh] overflow-y-auto space-y-4 border border-[#E5E7EB] dark:border-[#1E3B2F]">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] dark:border-[#1E3B2F] pb-3">
              <h3 className="text-lg font-bold text-[#111827] dark:text-white flex items-center gap-2">
                <Scale size={18} className="text-[#00875A]" /> Compare Agri Products
              </h3>
              <button type="button" onClick={() => setShowCompareModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#133528]">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {supplies
                .filter((p) => compareIds.includes(p.id))
                .map((p) => (
                  <div key={p.id} className="border border-[#E5E7EB] dark:border-[#1E3B2F] rounded-2xl p-4 bg-[#F8FAF8] dark:bg-[#0B1F17] flex flex-col justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-[#00875A] uppercase">{p.category}</div>
                      <h4 className="font-bold text-sm text-[#111827] dark:text-white mt-0.5">{p.name}</h4>
                      <div className="text-lg font-bold text-[#111827] dark:text-white mt-2">₹{Number(p.price || 0).toFixed(2)}</div>
                      <div className="text-xs text-[#64748B] dark:text-slate-300 mt-2 space-y-1">
                        <div><strong>Stock:</strong> {p.stock_quantity > 0 ? `${p.stock_quantity} units` : 'Out of stock'}</div>
                        <div><strong>Rating:</strong> {p.review_count > 0 ? `${(p.average_rating || 0).toFixed(1)} / 5` : 'Unrated'}</div>
                        <div><strong>Dosage:</strong> {p.dosage_per_acre || 'As per label'}</div>
                        <div><strong>Seller:</strong> {p.seller_name || 'Catalog Partner'}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={p.stock_quantity <= 0}
                      onClick={() => {
                        setShowCompareModal(false);
                        handleModalAddToCart(p, 1);
                      }}
                      className="w-full min-h-[44px] py-2 rounded-xl bg-[#00875A] text-white text-xs font-bold hover:bg-[#006B45] disabled:opacity-50"
                    >
                      Add to Cart
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Wholesale Bid Modal */}
      <AnimatePresence>
        {showBidModal && (
          <motion.div className="fixed inset-0 z-[100] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setShowBidModal(false)} />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="relative bg-white dark:bg-[#0F2920] rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center border border-[#E5E7EB] dark:border-[#1E3B2F]"
            >
              <button type="button" onClick={() => setShowBidModal(false)} className="absolute top-4 right-4 p-2 rounded-xl">
                <X size={18} />
              </button>
              <Handshake className="text-[#00875A] w-12 h-12 mx-auto mb-3" />
              <h2 className="text-xl font-bold mb-1">{t('place_a_bid')}</h2>
              <p className="text-sm text-[#64748B] mb-5">{t('enter_your_offering_')}</p>
              <form onSubmit={handleBid}>
                <input
                  type="number"
                  required
                  min="1"
                  autoFocus
                  placeholder="e.g. 21500"
                  className="w-full border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] rounded-xl px-4 py-3 text-center text-xl font-bold mb-5 outline-none focus:ring-2 focus:ring-[#00875A]"
                  value={bidAmount}
                  onChange={(e) => setBidAmount(e.target.value)}
                />
                <button type="submit" className="w-full min-h-[48px] bg-[#00875A] text-white rounded-xl font-semibold hover:bg-[#006B45]">
                  {t('submit_bid')}
                </button>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* View Bids Modal */}
      <AnimatePresence>
        {showBidsModal && (
          <motion.div className="fixed inset-0 z-[100] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setShowBidsModal(false)} />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="relative bg-white dark:bg-[#0F2920] rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[80vh] flex flex-col border border-[#E5E7EB] dark:border-[#1E3B2F]"
            >
              <button type="button" onClick={() => setShowBidsModal(false)} className="absolute top-4 right-4 p-2 rounded-xl">
                <X size={18} />
              </button>
              <h2 className="text-xl font-bold mb-5">{t('bids_received')}</h2>
              <div className="flex-1 overflow-y-auto space-y-3">
                {activeBids.length === 0 ? (
                  <div className="text-center py-8 text-[#64748B]">{t('no_bids_placed_on_th')}</div>
                ) : (
                  activeBids.map((bid) => (
                    <div key={bid._id} className="bg-[#F8FAF8] dark:bg-[#0B1F17] border border-[#E5E7EB] dark:border-[#1E3B2F] p-4 rounded-xl flex justify-between items-center">
                      <div>
                        <span className="text-xs font-bold text-[#64748B] uppercase">{t('bid_amount')}</span>
                        <p className="text-xl font-bold text-[#00875A]">
                          ₹{bid.bid_amount_per_ton.toLocaleString()} <span className="text-xs text-[#64748B]">{t('__ton')}</span>
                        </p>
                        <p className="text-xs font-semibold text-[#64748B]">
                          {t('status_')} {bid.status}
                        </p>
                      </div>
                      {bid.status === 'Pending' && (
                        <button
                          type="button"
                          onClick={() => handleAcceptBid(bid._id)}
                          className="min-h-[44px] bg-[#00875A] hover:bg-[#006B45] text-white px-4 py-2 rounded-xl font-semibold text-sm"
                        >
                          {t('accept_bid')}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Post Harvest Modal */}
      <AnimatePresence>
        {showListingModal && (
          <motion.div className="fixed inset-0 z-[100] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setShowListingModal(false)} />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="relative bg-white dark:bg-[#0F2920] rounded-2xl shadow-2xl w-full max-w-md p-6 border border-[#E5E7EB] dark:border-[#1E3B2F]"
            >
              <button type="button" onClick={() => setShowListingModal(false)} className="absolute top-4 right-4 p-2 rounded-xl">
                <X size={18} />
              </button>
              <h2 className="text-xl font-bold mb-5 flex items-center gap-2">
                <TrendingUp className="text-[#00875A]" />
                <span>{t('post_harvest_for_sal')}</span>
              </h2>
              <form onSubmit={handleCreateListing} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-1">{t('crop_type')}</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Tomato, Wheat"
                    className="w-full min-h-[44px] border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] rounded-xl px-3.5 text-sm outline-none focus:ring-2 focus:ring-[#00875A]"
                    value={listingForm.crop_name}
                    onChange={(e) => setListingForm({ ...listingForm, crop_name: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('quantity__tons_')}</label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="0.5"
                      className="w-full min-h-[44px] border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] rounded-xl px-3.5 text-sm outline-none focus:ring-2 focus:ring-[#00875A]"
                      value={listingForm.quantity_tons}
                      onChange={(e) => setListingForm({ ...listingForm, quantity_tons: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('price___ton____')}</label>
                    <input
                      type="number"
                      required
                      min="100"
                      className="w-full min-h-[44px] border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] rounded-xl px-3.5 text-sm outline-none focus:ring-2 focus:ring-[#00875A]"
                      value={listingForm.asking_price_per_ton}
                      onChange={(e) => setListingForm({ ...listingForm, asking_price_per_ton: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">{t('farm_location')}</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Mandya, Karnataka"
                    className="w-full min-h-[44px] border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] rounded-xl px-3.5 text-sm outline-none focus:ring-2 focus:ring-[#00875A]"
                    value={listingForm.location}
                    onChange={(e) => setListingForm({ ...listingForm, location: e.target.value })}
                  />
                </div>
                <div className="flex gap-3 pt-3 border-t border-[#E5E7EB] dark:border-[#1E3B2F]">
                  <button
                    type="button"
                    onClick={() => setShowListingModal(false)}
                    className="flex-1 min-h-[44px] border border-[#E5E7EB] rounded-xl font-semibold text-[#64748B]"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    className="flex-1 min-h-[44px] bg-[#00875A] text-white rounded-xl font-semibold hover:bg-[#006B45]"
                  >
                    {t('list_to_buyers')}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Marketplace;
