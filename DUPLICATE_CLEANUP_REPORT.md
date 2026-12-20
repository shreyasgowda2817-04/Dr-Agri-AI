# Duplicate Features & Dead Code Cleanup Report

**Project:** Dr Agri AI  
**Scope:** Frontend (`frontend/`), Backend (`backend/`), Tests, Dependencies, and Root Static/Scratch Files  

---

## 1. Duplicate Features Found

1. **Duplicate Backend Auth Token Resolution (`backend/app/api/dependencies.py`)**
   - `get_current_user` and `get_optional_current_user` duplicated JWT decoding, `type == "access"` checks, MongoDB `id` / `ObjectId` lookup, `is_active` validation, and legacy role alias normalization (`EXPERT`/`AGRONOMIST`/`SPECIALIST`, `ADMIN`/`ADMINISTRATOR`, `SUPERADMIN`, `USER`).
2. **Duplicate Email & Receipt Service (`backend/app/services/email.py`, `notification_service.py`, `email_service.py`)**
   - `email_service.py` contained simulated `asyncio.sleep(1)` print stubs alongside real SMTP helpers in `email.py` and `NotificationService.send_email`.
3. **Duplicate WebSocket Routes & Router Mounts (`backend/app/main.py`, `backend/app/api/websockets/notifications.py`)**
   - `ws_notifications.router` defined 5 redundant WebSocket routes and was mounted twice in `main.py` (unprefixed and under `/api/v1/notifications`), producing double-prefixed ghost endpoints such as `/api/v1/notifications/api/v1/notifications/ws/{user_id}`.
4. **Duplicate Frontend Route (`frontend/src/App.jsx`)**
   - `<Route path="/schemes" element={... <PublicSchemes /> ...} />` was defined both at top-level (`/schemes`) and again inside `<ProtectedRoute>`.
5. **Duplicate Global CSS & Legacy Google Translate Rules (`frontend/src/index.css`, `App.css`)**
   - `index.css` contained two separate `:root` variable blocks and obsolete `.goog-te-*` / `#goog-gt-tt` overrides from a removed Google Translate DOM integration, alongside an unused `App.css`.
6. **Concurrent Duplicate API Requests (`SmartFarmAlerts.jsx`, `NotificationDropdown.jsx`, `Notifications.jsx`, `ChatbotWidget.jsx`, `HistorySidebar.jsx`)**
   - Multiple mounted components independently called `api.get('/notifications/hub')` and `api.get('/reports/history')` simultaneously instead of sharing in-flight request deduplication in `useFetchWithCache.js`.
7. **Obsolete Video Call Test Mocks (`Consultation.test.jsx`, `ExpertDashboard.test.jsx`)**
   - Both Vitest files still declared `vi.mock('@jitsi/react-sdk', ...)` blocks even though video consultations already use native WebRTC (`WebRTCVideoCall.jsx`).

---

## 2. Duplicate & Dead Files Found

- **Unused Backend Models & Mock Services:** `email_service.py`, `models/organization.py`, `models/notification.py`, `models/market_price.py`
- **Stale Backend Artifacts & Ad-Hoc Scripts:** `crop.db`, `crash.log`, `error.log`, `test_ads_subscription.py`, `test_history.py`, `test_predict.py`
- **Unused Frontend Stylesheets, Utilities, Components & Superseded Pages:** `App.css`, `components/layout/Navbar.jsx`, `utils/googleTranslate.js`, `components/finance/AgriCreditDossier.jsx`, `components/paywall/PaywallModal.jsx`, `pages/SubscriptionPlans.jsx`, `pages/ManageSubscription.jsx`, `components/common/SplashScreen.jsx`, `__tests__/SplashScreen.test.jsx`, and root `terms.html`
- **Temporary Root Translation/Scratch Scripts (`frontend/`):** 18 one-off `.js`, `.cjs`, `.py`, and `.txt` translation/debug scripts left outside `src/`

---

## 3. Features Merged & Consolidated

| Area | Consolidation Applied | Files Updated |
| :--- | :--- | :--- |
| **Auth Token & Role Normalization** | Extracted `_ROLE_ALIASES`, `_normalize_user_doc()`, and `_resolve_user_from_token(..., raise_on_error)` shared by `get_current_user` and `get_optional_current_user`. | `backend/app/api/dependencies.py` |
| **Purchase Receipt Email** | Moved `send_purchase_receipt` into `email.py` delegating to real `NotificationService.send_email` via `asyncio.to_thread(...)`, eliminating the `asyncio.sleep(1)` mock while preserving `payments.py` call sites. | `backend/app/services/email.py`, `backend/app/api/routes/payments.py` |
| **Notification WebSockets** | Removed duplicate `prefix=f"{settings.API_V1_STR}/notifications"` mount in `main.py` and redundant `/notifications/ws/{user_id}` and `/ws/{user_id}` aliases in `notifications.py`, retaining `/ws/notifications`, `/ws/notifications/{user_id}`, and `/api/v1/notifications/ws/{user_id}`. | `backend/app/main.py`, `backend/app/api/websockets/notifications.py` |
| **Frontend Routing & CSS** | Removed duplicate nested `/schemes` route; merged `--toastify-*` variables into the single `:root` block and stripped dead Google Translate CSS rules. | `frontend/src/App.jsx`, `frontend/src/index.css` |
| **Shared In-Flight API Deduplication** | Exported `fetchWithCache(url)` from `useFetchWithCache.js` sharing `inFlightRequests` and `globalCache`; updated `SmartFarmAlerts.jsx`, `NotificationDropdown.jsx`, `Notifications.jsx`, `ChatbotWidget.jsx`, and `HistorySidebar.jsx` to call `fetchWithCache`, updated 4 Vitest mocks, and removed unused `useTranslation` from `NotificationListener.jsx`. | `frontend/src/hooks/useFetchWithCache.js`, `SmartFarmAlerts.jsx`, `NotificationDropdown.jsx`, `Notifications.jsx`, `ChatbotWidget.jsx`, `HistorySidebar.jsx`, `NotificationListener.jsx`, 4 test files |
| **Regression Coverage Added** | Added backend verification tests for role alias normalization, consolidated email receipt delivery, and WebSocket mount uniqueness; added frontend Vitest test verifying simultaneous `fetchWithCache` deduplication. | `backend/tests/test_duplicate_cleanup.py`, `frontend/src/__tests__/SessionNavigationStability.test.jsx` |

---

## 4. Files Removed (38 Total)

### Backend Services, Models & Stale Root Artifacts (10)
1. `backend/app/services/email_service.py` — Simulated `asyncio.sleep(1)` email stub replaced by `backend/app/services/email.py` + `NotificationService.send_email`.
2. `backend/app/models/organization.py` — Unreferenced SQL/ORM model not imported anywhere in active code or tests.
3. `backend/app/models/notification.py` — Unreferenced model superseded by MongoDB documents / `/notifications/hub`.
4. `backend/app/models/market_price.py` — Unreferenced model superseded by `commodity.py` endpoints and MongoDB collections.
5. `backend/crop.db` — Empty stale SQLite database file.
6. `backend/crash.log` — Stale local error output file.
7. `backend/error.log` — Stale local error output file.
8. `backend/test_ads_subscription.py` — Ad-hoc script outside `backend/tests/`.
9. `backend/test_history.py` — Obsolete manual test script failing collection in old pytest cache.
10. `backend/test_predict.py` — Obsolete manual test script failing collection in old pytest cache.

### Dead Frontend Files, Legacy Pages & Obsolete Tests (10)
11. `frontend/src/App.css` — Default starter CSS file unimported anywhere.
12. `frontend/src/components/layout/Navbar.jsx` — Unimported legacy navbar superseded by `DashboardLayout.jsx`.
13. `frontend/src/utils/googleTranslate.js` — Unimported Google Translate loader superseded by `react-i18next`.
14. `frontend/src/components/finance/AgriCreditDossier.jsx` — Unimported legacy component superseded by `Finance.jsx`.
15. `frontend/src/components/paywall/PaywallModal.jsx` — Unimported paywall component not wired to any route or caller.
16. `frontend/src/pages/SubscriptionPlans.jsx` — Unrouted legacy page (`/subscription/plans` redirects to `/settings?tab=billing`).
17. `frontend/src/pages/ManageSubscription.jsx` — Unrouted legacy page (`/subscription/manage` redirects to `/settings?tab=billing`).
18. `frontend/src/components/common/SplashScreen.jsx` — Unmounted splash screen overlay no longer rendered by `App.jsx`.
19. `frontend/src/__tests__/SplashScreen.test.jsx` — Test suite testing only the removed `SplashScreen.jsx`.
20. `terms.html` — Obsolete root HTML stub superseded by React route `/terms` (`TermsOfService.jsx`).

### Frontend Root One-Off Translation & Scratch Files (18)
`frontend/bulk_translate.js`, `frontend/fix_i18n.cjs`, `frontend/fix_translations.cjs`, `frontend/generate_catalog.py`, `frontend/generate_translations.py`, `frontend/list_models.js`, `frontend/manual_translation.py`, `frontend/missing_keys.txt`, `frontend/rewrite_i18n.cjs`, `frontend/robust_translate.js`, `frontend/run_translate.py`, `frontend/test_finance.js`, `frontend/test_i18n.js`, `frontend/test_i18n_deep.js`, `frontend/test_save.js`, `frontend/translate_with_gemini.js`, `frontend/translate_with_gemini.py`, `frontend/wipe_translations.py` — One-off local scripts/logs not referenced by runtime, build, or test commands.

---

## 5. Unused Dependencies Removed

Removed from `frontend/package.json` and `frontend/package-lock.json` (`13` total packages pruned including transitive dependencies):

- `@google/generative-ai` — Unused on frontend (only appeared in deleted root translation scratch scripts).
- `@stripe/stripe-js` — Zero imports across the codebase (payments use Razorpay).
- `@jitsi/react-sdk` — Zero runtime imports (video consultations use native WebRTC); removed obsolete `vi.mock('@jitsi/react-sdk', ...)` blocks from `Consultation.test.jsx` and `ExpertDashboard.test.jsx`.
- `autoprefixer` — Unused with Tailwind CSS v4 (`@tailwindcss/vite`).
- `postcss` — Unneeded direct `devDependency` (managed internally by Vite/plugins).

---

## 6. Functionality Preserved (False-Positive Guardrails)

The following components/modules with similar names or large file footprints were verified **active** and explicitly preserved:

- `frontend/src/components/scan/*` (`DiagnosisHeader.jsx`, `HistorySidebar.jsx`, `OverviewMetrics.jsx`, `PreventionAndSafety.jsx`, `RecoveryTracker.jsx`, `TreatmentActionPlan.jsx`) — Actively used by `Scan.jsx` and `PublicReport.jsx`.
- `frontend/src/components/weather/WeatherAnimations.jsx` — Actively used by `PremiumWeatherWidget.jsx`.
- `backend/app/api/routes/finance.py` (`GET /api/v1/finance/farms`) — Actively used by `Dashboard.jsx` alongside `farms.py`.
- `backend/app/models/objectid.py` — Actively imported by `marketplace.py`.
- `html2canvas` in `frontend/package.json` — Retained as the runtime dynamic dependency used by `jspdf` (`dist/assets/html2canvas-*.js`).
- `backend/requirements.txt` (`tensorflow`, `pandas`, `scikit-learn`, `redis`) — Retained because each is actively imported in `backend/scripts/train_model.py`, `forecasting.py`, and `database.py`.
- Active routes, role permissions, mobile/desktop responsive layouts, database records (`crop_disease.db`, MongoDB collections), and `/schemes` + `/notifications` + `/ws/...` endpoint compatibility.

---

## 7. Before and After Bundle Size

Measured on production Vite builds in `frontend/dist` (and synchronized to root `dist/`):

| Metric | Before Cleanup | After Cleanup | Delta |
| :--- | :--- | :--- | :--- |
| **Total `frontend/dist` Size** | `8,674,114` bytes (`282` files) | `8,660,193` bytes (`282` files) | `-13,921` bytes |
| **JS Chunks (`186` `.js` files)** | `3,210,079` bytes | `3,210,096` bytes | `+17` bytes |
| **CSS Bundles (`3` `.css` files)** | `257,487` bytes | `243,549` bytes | `-13,938` bytes (`-5.41%`) |
| **Vite Build Duration** | `397ms` | `412ms` | `+15ms` |

*Note: Removed frontend pages (`SubscriptionPlans.jsx`, `ManageSubscription.jsx`) and unimported components (`Navbar.jsx`, `PaywallModal.jsx`, `SplashScreen.jsx`) were already outside the lazy-loaded entry graph, so JS bundle savings were already tree-shaken while `node_modules`, test count, linted file count, and CSS size dropped cleanly.*

---

## 8. Test, Lint, and Live E2E Verification Results

All checks below were executed after the final cleanup edits and passed with 0 failures:

- **Backend Pytest (`cd backend && ./env/bin/python -m pytest tests/ -q`):**
  - **Before:** `69 passed, 0 failed` (`4.40s`)
  - **After:** **`72 passed, 0 failed`** (`4.02s`, including 3 new tests in `tests/test_duplicate_cleanup.py`)
- **Frontend Vitest (`npm --prefix frontend test -- --reporter=dot`):**
  - **Before:** `21 test files / 105 passed, 0 failed` (`4.20s`)
  - **After:** **`20 test files / 102 passed, 0 failed`** (`4.06s`; removed 4 `SplashScreen.test.jsx` cases matching deleted `SplashScreen.jsx`, added 1 concurrent `fetchWithCache` deduplication test in `SessionNavigationStability.test.jsx`)
- **Frontend Oxlint (`npm --prefix frontend run lint`):**
  - **Before:** `0 errors, 227 warnings` across `137` files
  - **After:** **`0 errors, 212 warnings`** across `118` files (`34ms`; `-19` files, `-15` warnings)
- **Live Chrome CDP Navigation Verification (`verify_chrome_nav.py` against local backend + isolated MongoDB):**
  - `STARTUP_AUTH_REQUESTS=1`, `NAV_AUTH_REQUESTS=0`, `VERIFYING_FLASH=False`, `SAME_ASIDE=True`, `DOC_RELOADS=0`
  - `RELOAD_RESTORE_OK`, `LOGOUT_CLEARED_STORAGE_OK`, `EXPIRED_SESSION_REJECTED_OK` (`REAL_CHROME_CDP_NAVIGATION_VERIFIED`)
- **Live Chrome CDP Admin Verification (`verify_admin_cdp.py` against local backend + isolated MongoDB):**
  - `RBAC_API_GUARD_OK` (`unauth=401`, `farmer=403`), `UI_FARMER_BLOCK_OK`, `ADMIN_LAYOUT_MOUNTED_OK`
  - All 15 Admin modules (`/admin/overview`, `users`, `products`, `orders`, `schemes`, `organizations`, `experts`, `inventory`, `cms`, `ads`, `analytics`, `audit`, `subscriptions`, `tickets`, `settings`) loaded with `0 failing API calls`
  - `AUDIT_LOGS_AND_RELOAD_OK`, `MOBILE_ADMIN_RESPONSIVE_OK`, `ADMIN_EXPIRED_SESSION_REJECTED_OK` (`REAL_CHROME_CDP_ADMIN_VERIFIED`)

---

## 9. Remaining Issues & Observations

- **212 Existing Oxlint Warnings (0 Errors):** Mostly pre-existing `no-unused-vars` catch parameters (`catch (err)`) and icon/helper imports across older untouched pages (e.g., `Settings.jsx`, `RecoveryTracker.jsx`); none are runtime errors.
- **`backend/app/core/` Auth Compatibility Helpers:** `security.py` / `dependencies.py` continue supporting existing route contracts cleanly without breaking backwards-compatible callers.
- **Static Asset Footprint in `frontend/dist`:** `5,201,638` bytes across `93` files in `frontend/public/` are copied verbatim into `frontend/dist/`; compressing or converting large raster assets to WebP/AVIF remains an optional future optimization.
