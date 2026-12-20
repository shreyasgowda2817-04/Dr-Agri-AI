# Dr Agri AI — SEO & Production Deployment Guide

**Production Frontend (Vercel):** `https://dragri-ai.vercel.app`  
**Production Backend (Render):** `https://dr-agri-ai.onrender.com`

---

## 1. Required & Optional Environment Variables

### Frontend (Vercel Project Settings)
- `VITE_SITE_URL="https://dragri-ai.vercel.app"`
- `VITE_API_URL="https://dr-agri-ai.onrender.com/api/v1"`
- `VITE_BACKEND_URL="https://dr-agri-ai.onrender.com"`
- `VITE_SEO_GOOGLE_VERIFICATION="CuACPC2CKmaDwKrrc2vUgJcB0sz8ATDRN1B4sVD9AGg"`
- `SEO_ENABLE_INDEXING="true"` *(Set `"false"` on non-production staging builds if you want `Disallow: /` in `robots.txt`.)*
- `VITE_SEO_GA4_ID=""` *(Optional Google Analytics 4 ID `G-...`; analytics remains strictly dormant until set AND visitor explicitly clicks Accept in the consent banner.)*

### Backend (Render Environment Variables)
- Existing required keys (`MONGODB_URL`, `SECRET_KEY`, `GEMINI_API_KEY`, `DATA_GOV_API_KEY`, `RAZORPAY_*`, `CLOUDINARY_*`, `GOOGLE_*`, `FRONTEND_URL`).
- Optional informational SEO parity vars (`SEO_SITE_URL`, `SEO_GOOGLE_VERIFICATION`, `SEO_GA4_ID`, `SEO_ENABLE_INDEXING`).

---

## 2. Build & Verification Commands

### Root Monorepo Vercel Build
- Root `package.json` runs:
  `npm --prefix frontend install && npm --prefix frontend run build && rm -rf dist && cp -r frontend/dist dist`
- Inside `frontend/`, `npm run build` automatically executes:
  1. `vite build`
  2. `node seo/generateSitemap.mjs` (updates `sitemap.xml` & `robots.txt`)
  3. `node seo/prerender.mjs` (generates 77 pre-rendered public HTML files + `404.html`)
  4. `node seo/validate.mjs` (`seo:audit` — fails build on duplicate titles, missing canonicals, invalid JSON-LD, or private URL leakage)

### Local Pre-Deploy Checks
```bash
# Backend tests (120 pytest cases)
cd backend && ./env/bin/python -m pytest -q

# Frontend SEO + Calculator + Public Route tests + full regression suite
cd frontend && npm run test:seo && npm test

# Lint check
cd frontend && npm run lint

# Full production build + SEO audit
cd frontend && npm run build
```

---

## 3. Google Search Console Verification & Sitemap Submission

1. Verify `CuACPC2CKmaDwKrrc2vUgJcB0sz8ATDRN1B4sVD9AGg` HTML `<meta name="google-site-verification" ...>` tag is active on `https://dragri-ai.vercel.app/` (already embedded in pre-rendered HTML and `<SEO />`).
2. Confirm property verification in [Google Search Console](https://search.google.com/search-console).
3. Submit sitemap URL:
   `https://dragri-ai.vercel.app/sitemap.xml`
4. Inspect live sample URLs with Search Console **URL Inspection Tool**:
   - `https://dragri-ai.vercel.app/`
   - `https://dragri-ai.vercel.app/kn/crop-library/rice-blast`
   - `https://dragri-ai.vercel.app/en/farm-calculators`
   - `https://dragri-ai.vercel.app/nonexistent-check` (confirm HTTP 404 + `noindex`).
5. Monitor Core Web Vitals (`INP`, `LCP`, `CLS`) and crawl coverage weekly; inspect `robots.txt` (`https://dragri-ai.vercel.app/robots.txt`) to verify `/login`, `/dashboard`, `/admin`, and `/api/` remain disallowed.

---

## 4. Safe Git Commit, Push & Rollback Procedure

```bash
# Review modified and untracked SEO files carefully
git status

# Stage carefully (never commit backend/.env or secrets!)
git add frontend backend vercel.json .env.example *.md

# Commit & deploy via normal Git/CI workflow
git commit -m "feat(seo): multilingual pre-rendered public hubs, crop library, calculators & audit"
git push origin main

# Instant rollback if ever needed (creates revert commit without rewriting history)
git revert HEAD
```
