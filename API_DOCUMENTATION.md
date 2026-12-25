# Dr Agri AI — API Documentation

Base Prefix: `/api/v1` (Health check: `GET /api/v1/health`, OpenAPI schema: `GET /api/v1/openapi.json`)  
Authentication: Bearer JWT (`Authorization: Bearer <access_token>`) + HttpOnly `refresh_token` cookie on `/auth/*` and `/oauth/*`.

## 1. Public & Health (`/health`, `/public`, `/schemes`, `/reports/public`, `/shipping`)
- `GET /` — API root greeting
- `GET /api/v1/health` — Liveness probe (`{"status": "ok"}`)
- `GET /api/v1/public/stats` — Non-PII DB scan counts, expert count, product count, and verified `>=4★` reviews
- `GET /api/v1/schemes/` — Public list of government agricultural schemes (`POST /schemes/recommend` filters by farmer criteria)
- `GET /api/v1/reports/public/{report_id}` — Public/shared diagnosis report (only accessible when `is_public` or `share_consent` granted)
- `GET /api/v1/shipping/track/public/{order_ref}` — Public parcel tracking lookup (redacts PII, OTP, and partner GPS)
- `GET /api/v1/shipping/orders/{order_ref}/tracking` — Authenticated owner/admin tracking (full `delivery_status_history` timeline, separate payment/delivery statuses, owner-only decrypted `delivery_otp` while active, live GPS strictly during `Picked Up`/`Out for Delivery`, partner card, cancel/return eligibility, rating)
- `GET /api/v1/ads/public` — Eligible non-expired campaigns (returns `[]` automatically for verified active premium users)

## 2. Authentication & OAuth (`/api/v1/auth`, `/api/v1/oauth`)
- `GET /api/v1/auth/providers` — Public authentication capability discovery (`password`, `mobile_otp`, `email_otp`, `google_oauth`, `webauthn_passkey`, `guest_demo`, `require_admin_2fa`)
- `POST /api/v1/auth/register` — Account creation (enforces NIST/OWASP password policy `>=8` & `>=3/4` classes, unique email/phone & `accepted_terms`; server enforces `FARMER` role)
- `POST /api/v1/auth/login` — Email/password login with constant-time miss check, `423` lockout after `MAX_FAILED_LOGIN_ATTEMPTS`, `remember_me` (`30d` vs `12h` session cookie), and optional `{ requires_2fa, mfa_token, mfa_methods }` step-up challenge
- `POST /api/v1/auth/refresh` — Rotate refresh token with `family_id` replay-theft family revocation
- `POST /api/v1/auth/logout`, `/logout-all`, `GET /sessions`, `DELETE /sessions/{session_id}` — Session management (`logout-all` increments `token_version` for immediate access revocation)
- `POST /api/v1/auth/email-otp/request`, `/email-otp/verify` — Passwordless Email OTP login & registration (`is_registration=true` rejects duplicates with `409`; returns `503` if configured email provider fails; 30s cooldown `429`)
- `POST /api/v1/auth/verify-email/request`, `/verify-email/confirm` — Authenticated email ownership verification
- `POST /api/v1/auth/2fa/setup`, `/2fa/enable`, `/2fa/disable`, `/2fa/backup-codes/regenerate`, `/2fa/email-otp`, `/2fa/verify-login` — RFC 6238 TOTP 2FA, 8 hashed single-use backup codes, and Email 2FA fallback
- `GET /api/v1/auth/security-events` — Authenticated account security audit timeline (`security_audit_logs`)
- `POST /api/v1/auth/otp/request`, `/otp/verify` — Phone OTP flow (`is_registration=true` rejects duplicates with `409`; returns `503` on SMS delivery failure or unconfigured production env; honors 2FA)
- `POST /api/v1/auth/passkey/register/options`, `/register/verify`, `/login/options`, `/login/verify` — WebAuthn passkeys (validates trusted `origin`)
- `GET /api/v1/auth/me`, `POST /onboarding` (saves 5-step farmer onboarding progress), `PUT /profile`, `POST /avatar`, `PUT /change-password`, `DELETE /account`
- `POST /api/v1/auth/forgot-password`, `/reset-password` — Single-use SHA-256 reset tokens (rotates `token_version`)
- `POST /api/v1/auth/guest-demo` — Development demo auth (`is_guest=true`, isolated from real checkout/orders/profile mutations; disabled when `ALLOW_DEMO_AUTH=false` or `ENVIRONMENT=production`)
- `GET /api/v1/oauth/login/google`, `/google/callback` — Google OAuth2 (`email_verified` & `google_sub` verification, cancellation redirect `?oauth_error=`, and `#mfa_token=` redirect if user has `two_factor_enabled`)

## 3. Farmer Core, Plots, Crops, Calendar & Weather (`/api/v1/farms`, `/crops`, `/calendar`, `/weather`)
- `GET /api/v1/health-score` — Real plot/crop/report health score
- `GET /api/v1/farms`, `POST /farms`, `PUT /farms/{farm_id}`, `DELETE /farms/{farm_id}` — Plot CRUD (supports optional `boundary_points: List[List[float]]` polygon coordinates and returns full serialized plot objects)
- `GET /api/v1/farms/geocode` — Async coordinate lookup (Nominatim)
- `GET /api/v1/farms/activities`, `POST /farms/activities` — Plot activity logging
- `GET /api/v1/crops`, `POST /crops`, `PUT /crops/{crop_id}`, `DELETE /crops/{crop_id}` — Crop CRUD with computed growth timeline %, auto harvest estimate, and stage-validated yield range
- `POST /api/v1/crops/{crop_id}/photos` — Before/after growth timeline photo upload
- `GET /api/v1/calendar/tasks`, `POST /tasks`, `PUT /tasks/{task_id}/complete`, `DELETE /tasks/{task_id}`, `POST /predict`
- `GET /api/v1/weather`, `GET /api/v1/weather/forecast` — Current & 7-day weather with stale cache metadata

## 4. AI Disease Detection, Reports & Regional Outbreaks (`/api/v1/ml`, `/reports`, `/drones`)
- `GET /api/v1/ml/quota` — Current user's remaining monthly scan allowance
- `POST /api/v1/ml/predict` — Multi-image leaf disease prediction (`file` + `files`), blur/quality feedback, Gemini fallback chain, uncertainty guardrails
- `GET /api/v1/reports/history` — Farmer's paginated scan reports
- `GET /api/v1/reports/regional-outbreaks` — k-anonymized district outbreak counts (`k>=2` farms; masks low-density districts)
- `GET /api/v1/reports/{report_id}`, `DELETE /{report_id}`, `POST /{report_id}/share`, `GET /{report_id}/previous`, `POST /{report_id}/timeline`, `POST /{report_id}/request-expert`
- `POST /api/v1/drones/upload`, `GET /api/v1/drones/timeline/{farm_id}` — Field photo pathology timeline (`WS /drones/stream/{farm_id}` reports `HARDWARE_NOT_CONNECTED`)

## 5. Multilingual AI Assistant & Agronomy (`/api/v1/chat`, `/agronomy`, `/cms`)
- `GET /api/v1/chat/status` — AI provider/cooldown availability
- `POST /api/v1/chat/message` — Multilingual AI chat (`answer_mode`: `short`|`detailed`, `use_farm_context` opt-in, `image_base64`, returns `citations`, `follow_up_suggestions`, `quick_actions`)
- `POST /api/v1/chat/feedback` — Store thumbs-up/down evaluation in `ai_feedback`
- `POST /api/v1/agronomy/soil-test`, `/irrigation` — Yield prediction & deterministic irrigation baseline schedule
- `GET /api/v1/cms/articles`, `/articles/all`, `POST /articles`, `PUT /articles/{id}`, `DELETE /articles/{id}`
- `GET /api/v1/cms/community`, `POST /cms/community`, `POST /cms/community/{post_id}/replies` — Persisted farmer & agronomist community discussions & replies

## 6. Expert Consultations (`/api/v1/consultations`)
- `GET /api/v1/consultations/experts` — Filterable directory of active agronomists
- `POST /api/v1/consultations/call`, `GET /call/{call_id}/status`, `POST /call/{call_id}/accept`, `/decline`, `/cancel`, `/complete`, `/leave-beacon`, `/review`
- `GET /api/v1/consultations/my-active-call`, `/active-calls`, `/my-history`
- `POST /api/v1/consultations/appointments` (`POST /book` alias), `GET /expert/appointments`, `/expert/overview`, `/expert/history`, `/expert/reviews`, `GET|PUT /expert/availability`
- `GET /api/v1/consultations/triage/{farmer_id}`, `GET /farmer-crops/{farmer_id}` (enforces `consent_share_reports`)
- `POST|GET /api/v1/consultations/prescriptions`
- `WS /api/v1/consultations/ws/experts/{expert_id}`, `WS /api/v1/consultations/ws/call/{room_name}`

## 7. Marketplace, Finance, Payments, Subscriptions, Commodity, B2B & Delivery
- `GET /api/v1/marketplace/supplies`, `GET|POST /listings`, `GET|POST /bids`, `POST /bids/{bid_id}/accept`, `GET|POST /products/{id}/reviews`, `POST /orders`
- `POST /api/v1/payments/create-checkout-session`, `/verify-payment`, `GET /orders`, `POST /orders/{order_ref}/cancel` (pre-pickup only), `POST /orders/{order_ref}/return` (delivered orders within return window), `POST /orders/{order_ref}/rate-delivery` (1-5 star rating), `POST /webhook/razorpay`
  - Decouples `payment_status` (`paid` / `cod_pending` / `refunded`) from canonical 16-status `delivery_status` (`Order Placed` .. `Delivered` / `Returned` / `Cancelled`).
  - Accepts structured delivery address (`village`, `taluk`, `district`, `pincode`, `landmark`, `delivery_instructions`) and optional validated GPS coordinates (`lat`, `lng`; never substitutes `0,0` or hardcoded defaults).
- **Saved Customer Address Book (`/api/v1/addresses`)**:
  - `GET /api/v1/addresses` — List authenticated user's saved addresses (`is_default` first)
  - `POST /api/v1/addresses` — Save a new address with optional validated GPS pin (`400` on invalid/`(0,0)` coordinates; max 15 per user)
  - `PUT /api/v1/addresses/{address_id}` — Update owned address (`404` for other users)
  - `DELETE /api/v1/addresses/{address_id}` — Delete owned address (promotes next remaining address if default)
- `GET /api/v1/invoices/{order_ref}/pdf` — PDF invoice generation
- `GET /api/v1/subscriptions/plans`, `GET /me`, `POST /create-order`, `POST /verify`, `POST /cancel`, `GET /history`
- `GET|POST /api/v1/finance/expenses`, `/revenues`, `/farms`, `GET /summary`, `POST /receipt-ocr`, `GET /dossier`
- `POST /api/v1/commodity/predict` — Price forecasting (returns `INSUFFICIENT_HISTORY` when `< 30` days of market history)
- `GET /api/v1/b2b/partners`, `POST /b2b/inquiries`, `GET /b2b/insurance/score/{farmer_id}` (`X-API-Key`)
- `GET /api/v1/delivery/orders` — Assigned orders strictly scoped to the authenticated `DELIVERY_PARTNER` (`ADMIN`/`SUPER_ADMIN` can inspect all); never returns Delivery OTP plaintext or hash
- `GET /api/v1/delivery/orders/{order_id}` — Single assigned order (`403` on unassigned/reassigned orders)
- `GET /api/v1/delivery/requests` — Pending assignment offers awaiting partner accept/reject
- `PATCH /api/v1/delivery/availability` — Online/offline duty toggle
- `POST /api/v1/delivery/location` — Validated GPS heartbeat ping (rejects `(0,0)` / non-finite / out-of-range; stores in `partner_locations` with 7-day TTL and broadcasts WS update strictly during active transit)
- `POST /api/v1/delivery/orders/{order_id}/accept` — Atomic lock acceptance preventing dual-partner races
- `POST /api/v1/delivery/orders/{order_id}/reject` — Reject offer with reason and auto-cascade to next eligible partner
- `POST /api/v1/delivery/orders/{order_id}/pickup` — Warehouse package collection (`Accepted` → `Picked Up`)
- `PATCH /api/v1/delivery/orders/{order_id}/start` — Start delivery trip (`Picked Up` → `Out for Delivery`), generate backend Fernet/HMAC Delivery OTP, and dispatch via **Email OTP first** (SendGrid REST API or SMTP), optional Twilio SMS fallback, or honest `in_app_only` (never returns OTP to partners)
- `POST /api/v1/delivery/orders/{order_id}/generate-otp` — Regenerate/resend customer OTP via Email OTP / SMS fallback / `in_app_only` (never returned in partner response)
- `POST /api/v1/delivery/orders/{order_id}/verify-otp` — Backend HMAC-SHA256 OTP verification (expiry, attempt limit, single-use lock), COD collection check, proof-of-delivery signature, atomic partner earnings record, stops live location sharing (`Out for Delivery` → `Delivered`)
- `PATCH /api/v1/delivery/orders/{order_id}/issue` — Record failed delivery attempt with 8 canonical reasons, log `delivery_attempts`, and invalidate active OTP (`Delivery Failed`)
- `GET /api/v1/delivery/earnings`, `GET /api/v1/delivery/profile`, `GET /api/v1/delivery/routes/optimized` (active stops with valid coordinates only), `POST /api/v1/delivery/sync-offline` (OTP-gated offline replay)
- `GET /api/v1/inventory/stock`, `POST /adjust/{id}`, `POST /item`, `DELETE /item/{id}`, `GET /logs`
- `GET|POST|PUT|DELETE /api/v1/organizations*`

## 8. Admin, Ads Analytics, Support, Search & Notifications
- `GET|POST /api/v1/admin/users`, `PUT /users/{id}/role`, `PUT /users/{id}`, `DELETE /users/{id}` (safe normalization, self-lockout protection, session revocation on suspension, audited in immutable `audit_logs`)
- `GET|POST /api/v1/admin/products`, `PUT|DELETE /api/v1/admin/products/{id}`, `POST /products/bulk` (audited)
- `GET /api/v1/admin/orders`, `PATCH /orders/{order_ref}/status`, `POST /orders/{order_ref}/refund` (audited; Razorpay gateway refund or COD ledger)
- `GET|POST /api/v1/admin/experts`, `PATCH /experts/{id}/verify`, `GET /consultations`, `PATCH /consultations/{id}/status` (audited)
- `GET /api/v1/admin/inventory`, `GET /inventory/logs`, `GET /b2b-inquiries`, `PATCH /b2b-inquiries/{id}`
- `GET /api/v1/schemes/`, `POST /schemes/`, `PUT /schemes/{id}`, `DELETE /schemes/{id}` (Admin write endpoints audited)
- `GET /api/v1/admin/analytics?days={7|30|90}`, `GET /audit-logs`, `GET /subscriptions`, `PATCH /subscriptions/{id}`, `GET /error-logs`, `POST /error-logs/{id}/resolve`
- `GET /api/v1/admin/disease-scans`, `GET /api/v1/admin/deliveries`, `PATCH /api/v1/admin/deliveries/{order_id}/assign` (legacy alias; audited), `GET /api/v1/admin/feedback`
- **Admin Delivery Management Suite (`/api/v1/admin/delivery`)**:
  - `GET /metrics` — 9 live MongoDB KPIs (`ADMIN`, `SUPER_ADMIN`, `WAREHOUSE_MANAGER`)
  - `GET /orders?unassigned=&status=` — Filtered delivery queue (`ADMIN_OR_WAREHOUSE`)
  - `GET /orders/{order_id}/history` — Status history, delivery attempts, and assignments (`ADMIN_OR_WAREHOUSE`)
  - `PATCH /orders/{order_id}/transition` — Backend state-machine transition enforcement (`ADMIN_OR_WAREHOUSE`)
  - `GET /eligible-partners/{order_id}` — Scored eligible partners with distance, capacity, verification & online status (`ADMIN_ONLY`)
  - `POST /orders/{order_id}/assign` — Atomic manual partner assignment/reassignment (`ADMIN_ONLY`)
  - `POST /orders/{order_id}/auto-assign` — Configurable weighted auto-assignment (`ADMIN_ONLY`)
  - `POST /expire-offers` — Expire timed-out partner offers and cascade (`ADMIN_ONLY`)
  - `POST /orders/{order_id}/reschedule` — Reschedule failed order delivery (`ADMIN_OR_WAREHOUSE`)
  - `GET /partners`, `POST /partners`, `PATCH /partners/{user_id}`, `PATCH /partners/{user_id}/verify`, `PATCH /partners/{user_id}/status` — Partner profile, vehicle, service areas, capacity, verification & suspension (`ADMIN_ONLY`)
  - `GET /live-tracking` — Hub + online partner GPS + active stops with stale-location indicators (`ADMIN_ONLY`)
  - `GET /failed` — Failed delivery queue (`ADMIN_OR_WAREHOUSE`)
  - `GET /returns` (`ADMIN_OR_WAREHOUSE`), `POST /returns/{return_id}/action` (`ADMIN_ONLY`: approve, assign pickup, mark received, refund)
  - `GET /earnings`, `PATCH /earnings/{earning_id}/reconcile` — Partner payouts & COD cash reconciliation (`ADMIN_ONLY`)
  - `GET /reports` — Fulfillment SLA, status & failure reason breakdowns (`ADMIN_ONLY`)
  - `GET|PUT /settings` — Pickup hub coordinates, offer timeout, OTP TTL/max attempts, fee & commission rates, return window, stale threshold (`ADMIN_ONLY`)
- `GET|PUT /api/v1/admin/settings` (persisted `platform_settings` + integration configuration booleans, audited)
- `GET /api/v1/admin/ai-health`, `POST /ai-health/reset`
- `GET /api/v1/mlops/drift-metrics`, `POST /mlops/retrain` (`501` external blocker)
- `POST /api/v1/ads/campaigns`, `PATCH /campaigns/{id}/pause|resume`, `GET /my-campaigns`, `GET /admin/all`, `/admin/analytics`, `PATCH /admin/{id}/status` (audited)
- `GET|POST /api/v1/support/`, `GET /{id}`, `POST /{id}/messages`, `PUT /{id}/status` (admin actions audited)
- `GET /api/v1/search/`
- **Real-Time Notification & Alert Management (`/api/v1/notifications`)**:
  - `GET /api/v1/notifications?tab={all|unread|important}&category={cat}&page=1&limit=20` — Paginated persistent MongoDB notifications scoped strictly to `current_user.id`
  - `GET /api/v1/notifications/hub` — Backward-compatible unified notification stream (persisted & deduplicated; zero fake alerts)
  - `GET /api/v1/notifications/unread-count` — Live `{ unread_count, important_count }`
  - `GET /api/v1/notifications/missed?since=<iso>` — Reconnect catch-up endpoint
  - `PATCH /api/v1/notifications/{id}/read`, `PATCH /api/v1/notifications/read-all` — Read state sync across devices via WebSocket
  - `DELETE /api/v1/notifications/{id}`, `DELETE /api/v1/notifications/clear-read` — Delete single / clear read
  - `GET|PUT /api/v1/notifications/preferences` — Persistent preferences (channels, categories, sound, quiet hours, frequency, timezone `Asia/Kolkata`, language `en`/`kn`/`hi`)
  - `GET /api/v1/notifications/push/config`, `POST /api/v1/notifications/push/subscribe`, `DELETE /api/v1/notifications/push/unsubscribe` — Standards-based Web Push device token management (honestly reports `unconfigured` when VAPID keys / `pywebpush` absent)
  - `POST /api/v1/notifications/admin/run-scheduler` — Admin-only manual trigger for scheduled alerts
  - `WS /api/v1/notifications/ws/{user_id}?token=<jwt>` & `WS /ws/notifications/{user_id}?token=<jwt>` — Authenticated real-time push stream (`NOTIFICATION`, `NOTIFICATION_READ`, `NOTIFICATION_READ_ALL`, `NOTIFICATION_DELETED`, `NOTIFICATION_CLEARED_READ`)
