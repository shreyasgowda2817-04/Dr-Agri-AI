import { GA4_MEASUREMENT_ID } from './seoConfig.js';
import { normalizeLangCode } from '../utils/languageUtils.js';

const CONSENT_STORAGE_KEY = 'dr_agri_analytics_consent';
const SENT_DEDUPE_CACHE = new Map();

let gaInitialized = false;
let gaLoadingPromise = null;

/**
 * Strips any PII, GPS coordinates, auth tokens, payment data, or private financial calculator values.
 */
export function sanitizeAnalyticsParams(params = {}) {
  if (!params || typeof params !== 'object') return {};
  const blockedSubstrings = [
    'email',
    'phone',
    'mobile',
    'password',
    'token',
    'latitude',
    'longitude',
    'address',
    'gps',
    'amount',
    'revenue',
    'profit',
    'income',
    'cost',
    'razorpay',
    'aadhaar',
    'pan',
    'bank',
  ];
  const blockedWordRe = /(?:^|[_-])(lat|lng|lon|otp)(?:$|[_-])/;
  const clean = {};
  for (const [k, v] of Object.entries(params)) {
    const lk = k.toLowerCase();
    if (blockedSubstrings.some((b) => lk.includes(b)) || blockedWordRe.test(lk)) continue;
    if (typeof v === 'string') {
      if (v.includes('@') || /\+?\d{10,}/.test(v)) continue;
      clean[k] = v.slice(0, 120);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      clean[k] = v;
    }
  }
  return clean;
}

export function getAnalyticsConsent() {
  if (typeof window === 'undefined') return 'unknown';
  try {
    const stored = window.localStorage?.getItem(CONSENT_STORAGE_KEY);
    if (stored === 'granted' || stored === 'denied') return stored;
  } catch {
    // ignore
  }
  return 'unknown';
}

export function setAnalyticsConsent(decision) {
  const normalized = decision === 'granted' ? 'granted' : 'denied';
  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.setItem(CONSENT_STORAGE_KEY, normalized);
    } catch {
      // ignore
    }
    if (window.gtag && GA4_MEASUREMENT_ID) {
      window.gtag('consent', 'update', {
        analytics_storage: normalized === 'granted' ? 'granted' : 'denied',
        ad_storage: 'denied',
      });
    }
    if (normalized === 'granted') {
      ensureGA4Loaded().catch(() => {});
    }
  }
  return normalized;
}

export async function ensureGA4Loaded() {
  if (typeof window === 'undefined' || !GA4_MEASUREMENT_ID) return false;
  if (getAnalyticsConsent() !== 'granted') return false;
  if (gaInitialized) return true;
  if (gaLoadingPromise) return gaLoadingPromise;

  gaLoadingPromise = new Promise((resolve) => {
    window.dataLayer = window.dataLayer || [];
    window.gtag =
      window.gtag ||
      function gtag() {
        window.dataLayer.push(arguments);
      };
    window.gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
    });
    window.gtag('js', new Date());
    window.gtag('config', GA4_MEASUREMENT_ID, {
      send_page_view: false,
      anonymize_ip: true,
    });

    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA4_MEASUREMENT_ID)}`;
    script.onload = () => {
      gaInitialized = true;
      resolve(true);
    };
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return gaLoadingPromise;
}

/**
 * Emits a deduplicated, privacy-safe GA4 event only when configured and consented.
 */
export function trackEvent(eventName, params = {}, { dedupeMs = 800 } = {}) {
  if (typeof window === 'undefined' || !GA4_MEASUREMENT_ID) return false;
  if (getAnalyticsConsent() !== 'granted') return false;

  const cleanParams = sanitizeAnalyticsParams(params);
  const sig = `${eventName}:${JSON.stringify(cleanParams)}`;
  const now = Date.now();
  const prevTs = SENT_DEDUPE_CACHE.get(sig);
  if (prevTs && now - prevTs < dedupeMs) {
    return false;
  }
  SENT_DEDUPE_CACHE.set(sig, now);

  ensureGA4Loaded()
    .then((ready) => {
      if (ready && typeof window.gtag === 'function') {
        window.gtag('event', eventName, cleanParams);
      }
    })
    .catch(() => {});
  return true;
}

export function trackPageView({ path, title, lang = 'en' }) {
  const cleanLang = normalizeLangCode(lang);
  return trackEvent(
    'page_view',
    {
      page_path: path || '/',
      page_title: title || 'Dr Agri AI',
      language: cleanLang,
    },
    { dedupeMs: 1200 }
  );
}

export const trackCalculatorUsed = (calculatorId, lang = 'en') =>
  trackEvent('calculator_used', { calculator_id: calculatorId, language: normalizeLangCode(lang) });

export const trackLanguageChanged = (toLang, source = 'ui') =>
  trackEvent('language_changed', { language: normalizeLangCode(toLang), source });

export const trackShareClick = (contentType, slug) =>
  trackEvent('share_click', { content_type: contentType, slug });

export const trackWeatherView = (city) =>
  trackEvent('weather_view', { hub: String(city || 'unknown').slice(0, 60) });

export const trackMarketPriceView = (state, commodity) =>
  trackEvent('market_price_view', {
    state: String(state || 'All').slice(0, 60),
    commodity: String(commodity || 'All').slice(0, 60),
  });
