from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict
from functools import lru_cache

_BACKEND_ENV_FILE = str(Path(__file__).resolve().parents[2] / ".env")

class Settings(BaseSettings):
    PROJECT_NAME: str = "Crop Disease Detection API"
    API_V1_STR: str = "/api/v1"
    
    # Environment & Security
    ENVIRONMENT: str = "development"
    SECRET_KEY: str = "your-super-secret-key-change-in-production"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30 # 30 minutes short-lived access token
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30 # 30 days persistent refresh token
    COOKIE_SECURE: bool = True
    COOKIE_SAMESITE: str = "none"
    COOKIE_DOMAIN: str | None = None
    ALLOW_MOCK_PAYMENTS: bool = False
    ALLOW_DEMO_AUTH: bool = False
    MAX_FAILED_LOGIN_ATTEMPTS: int = 5
    ACCOUNT_LOCKOUT_MINUTES: int = 15
    REQUIRE_ADMIN_2FA: bool = False
    
    # Database
    MONGODB_URL: str = "mongodb://localhost:27017"
    DATABASE_NAME: str = "crop_disease_db"

    # AI Integration
    GEMINI_API_KEY: str | None = None
    GEMINI_PRIMARY_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_FALLBACK_MODELS: str = "gemini-flash-lite-latest,gemini-3.5-flash,gemini-flash-latest"
    GEMINI_MAX_ATTEMPTS: int = 4
    GEMINI_PER_ATTEMPT_TIMEOUT: float = 15.0
    GEMINI_TOTAL_TIMEOUT: float = 45.0
    GEMINI_COOLDOWN_SECONDS: int = 60
    GEMINI_TRANSIENT_COOLDOWN_SECONDS: int = 15
    ML_SERVICE_URL: str | None = None

    def get_gemini_model_chain(self) -> list[str]:
        """
        Returns a deduplicated, ordered chain of Gemini models starting with
        the primary model followed by configured fallback models.
        """
        chain: list[str] = []
        
        def clean_model_name(name: str | None) -> str | None:
            if not name:
                return None
            m = name.strip()
            if m.startswith("models/"):
                m = m[7:].strip()
            return m if m else None

        primary = clean_model_name(self.GEMINI_PRIMARY_MODEL)
        if primary:
            chain.append(primary)

        if self.GEMINI_FALLBACK_MODELS:
            raw_fallbacks = self.GEMINI_FALLBACK_MODELS.split(",")
            for raw in raw_fallbacks:
                cleaned = clean_model_name(raw)
                if cleaned and cleaned not in chain:
                    chain.append(cleaned)
                    
        return chain if chain else ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash"]

    def get_gemini_fallback_models(self) -> list[str]:
        """Returns the fallback models in order (excluding primary)."""
        chain = self.get_gemini_model_chain()
        return chain[1:] if len(chain) > 1 else []

    # Cloud Storage (Cloudinary)
    CLOUDINARY_CLOUD_NAME: str | None = None
    CLOUDINARY_API_KEY: str | None = None
    CLOUDINARY_API_SECRET: str | None = None

    # Weather (OpenWeatherMap)
    OPENWEATHERMAP_API_KEY: str | None = None

    # Market Prices (India Open Government Data / Agmarknet API)
    DATA_GOV_API_KEY: str | None = None
    DATA_GOV_AGMARKNET_RESOURCE_ID: str = "9ef84268-d588-465a-a308-a864a43d0070"
    DATA_GOV_HISTORICAL_RESOURCE_ID: str = "35985678-0d79-46b4-9ed6-6f13308a1d24"

    # Payments (Razorpay)
    RAZORPAY_KEY_ID: str | None = None
    RAZORPAY_KEY_SECRET: str | None = None
    RAZORPAY_WEBHOOK_SECRET: str | None = None

    # WebAuthn / Passkeys
    RP_ID: str = "localhost"
    RP_NAME: str = "Dr Agri AI"
    RP_ORIGIN: str = "http://localhost:5173"

    # Google OAuth
    GOOGLE_CLIENT_ID: str | None = None
    GOOGLE_CLIENT_SECRET: str | None = None

    # Email (HTTPS transactional delivery: Brevo primary, verified-domain Resend secondary, SendGrid, or explicit SMTP)
    EMAIL_PROVIDER: str = "auto"
    EMAIL_FROM_NAME: str = "Dr Agri AI"
    SMTP_SERVER: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    EMAIL_USER: str | None = None
    EMAIL_PASS: str | None = None
    SENDGRID_API_KEY: str | None = None
    SENDGRID_FROM_EMAIL: str | None = None
    BREVO_API_KEY: str | None = None
    BREVO_FROM_EMAIL: str | None = None
    BREVO_FROM_NAME: str = "Dr Agri AI"
    RESEND_API_KEY: str | None = None
    RESEND_FROM_EMAIL: str | None = None

    # Email OTP security policy
    OTP_EXPIRY_MINUTES: int = 5
    OTP_RESEND_COOLDOWN_SECONDS: int = 60
    OTP_MAX_ATTEMPTS: int = 5

    # Mitra Cloud AI Runtime Ceilings
    MITRA_CLOUD_ENABLED: bool = False
    MITRA_USER_RPM: int = 2
    MITRA_GLOBAL_RPM: int = 5
    MITRA_GLOBAL_RPD: int = 30
    MITRA_CONCURRENCY: int = 2
    MITRA_QUEUE: int = 8
    MITRA_FAQ_TTL: int = 30

    # SMS (Twilio)
    TWILIO_ACCOUNT_SID: str | None = None
    TWILIO_AUTH_TOKEN: str | None = None
    TWILIO_FROM_NUMBER: str | None = None

    # Browser Web Push (Optional VAPID keys for pywebpush)
    VAPID_PUBLIC_KEY: str | None = None
    VAPID_PRIVATE_KEY: str | None = None
    VAPID_SUBJECT: str = "mailto:support@dragri.in"

    # WebRTC STUN / TURN (Server-managed; never expose static secrets to frontend)
    WEBRTC_STUN_URLS: str = "stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302,stun:stun2.l.google.com:19302,stun:stun.cloudflare.com:3478"
    WEBRTC_TURN_URLS: str | None = None
    WEBRTC_TURN_STATIC_AUTH_SECRET: str | None = None
    WEBRTC_TURN_TTL_SECONDS: int = 3600
    WEBRTC_TURN_USERNAME: str | None = None
    WEBRTC_TURN_CREDENTIAL: str | None = None
    WEBRTC_METERED_DOMAIN: str | None = None
    WEBRTC_METERED_API_KEY: str | None = None
    WEBRTC_ICE_TRANSPORT_POLICY: str = "all"

    # Frontend (for generating reset links & OAuth origin allowlist)
    FRONTEND_URL: str = "http://localhost:5173"
    ALLOWED_FRONTEND_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"

    # Settings config ensures it reads from backend/.env reliably regardless of working directory
    model_config = SettingsConfigDict(
        env_file=(_BACKEND_ENV_FILE, ".env", "backend/.env"),
        env_file_encoding="utf-8",
        extra="ignore"
    )

@lru_cache()
def get_settings():
    return Settings()

settings = get_settings()
