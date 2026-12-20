import React, { useEffect } from 'react';
import {
  GOOGLE_SITE_VERIFICATION,
  SEO_BRAND,
  SEO_LANGUAGES,
  isNoindexPath,
} from './seoConfig.js';
import { buildCanonicalUrl, normalizePath } from './canonical.js';
import { getLanguageAlternates, toHtmlLangAttribute, toOgLocale } from './languageAlternates.js';
import { trackPageView } from './analytics.js';
import { normalizeAppUiLang } from '../utils/languageUtils.js';

function upsertMeta(selector, attrs, content) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(selector);
  if (!content) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    document.head.appendChild(el);
  }
  el.setAttribute('content', String(content));
}

function upsertLink(rel, href, extra = {}) {
  if (typeof document === 'undefined') return;
  const selectorParts = [`link[rel="${rel}"]`];
  Object.entries(extra).forEach(([k, v]) => selectorParts.push(`[${k}="${v}"]`));
  const selector = selectorParts.join('');
  let el = document.head.querySelector(selector);
  if (!href) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    Object.entries(extra).forEach(([k, v]) => el.setAttribute(k, v));
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

/**
 * Centralized React SEO head manager (Zero third-party peer dependency conflicts with React 19).
 * Updates document.title, meta description, robots, canonical, reciprocal hreflang links, OG/Twitter tags,
 * HTML[lang], and deterministic Schema.org JSON-LD blocks cleanly without duplicates across SPA navigation.
 */
const SEO = ({
  title,
  description,
  pathname = typeof window !== 'undefined' ? window.location.pathname : '/',
  lang = 'en',
  noindex = false,
  nofollow = false,
  ogImage = SEO_BRAND.defaultOgImage,
  ogType = 'website',
  includeAlternates = true,
  xDefaultPath = null,
  jsonLd = [],
  trackView = true,
}) => {
  const uiLang = normalizeAppUiLang(lang);
  const cleanPath = normalizePath(pathname);
  const computedNoindex = Boolean(noindex || isNoindexPath(cleanPath));
  const robotsValue = computedNoindex
    ? `noindex, ${nofollow ? 'nofollow' : 'follow'}`
    : 'index, follow, max-image-preview:large, max-snippet:-1';
  const canonicalUrl = buildCanonicalUrl(cleanPath);
  const htmlLang = toHtmlLangAttribute(uiLang);
  const ogLocale = toOgLocale(uiLang);
  const alternates = computedNoindex
    ? []
    : getLanguageAlternates(cleanPath, { includeAlternates, xDefaultPath });
  const pageTitle = title || `${SEO_BRAND.name} | Crop Disease Detection & Smart Farming`;
  const pageDesc =
    description ||
    'Identify possible crop diseases from leaf photos, check agricultural market prices, explore weather forecasts and connect with agricultural experts.';

  useEffect(() => {
    if (typeof document === 'undefined') return;

    document.title = pageTitle;
    if (document.documentElement) {
      document.documentElement.setAttribute('lang', htmlLang);
    }

    upsertMeta('meta[name="description"]', { name: 'description' }, pageDesc);
    upsertMeta('meta[name="robots"]', { name: 'robots' }, robotsValue);
    upsertMeta(
      'meta[name="google-site-verification"]',
      { name: 'google-site-verification' },
      GOOGLE_SITE_VERIFICATION
    );

    // Open Graph & WhatsApp preview metadata
    upsertMeta('meta[property="og:type"]', { property: 'og:type' }, ogType);
    upsertMeta('meta[property="og:site_name"]', { property: 'og:site_name' }, SEO_BRAND.name);
    upsertMeta('meta[property="og:title"]', { property: 'og:title' }, pageTitle);
    upsertMeta('meta[property="og:description"]', { property: 'og:description' }, pageDesc);
    upsertMeta('meta[property="og:url"]', { property: 'og:url' }, canonicalUrl);
    upsertMeta('meta[property="og:image"]', { property: 'og:image' }, ogImage || SEO_BRAND.defaultOgImage);
    upsertMeta('meta[property="og:image:width"]', { property: 'og:image:width' }, '1200');
    upsertMeta('meta[property="og:image:height"]', { property: 'og:image:height' }, '630');
    upsertMeta('meta[property="og:locale"]', { property: 'og:locale' }, ogLocale);

    // Twitter/X metadata
    upsertMeta('meta[name="twitter:card"]', { name: 'twitter:card' }, 'summary_large_image');
    upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title' }, pageTitle);
    upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description' }, pageDesc);
    upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image' }, ogImage || SEO_BRAND.defaultOgImage);

    // Self-referencing canonical
    upsertLink('canonical', computedNoindex ? '' : canonicalUrl);

    // Clear prior dynamic hreflang links before writing exact alternates for this route
    document.head.querySelectorAll('link[rel="alternate"][data-seo-hreflang="true"]').forEach((n) => n.remove());
    alternates.forEach((alt) => {
      const link = document.createElement('link');
      link.setAttribute('rel', 'alternate');
      link.setAttribute('hreflang', alt.hreflang);
      link.setAttribute('href', alt.href);
      link.setAttribute('data-seo-hreflang', 'true');
      document.head.appendChild(link);
    });

    // Clear prior alternate og:locale tags cleanly
    document.head.querySelectorAll('meta[property="og:locale:alternate"][data-seo-locale="true"]').forEach((n) => n.remove());
    Object.values(SEO_LANGUAGES).forEach((loc) => {
      if (loc.ogLocale !== ogLocale) {
        const meta = document.createElement('meta');
        meta.setAttribute('property', 'og:locale:alternate');
        meta.setAttribute('content', loc.ogLocale);
        meta.setAttribute('data-seo-locale', 'true');
        document.head.appendChild(meta);
      }
    });

    // Inject deterministic JSON-LD structured data blocks
    document.head.querySelectorAll('script[type="application/ld+json"][data-seo-jsonld="true"]').forEach((n) => n.remove());
    const schemas = (Array.isArray(jsonLd) ? jsonLd : [jsonLd]).filter(Boolean);
    schemas.forEach((schema) => {
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute('data-seo-jsonld', 'true');
      script.textContent = JSON.stringify(schema);
      document.head.appendChild(script);
    });

    if (trackView && !computedNoindex) {
      trackPageView({ path: cleanPath, title: pageTitle, lang: uiLang });
    }
  }, [
    pageTitle,
    pageDesc,
    robotsValue,
    canonicalUrl,
    ogImage,
    ogType,
    ogLocale,
    htmlLang,
    computedNoindex,
    cleanPath,
    uiLang,
    trackView,
    JSON.stringify(alternates),
    JSON.stringify(jsonLd),
  ]);

  return null;
};

export default SEO;
