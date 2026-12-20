import { SEO_SITE_URL, SUPPORTED_SEO_LANGS } from './seoConfig.js';

/**
 * Normalizes any pathname into clean lowercase canonical format with no trailing slash (except root '/').
 */
export function normalizePath(rawPath = '/') {
  const raw = String(rawPath || '/').split('#')[0].split('?')[0].trim();
  let clean = raw.toLowerCase();
  if (!clean.startsWith('/')) {
    clean = `/${clean}`;
  }
  clean = clean.replace(/\/{2,}/g, '/');
  if (clean.length > 1 && clean.endsWith('/')) {
    clean = clean.slice(0, -1);
  }
  return clean || '/';
}

/**
 * Builds an absolute self-referencing canonical URL on the production domain.
 */
export function buildCanonicalUrl(pathname = '/', baseUrl = SEO_SITE_URL) {
  const origin = String(baseUrl || SEO_SITE_URL).replace(/\/+$/, '');
  const clean = normalizePath(pathname);
  return clean === '/' ? `${origin}/` : `${origin}${clean}`;
}

/**
 * Extracts locale prefix ('en' | 'kn' | 'hi') if present on a public URL, plus the unprefixed slug.
 */
export function splitLocalePath(pathname = '/') {
  const clean = normalizePath(pathname);
  const segments = clean.split('/').filter(Boolean);
  if (segments.length > 0 && SUPPORTED_SEO_LANGS.includes(segments[0])) {
    const lang = segments[0];
    const rest = segments.slice(1).join('/');
    return {
      lang,
      baseSlug: rest ? `/${rest}` : '/',
      isLocalized: true,
    };
  }
  return {
    lang: null,
    baseSlug: clean,
    isLocalized: false,
  };
}

/**
 * Resolves a localized route path cleanly.
 */
export function buildLocalizedPath(lang = 'en', baseSlug = '/') {
  const code = SUPPORTED_SEO_LANGS.includes(lang) ? lang : 'en';
  const cleanBase = normalizePath(baseSlug);
  if (cleanBase === '/') {
    return `/${code}`;
  }
  return `/${code}${cleanBase}`;
}
