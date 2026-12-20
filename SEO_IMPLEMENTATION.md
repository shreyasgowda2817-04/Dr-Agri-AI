# Dr Agri AI — Technical SEO Implementation Reference

**Updated:** 2026-12-20  
**Production URL:** `https://dragri-ai.vercel.app`

---

## 1. Architecture Overview

### Frontend Centralized SEO System (`frontend/src/seo/`)
| Module | Responsibility |
| :--- | :--- |
| `seoConfig.js` | Centralized site URL (`VITE_SITE_URL`), brand metadata, EN/KN/HI locale descriptors, GSC verification token (`VITE_SEO_GOOGLE_VERIFICATION` fallback preserving `CuACPC2CKmaDwKrrc2vUgJcB0sz8ATDRN1B4sVD9AGg`), GA4 ID (`VITE_SEO_GA4_ID`), and `NOINDEX_PATH_PREFIXES`. |
| `canonical.js` | Lowercase URL normalization (`normalizePath`), trailing-slash cleanup, canonical generation (`buildCanonicalUrl`), and locale splitting (`splitLocalePath`, `buildLocalizedPath`). |
| `languageAlternates.js` | Reciprocal `en-IN`, `kn-IN`, `hi-IN`, and `x-default` link builders (`getLanguageAlternates`, `toHtmlLangAttribute`, `toOgLocale`). |
| `structuredData.js` | Schema.org JSON-LD builders (`Organization`, `WebSite`, `SoftwareApplication`, `WebPage`, `Article`, `BreadcrumbList`, `FAQPage`) with zero fabricated ratings, prices, or office addresses. |
| `routeMetadata.js` | Unique titles, descriptions, headings, and Open Graph image selections across English, Kannada, and Hindi routes. |
| `SEO.jsx` | Declarative React 19 head synchronizer managing title, description, robots, canonical, alternates, OG/Twitter tags, `html[lang]`, and deterministic non-duplicating JSON-LD scripts. |
| `Breadcrumbs.jsx` | Accessible semantic HTML5 `<nav aria-label="Breadcrumb"><ol>` component matching `BreadcrumbList` structured data. |
| `analytics.js` | Consent-gated GA4 loader (`setAnalyticsConsent`, `getAnalyticsConsent`, `ensureGA4Loaded`) with strict PII/GPS/financial param stripping (`sanitizeAnalyticsParams`) and StrictMode deduplication (`trackEvent`). |

---

## 2. Public Multilingual Route Architecture

- **Root & Localized Hubs:** `/`, `/en`, `/kn`, `/hi`
- **Public Feature Pages (`/en|kn|hi`):**
  - `crop-disease-detection`
  - `plant-disease-identification`
  - `farm-weather`
  - `mandi-prices` (plus `/:stateSlug` and `/:stateSlug/:commoditySlug`)
  - `ask-an-agronomist`
  - `farm-calculators`
  - `crop-library` (plus `/:slug`)
  - `government-schemes` (and legacy `/schemes`)
  - `farm-management`
  - `agriculture-ai-assistant`
- **Static Policy & Demo Routes:** `/demo`, `/privacy`, `/terms`
- **Catch-All & Static 404:** `/404`, `*`, and build-time `dist/404.html` (`noindex, nofollow`).
- **Private / Auth / Transactional Noindex Guards:** `/login`, `/register`, `/forgot-password`, `/reset-password`, `/onboarding`, `/dashboard`, `/scan`, `/crops`, `/prices`, `/agronomy`, `/marketplace`, `/consult`, `/support`, `/finance`, `/settings/*`, `/admin/*`, `/deliveries/*`, `/report/*`, `/track/*`.

---

## 3. Pre-Rendering, Sitemaps & Asset Optimization

- **Build Pipeline (`frontend/package.json`):** `vite build && node seo/generateSitemap.mjs && node seo/prerender.mjs && node seo/validate.mjs`
- **Generated Pre-Rendered Output:** `77` public route HTML snapshots inside `dist/<route>/index.html`, plus root `dist/index.html` and `dist/404.html`, replicated into root `/dist/` by root `npm run build`.
- **WebP & Social Media Optimization:**
  - `public/logo-192.webp` (`6,418` bytes vs `1.12 MB` original PNG for UI logo rendering)
  - `public/dr_agri_banner.webp` (`74,120` bytes vs `837 KB` original PNG)
  - `public/dashboard-banner.webp` (`125,404` bytes vs `923 KB` original JPG)
  - `public/images/og/*.png` (`1200×630` Open Graph cards for default, disease, market, calculators, weather).

---

## 4. Backend CMS & Security Headers Extensions

- **MongoDB / Pydantic (`backend/app/models/mongo_models.py`, `backend/app/api/routes/cms.py`):**
  - Backward-compatible SEO fields on `MongoArticle` (`slug`, `language`, `translation_group`, `meta_title`, `meta_description`, `canonical_url`, `og_image_url`, `alt_text`, `crop_name`, `disease_name`, `symptoms`, `causes`, `preventive_info`, `expert_guidance`, `reference_urls`, `related_slugs`, `author_name`, `reviewer_name`, `review_status`, `indexing_status`, `published_at`).
  - Public endpoints: `GET /api/v1/cms/articles/by-slug/{slug}` (never exposes drafts or archived entries; 404 otherwise) and `GET /api/v1/cms/articles/seo-feed`.
- **HTTP Headers (`backend/app/main.py`, `vercel.json`, `frontend/vercel.json`):**
  - Backend sends `X-Robots-Tag: noindex, nofollow` on API responses and includes `googletagmanager.com` / `google-analytics.com` in CSP.
  - Vercel config enables `cleanUrls: true`, removes unconditional wildcard `/(.*) -> /index.html` soft-404 rewrite, scopes SPA rewrites strictly to known dynamic paths, sets immutable cache on `/assets/*`, and attaches `X-Robots-Tag: noindex, nofollow` on `/api/*` and private app routes.
