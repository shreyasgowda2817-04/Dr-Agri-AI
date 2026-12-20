import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GOOGLE_SITE_VERIFICATION, SEO_BRAND } from '../src/seo/seoConfig.js';
import { buildHtmlMetadataTags, collectPublicSeoEntries } from './routesManifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(FRONTEND_DIR, 'dist');
const BASE_HTML_PATH = path.join(DIST_DIR, 'index.html');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSemanticPreRenderBody(entry) {
  const highlightsHtml = (entry.highlights || [])
    .slice(0, 6)
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('');

  const linksHtml = (entry.links || [])
    .slice(0, 12)
    .map((l) => `<a href="${escapeHtml(l.to)}" style="color:#096B50;font-weight:700;margin-right:16px">${escapeHtml(l.label)}</a>`)
    .join('');

  return [
    `<div data-prerendered-route="${escapeHtml(entry.pathname)}" style="background:#F7F9F4;color:#103D32;min-height:100vh;font-family:DM Sans,Inter,sans-serif">`,
    `<header style="background:#FFFFFF;border-bottom:1px solid #E2E8F0;padding:16px 24px">`,
    `<a href="/" style="font-weight:800;font-size:20px;color:#103D32;text-decoration:none">Dr Agri AI</a>`,
    `<nav aria-label="Primary" style="margin-top:8px">${linksHtml}</nav>`,
    `</header>`,
    `<main style="max-width:960px;margin:0 auto;padding:32px 24px">`,
    `<h1 style="font-size:32px;font-weight:800;margin-bottom:12px">${escapeHtml(entry.h1 || entry.title)}</h1>`,
    `<p style="font-size:16px;line-height:1.6;margin-bottom:16px">${escapeHtml(entry.description)}</p>`,
    highlightsHtml ? `<ul style="line-height:1.7">${highlightsHtml}</ul>` : '',
    `</main>`,
    `<footer style="padding:20px 24px;background:#111827;color:#D1D5DB;font-size:13px">`,
    `Dr Agri AI &middot; Founded by ${escapeHtml(SEO_BRAND.founder)} &middot; <a href="/privacy" style="color:#A7F3D0">Privacy Policy</a> &middot; <a href="/terms" style="color:#A7F3D0">Terms of Service</a>`,
    `</footer>`,
    `</div>`,
  ].join('');
}

function injectHeadAndRoot(baseHtml, entry) {
  const tags = buildHtmlMetadataTags(entry);
  let html = baseHtml;

  // Set accurate BCP-47 html lang attribute
  html = html.replace(/<html\s+lang="[^"]*"/i, `<html lang="${escapeHtml(tags.htmlLang)}"`);

  // Strip default SEO tags from base template so each route emits exact, non-duplicated metadata
  html = html.replace(/<title>[\s\S]*?<\/title>/i, '');
  html = html.replace(/<meta\s+name="description"[^>]*>/gi, '');
  html = html.replace(/<meta\s+name="robots"[^>]*>/gi, '');
  html = html.replace(/<meta\s+name="google-site-verification"[^>]*>/gi, '');
  html = html.replace(/<link\s+rel="canonical"[^>]*>/gi, '');
  html = html.replace(/<link\s+rel="alternate"[^>]*data-seo-hreflang="true"[^>]*>/gi, '');
  html = html.replace(/<meta\s+property="og:[^"]*"[^>]*>/gi, '');
  html = html.replace(/<meta\s+name="twitter:[^"]*"[^>]*>/gi, '');
  html = html.replace(/<script\s+type="application\/ld\+json"[^>]*data-seo-jsonld="true"[^>]*>[\s\S]*?<\/script>/gi, '');

  const ogImg = entry.ogImage || SEO_BRAND.defaultOgImage;
  const hreflangLinks = tags.alternates
    .map(
      (a) =>
        `    <link rel="alternate" hreflang="${escapeHtml(a.hreflang)}" href="${escapeHtml(a.href)}" data-seo-hreflang="true" />`
    )
    .join('\n');

  const jsonLdScripts = (entry.schemas || [])
    .filter(Boolean)
    .map(
      (schema) =>
        `    <script type="application/ld+json" data-seo-jsonld="true">${JSON.stringify(schema)}</script>`
    )
    .join('\n');

  const headBlock = [
    `    <title>${escapeHtml(entry.title)}</title>`,
    `    <meta name="description" content="${escapeHtml(entry.description)}" />`,
    `    <meta name="robots" content="${escapeHtml(tags.robots)}" />`,
    `    <meta name="google-site-verification" content="${escapeHtml(GOOGLE_SITE_VERIFICATION)}" />`,
    ...(entry.noindex ? [] : [`    <link rel="canonical" href="${escapeHtml(tags.canonicalUrl)}" />`]),
    hreflangLinks,
    `    <meta property="og:type" content="${escapeHtml(entry.ogType || 'website')}" />`,
    `    <meta property="og:site_name" content="${escapeHtml(SEO_BRAND.name)}" />`,
    `    <meta property="og:title" content="${escapeHtml(entry.title)}" />`,
    `    <meta property="og:description" content="${escapeHtml(entry.description)}" />`,
    `    <meta property="og:url" content="${escapeHtml(tags.canonicalUrl)}" />`,
    `    <meta property="og:image" content="${escapeHtml(ogImg)}" />`,
    `    <meta property="og:image:width" content="1200" />`,
    `    <meta property="og:image:height" content="630" />`,
    `    <meta property="og:locale" content="${escapeHtml(tags.ogLocale)}" />`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${escapeHtml(entry.title)}" />`,
    `    <meta name="twitter:description" content="${escapeHtml(entry.description)}" />`,
    `    <meta name="twitter:image" content="${escapeHtml(ogImg)}" />`,
    jsonLdScripts,
  ]
    .filter(Boolean)
    .join('\n');

  const charsetMatch = html.match(/<meta\s+charset="[^"]*"\s*\/?>/i);
  const viewportMatch = html.match(/<meta\s+name="viewport"[^>]*>/i);
  if (charsetMatch) html = html.replace(charsetMatch[0], '');
  if (viewportMatch) html = html.replace(viewportMatch[0], '');

  const preamble = [
    charsetMatch ? `    ${charsetMatch[0]}` : '    <meta charset="UTF-8" />',
    viewportMatch ? `    ${viewportMatch[0]}` : '    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0" />',
  ].join('\n');

  html = html.replace(/<head>/i, `<head>\n${preamble}\n${headBlock}`);
  const preBody = buildSemanticPreRenderBody(entry);
  html = html.replace(/<div\s+id="root">[\s\S]*?<\/div>/i, `<div id="root">${preBody}</div>`);
  return html;
}

export function runPrerender() {
  if (!fs.existsSync(BASE_HTML_PATH)) {
    throw new Error(`Missing built base HTML at ${BASE_HTML_PATH}. Run vite build first.`);
  }
  const baseHtml = fs.readFileSync(BASE_HTML_PATH, 'utf8');
  const entries = collectPublicSeoEntries();

  // Save clean SPA shell (_spa.html) for non-prerendered private/dynamic client routes with strict noindex
  const spaShellHtml = injectHeadAndRoot(baseHtml, {
    pathname: '/_spa',
    lang: 'en',
    noindex: true,
    includeAlternates: false,
    title: 'Dr Agri AI',
    description: 'Dr Agri AI Workspace',
    h1: 'Dr Agri AI Workspace',
    highlights: ['Loading workspace...'],
    links: [{ label: 'Home', to: '/' }],
    schemas: [],
  });
  fs.writeFileSync(path.join(DIST_DIR, '_spa.html'), spaShellHtml, 'utf8');

  for (const entry of entries) {
    const rendered = injectHeadAndRoot(baseHtml, entry);
    if (entry.pathname === '/') {
      fs.writeFileSync(BASE_HTML_PATH, rendered, 'utf8');
    } else {
      const relDir = entry.pathname.replace(/^\/+/, '');
      const outDir = path.join(DIST_DIR, relDir);
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'index.html'), rendered, 'utf8');
    }
  }

  // Generate genuine 404.html with noindex
  const notFoundEntry = {
    pathname: '/404',
    lang: 'en',
    noindex: true,
    includeAlternates: false,
    title: 'Page Not Found (404) | Dr Agri AI',
    description: 'The requested Dr Agri AI page could not be found.',
    h1: '404 — Page Not Found',
    highlights: ['Return to the Dr Agri AI homepage or explore Crop Library, Mandi Prices, or Farm Calculators.'],
    links: [
      { label: 'Home', to: '/' },
      { label: 'Crop Library', to: '/en/crop-library' },
      { label: 'Mandi Prices', to: '/en/mandi-prices' },
      { label: 'Farm Calculators', to: '/en/farm-calculators' },
    ],
    schemas: [],
  };
  const notFoundHtml = injectHeadAndRoot(baseHtml, notFoundEntry);
  fs.writeFileSync(path.join(DIST_DIR, '404.html'), notFoundHtml, 'utf8');

  console.log(`[SEO] Pre-rendered ${entries.length} public pages + 404.html into dist/`);
  return { count: entries.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runPrerender();
}
