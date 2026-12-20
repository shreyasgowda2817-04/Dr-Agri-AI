# Dr Agri AI — Deployment & Operations Guide

## 1. Architecture Overview
- **Frontend**: React 19, Vite 8, Tailwind CSS v4, Redux Toolkit, React Router v7 -> Deployed on **Vercel** (`vercel.json`, `frontend/vercel.json`)
- **Backend**: Python 3.13, FastAPI, Motor (Async MongoDB), SlowAPI rate limiting, ReportLab, Google GenAI SDK -> Deployed on **Render** (or Docker container)
- **Database**: MongoDB (`MONGODB_URL` + `DATABASE_NAME`) with startup index creation (`connect_to_databases`)

## 2. Local Development Setup

### Option A: Docker Compose (`docker-compose.yml`)
1. Copy `.env.example` into `backend/.env` and `frontend/.env`, updating real API keys and a cryptographically random `SECRET_KEY`.
2. Start services:
   ```bash
   docker-compose up --build
   ```
   - MongoDB: `localhost:27017`
   - FastAPI Backend: `http://localhost:8000`
   - Frontend: `http://localhost:3000`

### Option B: Manual Local Dev Servers
**Backend**:
```bash
cd backend
python3 -m venv env
source env/bin/activate
pip install -r requirements.txt
cp ../.env.example .env
uvicorn app.main:app --reload --port 8000
```

**Frontend**:
```bash
cd frontend
npm install
npm run dev
```

## 3. Environment Variables Reference
See root [`.env.example`](file:///Users/shreyasgowda/Documents/crop/.env.example) and [`backend/.env.example`](file:///Users/shreyasgowda/Documents/crop/backend/.env.example).

| Variable Group | Variables | Purpose / Impact when Missing |
| :--- | :--- | :--- |
| **Security & Mode** | `ENVIRONMENT=production`, `SECRET_KEY`, `ALLOW_DEMO_AUTH=false`, `ALLOW_MOCK_PAYMENTS=false` | Production rejects mock payments (`503`) and demo logins |
| **Database** | `MONGODB_URL`, `DATABASE_NAME` | Required for all persistence & audit trails |
| **CORS & Sessions** | `FRONTEND_URL`, `ALLOWED_FRONTEND_ORIGINS`, `COOKIE_SECURE`, `COOKIE_SAMESITE` | Required for cross-origin cookie refresh tokens |
| **AI Services** | `GEMINI_API_KEY`, `GEMINI_PRIMARY_MODEL`, `GEMINI_FALLBACK_MODELS`, `ML_SERVICE_URL` | Required for live Gemini disease diagnosis & agronomy chat |
| **Payments** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Required for live UPI/Card checkout & admin automated refunds |
| **Media** | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Required for durable image storage across restarts |
| **OAuth & Comms** | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TWILIO_*`, `EMAIL_*`, `OPENWEATHERMAP_API_KEY`, `DATA_GOV_API_KEY` | Features fail gracefully (`503` / fallback / cached) when omitted |
| **Frontend Vite** | `VITE_API_URL`, `VITE_BACKEND_URL`, `VITE_WS_HOST`, `VITE_JITSI_DOMAIN`, `VITE_MAP_TILE_URL`, `VITE_OSRM_BASE_URL` | Build-time client configuration (defaults to keyless OSM tiles & OSRM driving router) |

## 4. Production Deployment Checklist (Render + Vercel)

1. **Render (Backend Web Service)**:
   - Root Directory: `backend`
   - Build Command: `pip install -r requirements.txt`
   - Start Command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - Set `ENVIRONMENT=production`, `ALLOW_DEMO_AUTH=false`, `ALLOW_MOCK_PAYMENTS=false`, strong 64-byte `SECRET_KEY`, `COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`.
2. **Vercel (Frontend Static SPA)**:
   - Verify rewrite rules in `vercel.json` (`/api/(.*)` -> backend API host, `/uploads/(.*)` -> backend uploads, fallback `/(.*)` -> `/index.html`).
   - Configure `VITE_API_URL` & `VITE_BACKEND_URL` in Vercel Project Settings -> Environment Variables.
3. **Database Indexes**:
   - `connect_to_databases()` in `backend/app/core/database.py` automatically creates compound/unique/TTL indexes on `users`, `refresh_tokens`, `otp_codes`, `password_reset_tokens`, `disease_reports`, `orders`, `ads`, and `ad_events`.
4. **Post-Deploy Smoke Verification**:
   - `GET https://<backend>/api/v1/health` -> `{"status":"ok"}`
   - `GET https://<backend>/api/v1/public/stats` -> HTTP `200` with integer DB counts
   - Verify admin RBAC returns `403` for farmer tokens and `200` for `ADMIN` / `SUPER_ADMIN`
   - Configure Razorpay Dashboard webhook -> `https://<backend>/api/v1/payments/webhook/razorpay` with `RAZORPAY_WEBHOOK_SECRET`.
