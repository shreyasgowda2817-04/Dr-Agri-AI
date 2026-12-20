import { SEO_LANGUAGES, SEO_SITE_URL, SUPPORTED_SEO_LANGS } from './seoConfig.js';
import { buildCanonicalUrl, buildLocalizedPath, normalizePath, splitLocalePath } from './canonical.js';

/**
 * Builds reciprocal hreflang alternates for multilingual public routes.
 * Includes en-IN, kn-IN, hi-IN and x-default pointing to clean English or root.
 */
export function getLanguageAlternates(pathname = '/', { includeAlternates = true, xDefaultPath = null } = {}) {
  const clean = normalizePath(pathname);
  if (!includeAlternates) {
    return [];
  }

  const { isLocalized, baseSlug } = splitLocalePath(clean);

  // Shared root homepage has alternates to /, /en, /kn, /hi
  if (clean === '/' || (isLocalized && baseSlug === '/')) {
    const alternates = SUPPORTED_SEO_LANGS.map((code) => ({
      lang: code,
      hreflang: SEO_LANGUAGES[code].hreflang,
      href: buildCanonicalUrl(code === 'en' ? '/en' : `/${code}`, SEO_SITE_URL),
    }));
    alternates.push({
      lang: 'x-default',
      hreflang: 'x-default',
      href: buildCanonicalUrl(xDefaultPath || '/', SEO_SITE_URL),
    });
    return alternates;
  }

  // Localized section routes (/en/..., /kn/..., /hi/...)
  if (isLocalized) {
    const alternates = SUPPORTED_SEO_LANGS.map((code) => ({
      lang: code,
      hreflang: SEO_LANGUAGES[code].hreflang,
      href: buildCanonicalUrl(buildLocalizedPath(code, baseSlug), SEO_SITE_URL),
    }));
    alternates.push({
      lang: 'x-default',
      hreflang: 'x-default',
      href: buildCanonicalUrl(xDefaultPath || buildLocalizedPath('en', baseSlug), SEO_SITE_URL),
    });
    return alternates;
  }

  // Single-language public routes (e.g. /privacy, /terms, /demo)
  return [
    {
      lang: 'en',
      hreflang: SEO_LANGUAGES.en.hreflang,
      href: buildCanonicalUrl(clean, SEO_SITE_URL),
    },
    {
      lang: 'x-default',
      hreflang: 'x-default',
      href: buildCanonicalUrl(clean, SEO_SITE_URL),
    },
  ];
}

export function toHtmlLangAttribute(lang = 'en') {
  const code = SUPPORTED_SEO_LANGS.includes(lang) ? lang : 'en';
  return SEO_LANGUAGES[code].hreflang;
}

export function toOgLocale(lang = 'en') {
  const code = SUPPORTED_SEO_LANGS.includes(lang) ? lang : 'en';
  return SEO_LANGUAGES[code].ogLocale;
}
