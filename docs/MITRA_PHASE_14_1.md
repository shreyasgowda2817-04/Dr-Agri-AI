# Phase 14.1 — Ragi recognition hotfix

Issue: a farmer answered "Ragi" after Mitra asked which crop they grow. The local agronomy engine knew only eight detailed crop identities; the market service already had a larger multilingual alias catalog. These separate lists caused the local fallback and irrelevant follow-up suggestions.

## Changes
- Share the existing market alias catalog in a lightweight module without importing the forecasting/ML dependencies into the chat fallback.
- Recognize 45 crop identities, including Ragi/finger millet, Kannada ರಾಗಿ, Hindi रागी and existing aliases. Preserve whole-word matching, disambiguate nested names, handle common Kannada crop suffixes, and ask for clarification on ambiguous crop names.
- Separate crop recognition from crop-specific agronomy data. The 37 additional crop identities receive targeted, stage-aware general guidance, not invented fertilizer schedules or diagnosis. Existing detailed guidance remains unchanged.
- Offer grain-filling stages for cereals, recognized crop-name suggestions, and crop-specific next-topic questions. Remove duplicate Ragi handling from the market router.
- Regression tests exercise Ragi after a fertilizer question, stage selection, Kannada/Hindi, market names, ambiguity, crop switches, and the complete chat endpoint.

## Operational impact
No new dependencies, environment variables, database changes, paid services, or broader Gemini access. The market alias mapping remains unchanged for forecasting; agronomy filters generic and processed-product terms. Crop aliases are not proof of a verified cultivation guide. Run full CI before release. Roll back by reverting the merge or deploying the last good Phase 14 revision.
