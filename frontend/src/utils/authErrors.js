/**
 * Centralized, privacy-safe, multilingual authentication error & field validator helper.
 * Maps HTTP statuses, timeouts, offline states, and server errors into farmer-friendly messages
 * without ever exposing raw tracebacks, MongoDB exceptions, or revealing registered emails.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmailFormat(value) {
  return EMAIL_RE.test(String(value || '').trim());
}

export function validateMobileDigits(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length === 10;
}

const INTERNAL_LEAK_RE =
  /internal server error|notimplementederror|traceback|mongodb|pymongo|objectid|sql|keyerror|attributeerror|typeerror|valueerror|connection refused|econnrefused|incident has been logged/i;

const CONTEXT_UNEXPECTED_KEYS = {
  login: ['auth_err_unexpected_login', "We couldn't sign you in right now. Please try again in a moment."],
  register: ['auth_err_unexpected_register', "We couldn't create your account right now. Please try again in a moment."],
  forgot: ['auth_err_unexpected_forgot', "We couldn't send the reset link right now. Please try again in a moment."],
  reset: ['auth_err_unexpected_reset', "We couldn't update your password right now. Please try again in a moment."],
  otp: ['auth_err_unexpected_login', "We couldn't sign you in right now. Please try again in a moment."],
};

function sanitizeBackendDetail(detail) {
  if (typeof detail !== 'string') return '';
  const cleaned = detail.trim();
  if (!cleaned || INTERNAL_LEAK_RE.test(cleaned)) return '';
  return cleaned;
}

export function parseAuthError(err, t, { context = 'login' } = {}) {
  const translate = typeof t === 'function' ? t : (_k, fallback) => fallback;
  const isOffline =
    typeof navigator !== 'undefined' && navigator.onLine === false;

  const status = err?.response?.status;
  const rawDetail = err?.response?.data?.detail;
  const requestId =
    err?.response?.data?.request_id ||
    err?.response?.headers?.['x-request-id'] ||
    null;

  if (isOffline) {
    return {
      code: 'offline',
      message: translate('auth_err_offline', 'You are offline. Please check your internet connection.'),
      retryable: true,
      requestId,
    };
  }

  const errCode = String(err?.code || '').toUpperCase();
  const errMsg = String(err?.message || '');
  if (errCode === 'ECONNABORTED' || errCode === 'ETIMEDOUT' || /timeout/i.test(errMsg)) {
    return {
      code: 'timeout',
      message: translate('auth_err_timeout', 'Taking longer than expected. Please try again.'),
      retryable: true,
      requestId,
    };
  }

  if (!err?.response) {
    return {
      code: 'unavailable',
      message: translate('auth_err_unavailable', 'Our service is temporarily unavailable. Please try again later.'),
      retryable: true,
      requestId,
    };
  }

  if (status === 502 || status === 503 || status === 504) {
    const safe503 = sanitizeBackendDetail(rawDetail);
    const isDeliverySpecific =
      context !== 'login' &&
      safe503 &&
      /\b(sms|otp|reset email|verification email)\b/i.test(safe503);
    return {
      code: 'unavailable',
      message: isDeliverySpecific
        ? safe503
        : translate('auth_err_unavailable', 'Our service is temporarily unavailable. Please try again later.'),
      retryable: true,
      requestId,
    };
  }

  if (status >= 500) {
    const [key, fallback] = CONTEXT_UNEXPECTED_KEYS[context] || CONTEXT_UNEXPECTED_KEYS.login;
    return {
      code: 'server_error',
      message: translate(key, fallback),
      retryable: true,
      requestId,
    };
  }

  if (status === 429 || status === 423) {
    return {
      code: 'rate_limit',
      message: translate('auth_err_too_many_attempts', 'Too many attempts. Please wait before trying again.'),
      retryable: false,
      requestId,
    };
  }

  if (status === 401) {
    if (context === 'login') {
      return {
        code: 'invalid_credentials',
        message: translate('auth_err_invalid_credentials', 'Incorrect email or password. Please try again.'),
        retryable: false,
        requestId,
      };
    }
    if (context === 'otp') {
      const safeOtp = sanitizeBackendDetail(rawDetail);
      return {
        code: 'invalid_otp',
        message: safeOtp || translate('auth_err_invalid_otp', 'Invalid or expired verification code. Please try again.'),
        retryable: false,
        requestId,
      };
    }
    return {
      code: 'session_expired',
      message: translate('auth_err_session_expired', 'Your session has expired. Please sign in again.'),
      retryable: false,
      requestId,
    };
  }

  if (status === 403) {
    const safe403 = sanitizeBackendDetail(rawDetail);
    return {
      code: 'forbidden',
      message: safe403 || translate('auth_err_unavailable', 'Our service is temporarily unavailable. Please try again later.'),
      retryable: false,
      requestId,
    };
  }

  const safeMsg = sanitizeBackendDetail(rawDetail);
  if (safeMsg) {
    return {
      code: 'validation',
      message: safeMsg,
      retryable: false,
      requestId,
    };
  }

  const [key, fallback] = CONTEXT_UNEXPECTED_KEYS[context] || CONTEXT_UNEXPECTED_KEYS.login;
  return {
    code: 'unknown',
    message: translate(key, fallback),
    retryable: status >= 500,
    requestId,
  };
}
