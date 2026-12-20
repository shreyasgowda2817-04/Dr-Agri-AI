import { describe, it, expect, beforeEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SEO from '../seo/SEO.jsx';
import {
  normalizePath,
  buildCanonicalUrl,
  splitLocalePath,
  buildLocalizedPath,
} from '../seo/canonical.js';
import { getLanguageAlternates, toHtmlLangAttribute } from '../seo/languageAlternates.js';
import { isNoindexPath, SEO_SITE_URL } from '../seo/seoConfig.js';
import {
  buildOrganizationSchema,
  buildBreadcrumbSchema,
  buildFAQSchema,
} from '../seo/structuredData.js';
import {
  sanitizeAnalyticsParams,
  trackEvent,
  setAnalyticsConsent,
} from '../seo/analytics.js';
import { buildSitemapXml, buildRobotsTxt } from '../../seo/generateSitemap.mjs';
import { collectPublicSeoEntries } from '../../seo/routesManifest.mjs';

describe('Centralized SEO Architecture & Guardrails', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.title = '';
    localStorage.clear();
  });

  it('normalizes canonical paths to clean lowercase without trailing slash', () => {
    expect(normalizePath('/EN/Crop-Library/Tomato/')).toBe('/en/crop-library/tomato');
    expect(normalizePath('/')).toBe('/');
    expect(buildCanonicalUrl('/en/Crop-Library/?utm_source=test')).toBe(
      `${SEO_SITE_URL}/en/crop-library`
    );
    expect(splitLocalePath('/kn/farm-calculators')).toEqual({
      lang: 'kn',
      baseSlug: '/farm-calculators',
      isLocalized: true,
    });
    expect(buildLocalizedPath('hi', '/mandi-prices')).toBe('/hi/mandi-prices');
  });

  it('generates reciprocal hreflang alternates including x-default', () => {
    const alternates = getLanguageAlternates('/kn/crop-library/rice-blast');
    const hreflangs = alternates.map((a) => a.hreflang);
    expect(hreflangs).toEqual(['en-IN', 'kn-IN', 'hi-IN', 'x-default']);
    expect(alternates.find((a) => a.hreflang === 'kn-IN')?.href).toBe(
      `${SEO_SITE_URL}/kn/crop-library/rice-blast`
    );
    expect(alternates.find((a) => a.hreflang === 'x-default')?.href).toBe(
      `${SEO_SITE_URL}/en/crop-library/rice-blast`
    );
    expect(toHtmlLangAttribute('kn')).toBe('kn-IN');
    expect(toHtmlLangAttribute('hi')).toBe('hi-IN');
  });

  it('enforces noindex on private, auth, checkout, and shared report paths', () => {
    [
      '/login',
      '/register',
      '/forgot-password',
      '/reset-password',
      '/dashboard',
      '/scan',
      '/crops',
      '/finance',
      '/marketplace',
      '/admin/users',
      '/deliveries/active',
      '/report/abc-123',
      '/track/ORD-99',
      '/settings/profile',
    ].forEach((p) => {
      expect(isNoindexPath(p)).toBe(true);
    });

    ['/en/crop-library', '/kn/farm-calculators', '/hi/mandi-prices', '/'].forEach((p) => {
      expect(isNoindexPath(p)).toBe(false);
    });
  });

  it('SEO component renders clean single canonical, verification tag, html[lang], and non-duplicating JSON-LD', () => {
    const { rerender } = render(
      <MemoryRouter>
        <SEO
          title="Ragi Blast Guide | Dr Agri AI"
          description="Understand Ragi leaf and neck blast symptoms in Kannada and English."
          pathname="/kn/crop-library/ragi-blast"
          lang="kn"
          jsonLd={[
            buildOrganizationSchema(),
            buildBreadcrumbSchema([
              { name: 'Home', url: '/kn' },
              { name: 'Crop Library', url: '/kn/crop-library' },
            ]),
            buildFAQSchema([{ question: 'What causes Ragi blast?', answer: 'Fungus Pyricularia grisea.' }]),
          ]}
        />
      </MemoryRouter>
    );

    expect(document.title).toBe('Ragi Blast Guide | Dr Agri AI');
    expect(document.documentElement.lang).toBe('kn-IN');
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      `${SEO_SITE_URL}/kn/crop-library/ragi-blast`
    );
    expect(document.head.querySelectorAll('link[data-seo-hreflang="true"]').length).toBe(4);
    expect(document.head.querySelectorAll('script[data-seo-jsonld="true"]').length).toBe(3);

    // Rerender to a noindex page -> canonical must be removed & robots updated to noindex, nofollow
    rerender(
      <MemoryRouter>
        <SEO title="Login | Dr Agri AI" pathname="/login" noindex nofollow />
      </MemoryRouter>
    );
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'noindex, nofollow'
    );
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
    cleanup();
  });

  it('strips sensitive PII/GPS/financial params and blocks analytics without consent', () => {
    const scrubbed = sanitizeAnalyticsParams({
      calculator_id: 'profit',
      language: 'kn',
      email: 'farmer@example.com',
      phone: '+919876543210',
      latitude: 13.08,
      net_profit: 45000,
      otp: '123456',
    });
    expect(scrubbed).toEqual({ calculator_id: 'profit', language: 'kn' });

    setAnalyticsConsent('denied');
    expect(trackEvent('calculator_used', { calculator_id: 'land' })).toBe(false);
  });

  it('builds valid sitemap.xml and robots.txt excluding private and auth routes', () => {
    const entries = collectPublicSeoEntries();
    expect(entries.length).toBeGreaterThan(30);

    const xml = buildSitemapXml(entries);
    expect(xml).toContain('https://dragri-ai.vercel.app/en/crop-library/tomato-early-blight');
    expect(xml).toContain('https://dragri-ai.vercel.app/kn/farm-calculators');
    expect(xml).not.toContain('https://dragri-ai.vercel.app/login');
    expect(xml).not.toContain('https://dragri-ai.vercel.app/dashboard');
    expect(xml).not.toContain('https://dragri-ai.vercel.app/admin');

    const robots = buildRobotsTxt();
    expect(robots).toContain('Disallow: /login');
    expect(robots).toContain('Disallow: /admin');
    expect(robots).toContain('Disallow: /api/');
    expect(robots).toContain('Sitemap: https://dragri-ai.vercel.app/sitemap.xml');
  });
});
