# Dr Agri AI — Technical SEO Audit Report (Baseline)

**Audit Date:** 2026-12-20  
**Project:** Dr Agri AI (`https://dragri-ai.vercel.app`)  
**Founder & Developer:** Shreyas Gowda HG  
**Stack:** React 19 + Vite 8 + Tailwind CSS v4 + Redux Toolkit + React Router 7 (Frontend on Vercel) · FastAPI + MongoDB (Backend on Render)

---

## 1. Baseline Verification Snapshot (Pre-Implementation)

- **Git Status Preserved:** Uncommitted developer work on `main` (`backend/app/services/forecasting.py`, `backend/tests/test_commodity_market.py`, `frontend/src/__tests__/CommodityMarket.test.jsx`, `frontend/src/utils/commodityTaxonomy.js`) verified intact.
- **Backend Baseline (`pytest`):** `119 passed` (`5.63s`, `./env/bin/python -m pytest -q`).
- **Frontend Unit Baseline (`vitest`):** `29 test files passed (29)`, `151 tests passed (151)` (`6.37s`).
- **Frontend Production Build (`vite build`):** Succeeded in `445ms` (`dist/` generated; warning for >500 kB chunk `index-CD_CVtbo.js` at `571.33 kB` and `Scan-DvxFZxrG.js` at `479.55 kB`).

---

## 2. Prioritized Technical SEO Audit Findings

### Critical Issues
1. **Empty Initial HTML / No Pre-rendering (`frontend/index.html`):**
   - `index.html` serves only `<div id="root"></div>`, blocking Googlebot / non-JS crawlers and social link preview scrapers (WhatsApp, X, Facebook) from reading page titles, descriptions, headings, H1s, or internal links.
   - `Home.jsx` renders `"Loading Dr Agri AI..."` spinner while auth initializes (`isInitializing || authLoading`), compounding indexing delays.
2. **Invalid `sitemap.xml` & Incomplete `robots.txt` (`frontend/public/`):**
   - Hardcoded `sitemap.xml` includes private/auth routes (`/login`, `/register`, `/scan`, `/marketplace`, `/agronomy`, `/consult`) and omits public localized pages (`/en/...`, `/kn/...`, `/hi/...`), crop guides, calculators, and public schemes.
   - `robots.txt` lacks disallow rules for `/login`, `/register`, `/forgot-password`, `/reset-password`, `/dashboard`, `/onboarding`, `/mlops`, `/cms`, `/advertiser`, `/finance`, `/crops`, `/notifications`, `/order-success`, `/tracking`, and `/api/`.
3. **Soft-404 on All Unknown URLs (`vercel.json`, `frontend/vercel.json`, `App.jsx`):**
   - Both `vercel.json` files rewrite `"/(.*)" -> "/index.html"` unconditionally, and `App.jsx` lacks a `*` 404 route. Invalid URLs return HTTP `200 OK` with the home shell instead of HTTP `404 Not Found` + `<meta name="robots" content="noindex, nofollow" />`.

### High-Priority Issues
4. **No Centralized SEO System or Localized URLs (`en`, `kn`, `hi`):**
   - Public pages lack canonical tags, `hreflang` alternates (`en-IN`, `kn-IN`, `hi-IN`, `x-default`), Open Graph tags, Twitter/X cards, breadcrumb trails, and Schema.org JSON-LD (`Organization`, `WebSite`, `SoftwareApplication`, `WebPage`, `Article`, `FAQPage`, `BreadcrumbList`).
   - Only `/`, `/demo`, `/privacy`, `/terms`, `/schemes` exist publicly; disease detection, weather, market prices, agronomist Q&A, calculators, and crop knowledge articles are gated behind `/login` or missing.
5. **Render-Blocking Checkout Script & Unoptimized Hero/Logo Images:**
   - `frontend/index.html` loads `https://checkout.razorpay.com/v1/checkout.js` synchronously in `<head>` instead of lazily or `defer`/`async`.
   - `frontend/public/logo.png` (`1.12 MB`), `dashboard-banner.jpg` (`923 KB`), and `dr_agri_banner.png` (`837 KB`) are uncompressed PNG/JPGs; `AppLogo.jsx` loads `/logo.png` (`1.12 MB`) for a 40×40px UI icon!
   - Missing `Noto Sans Devanagari` font declaration for crisp Hindi rendering alongside `DM Sans`, `Inter`, and `Noto Sans Kannada`.
6. **Public/Auth Navigation Bugs:**
   - `Footer.jsx` contains four `<a href="#">` placeholder social links, is hidden on mobile (`hidden md:block`), and points public visitors to auth-gated routes (`/scan`, `/dashboard`, `/inventory`).
   - `PublicSchemes.jsx` misses direct `/schemes/` catalog fallback when CMS schemes are empty.
   - `Home.jsx` H1 reads generic `"The Software for Modern Agriculture."` rather than search-aligned `"Identify Crop Diseases from a Leaf Photo"`, and footer note states `"Initiated for Shreyas Gowda HG"` rather than `"Founded by Shreyas Gowda HG"`.

### Medium-Priority Issues
7. **CMS Lacks SEO & Editorial Verification Metadata (`backend/app/models/mongo_models.py`, `cms.py`, `CMS.jsx`):**
   - `MongoArticle` lacks `slug`, `language`, `translation_group`, `meta_title`, `meta_description`, `canonical_url`, `alt_text`, `crop_name`, `disease_name`, `symptoms`, `causes`, `preventive_info`, `expert_guidance`, `reference_urls`, `reviewer_name`, `review_status`, and editorial publishing gates.
8. **Backend CSP & Bot Indexing Hygiene (`backend/app/main.py`):**
   - Backend CSP header omits GA4/TagManager domains when enabled via `VITE_SEO_GA4_ID`, and API endpoints do not explicitly send `X-Robots-Tag: noindex, nofollow`.
9. **No Consent-Gated Privacy-Safe Analytics:**
   - No `VITE_SEO_GA4_ID` analytics pipeline with PII stripping, strictMode deduplication, or user consent controls.

### Low-Priority Issues
10. **Missing Multi-Language Agricultural Calculators & Local Weather Hubs:**
    - Farmers searching for Karnataka acre/gunta conversions (`1 acre = 40 guntas = 43,560 sq ft = 4,046.8564 sq m`), yield/profit calculators, or district mandi/weather info currently lack indexable, zero-login tools.

---

## 3. Planned Remediation Mapping
- Centralized `frontend/src/seo/*` architecture (Canonicals, `hreflang`, Schema.org JSON-LD, Breadcrumbs, Consent-Gated GA4)
- Pillow-generated WebP assets (`logo-192.webp`, `dr_agri_banner.webp`) + `1200×630` Open Graph cards (`public/images/og/*.png`)
- Public EN/KN/HI landing pages, 12 verified Farm Calculators, verified Karnataka/Indian Crop Library (ICAR/UAS/TNAU/IRRI grounded), public Mandi Prices (MongoDB Agmarknet backed, `noindex` when empty), and public Farm Weather (`/weather/forecast`)
- Extended backward-compatible CMS (`MongoArticle` + `/cms/articles/by-slug/{slug}` + review workflow)
- Build-time SSG pre-rendering (`frontend/seo/prerender.mjs`), sitemap/robots generator (`frontend/seo/generateSitemap.mjs`), automated audit CLI (`frontend/seo/validate.mjs`), real HTTP 404 handling (`404.html` + `vercel.json`), and full Vitest + Pytest + non-JS HTML tests.
