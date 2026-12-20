# Dr Agri AI — Organic Search & Multilingual Keyword Strategy

**Date:** 2026-12-20  
**Target Regions:** Karnataka (primary regional depth) and India-wide agricultural belts  
**Target Languages:** English (`en-IN`), Kannada (`kn-IN`), Hindi (`hi-IN`), plus natural Kanglish query alignment inside relevant FAQs & knowledge guides.

> **Truthfulness & Measurement Note:** This document distinguishes **Observed Extension Themes / Proposed Search Phrases** from **Verified Search Performance**. Zero keyword search volumes, competition scores, traffic forecasts, or SERP rank promises have been invented. Real impression/click volumes should be read directly from Google Search Console once indexing accumulates.

---

## 1. Search Intent Pillars & Mapped Destination URLs

| Search Intent Category | Proposed Farmer Queries | Destination Public Page |
| :--- | :--- | :--- |
| **Leaf Photo Crop Screening** | crop disease detection, identify plant disease from leaf photo, leaf disease scanner, why are tomato leaves curling, brown spots on leaves | `/en/crop-disease-detection`, `/en/plant-disease-identification`, `/kn/crop-disease-detection`, `/hi/crop-disease-detection` |
| **Kannada Regional Problems** | ಬೆಳೆ ರೋಗ ಪತ್ತೆ, ಎಲೆಯ ಫೋಟೋದಿಂದ ರೋಗ ಪತ್ತೆ, ಟೊಮೆಟೊ ಎಲೆ ಮುದುಡುವ ರೋಗ, ಭತ್ತದ ಬೆಂಕಿ ರೋಗ, ರಾಗಿ ಬೆಳೆಯ ರೋಗಗಳು, ಅಡಿಕೆ ಕೊಳೆ ರೋಗ, ತೆಂಗಿನ ಸುಳಿ ಕೊಳೆ | `/kn`, `/kn/crop-library`, `/kn/crop-library/tomato-leaf-curl`, `/kn/crop-library/rice-blast`, `/kn/crop-library/ragi-blast`, `/kn/crop-library/arecanut-koleroga` |
| **Hindi Agricultural Searches** | फसल रोग पहचान, पत्ते की फोटो से बीमारी पहचानें, टमाटर के पत्ते पीले क्यों होते हैं, मिर्च के पत्ते क्यों मुड़ते हैं, आज का मंडी भाव | `/hi`, `/hi/crop-disease-detection`, `/hi/crop-library`, `/hi/mandi-prices` |
| **Kanglish Natural Synonyms** | `tomato yele mududu roga`, `bhattada benki roga`, `ragi bele roga`, `adike koleroga`, `bele roga patte` | Embedded naturally inside local-name labels and searchable index of Crop Library pages (no duplicate doorway pages). |
| **APMC & Mandi Rates** | today tomato price Karnataka, Kolar tomato rate, onion mandi price Karnataka, today ragi rate, Karnataka mandi bhav | `/en/mandi-prices`, `/en/mandi-prices/karnataka`, `/en/mandi-prices/karnataka/tomato`, `/kn/mandi-prices` |
| **Spray Weather & Rain** | Doddaballapur rain forecast, Karnataka agricultural weather, safe spraying window today | `/en/farm-weather`, `/kn/farm-weather`, `/hi/farm-weather` |
| **Indian Farm Calculators** | 1 acre in guntas Karnataka, acre to sq ft calculator, crop yield per acre calculator, break even mandi price, drip water runtime | `/en/farm-calculators`, `/kn/farm-calculators`, `/hi/farm-calculators` |
| **Agronomist Consultation & Schemes** | ask an agronomist online, PM-KISAN scheme Karnataka farmers, PMFBY crop insurance | `/en/ask-an-agronomist`, `/en/government-schemes`, `/kn/government-schemes`, `/hi/government-schemes` |

---

## 2. Internal Linking & Anti-Cannibalization Rules

1. **One Topic = One Canonical Destination:** Localized hubs share strict 1-to-1 `hreflang` pairs (`/en/...` ↔ `/kn/...` ↔ `/hi/...`) rather than splitting spelling variations or synonym keywords across thin doorway pages.
2. **Dynamic Empty-Page Guard:** Public mandi location/commodity subroutes automatically switch to `noindex, nofollow` whenever zero live/synced records exist.
3. **Educational First, Auth Preserved:** Every knowledge article and tool lets farmers learn or calculate without creating an account, while "Scan Your Crop Leaf" and consultation CTAs preserve `post_auth_redirect` seamlessly through Login/Onboarding.
4. **Next Measurement Step:** Connect Google Search Console API/export after 30 days to inspect real `Queries`, `CTR`, and `Average Position` for Karnataka crop terms before writing additional regional guides.
