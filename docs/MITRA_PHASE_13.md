# Mitra Phase 13 — Proactive farming intelligence

## What changed

- Three exact multilingual local commands (English, Kannada, Hindi): Daily farm briefing, Weekly farm report, My market watch. Sign in as a farmer and authorize local records for the answer. All existing navigation, roles, Phase 10/12 safeguards and explicit cloud consent remain unchanged.
- **Phase 13.1 command recognition:** accepts natural read-only requests and polite phrases in all three languages, including `Show my farming report for this week`. Handles the reported voice errors `daily form briefing` and `weekly from report` and a bounded single-word English typing error (e.g. `daily farm breifing`). The complete phrase must match one unambiguous command, never an embedded request or write action. The weekly report still uses the previous seven completed local days, with its exact period shown; the aliases do not change the reporting date window. No Gemini calls, new dependency, API setting, or weakening of owner/consent checks.
- Daily briefing: active crops and stages, due-today/overdue counts, five scheduled tasks and current weather if the existing weather integration can provide recent measurements. Weather cautions are observations, not a diagnosis or approval to spray. No automatic task changes or chemical doses.
- Weekly report: completed tasks, scans and recorded finance totals for the previous seven completed local calendar days; pending tasks are labeled as the current total. Missing or invalid numbers are not shown as zero.
- Market watch: the five newest active watches, dated today's Agmarknet official quintal rates, target match and optional prior comparable grade/variety trend. No demo, stale, future-dated, unknown-source, or non-quintal price is treated as today's price. Existing immediate price-alert creation and listing share this freshness guard.
- Existing MongoDB notification preferences gain an explicit farmer-only `mitra_proactive` opt-in, initially false. Existing worker checks at most ten due accounts each pass, advances their next due time, respects in-app/category/quiet-hour preferences, and checks up to ten newest saved market watches every two hours in the daytime. Daily reminder uses a date-scoped unique notification dedup key. Weekly reminder reuses the existing Monday summary; its scan count now covers the correct period. No SMS/email/push channels added.
- Optional background weather checks use the existing weather service once per opted-in farmer per local day, with a persisted existing notification job claim. Disabled by default to protect free-provider budgets. On-demand briefings and existing notification hub use fresh weather whenever available. Weather provider outages do not stop record briefings.

## Configuration

No new mandatory services, API keys or dependencies. Existing Gemini free-tier limits are unchanged. Briefings, reminders and market watches send **zero Gemini requests**. The weather integration may use its existing location-based API; never sends farm records or chat history to Gemini.

| Variable | Default | Purpose |
|---|---|---|
| MITRA_PROACTIVE_ENABLED | true | Server switch for new scheduled in-app reminders; farmer must opt in. |
| MITRA_PROACTIVE_WEATHER_ENABLED | false | Optional background weather checks; enable only after reviewing the weather provider's actual usage limits. |
| NOTIFICATION_SCHEDULER_INTERVAL_SECONDS | 300 (existing) | Existing worker cadence. 0 disables scheduled jobs. |

Free Render services can sleep: daily reminders and checks are best effort when the backend is running; no promise of exact delivery time or guaranteed closed-app alerts. Opening Mitra provides on-demand local briefings even if the worker missed a window. The existing scheduler may have other previously configured channels; the Phase 13 additions use in-app only.

## Verification and launch

Pinned implementation baseline: GitHub main `177e14c42b03872a755258e6b52d99a0008da36b`, which already contains Phase 12.1.

- 59 isolated backend tests passed (13 Phase 13; 46 existing Mitra Phase 10/12/12.1 tests).
- Phase 13.1: 63 isolated Mitra backend tests passed (4 additional test methods cover the two reported voice errors, multilingual natural requests, rejection of ambiguous/compound prompts, and the record consent gate). Full dependency-based CI is checked on the Phase 13.1 pull request before any production release.
- 9 existing Node unit tests passed.
- Full dependency-based backend/frontend suites, production builds and actual service testing require the full checkout and installed dependencies. New component tests are included for GitHub CI.
- No real farmer data or provider requests were used in local verification. Physical device testing and live MongoDB/Render/Vercel delivery remain unverified.

Smoke test after staging/approved deployment: sign in as farmer, open Mitra privacy settings, turn on Proactive farm reminders, ask the three commands and authorize record access. Confirm data matches real records and dated prices. Test Kannada/Hindi, guest rejection, revoked permissions, stale weather, missing market prices, no duplicate reminder after restart, and no Gemini usage for the new commands. This is **not** a disease prediction model; humidity/heat/wind/rain cues are conservative inspection prompts.

Rollback: turn off `MITRA_PROACTIVE_ENABLED` and `MITRA_PROACTIVE_WEATHER_ENABLED` to stop new scheduled features; or revert the reviewed Phase 13 commit and deploy the previous successful revisions. New preference fields and non-unique indexes are additive; no destructive migration required. Previously delivered notifications remain as history.
