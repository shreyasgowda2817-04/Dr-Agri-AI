# Mitra Phase 14 — Conversational precision and safer answers

Baseline: production Phase 13.1, main commit `844b8ed820a6a2e5293ba69df30b2605bb456bcd`.

## Changes
- Reuses the existing local agronomy engine, chat router, cloud quota/consent controls and notification/weather services. No new dependencies or paid services.
- Crop matching uses whole English words and existing multilingual aliases. Multiple known crops ask for clarification instead of silently selecting one. Market price and historical-price routing do not mistake the word “price” for “rice”.
- Local dialogue derives bounded recent crop, growth stage, topic and symptom location from **user turns only**. Explicit crop or topic changes and unrelated app turns reset context. Short replies such as “Tomato”, “Flowering”, “Older leaves” advance the conversation. Neither private record cards nor model-generated content are trusted as farmer-confirmed facts.
- Ambiguous symptoms receive a targeted question. Named diseases can be described using the existing knowledge data, labeled as information rather than a confirmed diagnosis. Fertilizer guidance requests soil evidence rather than guessing quantities. Existing Telugu/Tamil language selection remains; this phase mainly verifies English/Kannada/Hindi.
- Auto language mode recognizes the current script. Explicit language choices are retained. Both mobile widget and full-page chat offer contextual, user-clickable follow-ups only on the latest answer, with input/photo/voice guards.
- Routine local answers do not read farm plots, fetch weather or query saved crops unnecessarily. A personal fertilizer question may read only the consenting farmer's crop names. Spray questions use the existing validated fresh observations when available, never treat current observations as tomorrow's forecast or confirm a safe spray window.
- Existing free Gemini is still independently opt-in and quota-limited. Known polite standalone English wrappers (e.g. “Could you please explain…”) may be normalized into a general question. The entire remaining question still passes the privacy guard; no history, private farmer data, photos, tool execution, or record writes are sent to Gemini. No automatic API expansion or billing change.
- Replies distinguish local general guidance from unverified generated AI guidance. No newly claimed external sources, disease confirmation, precise weather forecast or capacity claim.

## Verification
- 76 isolated backend Mitra test methods passed (63 from earlier phases plus 13 new tests, including mocked handler/provider tests).
- 12 frontend Node tests passed (9 existing + 3 new).
- The initial full CI ran 283 passing backend tests and found 5 regressions; frontend lint, Vitest and production build passed. Follow-up fixes restore useful general nutrient context, suitability and crop-management answers without prescribing doses. Integration tests now require user-confirmed crop context and distinguish Auto language detection from explicit English selection. A fresh full CI run is required before release; real-device login and authenticated farmer smoke tests remain unverified. Mocked API load tests are not verified production capacity.

## Release and rollback
No additional environment variables or database schema changes. Existing privacy, usage ceilings, roles, navigation and branding remain intact. Open a feature-branch PR and require existing full CI to pass; merge/deploy only with explicit user approval. Roll back by reverting the Phase 14 merge or redeploying the last known-good Phase 13.1 revision. No data migration is required.
