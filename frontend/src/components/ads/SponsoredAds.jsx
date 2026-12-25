import { useState, useEffect, useRef, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ExternalLink, Megaphone, Tag, ChevronLeft, ChevronRight, Info, X
} from 'lucide-react';
import api from '../../services/api';
import { isValidImageUrl } from '../../utils/productUtils';

const DISMISSED_STORAGE_KEY = 'dr_agri_dismissed_ads';

function resolveMediaUrl(rawUrl) {
  if (!isValidImageUrl(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/uploads/')) {
    const base = String(api.defaults?.baseURL || '');
    const match = base.match(/^(https?:\/\/[^/]+)/i);
    if (match) return `${match[1]}${trimmed}`;
  }
  return trimmed;
}

function getSafeDestination(rawUrl) {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return null;
  const low = cleaned.toLowerCase();
  if (low.startsWith('javascript:') || low.startsWith('data:') || low.startsWith('vbscript:')) {
    return null;
  }
  if (cleaned.startsWith('/') && !cleaned.startsWith('//')) {
    return { internal: true, target: cleaned };
  }
  if (low.startsWith('http://') || low.startsWith('https://')) {
    return { internal: false, target: cleaned };
  }
  return null;
}

function readDismissedSet() {
  try {
    const raw = sessionStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

const SponsoredAds = ({
  placement = 'all',
  layout = 'card', // 'card', 'banner', 'compact'
  crop = '',
  state = '',
  className = '',
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);

  const [ads, setAds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [imgError, setImgError] = useState({});
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [whyOpenId, setWhyOpenId] = useState(null);
  const [dismissedIds, setDismissedIds] = useState(() => readDismissedSet());

  const impressionLoggedRef = useRef(new Set());

  // Strictly enforce Ad-Free experience for Premium subscribers
  const isPremiumUser = Boolean(
    user?.is_premium ||
    user?.tier === 'pro' ||
    user?.tier === 'premium' ||
    user?.subscription?.status === 'active'
  );

  useEffect(() => {
    if (isPremiumUser) {
      setLoading(false);
      setAds([]);
      return;
    }

    let isMounted = true;
    const fetchAds = async () => {
      try {
        setLoading(true);
        const params = new URLSearchParams({ placement });
        if (crop && String(crop).trim()) params.set('crop', String(crop).trim());
        if (state && String(state).trim()) params.set('state', String(state).trim());
        const res = await api.get(`/ads/public?${params.toString()}`);
        if (isMounted) {
          setAds(Array.isArray(res.data) ? res.data : []);
          setActiveIndex(0);
        }
      } catch {
        if (isMounted) setAds([]);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchAds();
    return () => { isMounted = false; };
  }, [placement, crop, state, isPremiumUser]);

  const visibleAds = useMemo(
    () => ads.filter((a) => a && !dismissedIds.has(a.id)),
    [ads, dismissedIds]
  );

  useEffect(() => {
    if (activeIndex >= visibleAds.length && visibleAds.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, visibleAds.length]);

  // Gentle auto-rotation for multi-ad banners unless hovered or reduced-motion preferred
  useEffect(() => {
    if (layout !== 'banner' || visibleAds.length <= 1 || isPaused) return undefined;
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return undefined;

    const timer = setInterval(() => {
      setActiveIndex((idx) => (idx + 1) % visibleAds.length);
    }, 8000);
    return () => clearInterval(timer);
  }, [layout, visibleAds.length, isPaused]);

  // Log impressions only for currently rendered ads
  useEffect(() => {
    if (isPremiumUser || !visibleAds.length) return;
    const shown = layout === 'banner' ? [visibleAds[activeIndex]].filter(Boolean) : visibleAds;
    shown.forEach((ad) => {
      if (ad?.id && !impressionLoggedRef.current.has(ad.id)) {
        impressionLoggedRef.current.add(ad.id);
        api.post(`/ads/${ad.id}/impression?placement=${encodeURIComponent(placement)}`).catch(() => {});
      }
    });
  }, [visibleAds, activeIndex, layout, placement, isPremiumUser]);

  const handleAdClick = (ad) => {
    if (isPremiumUser || !ad) return;
    api.post(`/ads/${ad.id}/click?placement=${encodeURIComponent(placement)}`).catch(() => {});
    const safeDest = getSafeDestination(ad.destination_url);
    if (!safeDest) return;
    if (safeDest.internal) {
      navigate(safeDest.target);
    } else {
      window.open(safeDest.target, '_blank', 'noopener,noreferrer');
    }
  };

  const handleDismissAd = (adId) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(adId);
      try {
        sessionStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
    setWhyOpenId(null);
  };

  if (isPremiumUser) return null;

  if (loading) {
    return (
      <div className={`animate-pulse rounded-2xl bg-[#F8FAFC] dark:bg-slate-900/60 p-4 border border-[#E2E8F0] dark:border-slate-800 ${className}`}>
        <div className="flex items-center justify-between mb-3">
          <div className="h-4 w-24 bg-slate-200 dark:bg-slate-700 rounded-full" />
          <div className="h-3 w-16 bg-slate-200 dark:bg-slate-700 rounded" />
        </div>
        <div className="h-24 bg-slate-200 dark:bg-slate-700 rounded-xl mb-3" />
        <div className="h-4 w-2/3 bg-slate-200 dark:bg-slate-700 rounded" />
      </div>
    );
  }

  if (!visibleAds.length) return null;

  if (layout === 'banner') {
    const ad = visibleAds[activeIndex] || visibleAds[0];
    const resolvedImg = resolveMediaUrl(ad.image_url);
    const hasImageError = !resolvedImg || imgError[ad.id];

    return (
      <section
        aria-label={t('ads_sponsored', 'Sponsored')}
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        className={`relative overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 border-l-4 border-l-amber-500 p-4 sm:p-5 shadow-xs transition hover:shadow-md ${className}`}
      >
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 justify-between">
          <div className="flex items-center gap-4 w-full sm:w-auto min-w-0 flex-1">
            <div className="relative w-16 h-16 sm:w-20 sm:h-20 shrink-0 rounded-xl overflow-hidden bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 flex items-center justify-center">
              {!hasImageError ? (
                <img
                  src={resolvedImg}
                  alt={ad.title}
                  onError={() => setImgError((prev) => ({ ...prev, [ad.id]: true }))}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Megaphone className="w-7 h-7 text-[#047857] dark:text-emerald-400" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold tracking-wider uppercase bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  <Tag size={10} /> {t('ads_sponsored', 'Sponsored')}
                </span>
                <span className="text-xs text-[#64748B] dark:text-slate-400 font-medium">
                  {ad.advertiser_name}
                </span>
                {ad.match_reason && (
                  <button
                    type="button"
                    onClick={() => setWhyOpenId((cur) => (cur === ad.id ? null : ad.id))}
                    aria-label={t('ads_why_this_ad', 'Why this ad?')}
                    className="inline-flex items-center gap-1 text-xs text-[#64748B] hover:text-[#047857] dark:text-slate-400 dark:hover:text-emerald-400 transition cursor-pointer"
                  >
                    <Info size={12} />
                    <span className="hidden md:inline">{t('ads_why_this_ad', 'Why this ad?')}</span>
                  </button>
                )}
              </div>
              <h4 className="text-sm sm:text-base font-bold text-[#0F172A] dark:text-white leading-snug">
                {ad.title}
              </h4>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-300 line-clamp-2 mt-0.5">
                {ad.description}
              </p>
              {whyOpenId === ad.id && (
                <p className="mt-1.5 text-xs text-[#047857] dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-lg inline-block">
                  {ad.match_reason}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end shrink-0">
            {visibleAds.length > 1 && (
              <div className="flex items-center gap-1 mr-1">
                <button
                  type="button"
                  aria-label="Previous sponsored ad"
                  onClick={() => setActiveIndex((idx) => (idx - 1 + visibleAds.length) % visibleAds.length)}
                  className="p-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="text-xs font-medium text-[#64748B] px-1">
                  {activeIndex + 1}/{visibleAds.length}
                </span>
                <button
                  type="button"
                  aria-label="Next sponsored ad"
                  onClick={() => setActiveIndex((idx) => (idx + 1) % visibleAds.length)}
                  className="p-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => handleAdClick(ad)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold shadow-2xs transition cursor-pointer"
            >
              <span>{ad.call_to_action || t('ads_learn_more', 'Learn More')}</span>
              <ExternalLink size={13} />
            </button>

            <Link
              to="/subscription/plans"
              title={t('ads_remove_ads_hint', 'Go ad-free with Pro')}
              className="text-xs font-medium text-[#64748B] hover:text-[#047857] dark:text-slate-400 dark:hover:text-emerald-400 underline whitespace-nowrap"
            >
              {t('ads_ad_free', 'Ad-Free?')}
            </Link>

            <button
              type="button"
              onClick={() => handleDismissAd(ad.id)}
              aria-label={t('ads_dismiss', 'Dismiss ad')}
              title={t('ads_dismiss', 'Dismiss ad')}
              className="p-1.5 rounded-lg text-[#64748B] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className={`space-y-4 ${className}`}>
      {visibleAds.map((ad) => {
        const resolvedImg = resolveMediaUrl(ad.image_url);
        const hasImageError = !resolvedImg || imgError[ad.id];
        return (
          <div
            key={ad.id}
            className="group relative rounded-2xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 p-4 shadow-xs hover:shadow-md transition-all duration-200 flex flex-col justify-between overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold tracking-wider uppercase bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                  <Tag size={10} /> {t('ads_sponsored', 'Sponsored')}
                </span>
                <span className="text-xs text-[#64748B] dark:text-slate-400 font-medium truncate">
                  {ad.advertiser_name}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link
                  to="/subscription/plans"
                  className="text-xs text-[#64748B] hover:text-[#047857] dark:hover:text-emerald-400 transition underline"
                >
                  {t('ads_ad_free', 'Ad-Free?')}
                </Link>
                <button
                  type="button"
                  onClick={() => handleDismissAd(ad.id)}
                  aria-label={t('ads_dismiss', 'Dismiss ad')}
                  className="text-[#64748B] hover:text-rose-600 cursor-pointer"
                >
                  <X size={13} />
                </button>
              </div>
            </div>

            <div className="relative w-full h-36 rounded-xl overflow-hidden bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 flex items-center justify-center mb-3">
              {!hasImageError ? (
                <img
                  src={resolvedImg}
                  alt={ad.title}
                  onError={() => setImgError((prev) => ({ ...prev, [ad.id]: true }))}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-[#047857] dark:text-emerald-400">
                  <Megaphone className="w-8 h-8 mb-1 opacity-80" />
                  <span className="text-xs font-semibold">{t('ads_verified_partner', 'Verified Agri Partner')}</span>
                </div>
              )}
            </div>

            <div className="flex-1 mb-3">
              <h4 className="text-sm font-bold text-[#0F172A] dark:text-white leading-tight mb-1">
                {ad.title}
              </h4>
              <p className="text-xs text-[#64748B] dark:text-slate-300 line-clamp-2">
                {ad.description}
              </p>
              {ad.match_reason && (
                <p className="text-[11px] text-[#047857] dark:text-emerald-300 mt-1.5 font-medium">
                  {ad.match_reason}
                </p>
              )}
            </div>

            <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
              <button
                type="button"
                onClick={() => handleAdClick(ad)}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white text-xs font-semibold shadow-2xs transition cursor-pointer"
              >
                <span>{ad.call_to_action || t('ads_explore_product', 'Explore Product')}</span>
                <ExternalLink size={12} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default SponsoredAds;
