import { SEO_BRAND, SEO_SITE_URL } from './seoConfig.js';
import { toHtmlLangAttribute } from './languageAlternates.js';

export function buildOrganizationSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SEO_BRAND.name,
    legalName: SEO_BRAND.legalName,
    url: `${SEO_SITE_URL}/`,
    logo: {
      '@type': 'ImageObject',
      url: SEO_BRAND.logoUrl,
      width: 192,
      height: 192,
    },
    founder: {
      '@type': 'Person',
      name: SEO_BRAND.founder,
    },
    areaServed: {
      '@type': 'Country',
      name: SEO_BRAND.country,
    },
    contactPoint: [
      {
        '@type': 'ContactPoint',
        contactType: 'customer support',
        email: SEO_BRAND.contactEmail,
        availableLanguage: ['English', 'Kannada', 'Hindi'],
      },
    ],
    sameAs: [SEO_BRAND.githubUrl],
  };
}

export function buildWebSiteSchema({ lang = 'en', inLanguage } = {}) {
  const bcp47 = inLanguage || toHtmlLangAttribute(lang);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SEO_BRAND.name,
    url: `${SEO_SITE_URL}/`,
    inLanguage: bcp47,
    publisher: {
      '@type': 'Organization',
      name: SEO_BRAND.name,
    },
  };
}

export function buildSoftwareApplicationSchema({ lang = 'en', url = `${SEO_SITE_URL}/`, description } = {}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SEO_BRAND.name,
    operatingSystem: 'Web, Android PWA, iOS PWA',
    applicationCategory: 'BusinessApplication',
    url,
    inLanguage: toHtmlLangAttribute(lang),
    description:
      description ||
      'Agricultural crop disease leaf photo screening, Agmarknet mandi price discovery, farm weather guidance, and agronomist consultation.',
    creator: {
      '@type': 'Person',
      name: SEO_BRAND.founder,
    },
  };
}

export function buildWebPageSchema({
  title,
  description,
  url,
  lang = 'en',
  dateModified,
  image,
}) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: title,
    description,
    url,
    inLanguage: toHtmlLangAttribute(lang),
    isPartOf: {
      '@type': 'WebSite',
      name: SEO_BRAND.name,
      url: `${SEO_SITE_URL}/`,
    },
  };
  if (dateModified) schema.dateModified = dateModified;
  if (image) {
    schema.primaryImageOfPage = {
      '@type': 'ImageObject',
      url: image,
    };
  }
  return schema;
}

export function buildBreadcrumbSchema(items = []) {
  const cleanItems = Array.isArray(items)
    ? items.filter((item) => item && item.name && item.url)
    : [];
  if (cleanItems.length === 0) return null;

  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: cleanItems.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url.startsWith('http') ? item.url : `${SEO_SITE_URL}${item.url.startsWith('/') ? '' : '/'}${item.url}`,
    })),
  };
}

export function buildFAQSchema(faqs = []) {
  const validFaqs = Array.isArray(faqs)
    ? faqs.filter((f) => f && f.question && f.answer)
    : [];
  if (validFaqs.length === 0) return null;

  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: validFaqs.map((faq) => ({
      '@type': 'Question',
      name: String(faq.question).trim(),
      acceptedAnswer: {
        '@type': 'Answer',
        text: String(faq.answer).trim(),
      },
    })),
  };
}

export function buildArticleSchema({
  title,
  description,
  url,
  lang = 'en',
  datePublished = '2026-12-20',
  dateModified = '2026-12-20',
  authorName = 'Dr Agri AI Agricultural Desk',
  image = SEO_BRAND.defaultOgImage,
  citations = [],
}) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: title,
    description,
    mainEntityOfPage: url,
    inLanguage: toHtmlLangAttribute(lang),
    datePublished,
    dateModified,
    image: {
      '@type': 'ImageObject',
      url: image,
      width: 1200,
      height: 630,
    },
    author: {
      '@type': 'Organization',
      name: authorName,
    },
    publisher: {
      '@type': 'Organization',
      name: SEO_BRAND.name,
      logo: {
        '@type': 'ImageObject',
        url: SEO_BRAND.logoUrl,
      },
    },
  };
  if (Array.isArray(citations) && citations.length > 0) {
    schema.citation = citations
      .filter((c) => c && c.title)
      .map((c) => (c.url ? `${c.title} (${c.url})` : c.title));
  }
  return schema;
}
