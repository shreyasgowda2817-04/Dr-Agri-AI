import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectPublicSeoEntries } from './routesManifest.mjs';
import { NOINDEX_PATH_PREFIXES } from '../src/seo/seoConfig.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');

function runAudit() {
  const errors = [];
  const entries = collectPublicSeoEntries();

  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist/ directory missing. Run npm run build before seo:audit.');
  }

  // 1. Validate sitemap.xml
  const sitemapPath = path.join(DIST_DIR, 'sitemap.xml');
  if (!fs.existsSync(sitemapPath)) {
    errors.push('Missing dist/sitemap.xml');
  } else {
    const xml = fs.readFileSync(sitemapPath, 'utf8');
    if (!xml.includes('https://dragri-ai.vercel.app/')) {
      errors.push('sitemap.xml missing production URL');
    }
    if (xml.includes('localhost') || xml.includes('127.0.0.1')) {
      errors.push('sitemap.xml contains localhost URL');
    }
    for (const priv of NOINDEX_PATH_PREFIXES) {
      const target = `https://dragri-ai.vercel.app${priv}`;
      if (xml.includes(`<loc>${target}</loc>`)) {
        errors.push(`Private/auth URL leaked into sitemap.xml: ${target}`);
      }
    }
  }

  // 2. Validate robots.txt
  const robotsPath = path.join(DIST_DIR, 'robots.txt');
  if (!fs.existsSync(robotsPath)) {
    errors.push('Missing dist/robots.txt');
  } else {
    const rtxt = fs.readFileSync(robotsPath, 'utf8');
    if (!rtxt.includes('Disallow: /login') || !rtxt.includes('Disallow: /dashboard')) {
      errors.push('robots.txt missing critical private route Disallow directives');
    }
    if (!rtxt.includes('Sitemap: https://dragri-ai.vercel.app/sitemap.xml')) {
      errors.push('robots.txt missing Sitemap URL');
    }
  }

  // 3. Validate every pre-rendered public HTML file & 404.html
  const titlesSeen = new Map();
  for (const entry of entries) {
    const htmlFile =
      entry.pathname === '/'
        ? path.join(DIST_DIR, 'index.html')
        : path.join(DIST_DIR, entry.pathname.replace(/^\/+/, ''), 'index.html');

    if (!fs.existsSync(htmlFile)) {
      errors.push(`Missing pre-rendered HTML for ${entry.pathname}: ${htmlFile}`);
      continue;
    }

    const html = fs.readFileSync(htmlFile, 'utf8');
    const titleMatches = html.match(/<title>([^<]+)<\/title>/gi) || [];
    if (titleMatches.length !== 1) {
      errors.push(`${entry.pathname} must have exactly 1 <title> tag (found ${titleMatches.length})`);
    } else {
      const t = titleMatches[0];
      if (titlesSeen.has(t)) {
        errors.push(`Duplicate <title> "${t}" on ${entry.pathname} and ${titlesSeen.get(t)}`);
      }
      titlesSeen.set(t, entry.pathname);
    }

    if (!/<meta\s+name="description"\s+content="[^"]{20,}"/i.test(html)) {
      errors.push(`${entry.pathname} missing meaningful meta description`);
    }
    if (!/<link\s+rel="canonical"\s+href="https:\/\/dragri-ai\.vercel\.app/i.test(html)) {
      errors.push(`${entry.pathname} missing self-referencing production canonical`);
    }
    const h1Count = (html.match(/<h1[\s>]/gi) || []).length;
    if (h1Count !== 1) {
      errors.push(`${entry.pathname} must contain exactly 1 <h1> (found ${h1Count})`);
    }
    if (!html.includes('name="google-site-verification"')) {
      errors.push(`${entry.pathname} missing google-site-verification meta tag`);
    }

    // Parse all embedded JSON-LD blocks
    const jsonLdRegex = /<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = jsonLdRegex.exec(html)) !== null) {
      try {
        JSON.parse(m[1]);
      } catch (e) {
        errors.push(`${entry.pathname} has invalid JSON-LD block: ${e.message}`);
      }
    }
  }

  // 4. Validate 404.html & _spa.html both have noindex & no canonical
  const notFoundPath = path.join(DIST_DIR, '404.html');
  if (!fs.existsSync(notFoundPath)) {
    errors.push('Missing dist/404.html');
  } else {
    const nf = fs.readFileSync(notFoundPath, 'utf8');
    if (!nf.includes('content="noindex, nofollow"')) {
      errors.push('404.html must include noindex, nofollow');
    }
    if (/<link\s+rel="canonical"/i.test(nf)) {
      errors.push('404.html must not emit an indexable canonical link');
    }
  }

  const spaPath = path.join(DIST_DIR, '_spa.html');
  if (!fs.existsSync(spaPath)) {
    errors.push('Missing dist/_spa.html SPA shell');
  } else {
    const spa = fs.readFileSync(spaPath, 'utf8');
    if (!spa.includes('content="noindex, nofollow"')) {
      errors.push('_spa.html must include noindex, nofollow');
    }
    if (/<link\s+rel="canonical"/i.test(spa)) {
      errors.push('_spa.html must not emit an indexable canonical link');
    }
  }

  if (errors.length > 0) {
    console.error('[SEO AUDIT FAILED]', errors);
    process.exit(1);
  }
  console.log(`[SEO AUDIT PASSED] Verified ${entries.length} pre-rendered pages, sitemap.xml, robots.txt, JSON-LD & 404.html`);
}

runAudit();
