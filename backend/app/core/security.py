import base64
import hashlib
import hmac
import re
import secrets
import struct
import time
import urllib.parse
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, List, Optional, Tuple, Union

import bcrypt
import jwt

from app.core.config import settings

ALGORITHM = "HS256"

_COMMON_WEAK_PASSWORDS = {
    "password",
    "password1",
    "password12",
    "password123",
    "password@123",
    "12345678",
    "123456789",
    "1234567890",
    "qwerty123",
    "qwerty@123",
    "admin123",
    "admin@123",
    "welcome123",
    "letmein123",
    "dragri123",
    "dragriai",
    "abcdefgh",
    "iloveyou",
}

# Precomputed valid bcrypt hash used to equalize timing when account lookup misses
_DUMMY_BCRYPT_HASH = bcrypt.hashpw(b"timing-equalizer-secret-placeholder", bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))


def dummy_verify_password(plain_password: str) -> None:
    """Run a constant-cost bcrypt comparison to prevent email-enumeration timing side-channels."""
    try:
        bcrypt.checkpw((plain_password or "").encode("utf-8"), _DUMMY_BCRYPT_HASH.encode("utf-8"))
    except Exception:
        pass


def get_password_hash(password: str) -> str:
    salt = bcrypt.gensalt(rounds=12)
    hashed = bcrypt.hashpw(password.encode("utf-8"), salt)
    return hashed.decode("utf-8")


def validate_password_policy(
    password: str,
    *,
    email: Optional[str] = None,
    name: Optional[str] = None,
) -> None:
    """
    Enforces production NIST/OWASP password hygiene:
    - 8 to 128 characters
    - Blocks common weak passwords and personal identifier reuse
    - Requires at least 3 of 4 character classes (upper, lower, digit, symbol)
    Raises ValueError with clear user-facing guidance on violation.
    """
    if not isinstance(password, str) or len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if len(password) > 128:
        raise ValueError("Password must be 128 characters or fewer.")

    low = password.strip().lower()
    if low in _COMMON_WEAK_PASSWORDS:
        raise ValueError("This password is too common. Please choose a stronger unique password.")

    if email and "@" in email:
        local = email.split("@", 1)[0].strip().lower()
        if len(local) >= 4 and local in low:
            raise ValueError("Password cannot contain your email username.")

    if name:
        for part in re.split(r"\s+", name.strip().lower()):
            if len(part) >= 4 and part in low:
                raise ValueError("Password cannot contain your name.")

    classes = 0
    if re.search(r"[A-Z]", password):
        classes += 1
    if re.search(r"[a-z]", password):
        classes += 1
    if re.search(r"[0-9]", password):
        classes += 1
    if re.search(r"[^A-Za-z0-9]", password):
        classes += 1

    if classes < 3:
        raise ValueError(
            "Password must include at least 3 of the following: uppercase letter, lowercase letter, number, and special character."
        )


def hash_token(token: str) -> str:
    """Generate SHA-256 hash of token for secure indexing and lookup in database."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_access_token(
    subject: Union[str, Any],
    expires_delta: Optional[timedelta] = None,
    token_version: int = 0,
    mfa_verified: bool = False,
) -> str:
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)

    to_encode = {
        "exp": expire,
        "sub": str(subject),
        "type": "access",
        "tv": int(token_version or 0),
        "amr": ["pwd", "mfa"] if mfa_verified else ["pwd"],
        "mfa": bool(mfa_verified),
        "jti": str(uuid.uuid4()),
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=ALGORITHM)


def create_refresh_token(
    subject: Union[str, Any],
    expires_delta: Optional[timedelta] = None,
    family_id: Optional[str] = None,
) -> str:
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(days=getattr(settings, "REFRESH_TOKEN_EXPIRE_DAYS", 30))

    to_encode = {
        "exp": expire,
        "sub": str(subject),
        "type": "refresh",
        "jti": str(uuid.uuid4()),
        "fid": family_id or str(uuid.uuid4()),
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=ALGORITHM)


def create_mfa_challenge_token(
    subject: Union[str, Any],
    remember_me: bool = True,
    expires_delta: Optional[timedelta] = None,
) -> str:
    """Create short-lived 5-minute MFA step-up challenge token (cannot access protected routes)."""
    expire = datetime.now(timezone.utc) + (expires_delta or timedelta(minutes=5))
    to_encode = {
        "exp": expire,
        "sub": str(subject),
        "type": "mfa_challenge",
        "rm": bool(remember_me),
        "jti": str(uuid.uuid4()),
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=ALGORITHM)


def create_reset_token(subject: Union[str, Any], expires_delta: Optional[timedelta] = None) -> str:
    """Create a dedicated single-use password reset token."""
    expire = datetime.now(timezone.utc) + (expires_delta or timedelta(minutes=15))
    to_encode = {
        "exp": expire,
        "sub": str(subject),
        "type": "reset",
        "jti": str(uuid.uuid4()),
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str) -> dict:
    """Safely decode and validate JWT signature and expiration."""
    return jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])


# ─── RFC 6238 TOTP & Single-Use Backup Recovery Codes ────────────────────────

def generate_totp_secret() -> str:
    """Generate a cryptographically random 160-bit Base32 TOTP secret."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def build_totp_uri(secret: str, account_label: str, issuer: str = "Dr Agri AI") -> str:
    safe_issuer = urllib.parse.quote(issuer)
    safe_label = urllib.parse.quote(f"{issuer}:{account_label}")
    return f"otpauth://totp/{safe_label}?secret={secret}&issuer={safe_issuer}&algorithm=SHA1&digits=6&period=30"


def _totp_code_for_step(secret: str, step: int, digits: int = 6) -> str:
    padded = secret.strip().upper() + ("=" * ((8 - len(secret.strip()) % 8) % 8))
    key = base64.b32decode(padded, casefold=True)
    msg = struct.pack(">Q", step)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(code_int % (10 ** digits)).zfill(digits)


def compute_totp_code(secret: str, for_time: Optional[int] = None) -> str:
    ts = int(time.time() if for_time is None else for_time)
    return _totp_code_for_step(secret, ts // 30)


def verify_totp_code(
    secret: str,
    code: str,
    *,
    window: int = 1,
    last_used_step: Optional[int] = None,
    for_time: Optional[int] = None,
) -> Tuple[bool, Optional[int]]:
    """
    Verifies a 6-digit TOTP code with +-window step tolerance and replay prevention.
    Returns (is_valid, matched_step).
    """
    clean = re.sub(r"[\s-]", "", str(code or ""))
    if not (secret and clean.isdigit() and len(clean) == 6):
        return False, None

    current_step = int(time.time() if for_time is None else for_time) // 30
    for offset in range(-window, window + 1):
        step = current_step + offset
        if step < 0:
            continue
        if last_used_step is not None and step <= last_used_step:
            continue
        expected = _totp_code_for_step(secret, step)
        if secrets.compare_digest(expected, clean):
            return True, step
    return False, None


def generate_backup_codes(count: int = 8) -> Tuple[List[str], List[str]]:
    """
    Generates plaintext recovery codes (ABCD-EFGH) and matching SHA-256 hashes.
    Plaintext codes are returned once; only hashes are stored in MongoDB.
    """
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    plaintext: List[str] = []
    hashed: List[str] = []
    for _ in range(count):
        raw = "".join(secrets.choice(alphabet) for _ in range(8))
        formatted = f"{raw[:4]}-{raw[4:]}"
        plaintext.append(formatted)
        hashed.append(hash_token(raw))
    return plaintext, hashed


def normalize_backup_code(code: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(code or "").strip().upper())


def redact_sensitive_text(val: Any) -> str:
    """Scrub secrets, passwords, OTPs, JWTs, API keys, and Mongo URIs before server logs/DB storage."""
    s = str(val or "")
    s = re.sub(r"AIza[0-9A-Za-z\-_]{20,}", "[REDACTED_GOOGLE_KEY]", s)
    s = re.sub(r"rzp_(live|test)_[0-9A-Za-z]{8,}", "[REDACTED_RAZORPAY_KEY]", s)
    s = re.sub(r"SG\.[0-9A-Za-z\-_\.]{16,}", "[REDACTED_SENDGRID_KEY]", s)
    s = re.sub(r"\bre_[0-9A-Za-z_]{16,}", "[REDACTED_RESEND_KEY]", s)
    s = re.sub(r"\b(xkeysib|xsmtpsib)-[0-9A-Za-z\-]{16,}", "[REDACTED_BREVO_KEY]", s)
    s = re.sub(r"mongodb(\+srv)?://[^\s\"']+", "[REDACTED_MONGO_URI]", s)
    s = re.sub(r"(Bearer\s+)[A-Za-z0-9\._\-]{16,}", r"\1[REDACTED_TOKEN]", s, flags=re.IGNORECASE)
    s = re.sub(r"\beyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.?[A-Za-z0-9\-_]*", "[REDACTED_JWT]", s)
    s = re.sub(
        r"(?i)(password|passwd|secret|otp|token|api_key)\s*[:=]\s*['\"]?[^\s,;'\"]+",
        r"\1=[REDACTED]",
        s,
    )
    return s
