# Phase 15 — Expert consultation upgrade

Base: GitHub main d4aef326500b1fe3446b0909db811dd142f1c311. Local review only; not pushed/deployed.

## Changes
- Public directory exposes explicitly approved, active expert accounts, verified availability and actual ratings. Matching considers quota-free deterministic crop/topic, language, fee ceilings and busy status; automatic matching defaults to free sessions, up to four sequential invitations. No Gemini requests.
- First-frame authenticated WebSocket signaling, exact participant access, role/approval checks, scoped invitations, bounded handshake/reconnect, text fallback, explicit delivery acknowledgement. REST state is authoritative; an acceptance alone is not a completed consultation.
- 30-minute server-generated appointment slots, reschedule/cancel and join window, existing notification reminders for booked active_calls, and report notifications. Idempotency keys retained for retries during the same page session.
- Farmer scan sharing requires consent and an accepted assigned case. Expert reports are tied to that case, include precautions and follow-up, and are deduplicated. Ratings require completed cases. No arbitrary marketplace product substitute.
- Expert profile, crops, experience, available days, fees, and bounded real metrics. Admin can cancel an open case but cannot manufacture completion. Admin consultation counts describe only loaded records. Mitra can suggest currently available verified experts in English/Kannada/Hindi without sending farmer data to Gemini; does not book or charge automatically.

## Environment, infrastructure, data
No new required environment variables, paid APIs, billing, or services. Existing backend auth, MongoDB, WebSocket, notification and frontend API URL settings apply. MongoDB creates partial unique indexes lazily before create, accept, book or reschedule. Index errors return 503 rather than risking duplicates. Confirm index creation on staging with production-shaped legacy data. Do not automatically verify historic accounts: admins must confirm genuine expert credentials and set their existing verification flag, then experts must enable availability. Prior appointment history from old appointments collection is preserved read-only; consult admin for legacy migration.

## Release checklist (approval required)
1. Open PR from the base, run the entire repository CI; inspect intentional contract changes to legacy tests. Stop if any regression.
2. Check no active consultations, inspect legacy duplicates and backfill/reconcile historical slots/leases as needed under administrator review; back up relevant MongoDB collections, verify index privileges and expected auth/role claims.
3. Deploy backend and frontend together: previous clients use unauthenticated signaling and will intentionally fail closed against the new backend. Refresh clients; confirm correct API/WS origin and TLS.
4. Verify real farmer/expert accounts, unauthorized attempts, text/voice/video across mobile and desktop, camera denied, disconnected and cold-start conditions, concurrent booking and notifications, local Mitra matching; no payment charged. Review Render/Vercel logs.
5. If a release fails, disable consultation entry points while assessing. Restore paired prior code versions only after explicit approval and a security review since old signaling has weaker access controls. Keep new records and indexes unless a reviewed migration requires removal; rolling back code does not roll back MongoDB records. Do not restore stale backups over new farmer records.

## Actual verification
Focused backend route and Phase 6–9 regression tests: 12 passed (8 consultation-specific, 4 prior-phase regression tests; Mongo-like in-memory index/CAS simulation; real Python FastAPI/PyMongo imports; simulated WebSocket frames, no live DB).
Focused frontend tests: 15 passed across farmer, expert, WebRTC component (Vitest/jsdom mock API and signaling).
These ran using selected files from exact current GitHub base plus available dependencies and missing unchanged modules from prior local snapshots. Not a reproducible full-main build or full regression suite. Syntax checks and diff whitespace checks also run. No live Render/Vercel smoke test, real Mongo index race test, browser/device media test or load/capacity benchmark yet.

## Remaining limitations
- STUN-only media: removed hardcoded public TURN credentials. Some mobile/carrier NATs will block direct audio/video; fallback text requires an active backend/socket. Optional trusted TURN would require its own configuration and operational review, not mandatory.
- Room signaling and presence are process-local; keep one application worker for reliable realtime messaging until a shared signaling layer is introduced. MongoDB prevents concurrent writes across workers, but not peer relay across instances. Render sleep/restarts interrupt calls; resume uses server data and bounded retries. Existing scheduled reminders run only while the existing job scheduler is operating. No delivery guarantee for push.
- Text chat is ephemeral, not persisted; relay ACK is not a read receipt. Media connection state is participant-reported, not independently verified. No automatic hangup of accepted interrupted calls; explicitly end or admin cancel to release the lease.
- No consultation payment collection, refunds or earnings ledger. Displayed fees are quotes, not payment confirmation. Review marketplace product availability and any agronomy prescription personally.
- Matching is deterministic, not a disease diagnosis. New UI labels are mostly English; full Kannada/Hindi visual localization is not complete. No confirmed production capacity or guaranteed call success.
