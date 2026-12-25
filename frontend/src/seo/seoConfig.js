/**
 * Centralized SEO & Brand Configuration for Dr Agri AI.
 * Keeps canonical URLs, supported locales, GSC verification, and GA4 config in one place.
 */

const normalizeSiteUrl = (raw) => {
  const url = String(raw || 'https://dragri-ai.vercel.app').trim();
  return url.replace(/\/+$/, '');
};

export const SEO_SITE_URL = normalizeSiteUrl(
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_SITE_URL
    ? import.meta.env.VITE_SITE_URL
    : typeof process !== 'undefined' && process.env?.VITE_SITE_URL
      ? process.env.VITE_SITE_URL
      : 'https://dragri-ai.vercel.app'
);

export const SEO_BRAND = {
  name: 'Dr Agri AI',
  legalName: 'Dr Agri AI',
  founder: 'Shreyas Gowda HG',
  country: 'India',
  defaultLocale: 'en-IN',
  contactEmail: 'support@dragri.ai',
  githubUrl: 'https://github.com/shreyasgowda2817-04/Dr-Agri-AI',
  defaultOgImage: `${SEO_SITE_URL}/images/og/og-default.png`,
  logoUrl: `${SEO_SITE_URL}/icons/icon-512x512.png?v=2`,
};

export const SEO_LANGUAGES = {
  en: {
    code: 'en',
    hreflang: 'en-IN',
    ogLocale: 'en_IN',
    name: 'English',
    nativeName: 'English',
  },
  kn: {
    code: 'kn',
    hreflang: 'kn-IN',
    ogLocale: 'kn_IN',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
  },
  hi: {
    code: 'hi',
    hreflang: 'hi-IN',
    ogLocale: 'hi_IN',
    name: 'Hindi',
    nativeName: 'हिंदी',
  },
};

export const SUPPORTED_SEO_LANGS = ['en', 'kn', 'hi'];

export const GOOGLE_SITE_VERIFICATION =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SEO_GOOGLE_VERIFICATION) ||
  (typeof process !== 'undefined' && process.env?.VITE_SEO_GOOGLE_VERIFICATION) ||
  'CuACPC2CKmaDwKrrc2vUgJcB0sz8ATDRN1B4sVD9AGg';

export const GA4_MEASUREMENT_ID = String(
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SEO_GA4_ID) ||
    (typeof process !== 'undefined' && process.env?.VITE_SEO_GA4_ID) ||
    ''
).trim();

/**
 * Private / authenticated / transactional / non-indexable route prefixes.
 */
export const NOINDEX_PATH_PREFIXES = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/onboarding',
  '/dashboard',
  '/scan',
  '/scan-history',
  '/reports',
  '/report/',
  '/crops',
  '/calendar',
  '/crop-manager',
  '/farm-manager',
  '/farms',
  '/weather',
  '/prices',
  '/agronomy',
  '/consult',
  '/support',
  '/marketplace',
  '/order-success',
  '/orders',
  '/track',
  '/tracking',
  '/notifications',
  '/settings',
  '/finance',
  '/community',
  '/schemes-auth',
  '/drones',
  '/soil',
  '/b2b',
  '/inventory',
  '/admin',
  '/deliveries',
  '/expert-dashboard',
  '/mlops',
  '/cms',
  '/advertiser',
  '/api/',
];

export function isNoindexPath(pathname = '/') {
  const clean = String(pathname || '/').toLowerCase().split('?')[0];
  return NOINDEX_PATH_PREFIXES.some((prefix) =>
    prefix.endsWith('/')
      ? clean.startsWith(prefix)
      : clean === prefix || clean.startsWith(`${prefix}/`)
  );
}
