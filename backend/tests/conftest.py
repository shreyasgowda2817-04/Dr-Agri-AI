"""Set test defaults before test modules import the cached app settings."""

import os
import secrets

# Override inherited settings and values supplied by local dotenv files.
os.environ.update(
    ENVIRONMENT="test",
    SECRET_KEY=secrets.token_urlsafe(48),
    MONGODB_URL="mongodb://127.0.0.1:27017",
    DATABASE_NAME=f"dr_agri_test_{os.getpid()}",
    REDIS_URL="",
    ML_SERVICE_URL="",
    GEMINI_API_KEY="",
    OPENWEATHERMAP_API_KEY="",
    DATA_GOV_API_KEY="",
    CLOUDINARY_CLOUD_NAME="",
    CLOUDINARY_API_KEY="",
    CLOUDINARY_API_SECRET="",
    RAZORPAY_KEY_ID="",
    RAZORPAY_KEY_SECRET="",
    RAZORPAY_WEBHOOK_SECRET="",
    GOOGLE_CLIENT_ID="",
    GOOGLE_CLIENT_SECRET="",
    EMAIL_USER="",
    EMAIL_PASS="",
    SENDGRID_API_KEY="",
    TWILIO_ACCOUNT_SID="",
    TWILIO_AUTH_TOKEN="",
    VAPID_PRIVATE_KEY="",
)
