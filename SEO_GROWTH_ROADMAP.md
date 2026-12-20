# Dr Agri AI — 90-Day Organic Search Growth Roadmap

**Start Target:** Immediately upon Vercel + Render production deployment  
**Primary Audience:** Kannada, Hindi, and English farmers across Karnataka and India

> Note: Every metric target below uses relative milestone checkpoints and real instrumentation inputs (Google Search Console & consent-gated GA4). Zero fabricated traffic, keyword volume, or ranking guarantees are included.

---

## Phase 1: Days 1–30 (Technical Indexing, Search Console Baseline & Core Hubs)

1. **Deploy & Verify:** Push SEO build pipeline, confirm Vercel serves pre-rendered static HTML on `/` and localized `/en`, `/kn`, `/hi` routes, verify real HTTP `404` on nonexistent URLs, and verify `X-Robots-Tag: noindex, nofollow` on `/api/*` and private workspaces.
2. **Search Console Registration:** Submit `https://dragri-ai.vercel.app/sitemap.xml`, verify canonical selection matches preferred clean URLs across English, Kannada, and Hindi, and fix any reported crawl errors or mobile usability flags immediately.
3. **Consent-Gated Telemetry (Optional):** Configure `VITE_SEO_GA4_ID` if telemetry is desired; monitor `organic_landing`, `language_changed`, `calculator_used`, and `sign_up` conversion paths without collecting personal farm or financial values.
4. **Core Web Vitals Check:** Run PageSpeed Insights / Lighthouse against deployed URLs (`/`, `/kn/crop-library/rice-blast`, `/en/farm-calculators`) and tune chunk splitting if needed (`Scan` / `CartesianChart` lazy chunks).

---

## Phase 2: Days 31–60 (Karnataka Crop Depth, Kannada Localization Review & Live Data Polish)

1. **KVK / Agronomist Review Expansion:** Route existing Extension Desk articles (`tomato`, `rice-blast`, `ragi-blast`, `chilli-leaf-curl`, `arecanut-koleroga`, `coconut-bud-rot`, `onion-purple-blotch`) through local agronomists via CMS review workflow (`Agricultural verification -> Published`) and log reviewer names honestly.
2. **Expand Priority Crop Coverage:** Add thoroughly sourced guides in CMS/Crop Library for Cotton, Groundnut, Coffee, Sugarcane, Maize, Banana, Mango, and Turmeric (EN + KN + HI), publishing only after institutional reference verification.
3. **Evaluate Mandi Indexability Quality:** Inspect Search Console index coverage on `/en/mandi-prices/karnataka/*`; expand curated commodity/district hubs only for APMC markets with consistent daily Agmarknet arrivals (`data_freshness = live`).
4. **Kannada Field Readability Pass:** Gather qualitative feedback from Karnataka growers on rural Kannada wording and Kanglish search cues (without creating duplicate pages).

---

## Phase 3: Days 61–90 (Seasonal Advisories, Backlinks & Conversion Optimization)

1. **Measure Real Search Performance:** Export top 50 impressions/queries from Google Search Console; identify high-impression, low-CTR pages and refine `<title>` and `<meta name="description">` clarity based strictly on observed query patterns.
2. **Pre-Monsoon & Kharif Content Timing:** Publish timely pest/weather readiness advisories in CMS (`Article` + `noindex`-until-verified workflow) aligned with South-West Monsoon onset and Rabi transitions.
3. **Community & Institutional Outreach:** Share verified free Farm Calculators and Crop Knowledge Centre resources with Karnataka FPOs, agricultural student groups, and KVK extension educators to earn genuine editorial links without paid link schemes.
4. **PWA & Auth Funnel Audit:** Compare organic landing to scan conversion (`post_auth_redirect` completion) across desktop and slow-network mobile Android browsers.
