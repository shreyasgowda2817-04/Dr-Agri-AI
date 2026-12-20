# Dr Agri AI — Agricultural Content Verification & Editorial Policy

**Effective Date:** 2026-12-20  
**Applies To:** All public articles in `CropLibraryHub`, `CropArticlePage`, CMS articles (`backend/app/api/routes/cms.py`), AI scan explanations, and farmer advisories.

---

## 1. Core Accuracy & Safety Guardrails

1. **No Unverified Chemical Dosages:** Dr Agri AI public crop guides MUST NOT invent synthetic pesticide dosages, brand names, banned formulations, or withholding periods. Growers are always directed to consult a qualified local agronomist or Krishi Vigyan Kendra (KVK) and verify official product labels.
2. **Preliminary AI Screening Disclaimer:** Automated leaf-photo results provide preliminary visual pattern screening only and explicitly disclose uncertainty rather than claiming definitive pathological diagnosis.
3. **Authoritative Source Grounding:** Clinical symptom descriptions, environmental triggers, and non-chemical cultural practices are grounded strictly in recognized Indian and international extension institutions:
   - ICAR — Indian Institute of Horticultural Research (IIHR Bengaluru)
   - University of Agricultural Sciences (UAS Bengaluru & UAS Dharwad)
   - International Rice Research Institute (IRRI Rice Knowledge Bank)
   - ICAR — Indian Institute of Rice Research (RKMP)
   - ICAR — Central Plantation Crops Research Institute (CPCRI Kasaragod)
   - ICAR — Directorate of Onion and Garlic Research (DOGR Pune)
   - Tamil Nadu Agricultural University (TNAU Agritech Portal)
   - Karnataka Agriculture Department (`raitamitra.karnataka.gov.in`)
4. **Honest Review Labels:** Articles not individually signed off by an independent external agronomist are labeled honestly as `"Community Extension Reference — Agricultural Desk"`. Never claim expert peer review unless recorded in `reviewer_name`.

---

## 2. Editorial Review Workflow (CMS Enforced)

Every CMS article follows these controlled editorial lifecycle stages:
1. **`Draft`** — Initial authoring (`is_published = false`, `indexing_status = "noindex"`). Excluded from `/articles`, `/by-slug/{slug}`, and `sitemap.xml`.
2. **`Agricultural verification`** — Cross-checking symptoms, lookalikes, and extension references (`noindex`).
3. **`Editorial review`** — Reviewing Kannada, Hindi, and English clarity for rural readability (`noindex`).
4. **`Approved`** — Ready for scheduling or publishing.
5. **`Published`** — Publicly accessible (`is_published = true`), emitted with real `published_at`, `updated_at`, citations, and `index` status.
6. **`Updated`** — Seasonal revision updating `updated_at` and changelog accuracy.
7. **`Archived`** — Retired content (`review_status = "Archived"`), automatically excluded from public lookup (`404`) and sitemaps.
