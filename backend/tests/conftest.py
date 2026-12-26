"""Pytest session bootstrap ensuring safe, isolated non-production configuration."""

import os

# Override external integration credentials and database targets before app.core.config
# instantiates Settings(), preventing tests from loading developer .env secrets or hitting
# production MongoDB, Razorpay, Twilio, Email, Cloudinary, or external AI APIs.
_ISOLATED_TEST_ENV = {
    "ENVIRONMENT": "test",
    "SECRET_KEY": "ci-test-secret-key-at-least-32-chars-long",
    "MONGODB_URL": "mongodb://127.0.0.1:27999",
    "DATABASE_NAME": "crop_disease_ci_test",
    "REDIS_URL": "redis://127.0.0.1:26379",
    "ALLOW_DEMO_AUTH": "true",
    "ALLOW_MOCK_PAYMENTS": "false",
    "DELIVERY_EXPIRE_INTERVAL_SECONDS": "0",
    "NOTIFICATION_SCHEDULER_INTERVAL_SECONDS": "0",
    "MARKET_SYNC_INTERVAL_SECONDS": "0",
    "GEMINI_API_KEY": "",
    "GOOGLE_API_KEY": "",
    "MITRA_CLOUD_ENABLED": "false",
    "MITRA_USER_RPM": "2",
    "MITRA_GLOBAL_RPM": "5",
    "MITRA_GLOBAL_RPD": "30",
    "MITRA_CONCURRENCY": "2",
    "MITRA_QUEUE": "8",
    "MITRA_FAQ_TTL": "30",
    "DATA_GOV_API_KEY": "",
    "OPENWEATHERMAP_API_KEY": "",
    "RAZORPAY_KEY_ID": "",
    "RAZORPAY_KEY_SECRET": "",
    "RAZORPAY_WEBHOOK_SECRET": "",
    "TWILIO_ACCOUNT_SID": "",
    "TWILIO_AUTH_TOKEN": "",
    "TWILIO_FROM_NUMBER": "",
    "EMAIL_PROVIDER": "auto",
    "SENDGRID_API_KEY": "",
    "SENDGRID_FROM_EMAIL": "",
    "BREVO_API_KEY": "",
    "BREVO_FROM_EMAIL": "",
    "BREVO_FROM_NAME": "Dr Agri AI",
    "RESEND_API_KEY": "",
    "RESEND_FROM_EMAIL": "",
    "EMAIL_USER": "",
    "EMAIL_PASS": "",
    "OTP_EXPIRY_MINUTES": "5",
    "OTP_RESEND_COOLDOWN_SECONDS": "60",
    "OTP_MAX_ATTEMPTS": "5",
    "CLOUDINARY_CLOUD_NAME": "",
    "CLOUDINARY_API_KEY": "",
    "CLOUDINARY_API_SECRET": "",
    "VAPID_PUBLIC_KEY": "",
    "VAPID_PRIVATE_KEY": "",
    "GOOGLE_CLIENT_ID": "",
    "GOOGLE_CLIENT_SECRET": "",
}

for _key, _value in _ISOLATED_TEST_ENV.items():
    os.environ[_key] = _value
