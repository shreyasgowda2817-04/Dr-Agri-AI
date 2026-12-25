from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import asyncio
import logging
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from contextlib import asynccontextmanager
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException
from app.core.rate_limit import limiter

from app.core.config import settings
from app.core.database import connect_to_databases, close_database_connections, db_instance
from app.core.security import redact_sensitive_text

if not logging.getLogger().handlers:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )

logger = logging.getLogger("dr_agri_ai")
from app.api.routes import auth, predict, reports, finance, chat, agronomy, marketplace, schemes, payments, admin, farms, invoices, shipping, consultations, delivery, delivery_admin, addresses, organizations, b2b, calendar, drones, mlops, commodity, search, inventory, cms, support, notifications, weather, subscriptions, ads, seller
from app.services.delivery_engine import expire_stale_delivery_offers
from app.services.forecasting import IST, forecasting_service
from app.services.notification_service import notify_admins, run_scheduled_notifications


async def _offer_expiry_worker(interval_seconds: int):
    """Periodically expires timed-out delivery offers and cascades reassignment."""
    while True:
        try:
            await asyncio.sleep(interval_seconds)
            if db_instance.db is not None:
                res = await expire_stale_delivery_offers(db_instance.db, actor_id="system", actor_role="SYSTEM")
                if res.get("expired", 0) > 0:
                    logger.info("Auto-expired %d timed-out delivery offer(s).", res["expired"])
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.warning("Delivery offer expiry worker error: %s", exc)


async def _notification_scheduler_worker(interval_seconds: int):
    """Periodically processes restart-safe scheduled farm, subscription, appointment & admin alerts."""
    while True:
        try:
            await asyncio.sleep(interval_seconds)
            if db_instance.db is not None:
                counts = await run_scheduled_notifications(db_instance.db)
                if sum(counts.values()) > 0:
                    logger.info("Notification scheduler generated alerts: %s", counts)
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.warning("Notification scheduler error: %s", exc)


async def _market_sync_worker(interval_seconds: int):
    """Runs daily deduplicated Agmarknet sync when DATA_GOV_API_KEY is configured."""
    while True:
        try:
            await asyncio.sleep(interval_seconds)
            if db_instance.db is None:
                continue
            if not (getattr(settings, "DATA_GOV_API_KEY", None) or "").strip():
                continue
            today_ist = datetime.now(IST).strftime("%Y-%m-%d")
            lock_id = f"agmarknet_daily:{today_ist}"
            claim = await db_instance.db["scheduled_runs"].update_one(
                {"_id": lock_id},
                {"$setOnInsert": {"started_at": datetime.now(timezone.utc), "date_ist": today_ist}},
                upsert=True,
            )
            if claim.upserted_id is not None:
                res = await forecasting_service.sync_live_agmarknet_rates(
                    limit=1000,
                    max_pages=200,
                    db=db_instance.db,
                )
                logger.info("Daily Agmarknet sync completed: %s", res)
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.warning("Daily Agmarknet sync error: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.ENVIRONMENT.lower() == "production":
        sec = (settings.SECRET_KEY or "").strip()
        if len(sec) < 32 or "change-in-production" in sec:
            raise RuntimeError(
                "Refusing to start in production with an insecure default SECRET_KEY. Set a strong >=32-char SECRET_KEY."
            )
    # Startup actions
    await connect_to_databases()
    expiry_task = None
    notif_task = None
    market_sync_task = None
    try:
        interval = max(0, int(os.getenv("DELIVERY_EXPIRE_INTERVAL_SECONDS", "30")))
    except ValueError:
        interval = 30
    if interval > 0:
        expiry_task = asyncio.create_task(_offer_expiry_worker(interval))
    try:
        notif_interval = max(0, int(os.getenv("NOTIFICATION_SCHEDULER_INTERVAL_SECONDS", "300")))
    except ValueError:
        notif_interval = 300
    if notif_interval > 0:
        notif_task = asyncio.create_task(_notification_scheduler_worker(notif_interval))
    try:
        market_interval = max(0, int(os.getenv("MARKET_SYNC_INTERVAL_SECONDS", "3600")))
    except ValueError:
        market_interval = 3600
    if market_interval > 0:
        market_sync_task = asyncio.create_task(_market_sync_worker(market_interval))

    yield
    # Shutdown actions
    for task in (expiry_task, notif_task, market_sync_task):
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
    await close_database_connections()

app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    lifespan=lifespan
)

# Attach rate limiter & structured error reference handlers
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(SlowAPIMiddleware)


@app.exception_handler(StarletteHTTPException)
async def http_exception_with_request_id(request: Request, exc: StarletteHTTPException):
    req_id = getattr(request.state, "request_id", None) or str(uuid.uuid4())
    payload = {"detail": exc.detail}
    if exc.status_code >= 500 or exc.status_code == 429:
        payload["request_id"] = req_id
    headers = dict(getattr(exc, "headers", None) or {})
    headers["X-Request-Id"] = req_id
    return JSONResponse(status_code=exc.status_code, content=payload, headers=headers)

# Custom Security Headers & Structured Error Monitoring Middleware
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    started = time.perf_counter()
    raw_req_id = (request.headers.get("X-Request-Id") or "").strip()
    if raw_req_id and re.match(r"^[A-Za-z0-9\-_]{6,64}$", raw_req_id):
        request_id = raw_req_id
    else:
        request_id = str(uuid.uuid4())
    request.state.request_id = request_id

    try:
        response = await call_next(request)
    except Exception as exc:
        safe_err = redact_sensitive_text(f"{type(exc).__name__}: {str(exc)[:300]}")
        logger.exception(
            "UNHANDLED_ERROR request_id=%s method=%s path=%s status=500 error=%s",
            request_id,
            request.method,
            request.url.path,
            safe_err,
        )
        try:
            if db_instance.db is not None:
                await db_instance.db["error_logs"].insert_one({
                    "id": request_id,
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status_code": 500,
                    "error": safe_err,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                day_key = datetime.now(timezone.utc).strftime("%Y-%m-%d")
                await notify_admins(
                    db_instance.db,
                    category="system",
                    title_key="system.error.title",
                    body_key="system.error.body",
                    params={"status": 500, "method": request.method, "path": request.url.path},
                    priority="critical",
                    action_url="/admin/error-logs",
                    dedup_key=f"sys_500:{request.method}:{request.url.path}:{day_key}",
                )
        except Exception:
            pass
        return JSONResponse(
            status_code=500,
            headers={"X-Request-Id": request_id},
            content={
                "detail": "We couldn't complete your request right now. Please try again in a moment.",
                "request_id": request_id,
            },
        )

    duration_ms = round((time.perf_counter() - started) * 1000, 1)
    if response.status_code >= 500:
        logger.error(
            "HTTP_SERVER_ERROR request_id=%s method=%s path=%s status=%s duration_ms=%s",
            request_id,
            request.method,
            request.url.path,
            response.status_code,
            duration_ms,
        )
        try:
            if db_instance.db is not None:
                await db_instance.db["error_logs"].insert_one({
                    "id": request_id,
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status_code": response.status_code,
                    "error": f"HTTP {response.status_code}",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                day_key = datetime.now(timezone.utc).strftime("%Y-%m-%d")
                await notify_admins(
                    db_instance.db,
                    category="system",
                    title_key="system.error.title",
                    body_key="system.error.body",
                    params={"status": response.status_code, "method": request.method, "path": request.url.path},
                    priority="critical",
                    action_url="/admin/error-logs",
                    dedup_key=f"sys_{response.status_code}:{request.method}:{request.url.path}:{day_key}",
                )
        except Exception:
            pass

    response.headers["X-Request-Id"] = request_id
    response.headers["X-Process-Time-Ms"] = str(duration_ms)
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self' 'unsafe-inline' checkout.razorpay.com https://www.googletagmanager.com; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' fonts.googleapis.com; font-src 'self' fonts.gstatic.com; connect-src 'self' http://localhost:* ws://localhost:* api.openweathermap.org https://router.project-osrm.org https://www.google-analytics.com https://region1.google-analytics.com;"
    return response

os.makedirs("uploads", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

from starlette.middleware.sessions import SessionMiddleware

# Set up CORS (explicit configured origins + Vercel preview & localhost regex)
_explicit_cors_origins = [
    o.strip().rstrip("/")
    for o in f"{settings.FRONTEND_URL},{settings.ALLOWED_FRONTEND_ORIGINS}".split(",")
    if o and o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(dict.fromkeys(_explicit_cors_origins)),
    allow_origin_regex=r"https?://localhost:.*|https?://127\.0\.0\.1:.*|https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["set-cookie", "X-Refresh-Token", "X-Request-Id"],
)

# Authlib requires session middleware
app.add_middleware(SessionMiddleware, secret_key=settings.SECRET_KEY)

# Include Routers
app.include_router(auth.router, prefix=f"{settings.API_V1_STR}/auth", tags=["Authentication"])
from app.api.routes import oauth
app.include_router(oauth.router, prefix=f"{settings.API_V1_STR}/oauth", tags=["OAuth"])
app.include_router(admin.router, prefix=f"{settings.API_V1_STR}/admin", tags=["Admin"])
app.include_router(predict.router, prefix=f"{settings.API_V1_STR}/ml", tags=["Machine Learning"])
app.include_router(reports.router, prefix=f"{settings.API_V1_STR}/reports", tags=["Reports"])
app.include_router(finance.router, prefix=f"{settings.API_V1_STR}/finance", tags=["Finance"])
app.include_router(chat.router, prefix=f"{settings.API_V1_STR}/chat", tags=["AI Chatbot"])
app.include_router(agronomy.router, prefix=f"{settings.API_V1_STR}/agronomy", tags=["Agronomy"])
app.include_router(marketplace.router, prefix=f"{settings.API_V1_STR}/marketplace", tags=["Marketplace"])
app.include_router(seller.router, prefix=f"{settings.API_V1_STR}/seller", tags=["Seller Portal"])
app.include_router(schemes.router, prefix=f"{settings.API_V1_STR}/schemes", tags=["Govt Schemes"])
app.include_router(payments.router, prefix=f"{settings.API_V1_STR}/payments", tags=["Payments"])
app.include_router(subscriptions.router, prefix=f"{settings.API_V1_STR}/subscriptions", tags=["Subscriptions"])
app.include_router(ads.router, prefix=f"{settings.API_V1_STR}/ads", tags=["Sponsored Ads"])
app.include_router(farms.router, prefix=f"{settings.API_V1_STR}", tags=["Farms"])
app.include_router(invoices.router, prefix=f"{settings.API_V1_STR}/invoices", tags=["Invoices"])
app.include_router(shipping.router, prefix=f"{settings.API_V1_STR}/shipping", tags=["Shipping"])
app.include_router(consultations.router, prefix=f"{settings.API_V1_STR}/consultations", tags=["Consultations"])
app.include_router(delivery_admin.router, prefix=f"{settings.API_V1_STR}/admin/delivery", tags=["Admin Delivery Management"])
app.include_router(delivery.router, prefix=f"{settings.API_V1_STR}/delivery", tags=["Delivery"])
app.include_router(addresses.router, prefix=f"{settings.API_V1_STR}/addresses", tags=["Saved Addresses"])
app.include_router(organizations.router, prefix=f"{settings.API_V1_STR}/organizations", tags=["Organizations"])
app.include_router(b2b.router, prefix=f"{settings.API_V1_STR}/b2b", tags=["B2B API"])

app.include_router(calendar.router, prefix=f"{settings.API_V1_STR}/calendar", tags=["Calendar"])
app.include_router(notifications.router, prefix=f"{settings.API_V1_STR}/notifications", tags=["Notifications"])
app.include_router(drones.router, prefix=f"{settings.API_V1_STR}/drones", tags=["Drones"])
app.include_router(mlops.router, prefix=f"{settings.API_V1_STR}/mlops", tags=["MLOps Dashboard"])
app.include_router(commodity.router, prefix=f"{settings.API_V1_STR}/commodity", tags=["Commodity Pricing"])
app.include_router(search.router, prefix=f"{settings.API_V1_STR}/search", tags=["Global Search"])
app.include_router(weather.router, prefix=f"{settings.API_V1_STR}/weather", tags=["Weather Forecast"])
app.include_router(inventory.router, prefix=f"{settings.API_V1_STR}/inventory", tags=["Warehouse Inventory"])
app.include_router(cms.router, prefix=f"{settings.API_V1_STR}/cms", tags=["CMS"])
app.include_router(support.router, prefix=f"{settings.API_V1_STR}/support", tags=["Support & Helpdesk"])
from app.api.routes import public as public_routes
app.include_router(public_routes.router, prefix=f"{settings.API_V1_STR}/public", tags=["Public Stats"])
from app.api.websockets import notifications as ws_notifications
app.include_router(ws_notifications.router, tags=["WebSockets"])

@app.get("/")
def root():
    return {"message": "Welcome to the AI Crop Disease Detection API"}

@app.get(f"{settings.API_V1_STR}/health")
def health_check():
    return {"status": "ok"}
