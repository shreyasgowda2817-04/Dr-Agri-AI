import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEO_SITE_URL, NOINDEX_PATH_PREFIXES, isNoindexPath } from '../src/seo/seoConfig.js';
import { buildCanonicalUrl } from '../src/seo/canonical.js';
import { getLanguageAlternates } from '../src/seo/languageAlternates.js';
import { collectPublicSeoEntries } from './routesManifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(FRONTEND_DIR, 'public');
const DIST_DIR = path.join(FRONTEND_DIR, 'dist');

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSitemapXml(entries) {
  const indexable = entries.filter((e) => !e.noindex && !isNoindexPath(e.pathname));
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ];

  for (const entry of indexable) {
    const loc = buildCanonicalUrl(entry.pathname, SEO_SITE_URL);
    const alternates = entry.includeAlternates === false ? [] : getLanguageAlternates(entry.pathname);
    lines.push('  <url>');
    lines.push(`    <loc>${escapeXml(loc)}</loc>`);
    if (entry.lastmod) {
      lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
    }
    if (entry.changefreq) {
      lines.push(`    <changefreq>${escapeXml(entry.changefreq)}</changefreq>`);
    }
    if (entry.priority) {
      lines.push(`    <priority>${escapeXml(entry.priority)}</priority>`);
    }
    for (const alt of alternates) {
      lines.push(
        `    <xhtml:link rel="alternate" hreflang="${escapeXml(alt.hreflang)}" href="${escapeXml(alt.href)}" />`
      );
    }
    lines.push('  </url>');
  }

  lines.push('</urlset>');
  return lines.join('\n') + '\n';
}

export function buildRobotsTxt() {
  const indexingEnabled = String(process.env.SEO_ENABLE_INDEXING || 'true').toLowerCase() !== 'false';
  if (!indexingEnabled) {
    return ['User-agent: *', 'Disallow: /', ''].join('\n');
  }

  const lines = [
    'User-agent: *',
    'Allow: /',
    '',
    '# Block private authenticated dashboards, auth screens, transactional pages & APIs',
  ];

  const uniqueDisallows = Array.from(new Set(NOINDEX_PATH_PREFIXES)).sort();
  for (const p of uniqueDisallows) {
    lines.push(`Disallow: ${p}`);
  }
  lines.push('');
  lines.push(`Sitemap: ${SEO_SITE_URL}/sitemap.xml`);
  return lines.join('\n') + '\n';
}

export function runGenerateSitemap() {
  const entries = collectPublicSeoEntries();
  const sitemapXml = buildSitemapXml(entries);
  const robotsTxt = buildRobotsTxt();

  fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  fs.writeFileSync(path.join(PUBLIC_DIR, 'sitemap.xml'), sitemapXml, 'utf8');
  fs.writeFileSync(path.join(PUBLIC_DIR, 'robots.txt'), robotsTxt, 'utf8');

  if (fs.existsSync(DIST_DIR)) {
    fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf8');
    fs.writeFileSync(path.join(DIST_DIR, 'robots.txt'), robotsTxt, 'utf8');
  }

  console.log(
    `[SEO] Generated sitemap.xml (${entries.length} public URLs) and robots.txt for ${SEO_SITE_URL}`
  );
  return { count: entries.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runGenerateSitemap();
}
