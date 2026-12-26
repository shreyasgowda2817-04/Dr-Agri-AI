import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
import redis.asyncio as redis
from app.core.config import settings

# 1. MongoDB for All Data (Structured and Unstructured)
class Database:
    client: AsyncIOMotorClient = None
    db = None

db_instance = Database()

# 2. Redis for Caching & WebSockets
class Cache:
    client: redis.Redis = None

cache_instance = Cache()

async def connect_to_databases():
    # Mongo (redact embedded credentials before logging)
    safe_url = settings.MONGODB_URL
    if "://" in safe_url and "@" in safe_url:
        scheme, rest = safe_url.split("://", 1)
        safe_url = f"{scheme}://***:***@{rest.split('@', 1)[1]}"
    print(f"Connecting to MongoDB at {safe_url}...")
    import certifi
    # Added serverSelectionTimeoutMS to prevent infinite hanging if network drops
    if "mongodb+srv" in settings.MONGODB_URL:
        db_instance.client = AsyncIOMotorClient(settings.MONGODB_URL, tlsCAFile=certifi.where(), tlsAllowInvalidCertificates=True, serverSelectionTimeoutMS=5000)
    else:
        db_instance.client = AsyncIOMotorClient(settings.MONGODB_URL, tlsAllowInvalidCertificates=True, serverSelectionTimeoutMS=5000)
    db_instance.db = db_instance.client[settings.DATABASE_NAME]
    
    # Ensure indexes for unique fields & TTL cleanup
    try:
        await db_instance.db["users"].create_index("email", unique=True)
        await db_instance.db["users"].create_index("id", unique=True)
        await db_instance.db["users"].create_index("phone", sparse=True)
        await db_instance.db["refresh_tokens"].create_index("token_hash")
        await db_instance.db["refresh_tokens"].create_index("user_id")
        await db_instance.db["refresh_tokens"].create_index("family_id")
        await db_instance.db["refresh_tokens"].create_index("expires_at", expireAfterSeconds=0)
        await db_instance.db["otp_codes"].create_index("expires_at", expireAfterSeconds=0)
        await db_instance.db["email_otps"].create_index([("email", 1), ("purpose", 1)])
        await db_instance.db["email_otps"].create_index("expires_at", expireAfterSeconds=0)
        await db_instance.db["webauthn_challenges"].create_index("expires_at", expireAfterSeconds=0)
        await db_instance.db["security_audit_logs"].create_index([("user_id", 1), ("created_at", -1)])
        await db_instance.db["password_reset_tokens"].create_index("expires_at", expireAfterSeconds=0)
        await db_instance.db["disease_reports"].create_index([("user_id", 1), ("created_at", -1)])
        await db_instance.db["farm_plots"].create_index("id", unique=True)
        await db_instance.db["crops"].create_index("id", unique=True)
        await db_instance.db["crop_tasks"].create_index([("user_id", 1), ("farm_id", 1), ("scheduled_date", 1)])
        await db_instance.db["orders"].create_index("id", unique=True)
        await db_instance.db["orders"].create_index("order_ref", unique=True)
        await db_instance.db["shipments"].create_index("order_id", unique=True)
        await db_instance.db["shipments"].create_index([("driver_id", 1), ("delivery_status", 1)])
        await db_instance.db["delivery_partners"].create_index("user_id", unique=True)
        await db_instance.db["delivery_partners"].create_index([("is_online", 1), ("is_verified", 1)])
        await db_instance.db["delivery_assignments"].create_index([("order_id", 1), ("status", 1)])
        await db_instance.db["delivery_assignments"].create_index([("driver_id", 1), ("status", 1)])
        await db_instance.db["delivery_status_history"].create_index([("order_id", 1), ("timestamp", 1)])
        await db_instance.db["delivery_attempts"].create_index([("order_id", 1), ("attempt_number", 1)])
        await db_instance.db["delivery_verifications"].create_index([("order_id", 1), ("created_at", -1)])
        await db_instance.db["partner_locations"].create_index([("driver_id", 1), ("recorded_at", -1)])
        await db_instance.db["partner_locations"].create_index("recorded_at", expireAfterSeconds=604800)
        await db_instance.db["delivery_earnings"].create_index("order_id", unique=True)
        await db_instance.db["delivery_earnings"].create_index([("driver_id", 1), ("earned_at", -1)])
        await db_instance.db["delivery_returns"].create_index([("order_id", 1), ("status", 1)])
        await db_instance.db["saved_addresses"].create_index("id", unique=True)
        await db_instance.db["saved_addresses"].create_index([("user_id", 1), ("is_default", -1)])
        await db_instance.db["notifications"].create_index("id", unique=True)
        await db_instance.db["notifications"].create_index([("user_id", 1), ("created_at", -1)])
        await db_instance.db["notifications"].create_index([("user_id", 1), ("is_read", 1)])
        await db_instance.db["notifications"].create_index(
            [("user_id", 1), ("dedup_key", 1)],
            unique=True,
            sparse=True,
        )
        await db_instance.db["notifications"].create_index("expires_at", expireAfterSeconds=0)
        await db_instance.db["notification_preferences"].create_index("user_id", unique=True)
        await db_instance.db["notification_preferences"].create_index([("mitra_proactive", 1), ("mitra_next_due_at", 1), ("user_id", 1)])
        await db_instance.db["crop_tasks"].create_index([("user_id", 1), ("is_completed", 1), ("completed_at", 1)])
        await db_instance.db["push_subscriptions"].create_index("endpoint", unique=True)
        await db_instance.db["push_subscriptions"].create_index("user_id")
        await db_instance.db["notification_jobs"].create_index("job_key", unique=True)
        await db_instance.db["notification_jobs"].create_index("expires_at", expireAfterSeconds=0)
        await db_instance.db["active_calls"].create_index([("status", 1), ("created_at", -1)])
        await db_instance.db["ads"].create_index([("status", 1), ("start_date", 1), ("end_date", 1)])
        await db_instance.db["ad_events"].create_index([("ad_id", 1), ("event_type", 1), ("client_hash", 1), ("timestamp", -1)])
        await db_instance.db["audit_logs"].create_index([("created_at", -1)])
        await db_instance.db["carts"].create_index("user_id", unique=True)
        await db_instance.db["wishlists"].create_index("user_id", unique=True)
        await db_instance.db["recently_viewed"].create_index([("user_id", 1), ("viewed_at", -1)])
        await db_instance.db["seller_profiles"].create_index("user_id", unique=True)
        await db_instance.db["seller_payouts"].create_index([("seller_id", 1), ("created_at", -1)])
        await db_instance.db["stock_reservations"].create_index("expires_at", expireAfterSeconds=0)
        await db_instance.db["stock_reservations"].create_index("order_ref", sparse=True)
        await db_instance.db["webhook_events"].create_index("event_id", unique=True)
        await db_instance.db["coupons"].create_index("code", unique=True, sparse=True)
        
        # Indexes for market predictions & price alerts
        await db_instance.db["market_prices"].create_index(
            [("state", 1), ("district", 1), ("market", 1), ("commodity", 1), ("date", -1)],
            unique=True
        )
        await db_instance.db["price_alerts"].create_index([("user_id", 1), ("created_at", -1)])
        await db_instance.db["assistant_events"].create_index("at", expireAfterSeconds=2592000)
        await db_instance.db["assistant_requests"].create_index("at", expireAfterSeconds=604800)
        await db_instance.db["assistant_faq"].create_index("lang")
        await db_instance.db["mitra_budget"].create_index("expires_at", expireAfterSeconds=0)
        await db_instance.db["mitra_plans"].create_index("expires_at", expireAfterSeconds=0)
        await db_instance.db["mitra_plans"].create_index("user_id")
        await db_instance.db["crop_tasks"].create_index([("user_id", 1), ("crop_id", 1), ("is_completed", 1), ("scheduled_date", 1)])
        await db_instance.db["assistant_events"].create_index([("source", 1), ("at", -1)])
        await db_instance.db["crops"].create_index([("user_id", 1), ("planting_date", -1)])
        await db_instance.db["crop_tasks"].create_index([("user_id", 1), ("is_completed", 1), ("scheduled_date", 1)])
        await db_instance.db["expenses"].create_index([("user_id", 1), ("date", -1)])
        await db_instance.db["revenues"].create_index([("user_id", 1), ("date", -1)])
        await db_instance.db["expenses"].create_index([("user_id", 1), ("idempotency_key", 1)])
        await db_instance.db["revenues"].create_index([("user_id", 1), ("idempotency_key", 1)])
    except Exception as e:
        print(f"Error creating MongoDB indexes: {e}")
        
    print(f"Connected to MongoDB: {settings.DATABASE_NAME} and indexes initialized.")

    # Redis
    REDIS_URL = getattr(settings, "REDIS_URL", "redis://localhost:6379/0")
    cache_instance.client = redis.from_url(REDIS_URL, decode_responses=True)
    try:
        await cache_instance.client.ping()
        print("Connected to Redis Cache.")
    except Exception as e:
        print(f"Redis not available (skipping): {e}")

async def close_database_connections():
    print("Closing database connections...")
    if db_instance.client:
        db_instance.client.close()
    if cache_instance.client:
        await cache_instance.client.close()
    print("Database connections closed.")

def get_db():
    return db_instance.db

def get_mongo_db():
    return db_instance.db

# To satisfy legacy route dependencies temporarily during migration
def get_sql_db():
    return db_instance.db

def get_redis():
    return cache_instance.client
