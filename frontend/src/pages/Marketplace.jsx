import { useState, useEffect, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { addItem, openCart } from '../store/slices/cartSlice';
import api from '../services/api';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  ShoppingCart, Search, Star, Heart, X, Package,
  Handshake, TrendingUp, Plus, Tag, ChevronDown, CheckCircle,
  Truck, ShieldCheck, ClipboardList, Navigation, FileText, Scale, MapPin,
  SlidersHorizontal, Sparkles, Clock, Store
} from 'lucide-react';
import { toast } from 'react-toastify';
import SponsoredAds from '../components/ads/SponsoredAds';
import SafeProductImage from '../components/marketplace/SafeProductImage';
import ProductCard from '../components/marketplace/ProductCard';
import ProductDetailsModal from '../components/marketplace/ProductDetailsModal';

// ─── Category config ────────────────────────────────────────────────────────
const CATEGORIES = [
  { label: 'All', value: 'all', icon: '🌾', thumb: '/products/lemon_plant_kagzi.jpg' },
  { label: 'Seeds', value: 'Seeds', icon: '🌱', thumb: null },
  { label: 'Nursery', value: 'Nursery', icon: '🪴', thumb: '/products/mango_sapling_alphonso.jpg' },
  { label: 'Organic Fert.', value: 'Organic Fertilizer', icon: '♻️', thumb: null },
  { label: 'Fertilizer', value: 'Fertilizer', icon: '🧪', thumb: null },
  { label: 'Bio Fertilizer', value: 'Bio Fertilizer', icon: '🦠', thumb: null },
  { label: 'Pesticide', value: 'Pesticide', icon: '🐛', thumb: null },
  { label: 'Fungicide', value: 'Fungicide', icon: '🍄', thumb: null },
  { label: 'Equipment', value: 'Equipment', icon: '🚜', thumb: null },
];

const SORT_OPTIONS = [
  { label: 'Relevance', value: 'relevance' },
  { label: 'Price: Low to High', value: 'price_asc' },
  { label: 'Price: High to Low', value: 'price_desc' },
  { label: 'Customer Rating', value: 'rating' },
  { label: 'Newest Arrivals', value: 'newest' },
  { label: 'Name A–Z', value: 'name' },
];

// Removed deterministic UI hacks

// ─── Main Component ─────────────────────────────────────────────────────────

const Marketplace = () => {
  const { t } = useTranslation();
  

  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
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

  const setActiveTab = (tabId) => {
    const normalized = validMarketTabs.includes(tabId) ? tabId : 'supplies';
    setActiveTabState(normalized);
    const nextParams = new URLSearchParams(searchParams);
    if (normalized === 'supplies') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', normalized);
    }
    setSearchParams(nextParams);
  };
  const [supplies, setSupplies] = useState([]);
  const [listings, setListings] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [category, setCategory] = useState(() => searchParams.get('category') || 'all');
  const [cropFilter, setCropFilter] = useState('all');
  const [brandFilter, setBrandFilter] = useState('all');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minRating, setMinRating] = useState(0);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [organicOnly, setOrganicOnly] = useState(false);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [sort, setSort] = useState(() => searchParams.get('sort') || 'relevance');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 12;

  const [autocompleteSuggestions, setAutocompleteSuggestions] = useState([]);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [recentSearches, setRecentSearches] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('dr_agri_recent_searches') || '[]');
    } catch {
      return [];
    }
  });
  const [recommendations, setRecommendations] = useState({ based_on_crops: [] });
  const [recentlyViewed, setRecentlyViewed] = useState([]);
  const [activeOffers, setActiveOffers] = useState([]);
  const [downloadingInvoiceRef, setDownloadingInvoiceRef] = useState(null);

  const [wishlist, setWishlist] = useState(() => JSON.parse(localStorage.getItem('agrivision_wishlist') || '[]'));
  const [compareMode, setCompareMode] = useState(false);
  const [compareIds, setCompareIds] = useState([]);
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState(() => localStorage.getItem('dr_agri_delivery_address') || '');
  const [cancellingOrderRef, setCancellingOrderRef] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponApplied, setCouponApplied] = useState(false);
  const [showListingModal, setShowListingModal] = useState(false);
  const [listingForm, setListingForm] = useState({ crop_name: '', quantity_tons: '', asking_price_per_ton: '', location: '' });
  const [reviews, setReviews] = useState([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [newReview, setNewReview] = useState({ rating: 5, comment: '' });
  const [showBidModal, setShowBidModal] = useState(false);
  const [activeListingId, setActiveListingId] = useState(null);
  const [bidAmount, setBidAmount] = useState('');
  const user = useSelector((state) => state.auth.user);
  const cartItems = useSelector((state) => state.cart.items || []);
  const cartCount = cartItems.reduce((sum, item) => sum + (item.quantity || 1), 0);
  const [wholesaleView, setWholesaleView] = useState('market');
  const [activeBids, setActiveBids] = useState([]);
  const [showBidsModal, setShowBidsModal] = useState(false);
  const dispatch = useDispatch();

  useEffect(() => { fetchData(); }, [activeTab]);

  useEffect(() => {
    if (selectedProduct || showListingModal || showBidModal) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => { document.body.style.overflow = 'unset'; };
  }, [selectedProduct, showListingModal, showBidModal]);

  const fetchData = async () => {
    

    setLoading(true);
    try {
      if (activeTab === 'supplies' || activeTab === 'wishlist') {
        if (activeTab === 'supplies' || supplies.length === 0) {
          const [supRes, recRes, offRes, rvRes] = await Promise.all([
            api.get('/marketplace/supplies'),
            api.get('/marketplace/recommendations', { params: { limit: 4 } }).catch(() => ({ data: {} })),
            api.get('/marketplace/offers').catch(() => ({ data: {} })),
            user ? api.get('/marketplace/recently-viewed').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
          ]);
          setSupplies(Array.isArray(supRes?.data) ? supRes.data : supRes?.data?.items || []);
          setRecommendations({
            based_on_crops: Array.isArray(recRes?.data?.based_on_crops) ? recRes.data.based_on_crops : [],
          });
          setActiveOffers(Array.isArray(offRes?.data?.coupons) ? offRes.data.coupons : []);
          setRecentlyViewed(Array.isArray(rvRes?.data) ? rvRes.data : []);
        }
      } else if (activeTab === 'wholesale') {
        const res = await api.get('/marketplace/listings');
        setListings(res.data);
      } else if (activeTab === 'orders') {
        const [ordersRes, suppliesRes] = await Promise.all([
          api.get('/payments/orders'),
          supplies.length === 0 ? api.get('/marketplace/supplies') : Promise.resolve({ data: supplies })
        ]);
        setOrders(ordersRes.data);
        if (supplies.length === 0) setSupplies(suppliesRes.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const toggleWishlist = (id) => {
    

    const next = wishlist.includes(id) ? wishlist.filter(w => w !== id) : [...wishlist, id];
    setWishlist(next);
    localStorage.setItem('agrivision_wishlist', JSON.stringify(next));
    toast.info(wishlist.includes(id) ? 'Removed from wishlist' : '❤️ Added to wishlist!');
  };

  const extractSavedPincode = (addr) => {
    const match = String(addr || '').match(/\b([1-9]\d{5})\b/);
    return match ? match[1] : '';
  };

  const handleAddToCart = (item, quantity = 1) => {
    dispatch(addItem({ ...item, quantity }));
    dispatch(openCart());
    toast.success(`${item.name} added to cart!`);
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
      setReviews(Array.isArray(res.data) ? res.data : []);
    } catch {
      toast.error('Failed to fetch reviews');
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
        if (Array.isArray(detail.reviews)) {
          setReviews(detail.reviews);
        }
      }
    } catch {
      setDetailError('Could not refresh latest product details.');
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

  const applyCoupon = async () => {
    const clean = couponCode.trim().toUpperCase();
    if (!clean) return;
    try {
      const res = await api.post('/payments/coupons/validate', { code: clean, subtotal: 1000 });
      setCouponApplied(true);
      sessionStorage.setItem('dr_agri_active_coupon', clean);
      toast.success(`Coupon ${clean} verified! Savings applied at cart/checkout.`);
      return res.data;
    } catch (err) {
      setCouponApplied(false);
      toast.error(err?.response?.data?.detail || 'Invalid or expired coupon code');
    }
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

  const availableBrands = useMemo(
    () =>
      Array.from(
        new Set(supplies.map((p) => String(p.brand || p.seller_name || '').trim()).filter(Boolean))
      ).sort(),
    [supplies]
  );

  // Filtered + sorted supplies
  const filtered = useMemo(() => {
    let list = [...supplies];
    if (category !== 'all') list = list.filter((p) => p.category === category);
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
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name?.toLowerCase().includes(q) ||
          p.description?.toLowerCase().includes(q) ||
          p.brand?.toLowerCase().includes(q) ||
          p.category?.toLowerCase().includes(q)
      );
    }
    switch (sort) {
      case 'price_asc':
        list.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
        break;
      case 'price_desc':
        list.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
        break;
      case 'name':
        list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        break;
      case 'rating':
        list.sort((a, b) => Number(b.average_rating || 0) - Number(a.average_rating || 0));
        break;
      case 'newest':
        list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        break;
      default:
        break;
    }
    return list;
  }, [supplies, category, brandFilter, cropFilter, minPrice, maxPrice, minRating, inStockOnly, organicOnly, search, sort]);

  useEffect(() => {
    setPage(1);
  }, [category, brandFilter, cropFilter, minPrice, maxPrice, minRating, inStockOnly, organicOnly, search, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pagedSupplies = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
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
        asking_price_per_ton: parseFloat(listingForm.asking_price_per_ton)
      });
      setShowListingModal(false);
      setListings(prev => [res.data, ...prev]);
      toast.success('Harvest listed for sale!');
    } catch { toast.error('Failed to create listing'); }
  };

  const handleBid = async (e) => {
    

    e.preventDefault();
    try {
      await api.post('/marketplace/bids', { listing_id: activeListingId, bid_amount_per_ton: parseFloat(bidAmount) });
      toast.success('Bid placed successfully!');
      setShowBidModal(false);
      setBidAmount('');
    } catch { toast.error('Failed to place bid'); }
  };

  const fetchBids = async (listingId) => {
    

    setActiveListingId(listingId);
    try {
      const res = await api.get(`/marketplace/listings/${listingId}/bids`);
      setActiveBids(res.data);
      setShowBidsModal(true);
    } catch { toast.error("Failed to load bids"); }
  };

  const handleAcceptBid = async (bidId) => {
    

    try {
      await api.post(`/marketplace/bids/${bidId}/accept`);
      toast.success("Bid accepted successfully!");
      setShowBidsModal(false);
      setListings(prev => prev.map(l => l.id === activeListingId ? { ...l, status: 'Sold' } : l));
    } catch { toast.error("Failed to accept bid"); }
  };

  return (
    <div className="max-w-7xl mx-auto py-8">

      {/* ─── Banner ─── */}
      <div className="relative bg-gradient-to-br from-green-700 via-emerald-700 to-teal-800 rounded-3xl p-8 mb-8 overflow-hidden text-white shadow-2xl">
        <div className="absolute inset-0 opacity-10" style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg width=\'60\' height=\'60\' viewBox=\'0 0 60 60\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'none\' fill-rule=\'evenodd\'%3E%3Cg fill=\'%23ffffff\' fill-opacity=\'1\'%3E%3Cpath d=\'M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z\'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")' }} />
        <div className="relative flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight mb-1">{t("dr_agri_marketplace")}</h1>
            <p className="text-green-100">{t("buy_certified_agri_s")}</p>
            <div className="flex gap-4 mt-4 text-sm">
              <span className="flex items-center gap-1.5 bg-white/10 px-3 py-1.5 rounded-full"><Truck size={14} />{t("free_delivery_over__")}</span>
              <span className="flex items-center gap-1.5 bg-white/10 px-3 py-1.5 rounded-full"><ShieldCheck size={14} />{t("certified_products")}</span>
              <span className="flex items-center gap-1.5 bg-white/10 px-3 py-1.5 rounded-full"><Tag size={14} />{t("verified_sellers_badge", "Verified Agri Suppliers")}</span>
            </div>
          </div>
          {/* Tabs */}
          <div className="flex flex-wrap bg-white/10 rounded-2xl p-1 gap-1 backdrop-blur-sm">
            <button onClick={() => setActiveTab('supplies')}
              className={`px-4 sm:px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition flex items-center gap-2 ${activeTab === 'supplies' ? 'bg-white text-green-700 shadow' : 'text-white/80 hover:text-white'}`}>
              <ShoppingCart size={16} />{t("buy_supplies")}</button>
            <button onClick={() => setActiveTab('wholesale')}
              className={`px-4 sm:px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition flex items-center gap-2 ${activeTab === 'wholesale' ? 'bg-white text-blue-700 shadow' : 'text-white/80 hover:text-white'}`}>
              <Handshake size={16} />{t("sell_wholesale")}</button>
            <button onClick={() => setActiveTab('wishlist')}
              className={`px-4 sm:px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition flex items-center gap-2 ${activeTab === 'wishlist' ? 'bg-white text-rose-600 shadow' : 'text-white/80 hover:text-white'}`}>
              <Heart size={16} />Wishlist ({wishlist.length})</button>
            <Link to="/marketplace/orders"
              className="px-4 sm:px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition flex items-center gap-2 text-white/90 hover:bg-white/10">
              <ClipboardList size={16} />{t("my_orders")}</Link>
            <Link to="/marketplace/cart"
              className="px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition flex items-center gap-2 bg-[#D3F881] text-[#103D32] hover:brightness-95">
              <ShoppingCart size={16} />Cart ({cartCount})</Link>
            <Link to="/seller"
              className="px-3.5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition flex items-center gap-1.5 bg-white/15 text-white hover:bg-white/25">
              <Store size={15} /> Sell</Link>
          </div>
        </div>
      </div>

      {/* ─── Supplies Tab ─── */}
      {activeTab === 'supplies' && (
        <div>
          {/* Sponsored Agricultural Innovations Banner */}
          <SponsoredAds placement="marketplace" layout="banner" crop={cropFilter !== 'all' ? cropFilter : ''} className="mb-6" />

          {/* Search + Sort bar with Autocomplete & Filter Toggle */}
          <div className="flex flex-col md:flex-row gap-3 mb-4">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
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
                onChange={e => setSearch(e.target.value)}
                placeholder="Search seeds, fertilizers, pesticides, equipment..."
                className="w-full pl-11 pr-9 py-3 bg-white dark:bg-[#11261E] text-gray-900 dark:text-white placeholder-gray-400 border border-gray-200 dark:border-[#1E3B2F] rounded-xl shadow-sm text-sm focus:ring-2 focus:ring-green-500 outline-none"
              />
              {search && (
                <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                  <X size={16} />
                </button>
              )}

              {showSearchDropdown && (autocompleteSuggestions.length > 0 || recentSearches.length > 0) && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white dark:bg-[#11261E] border border-slate-200 dark:border-[#1E3B2F] rounded-2xl shadow-xl overflow-hidden">
                  {autocompleteSuggestions.length > 0 ? (
                    <div className="divide-y divide-slate-100 dark:divide-[#1E3B2F]">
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
                            setShowSearchDropdown(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-xs sm:text-sm hover:bg-emerald-50 dark:hover:bg-[#13261F] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="font-semibold text-slate-800 dark:text-slate-100">{sug.label}</span>
                          <span className="text-[11px] font-bold uppercase text-[#047857] dark:text-[#D3F881]">{sug.type}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">Recent Searches</p>
                      <div className="flex flex-wrap gap-1.5">
                        {recentSearches.map((term) => (
                          <button
                            key={term}
                            type="button"
                            onMouseDown={() => {
                              setSearch(term);
                              setShowSearchDropdown(false);
                            }}
                            className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-[#0B1B15] text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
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

            <button
              type="button"
              onClick={() => setShowFiltersPanel((v) => !v)}
              className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E] text-sm font-bold text-slate-700 dark:text-slate-200 hover:border-[#047857] cursor-pointer"
            >
              <SlidersHorizontal size={16} />
              <span>Filters</span>
            </button>

            {/* Coupon */}
            <div className="flex gap-2">
              <input
                type="text"
                value={couponCode}
                onChange={e => setCouponCode(e.target.value)}
                placeholder="Coupon code"
                className={`px-4 py-3 border rounded-xl text-sm text-gray-900 placeholder-gray-400 w-36 outline-none focus:ring-2 focus:ring-green-500 ${couponApplied ? 'border-green-400 bg-green-50' : 'border-gray-200 bg-white dark:bg-[#11261E] dark:text-white dark:border-[#1E3B2F]'}`}
              />
              <button
                onClick={applyCoupon}
                className={`px-4 py-3 rounded-xl text-sm font-bold transition ${couponApplied ? 'bg-green-100 text-green-700' : 'bg-gray-900 text-white hover:bg-gray-800'}`}
              >
                {couponApplied ? <CheckCircle size={16} /> : 'Apply'}
              </button>
            </div>

            {/* Sort */}
            <div className="relative">
              <select
                value={sort}
                onChange={e => setSort(e.target.value)}
                aria-label="Sort products"
                className="appearance-none pl-4 pr-10 py-3 bg-white dark:bg-[#11261E] text-gray-900 dark:text-white border border-gray-200 dark:border-[#1E3B2F] rounded-xl shadow-sm text-sm focus:ring-2 focus:ring-green-500 outline-none cursor-pointer"
              >
                {SORT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16} />
            </div>
          </div>

          {showFiltersPanel && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 p-4 mb-5 rounded-2xl bg-white dark:bg-[#11261E] border border-slate-200 dark:border-[#1E3B2F]">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">Brand / Seller</label>
                <select
                  value={brandFilter}
                  onChange={(e) => setBrandFilter(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] text-xs font-semibold"
                >
                  <option value="all">All Brands</option>
                  {availableBrands.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">Min Price (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={minPrice}
                  onChange={(e) => setMinPrice(e.target.value)}
                  placeholder="0"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">Max Price (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="10000"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">Min Rating</label>
                <select
                  value={minRating}
                  onChange={(e) => setMinRating(Number(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] text-xs font-semibold"
                >
                  <option value={0}>Any Rating</option>
                  <option value={4}>4★ & Up</option>
                  <option value={3}>3★ & Up</option>
                </select>
              </div>
              <div className="flex flex-col justify-end gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} />
                  In Stock Only
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={organicOnly} onChange={(e) => setOrganicOnly(e.target.checked)} />
                  Organic Inputs Only
                </label>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="w-full py-2 px-3 rounded-xl border border-rose-200 text-rose-600 text-xs font-bold hover:bg-rose-50 cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            </div>
          )}

          {/* Crop Filter + Delivery Address + Compare Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5 bg-[#F7F9F4] p-3 rounded-2xl border border-gray-200/70">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-gray-600">Crop Filter:</span>
              <select
                value={cropFilter}
                onChange={(e) => setCropFilter(e.target.value)}
                aria-label="Filter products by crop"
                className="bg-white text-gray-900 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-bold"
              >
                <option value="all">All Crops</option>
                {['Tomato', 'Potato', 'Paddy', 'Wheat', 'Chilli', 'Cotton', 'Onion'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setCompareMode((m) => !m);
                  if (compareMode) setCompareIds([]);
                }}
                className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border transition cursor-pointer ${
                  compareMode
                    ? 'bg-[#096B50] text-white border-[#096B50]'
                    : 'bg-white text-gray-700 border-gray-200 hover:border-[#096B50]'
                }`}
              >
                <Scale size={14} /> {compareMode ? 'Exit Compare' : 'Compare Products'}
              </button>
              {compareIds.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setShowCompareModal(true)}
                  className="inline-flex items-center gap-1.5 bg-[#096B50] text-white text-xs font-bold px-3.5 py-1.5 rounded-xl hover:bg-[#103D32]"
                >
                  <Scale size={14} /> Compare ({compareIds.length})
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 flex-1 max-w-md">
              <MapPin size={14} className="text-[#096B50] shrink-0" />
              <input
                type="text"
                value={deliveryAddress}
                onChange={(e) => {
                  setDeliveryAddress(e.target.value);
                  localStorage.setItem('dr_agri_delivery_address', e.target.value);
                }}
                placeholder="Delivery Village / Pincode..."
                aria-label="Saved delivery address"
                className="w-full bg-white text-gray-900 placeholder-gray-400 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-medium"
              />
            </div>
          </div>

          {/* Image-Based Category Showcase */}
          <div className="flex gap-2.5 overflow-x-auto pb-2 mb-6">
            {CATEGORIES.map(cat => (
              <button
                key={cat.value}
                onClick={() => setCategory(cat.value)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl text-sm font-semibold whitespace-nowrap transition border cursor-pointer ${
                  category === cat.value
                    ? 'bg-[#047857] text-white border-[#047857] shadow-sm'
                    : 'bg-white dark:bg-[#11261E] border-gray-200 dark:border-[#1E3B2F] text-gray-700 dark:text-slate-200 hover:border-[#047857]'
                }`}
              >
                {cat.thumb ? (
                  <img src={cat.thumb} alt="" className="w-6 h-6 rounded-full object-cover border border-white/40" />
                ) : (
                  <span>{cat.icon}</span>
                )}
                <span>{cat.label}</span>
              </button>
            ))}
          </div>

          {/* Active Offers Strip */}
          {activeOffers.length > 0 && (
            <div className="mb-6 flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-emerald-50/70 dark:bg-[#11261E] border border-emerald-200/80 dark:border-[#1E3B2F]">
              <span className="text-xs font-bold uppercase tracking-wider text-[#047857] dark:text-[#D3F881] inline-flex items-center gap-1">
                <Tag size={13} /> Active Promo Codes:
              </span>
              {activeOffers.slice(0, 4).map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => {
                    setCouponCode(c.code);
                    sessionStorage.setItem('dr_agri_active_coupon', c.code);
                    setCouponApplied(true);
                    toast.success(`Selected promo ${c.code}`);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0B1B15] border border-[#047857]/25 text-xs font-bold text-[#047857] dark:text-[#D3F881] cursor-pointer"
                >
                  {c.code} ({c.discount_type === 'flat' ? `₹${c.discount_value} OFF` : `${c.discount_percentage}% OFF`})
                </button>
              ))}
            </div>
          )}

          {/* Contextual Crop Recommendations (Distinct from Sponsored Ads) */}
          {recommendations.based_on_crops?.length > 0 && category === 'all' && !search && (
            <section className="mb-8 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sparkles size={18} className="text-[#047857]" /> Recommended for Your Crops
                </h2>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#047857]">
                  Crop-Profile Match (Organic Advice)
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {recommendations.based_on_crops.slice(0, 4).map((item) => (
                  <ProductCard
                    key={`rec-${item.id}`}
                    item={item}
                    inWishlist={wishlist.includes(item.id)}
                    isCompared={compareIds.includes(item.id)}
                    onToggleWishlist={toggleWishlist}
                    onToggleCompare={compareMode || compareIds.length > 0 ? toggleCompare : undefined}
                    onAddToCart={(it) => handleAddToCart(it, 1)}
                    onQuickView={handleOpenProduct}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Results count */}
          <div className="flex items-center justify-between mb-4">
            <p className="text-sm text-gray-500">{t("showing")} <strong className="text-gray-900 dark:text-white">{filtered.length}</strong> {t("products")}{category !== 'all' && <> {t("in")} <strong className="text-gray-900 dark:text-white">{category}</strong></>}
              {search && <> {t("for__")} <strong className="text-gray-900 dark:text-white">{search}</strong>"</>}
            </p>
            <p className="text-sm text-gray-400">{wishlist.length} {t("items_in_wishlist___")}</p>
          </div>

          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="bg-white dark:bg-[#11261E] rounded-2xl p-4 animate-pulse border border-gray-100 dark:border-[#1E3B2F]">
                  <div className="bg-gray-200 dark:bg-slate-800 h-40 rounded-xl mb-3" />
                  <div className="h-3 bg-gray-200 dark:bg-slate-800 rounded mb-2 w-2/3" />
                  <div className="h-4 bg-gray-200 dark:bg-slate-800 rounded mb-3" />
                  <div className="h-3 bg-gray-200 dark:bg-slate-800 rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-20 bg-white dark:bg-[#11261E] rounded-3xl border border-dashed border-gray-200 dark:border-[#1E3B2F] space-y-3">
              <Package className="w-16 h-16 text-gray-300 mx-auto" />
              <h3 className="text-xl font-bold text-gray-600 dark:text-slate-200">{t("no_products_found")}</h3>
              <p className="text-gray-400">{t("try_a_different_sear")}</p>
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-4 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold cursor-pointer"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
                {pagedSupplies.map((item) => (
                  <ProductCard
                    key={item.id}
                    item={item}
                    inWishlist={wishlist.includes(item.id)}
                    isCompared={compareIds.includes(item.id)}
                    onToggleWishlist={toggleWishlist}
                    onToggleCompare={compareMode || compareIds.length > 0 ? toggleCompare : undefined}
                    onAddToCart={(it) => handleAddToCart(it, 1)}
                    onQuickView={handleOpenProduct}
                  />
                ))}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Recently Viewed Strip */}
          {recentlyViewed.length > 0 && category === 'all' && !search && (
            <section className="mt-10 space-y-3">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock size={18} className="text-[#047857]" /> Recently Viewed
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {recentlyViewed.slice(0, 4).map((rv) => (
                  <ProductCard
                    key={`rv-${rv.id}`}
                    item={rv}
                    inWishlist={wishlist.includes(rv.id)}
                    isCompared={compareIds.includes(rv.id)}
                    onToggleWishlist={toggleWishlist}
                    onToggleCompare={compareMode || compareIds.length > 0 ? toggleCompare : undefined}
                    onAddToCart={(it) => handleAddToCart(it, 1)}
                    onQuickView={handleOpenProduct}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ─── Wholesale Tab ─── */}
      {activeTab === 'wholesale' && (
        <div>
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
            <div>
              <h2 className="text-xl font-bold text-gray-900">{t("wholesale_harvest_ma")}</h2>
              <p className="text-sm text-gray-500">{t("connect_directly_wit")}</p>
            </div>
            
            <div className="flex items-center gap-3 w-full md:w-auto">
              <div className="bg-gray-100 p-1 rounded-xl flex shrink-0">
                <button onClick={() => setWholesaleView('market')} className={`px-4 py-2 rounded-lg text-sm font-bold transition ${wholesaleView === 'market' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>{t("market")}</button>
                <button onClick={() => setWholesaleView('mine')} className={`px-4 py-2 rounded-lg text-sm font-bold transition ${wholesaleView === 'mine' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>{t("my_harvests")}</button>
              </div>
              <button onClick={() => setShowListingModal(true)}
                className="bg-blue-600 text-white px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 hover:bg-blue-700 transition shadow-sm whitespace-nowrap">
                <Plus size={18} />{t("post_harvest")}</button>
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100 text-xs text-gray-500 uppercase tracking-wide">
                  <th className="p-4 font-semibold">{t("crop")}</th>
                  <th className="p-4 font-semibold">{t("location")}</th>
                  <th className="p-4 font-semibold">{t("quantity")}</th>
                  <th className="p-4 font-semibold">{t("asking_price")}</th>
                  <th className="p-4 font-semibold">{t("status")}</th>
                  <th className="p-4 font-semibold text-right">{t("action")}</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const displayListings = wholesaleView === 'mine' 
                    ? listings.filter(l => l.farmer_id === user?.id)
                    : listings.filter(l => l.farmer_id !== user?.id && l.status === 'Active');
                    
                  if (displayListings.length === 0) {
                    return <tr><td colSpan="6" className="p-12 text-center text-gray-400">{t("no_listings_found_in")}</td></tr>;
                  }
                  
                  return displayListings.map(list => (
                    <tr key={list._id} className="border-b border-gray-50 hover:bg-gray-50 transition">
                      <td className="p-4">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 bg-green-100 rounded-lg flex items-center justify-center text-green-600 font-bold text-sm">{list.crop_name?.[0]}</div>
                          <span className="font-bold text-gray-900">{list.crop_name}</span>
                        </div>
                      </td>
                      <td className="p-4 text-gray-500 text-sm">{list.location}</td>
                      <td className="p-4"><span className="bg-blue-50 text-blue-700 px-3 py-1 rounded-full text-sm font-semibold">{list.quantity_tons}{t("tons")}</span></td>
                      <td className="p-4 font-bold text-green-700">₹{list.asking_price_per_ton?.toLocaleString()}{t("__ton")}</td>
                      <td className="p-4">
                        <span className={`px-2 py-1 rounded text-xs font-bold ${list.status === 'Active' ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-700'}`}>{list.status}</span>
                      </td>
                      <td className="p-4 text-right">
                        {wholesaleView === 'mine' ? (
                          <button onClick={() => fetchBids(list._id)}
                            className="bg-gray-100 text-gray-900 border border-gray-200 px-4 py-2 rounded-xl text-sm font-bold hover:bg-gray-200 transition shadow-sm">{t("view_bids")}</button>
                        ) : (
                          <button onClick={() => { setActiveListingId(list._id); setShowBidModal(true); }}
                            className="bg-gray-900 text-white px-4 py-2 rounded-xl text-sm font-bold hover:bg-gray-700 transition shadow-sm">{t("place_bid")}</button>
                        )}
                      </td>
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── Wishlist Tab ─── */}
      {activeTab === 'wishlist' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <Heart className="text-rose-500" /> Saved Wishlist ({wishlist.length})
              </h2>
              <p className="text-sm text-gray-500 mt-1">Quickly compare or move saved treatments and seeds into your cart.</p>
            </div>
          </div>

          {supplies.filter((s) => wishlist.includes(s.id)).length === 0 ? (
            <div className="text-center py-20 bg-white rounded-3xl border border-dashed border-gray-200">
              <Heart className="w-16 h-16 text-gray-300 mx-auto mb-4" />
              <h3 className="text-xl font-bold text-gray-600 mb-2">Your wishlist is empty</h3>
              <p className="text-gray-400 mb-4">Tap the heart icon on any product in Marketplace to save it for later.</p>
              <button
                type="button"
                onClick={() => setActiveTab('supplies')}
                className="px-5 py-2.5 rounded-xl bg-[#096B50] text-white font-bold text-sm hover:bg-[#103D32]"
              >
                Browse Products
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {supplies
                .filter((s) => wishlist.includes(s.id))
                .map((item) => (
                  <div key={item.id} className="bg-white rounded-3xl border border-gray-100 p-5 shadow-sm flex flex-col justify-between gap-4">
                    <div className="flex items-start gap-4">
                      <div className="w-20 h-20 rounded-2xl bg-gray-50 border border-gray-100 flex items-center justify-center overflow-hidden shrink-0">
                        <SafeProductImage
                          src={item.image_url}
                          alt={item.name}
                          category={item.category}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                          {item.category}
                        </span>
                        <h3 className="font-bold text-gray-900 mt-1 line-clamp-1">{item.name}</h3>
                        <p className="text-lg font-bold text-[#096B50] mt-1">₹{Number(item.price || 0).toFixed(2)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                      <button
                        type="button"
                        onClick={() => handleAddToCart(item, 1)}
                        disabled={item.stock_quantity <= 0}
                        className="flex-1 bg-gray-900 text-white py-2.5 rounded-xl text-xs font-bold hover:bg-green-700 transition disabled:opacity-40"
                      >
                        {item.stock_quantity > 0 ? 'Move to Cart' : 'Out of Stock'}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleWishlist(item.id)}
                        className="px-3 py-2.5 rounded-xl border border-rose-200 text-rose-600 text-xs font-bold hover:bg-rose-50"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* ─── My Orders Tab ─── */}
      {activeTab === 'orders' && (
        <div className="space-y-6">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <ClipboardList className="text-gray-600" />{t("order_history")}</h2>
            <p className="text-sm text-gray-500 mt-1">{t("track_your_pending_d")}</p>
          </div>

          {loading ? (
            <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900"></div></div>
          ) : orders.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-3xl border border-dashed border-gray-200">
              <Package className="w-16 h-16 text-gray-300 mx-auto mb-4" />
              <h3 className="text-xl font-bold text-gray-600 mb-2">{t("no_orders_found")}</h3>
              <p className="text-gray-400">{t("you_haven_t_placed_a")}</p>
            </div>
          ) : (
            <div className="grid gap-6">
              {orders.map(order => (
                <div key={order.id} className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm flex flex-col md:flex-row gap-6 hover:shadow-md transition">
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-4 pb-4 border-b border-gray-50">
                      <div>
                        <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("order_reference")}</span>
                        <h3 className="text-lg font-bold text-gray-900">{order.order_ref}</h3>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("order_date")}</span>
                        <p className="text-sm font-semibold text-gray-700">{new Date(order.created_at).toLocaleDateString()}</p>
                      </div>
                    </div>
                    
                    <div className="space-y-4 mb-4">
                      {order.items.map((item, idx) => {
                        const product = supplies.find(s => s.id === item.id) || item;
                        return (
                          <div key={idx} className="flex justify-between items-center bg-white p-4 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition">
                            <div className="flex items-center gap-4">
                              <div className="w-16 h-16 bg-gray-50 rounded-xl flex items-center justify-center overflow-hidden border border-gray-100 shrink-0">
                                <SafeProductImage
                                  src={product.image_url}
                                  alt={item.name}
                                  category={product.category || item.category}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div>
                                <h4 className="font-bold text-gray-900 line-clamp-1 text-sm md:text-base">{item.name}</h4>
                                <p className="text-sm text-gray-500 font-medium">{t("qty_")}{item.quantity} × ₹{item.price.toFixed(2)}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-4 shrink-0">
                              <span className="font-bold text-gray-900 text-lg">₹{(item.price * item.quantity).toFixed(2)}</span>
                              <button 
                                onClick={() => handleAddToCart(product, 1)}
                                className="hidden md:flex bg-gray-100 hover:bg-green-100 text-gray-600 hover:text-green-700 px-4 py-2 rounded-lg text-sm font-bold items-center gap-2 transition"
                              >
                                <ShoppingCart size={14} />{t("buy_again")}</button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  
                  <div className="w-full md:w-64 flex flex-col justify-between bg-gray-50 p-5 rounded-2xl border border-gray-100">
                    <div>
                      <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("total_amount")}</span>
                      <p className="text-2xl font-bold tracking-tight text-gray-900 mb-4">₹{order.total_amount?.toFixed(2)}</p>
                      
                      <span className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-1 block">{t("status")}</span>
                      <div className="inline-flex items-center gap-1.5 bg-green-100 text-green-700 px-3 py-1.5 rounded-full text-xs font-bold uppercase mb-2">
                        <CheckCircle size={14} /> {order.delivery_status || order.status}
                      </div>
                      {order.payment_status && (
                        <p className="text-xs font-semibold text-gray-600 mb-2 uppercase">
                          Payment: {order.payment_status}
                        </p>
                      )}
                      {order.assigned_partner_name && (
                        <p className="text-xs text-gray-600 mb-2">
                          Partner: <strong>{order.assigned_partner_name}</strong>
                        </p>
                      )}
                      {order.delivery_otp?.code && (
                        <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 mb-4">
                          <span className="text-xs font-semibold text-[#047857] block">Delivery OTP</span>
                          <span className="text-lg font-bold tracking-[0.2em] text-[#047857]">{order.delivery_otp.code}</span>
                        </div>
                      )}
                    </div>
                    
                    <div className="space-y-2">
                      <Link to={`/tracking/${order.order_ref}`} className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition shadow-lg shadow-blue-600/20">
                        <Navigation size={18} />{t("track_package")}</Link>
                      <button 
                        type="button"
                        disabled={downloadingInvoiceRef === order.order_ref}
                        onClick={() => handleDownloadInvoice(order.order_ref)}
                        className="w-full bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition shadow-sm disabled:opacity-50"
                      >
                        <FileText size={18} />
                        {downloadingInvoiceRef === order.order_ref ? 'Downloading...' : t("download_invoice")}
                      </button>
                      {(order.can_cancel !== undefined ? order.can_cancel : !['cancelled', 'delivered', 'refunded', 'picked up', 'out for delivery'].includes(String(order.delivery_status || order.status || '').toLowerCase())) && (
                        <button
                          type="button"
                          disabled={cancellingOrderRef === order.order_ref}
                          onClick={() => handleCancelOrder(order.order_ref)}
                          className="w-full bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 py-2.5 rounded-xl text-xs font-bold transition disabled:opacity-50"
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

      {/* ─── Product Detail Modal ─── */}
      {selectedProduct && (
        <ProductDetailsModal
          product={selectedProduct}
          detailLoading={detailLoading}
          detailError={detailError}
          onRetryDetail={() => loadProductDetail(selectedProduct)}
          onClose={() => setSelectedProduct(null)}
          wishlist={wishlist}
          onToggleWishlist={toggleWishlist}
          onAddToCart={handleAddToCart}
          onBuyNow={handleBuyNow}
          reviews={reviews}
          reviewsLoading={reviewsLoading}
          newReview={newReview}
          onChangeReview={setNewReview}
          onSubmitReview={submitReview}
          reviewSubmitting={reviewSubmitting}
          savedPincode={extractSavedPincode(deliveryAddress)}
        />
      )}

      {/* Product Side-by-Side Comparison Modal */}
      {showCompareModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl max-h-[85vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <Scale size={18} className="text-[#096B50]" /> Compare Agri Products
              </h3>
              <button type="button" onClick={() => setShowCompareModal(false)} className="p-1.5 rounded-lg hover:bg-gray-100">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {supplies
                .filter((p) => compareIds.includes(p.id))
                .map((p) => (
                  <div key={p.id} className="border border-gray-200 rounded-2xl p-4 bg-[#F7F9F4] flex flex-col justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-[#096B50] uppercase">{p.category}</div>
                      <h4 className="font-bold text-sm text-gray-900 mt-0.5">{p.name}</h4>
                      <div className="text-lg font-bold text-gray-900 mt-2">₹{Number(p.price || 0).toFixed(2)}</div>
                      <div className="text-xs text-gray-600 mt-2 space-y-1">
                        <div><strong>Stock:</strong> {p.stock_quantity > 0 ? `${p.stock_quantity} units` : 'Out of stock'}</div>
                        <div><strong>Rating:</strong> {(p.average_rating || 0).toFixed(1)} / 5</div>
                        <div><strong>Dosage:</strong> {p.dosage_per_acre || 'As per label'}</div>
                        <div><strong>Seller:</strong> {p.seller_name || 'Dr Agri Verified'}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={p.stock_quantity <= 0}
                      onClick={() => {
                        setShowCompareModal(false);
                        handleAddToCart(p, 1);
                      }}
                      className="w-full py-2 rounded-xl bg-[#096B50] text-white text-xs font-bold hover:bg-[#103D32] disabled:opacity-50"
                    >
                      Add to Cart
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* ─── Wholesale Bid Modal ─── */}
      <AnimatePresence>
        {showBidModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowBidModal(false)} />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
              className="relative bg-white rounded-3xl shadow-2xl w-full max-w-sm p-8 text-center">
              <button onClick={() => setShowBidModal(false)} className="absolute top-4 right-4 p-2 hover:bg-gray-100 rounded-xl"><X size={18} /></button>
              <Handshake className="text-blue-600 w-16 h-16 mx-auto mb-4" />
              <h2 className="text-2xl font-bold mb-2 text-gray-900">{t("place_a_bid")}</h2>
              <p className="text-sm text-gray-500 mb-6">{t("enter_your_offering_")}</p>
              <form onSubmit={handleBid}>
                <input 
                  type="number" 
                  required 
                  min="1" 
                  autoFocus
                  placeholder="e.g. 21500" 
                  className="w-full border-2 border-gray-200 rounded-2xl px-4 py-4 text-center text-2xl font-black text-gray-900 focus:border-blue-500 outline-none mb-6"
                  value={bidAmount} 
                  onChange={e => setBidAmount(e.target.value)} 
                />
                <button type="submit" className="w-full py-3.5 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition shadow-lg shadow-blue-100 text-lg">{t("submit_bid")}</button>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── View Bids Modal ─── */}
      <AnimatePresence>
        {showBidsModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowBidsModal(false)} />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
              className="relative bg-white rounded-3xl shadow-2xl w-full max-w-lg p-8 max-h-[80vh] flex flex-col">
              <button onClick={() => setShowBidsModal(false)} className="absolute top-4 right-4 p-2 hover:bg-gray-100 rounded-xl"><X size={18} /></button>
              <h2 className="text-2xl font-bold mb-6 text-gray-900">{t("bids_received")}</h2>
              
              <div className="flex-1 overflow-y-auto space-y-4 custom-scrollbar pr-2">
                {activeBids.length === 0 ? (
                  <div className="text-center py-10 text-gray-400">{t("no_bids_placed_on_th")}</div>
                ) : activeBids.map(bid => (
                  <div key={bid._id} className="bg-gray-50 border border-gray-100 p-5 rounded-2xl flex justify-between items-center">
                    <div>
                      <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("bid_amount")}</span>
                      <p className="text-2xl font-black text-green-600 mb-1">₹{bid.bid_amount_per_ton.toLocaleString()} <span className="text-sm font-medium text-gray-500">{t("__ton")}</span></p>
                      <p className="text-sm font-bold text-gray-700">{t("status_")}<span className={bid.status === 'Pending' ? 'text-yellow-600' : bid.status === 'Accepted' ? 'text-green-600' : 'text-red-600'}>{bid.status}</span></p>
                    </div>
                    {bid.status === 'Pending' && (
                      <button onClick={() => handleAcceptBid(bid._id)}
                        className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-bold transition shadow-md hover:shadow-lg">{t("accept_bid")}</button>
                    )}
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── Post Harvest Modal ─── */}
      <AnimatePresence>
        {showListingModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowListingModal(false)} />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
              className="relative bg-white rounded-3xl shadow-2xl w-full max-w-md p-8">
              <button onClick={() => setShowListingModal(false)} className="absolute top-4 right-4 p-2 hover:bg-gray-100 rounded-xl"><X size={18} /></button>
              <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
                <TrendingUp className="text-blue-600" />{t("post_harvest_for_sal")}</h2>
              <form onSubmit={handleCreateListing} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-1.5">{t("crop_type")}</label>
                  <input type="text" required placeholder="e.g. Tomato, Wheat" className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    value={listingForm.crop_name} onChange={e => setListingForm({ ...listingForm, crop_name: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1.5">{t("quantity__tons_")}</label>
                    <input type="number" required min="1" step="0.5" className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                      value={listingForm.quantity_tons} onChange={e => setListingForm({ ...listingForm, quantity_tons: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1.5">{t("price___ton____")}</label>
                    <input type="number" required min="100" className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                      value={listingForm.asking_price_per_ton} onChange={e => setListingForm({ ...listingForm, asking_price_per_ton: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1.5">{t("farm_location")}</label>
                  <input type="text" required placeholder="e.g. Punjab, India" className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    value={listingForm.location} onChange={e => setListingForm({ ...listingForm, location: e.target.value })} />
                </div>
                <div className="flex gap-3 pt-4 border-t border-gray-100">
                  <button type="button" onClick={() => setShowListingModal(false)}
                    className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50 transition">{t("cancel")}</button>
                  <button type="submit"
                    className="flex-1 py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition">{t("list_to_buyers")}</button>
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
