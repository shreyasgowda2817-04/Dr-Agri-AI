import { PUBLIC_ROUTE_METADATA } from '../src/seo/routeMetadata.js';
import { SEO_BRAND, SEO_SITE_URL, SUPPORTED_SEO_LANGS } from '../src/seo/seoConfig.js';
import { buildCanonicalUrl, buildLocalizedPath } from '../src/seo/canonical.js';
import { getLanguageAlternates, toHtmlLangAttribute, toOgLocale } from '../src/seo/languageAlternates.js';
import {
  buildOrganizationSchema,
  buildWebSiteSchema,
  buildSoftwareApplicationSchema,
  buildWebPageSchema,
  buildArticleSchema,
  buildBreadcrumbSchema,
} from '../src/seo/structuredData.js';
import { getPublishedCropLibraryArticles } from '../src/data/cropLibraryData.js';

const SECTION_SLUGS = [
  'crop-disease-detection',
  'plant-disease-identification',
  'farm-weather',
  'mandi-prices',
  'ask-an-agronomist',
  'farm-calculators',
  'crop-library',
  'government-schemes',
  'farm-management',
  'agriculture-ai-assistant',
];

const CURATED_MANDI_SUBROUTES = [
  { path: '/mandi-prices/karnataka', title: 'Karnataka Today Mandi Prices & APMC Rates | Dr Agri AI', h1: 'Karnataka APMC Mandi Prices' },
  { path: '/mandi-prices/karnataka/tomato', title: 'Today Tomato Mandi Price in Karnataka | Dr Agri AI', h1: 'Tomato Mandi Prices in Karnataka' },
  { path: '/mandi-prices/karnataka/onion', title: 'Today Onion Mandi Price in Karnataka | Dr Agri AI', h1: 'Onion Mandi Prices in Karnataka' },
  { path: '/mandi-prices/karnataka/ragi', title: 'Today Ragi Mandi Price in Karnataka | Dr Agri AI', h1: 'Ragi Mandi Prices in Karnataka' },
];

export function collectPublicSeoEntries() {
  const entries = [];
  const cropArticles = getPublishedCropLibraryArticles();

  // 1. Root homepage '/'
  const homeRoot = PUBLIC_ROUTE_METADATA.home.root || PUBLIC_ROUTE_METADATA.home.en;
  entries.push({
    pathname: '/',
    lang: 'en',
    title: homeRoot.title,
    description: homeRoot.description,
    h1: homeRoot.h1,
    ogImage: homeRoot.ogImage,
    ogType: 'website',
    priority: '1.0',
    changefreq: 'daily',
    lastmod: '2026-12-20',
    highlights: [
      'Screen tomato, paddy, ragi, chilli, and horticultural crops by clear leaf photos.',
      'Check Karnataka & Indian APMC mandi prices with transparent arrival dates.',
      'Review agricultural weather spray windows and consult verified agronomists in EN, ಕನ್ನಡ, and हिंदी.',
    ],
    links: [
      { label: 'Crop Disease Detection', to: '/en/crop-disease-detection' },
      { label: 'Crop Knowledge Centre', to: '/en/crop-library' },
      { label: 'Today Mandi Prices', to: '/en/mandi-prices' },
      { label: 'Farm Weather Forecast', to: '/en/farm-weather' },
      { label: 'Free Farm Calculators', to: '/en/farm-calculators' },
      { label: 'Ask an Agronomist', to: '/en/ask-an-agronomist' },
      { label: 'Government Schemes', to: '/en/government-schemes' },
      { label: 'Interactive Demo', to: '/demo' },
    ],
    schemas: [
      buildOrganizationSchema(),
      buildWebSiteSchema({ lang: 'en' }),
      buildSoftwareApplicationSchema({ lang: 'en', url: `${SEO_SITE_URL}/`, description: homeRoot.description }),
    ],
  });

  // 2. Localized homepages (/en, /kn, /hi) & all localized feature hubs
  for (const lang of SUPPORTED_SEO_LANGS) {
    const locHomeMeta = PUBLIC_ROUTE_METADATA.home[lang] || homeRoot;
    entries.push({
      pathname: `/${lang}`,
      lang,
      title: locHomeMeta.title,
      description: locHomeMeta.description,
      h1: locHomeMeta.h1,
      ogImage: locHomeMeta.ogImage,
      ogType: 'website',
      priority: '0.9',
      changefreq: 'daily',
      lastmod: '2026-12-20',
      highlights: [
        locHomeMeta.description,
        'Supports English, ಕನ್ನಡ (Kannada), and हिंदी (Hindi) agricultural guidance.',
      ],
      links: SECTION_SLUGS.map((s) => ({
        label: PUBLIC_ROUTE_METADATA[s]?.[lang]?.h1 || s,
        to: buildLocalizedPath(lang, `/${s}`),
      })),
      schemas: [
        buildOrganizationSchema(),
        buildWebSiteSchema({ lang }),
        buildWebPageSchema({
          title: locHomeMeta.title,
          description: locHomeMeta.description,
          url: buildCanonicalUrl(`/${lang}`),
          lang,
          image: locHomeMeta.ogImage,
          dateModified: '2026-12-20',
        }),
      ],
    });

    for (const slug of SECTION_SLUGS) {
      const routePath = buildLocalizedPath(lang, `/${slug}`);
      const meta = PUBLIC_ROUTE_METADATA[slug]?.[lang] || PUBLIC_ROUTE_METADATA[slug]?.en;
      const crumbs = [
        { name: 'Home', url: `/${lang}` },
        { name: meta.h1, url: routePath },
      ];
      entries.push({
        pathname: routePath,
        lang,
        title: meta.title,
        description: meta.description,
        h1: meta.h1,
        ogImage: meta.ogImage,
        ogType: 'website',
        priority: slug === 'crop-library' || slug === 'mandi-prices' ? '0.9' : '0.8',
        changefreq: slug === 'mandi-prices' || slug === 'farm-weather' ? 'daily' : 'weekly',
        lastmod: '2026-12-20',
        highlights: [meta.description],
        links: [
          { label: 'Home', to: `/${lang}` },
          { label: 'Crop Library', to: buildLocalizedPath(lang, '/crop-library') },
          { label: 'Farm Calculators', to: buildLocalizedPath(lang, '/farm-calculators') },
          { label: 'Mandi Prices', to: buildLocalizedPath(lang, '/mandi-prices') },
        ],
        schemas: [
          buildWebPageSchema({
            title: meta.title,
            description: meta.description,
            url: buildCanonicalUrl(routePath),
            lang,
            image: meta.ogImage,
            dateModified: '2026-12-20',
          }),
          buildBreadcrumbSchema(crumbs),
        ],
      });
    }

    // 3. Localized Crop Library Articles
    for (const article of cropArticles) {
      const artPath = buildLocalizedPath(lang, `/crop-library/${article.slug}`);
      const artHeading = article.diseaseName[lang] || article.diseaseName.en;
      const artDesc = article.metaDescription[lang] || article.metaDescription.en;
      const artTitle = `${artHeading} | Dr Agri AI`;
      entries.push({
        pathname: artPath,
        lang,
        title: artTitle,
        description: artDesc,
        h1: artHeading,
        ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
        ogType: 'article',
        priority: '0.8',
        changefreq: 'weekly',
        lastmod: article.updatedAt || '2026-12-20',
        highlights: [
          ...(article.symptoms[lang] || article.symptoms.en),
          ...(article.preventiveInfo[lang] || article.preventiveInfo.en),
        ],
        links: [
          { label: 'Crop Knowledge Centre', to: buildLocalizedPath(lang, '/crop-library') },
          ...article.relatedSlugs.map((rs) => ({
            label: rs.replace(/-/g, ' '),
            to: buildLocalizedPath(lang, `/crop-library/${rs}`),
          })),
        ],
        schemas: [
          buildArticleSchema({
            title: artHeading,
            description: artDesc,
            url: buildCanonicalUrl(artPath),
            lang,
            datePublished: article.publishedAt,
            dateModified: article.updatedAt,
            citations: article.references,
          }),
          buildBreadcrumbSchema([
            { name: 'Home', url: `/${lang}` },
            { name: 'Crop Library', url: buildLocalizedPath(lang, '/crop-library') },
            { name: artHeading, url: artPath },
          ]),
        ],
      });
    }
  }

  // 4. English Mandi discovery hubs
  for (const m of CURATED_MANDI_SUBROUTES) {
    const mPath = `/en${m.path}`;
    entries.push({
      pathname: mPath,
      lang: 'en',
      title: m.title,
      description: PUBLIC_ROUTE_METADATA['mandi-prices'].en.description,
      h1: m.h1,
      ogImage: `${SEO_SITE_URL}/images/og/og-market.png`,
      ogType: 'website',
      priority: '0.7',
      changefreq: 'daily',
      lastmod: '2026-12-20',
      includeAlternates: false,
      highlights: [
        'Verified AGMARKNET / APMC market arrivals, minimum, maximum, and modal rates per quintal.',
      ],
      links: [
        { label: 'All India Mandi Prices', to: '/en/mandi-prices' },
        { label: 'Farm Calculators', to: '/en/farm-calculators' },
      ],
      schemas: [
        buildWebPageSchema({
          title: m.title,
          description: PUBLIC_ROUTE_METADATA['mandi-prices'].en.description,
          url: buildCanonicalUrl(mPath),
          lang: 'en',
          dateModified: '2026-12-20',
        }),
      ],
    });
  }

  // 5. Public utility/policy routes (/demo, /privacy, /terms)
  for (const simple of ['demo', 'privacy', 'terms']) {
    const sMeta = PUBLIC_ROUTE_METADATA[simple].en;
    entries.push({
      pathname: `/${simple}`,
      lang: 'en',
      title: sMeta.title,
      description: sMeta.description,
      h1: sMeta.h1,
      ogImage: sMeta.ogImage || SEO_BRAND.defaultOgImage,
      ogType: 'website',
      priority: simple === 'demo' ? '0.7' : '0.4',
      changefreq: 'monthly',
      lastmod: '2026-12-20',
      includeAlternates: false,
      highlights: [sMeta.description],
      links: [
        { label: 'Dr Agri AI Home', to: '/' },
        { label: 'Crop Library', to: '/en/crop-library' },
      ],
      schemas: [
        buildWebPageSchema({
          title: sMeta.title,
          description: sMeta.description,
          url: buildCanonicalUrl(`/${simple}`),
          lang: 'en',
          dateModified: '2026-12-20',
        }),
      ],
    });
  }

  return entries;
}

export function buildHtmlMetadataTags(entry) {
  const canonicalUrl = buildCanonicalUrl(entry.pathname);
  const htmlLang = toHtmlLangAttribute(entry.lang);
  const ogLocale = toOgLocale(entry.lang);
  const alternates =
    entry.noindex || entry.includeAlternates === false
      ? []
      : getLanguageAlternates(entry.pathname);

  return {
    canonicalUrl,
    htmlLang,
    ogLocale,
    alternates,
    robots: entry.noindex
      ? 'noindex, nofollow'
      : 'index, follow, max-image-preview:large, max-snippet:-1',
  };
}
