import { useTranslation } from 'react-i18next';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, Navigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { loginSuccess } from '../store/slices/authSlice';
import api from '../services/api';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  Phone,
  KeyRound,
  Fingerprint,
  ShieldCheck,
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Clock,
} from 'lucide-react';
import { toast } from 'react-toastify';
import SEO from '../seo/SEO.jsx';
import AuthControlsHeader from '../components/auth/AuthControlsHeader';
import AuthErrorAlert from '../components/auth/AuthErrorAlert';
import useAuthProviders from '../hooks/useAuthProviders';
import { resolveAuthorizedDestination } from '../utils/roleRouting';
import { readPendingMfa, storePendingMfa, clearPendingMfa } from '../utils/authStorage';
import { parseAuthError, validateEmailFormat, validateMobileDigits } from '../utils/authErrors';
import { resolveOAuthUrl } from '../utils/apiConfig';

function bufferToBase64url(buf) {
  const bytes = new Uint8Array(buf);
  let str = '';
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlToBuffer(b64url) {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const b64 = (b64url + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}

function formatMMSS(totalSeconds) {
  const s = Math.max(0, Number(totalSeconds) || 0);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const OAUTH_ERROR_MESSAGES = {
  access_denied: 'Google sign-in was cancelled. You can try again or choose another method.',
  cancelled: 'Google sign-in was cancelled.',
  email_unverified: 'Your Google account email is not verified. Please verify it with Google or use password sign-in.',
  account_conflict: 'This email is already linked to a different Google account. Sign in with your original method.',
  account_disabled: 'Your account is deactivated. Contact support for assistance.',
  missing_email: 'Google did not provide an email address for your account.',
  oauth_failed: 'Google sign-in could not be completed. Please try again.',
  service_unavailable: 'Our service is temporarily unavailable. Please try again later.',
};

const Login = () => {
  const { t, i18n } = useTranslation();
  const providers = useAuthProviders();

  const [authMode, setAuthMode] = useState('email'); // 'email' | 'otp' | 'email_otp'
  const userSelectedModeRef = useRef(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false); // Unchecked by default per security spec

  // Mobile OTP state
  const [phoneDigits, setPhoneDigits] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpExpirySecs, setOtpExpirySecs] = useState(0);
  const [otpResendCooldown, setOtpResendCooldown] = useState(0);

  // Email OTP state (inside More Sign-In Options)
  const [emailOtp, setEmailOtp] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpExpirySecs, setEmailOtpExpirySecs] = useState(0);
  const [emailOtpCooldown, setEmailOtpCooldown] = useState(0);

  // MFA challenge state
  const [mfaChallenge, setMfaChallenge] = useState(null);
  const [mfaMethod, setMfaMethod] = useState('totp');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaEmailSent, setMfaEmailSent] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [errorInfo, setErrorInfo] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const lastRetryRef = useRef(null);

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAuthenticated, isInitializing, authLoading } = useSelector((state) => state.auth);

  // Prioritize Mobile OTP on mobile viewports only when SMS delivery is operational
  useEffect(() => {
    if (
      !userSelectedModeRef.current &&
      providers.mobile_otp &&
      typeof window !== 'undefined' &&
      window.innerWidth < 1024
    ) {
      setAuthMode('otp');
    }
  }, [providers.mobile_otp]);

  // Countdown tick for OTP expiry & resend cooldown
  useEffect(() => {
    if (
      otpExpirySecs <= 0 &&
      otpResendCooldown <= 0 &&
      emailOtpExpirySecs <= 0 &&
      emailOtpCooldown <= 0
    ) {
      return undefined;
    }
    const timer = setInterval(() => {
      setOtpExpirySecs((s) => (s > 0 ? s - 1 : 0));
      setOtpResendCooldown((s) => (s > 0 ? s - 1 : 0));
      setEmailOtpExpirySecs((s) => (s > 0 ? s - 1 : 0));
      setEmailOtpCooldown((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpExpirySecs, otpResendCooldown, emailOtpExpirySecs, emailOtpCooldown]);

  // Resume pending OAuth 2FA or display OAuth cancellation error cleanly
  useEffect(() => {
    try {
      const pending = readPendingMfa();
      if (pending?.mfa_token) {
        setMfaChallenge(pending);
        setMfaMethod(pending.mfa_methods?.[0] || 'totp');
      }
      const params = new URLSearchParams(location.search || '');
      const oauthErr = params.get('oauth_error');
      const sessionExpired = params.get('session_expired');
      if (oauthErr) {
        setErrorInfo({
          code: oauthErr,
          message:
            oauthErr === 'service_unavailable'
              ? t('auth_err_unavailable', 'Our service is temporarily unavailable. Please try again later.')
              : OAUTH_ERROR_MESSAGES[oauthErr] || OAUTH_ERROR_MESSAGES.oauth_failed,
          retryable: oauthErr === 'service_unavailable',
        });
      } else if (sessionExpired === '1') {
        setErrorInfo({
          code: 'session_expired',
          message: t('auth_err_session_expired', 'Your session has expired. Please sign in again.'),
          retryable: false,
        });
      }
    } catch {}
  }, [location.search, t]);

  const resolveDestination = (targetUser = null) => {
    const queryNext = new URLSearchParams(location.search || '').get('next');
    const stateFrom = location.state?.from?.pathname
      ? `${location.state.from.pathname}${location.state.from.search || ''}`
      : null;
    let storedFrom = null;
    try {
      storedFrom = sessionStorage.getItem('post_auth_redirect');
    } catch {}
    return resolveAuthorizedDestination(targetUser, [queryNext, stateFrom, storedFrom]);
  };

  if (isInitializing || authLoading) {
    return (
      <div className="flex h-48 items-center justify-center" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-9 w-9 border-2 border-[#096B50]/20 border-t-[#096B50]" />
          <p className="text-sm font-medium text-slate-600 dark:text-emerald-100/80">
            Verifying session...
          </p>
        </div>
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={resolveDestination(user)} replace />;
  }

  const finishAuthNavigation = (data, rmOverride = rememberMe) => {
    clearPendingMfa();
    dispatch(loginSuccess({ ...data, remember_me: rmOverride }));
    const dest = resolveDestination(data?.user);
    try {
      if (data?.user?.is_onboarded !== false) {
        sessionStorage.removeItem('post_auth_redirect');
      }
    } catch {}
    navigate(dest, { replace: true });
  };

  const handleAuthResponse = (data, rmOverride = rememberMe) => {
    if (data?.requires_2fa && data?.mfa_token) {
      const challengePayload = {
        mfa_token: data.mfa_token,
        email_hint: data.email_hint || '',
        mfa_methods: Array.isArray(data.mfa_methods)
          ? data.mfa_methods
          : providers.email_otp
            ? ['totp', 'backup_code', 'email_otp']
            : ['totp', 'backup_code'],
        remember_me: rmOverride,
      };
      storePendingMfa(challengePayload);
      setMfaChallenge(challengePayload);
      setMfaMethod(challengePayload.mfa_methods[0] || 'totp');
      setMfaCode('');
      setMfaEmailSent(false);
      setErrorInfo(null);
      setFieldErrors({});
      return;
    }
    finishAuthNavigation(data, rmOverride);
  };

  const handleCapsLockEvent = (e) => {
    if (e && typeof e.getModifierState === 'function') {
      setCapsLockOn(Boolean(e.getModifierState('CapsLock')));
    }
  };

  const switchMode = (nextMode) => {
    userSelectedModeRef.current = true;
    setAuthMode(nextMode);
    setErrorInfo(null);
    setFieldErrors({});
    lastRetryRef.current = null;
  };

  const clearFieldAndBannerErrors = (fieldName) => {
    if (fieldName && fieldErrors[fieldName]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[fieldName];
        return next;
      });
    }
    if (errorInfo) setErrorInfo(null);
  };

  const submitEmailLogin = async () => {
    const trimmedEmail = email.trim();
    const nextFieldErrors = {};
    if (!validateEmailFormat(trimmedEmail)) {
      nextFieldErrors.email = t('auth_err_invalid_email', 'Please enter a valid email address.');
    }
    if (!password) {
      nextFieldErrors.password = t('auth_err_empty_password', 'Please enter your password.');
    }
    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setErrorInfo(null);
      return;
    }

    lastRetryRef.current = submitEmailLogin;
    setFieldErrors({});
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const formData = new URLSearchParams();
      formData.append('username', trimmedEmail);
      formData.append('password', password);
      formData.append('remember_me', String(rememberMe));
      const response = await api.post('/auth/login', formData, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      handleAuthResponse(response.data, rememberMe);
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'login' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    if (isLoading) return;
    await submitEmailLogin();
  };

  const normalizedIndianPhone = () => {
    const clean = phoneDigits.replace(/\D/g, '');
    return clean.length === 10 ? `+91${clean}` : phoneDigits.trim();
  };

  const handleRequestMobileOtp = async () => {
    if (isLoading || otpResendCooldown > 0) return;
    if (!validateMobileDigits(phoneDigits)) {
      setFieldErrors({ phone: t('auth_err_invalid_mobile', 'Please enter a valid 10-digit Indian mobile number.') });
      return;
    }
    lastRetryRef.current = handleRequestMobileOtp;
    setFieldErrors({});
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const res = await api.post('/auth/otp/request', {
        phone: normalizedIndianPhone(),
        preferred_language: i18n?.language || 'en-US',
      });
      setOtpSent(true);
      setOtp('');
      setOtpExpirySecs(Number(res.data?.expires_in_seconds || 300));
      setOtpResendCooldown(Number(res.data?.resend_after_seconds || 30));
      toast.success('6-digit OTP sent to your mobile number.');
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'otp' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyMobileOtp = async (e) => {
    e.preventDefault();
    if (isLoading) return;
    if (!otp.trim()) {
      setFieldErrors({ otp: t('auth_err_empty_otp', 'Please enter the verification code.') });
      return;
    }
    lastRetryRef.current = () => handleVerifyMobileOtp({ preventDefault: () => {} });
    setFieldErrors({});
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const res = await api.post('/auth/otp/verify', {
        phone: normalizedIndianPhone(),
        otp: otp.trim(),
        preferred_language: i18n?.language || 'en-US',
        remember_me: rememberMe,
      });
      handleAuthResponse(res.data, rememberMe);
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'otp' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestEmailOtp = async () => {
    if (isLoading || emailOtpCooldown > 0) return;
    if (!validateEmailFormat(email)) {
      setFieldErrors({ email: t('auth_err_invalid_email', 'Please enter a valid email address.') });
      return;
    }
    lastRetryRef.current = handleRequestEmailOtp;
    setFieldErrors({});
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const res = await api.post('/auth/email-otp/request', {
        email: email.trim(),
        preferred_language: i18n?.language || 'en-US',
      });
      setEmailOtpSent(true);
      setEmailOtp('');
      setEmailOtpExpirySecs(Number(res.data?.expires_in_seconds || 300));
      setEmailOtpCooldown(Number(res.data?.resend_after_seconds || 60));
      toast.success(t('auth_otp_sent_toast', 'Verification code sent to your email.'));
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'otp' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyEmailOtp = async (e) => {
    e.preventDefault();
    if (isLoading) return;
    if (!emailOtp.trim()) {
      setFieldErrors({ emailOtp: t('auth_err_empty_otp', 'Please enter the verification code.') });
      return;
    }
    lastRetryRef.current = () => handleVerifyEmailOtp({ preventDefault: () => {} });
    setFieldErrors({});
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const res = await api.post('/auth/email-otp/verify', {
        email: email.trim(),
        otp: emailOtp.trim(),
        preferred_language: i18n?.language || 'en-US',
        remember_me: rememberMe,
      });
      handleAuthResponse(res.data, rememberMe);
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'otp' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestMfaEmailOtp = async () => {
    if (!mfaChallenge?.mfa_token || isLoading) return;
    lastRetryRef.current = handleRequestMfaEmailOtp;
    setErrorInfo(null);
    setIsLoading(true);
    try {
      await api.post('/auth/2fa/email-otp', { mfa_token: mfaChallenge.mfa_token });
      setMfaEmailSent(true);
      toast.success('Two-factor verification code sent to your email.');
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'otp' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyMfaSubmit = async (e) => {
    e.preventDefault();
    if (!mfaChallenge?.mfa_token || !mfaCode.trim() || isLoading) return;
    lastRetryRef.current = () => handleVerifyMfaSubmit({ preventDefault: () => {} });
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const rm = mfaChallenge.remember_me !== undefined ? mfaChallenge.remember_me : rememberMe;
      const res = await api.post('/auth/2fa/verify-login', {
        mfa_token: mfaChallenge.mfa_token,
        method: mfaMethod,
        code: mfaCode.trim(),
        remember_me: rm,
      });
      finishAuthNavigation(res.data, rm);
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'otp' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancelMfa = () => {
    clearPendingMfa();
    setMfaChallenge(null);
    setMfaCode('');
    setMfaEmailSent(false);
    setErrorInfo(null);
    setFieldErrors({});
  };

  const handlePasskeyLogin = async () => {
    if (!window.PublicKeyCredential || isLoading) {
      toast.error('Passkeys are not supported in this browser.');
      return;
    }
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const optRes = await api.post('/auth/passkey/login/options', {
        email: email.trim() || undefined,
      });
      const opts = optRes.data;
      const publicKey = {
        challenge: base64urlToBuffer(opts.challenge),
        rpId: opts.rpId,
        allowCredentials: (opts.allowCredentials || []).map((c) => ({
          type: 'public-key',
          id: base64urlToBuffer(c.id),
        })),
        userVerification: opts.userVerification || 'preferred',
        timeout: opts.timeout || 60000,
      };
      const assertion = await navigator.credentials.get({ publicKey });
      const verifyRes = await api.post('/auth/passkey/login/verify', {
        credential_id: assertion.id,
        client_data_json_b64: bufferToBase64url(assertion.response.clientDataJSON),
        authenticator_data_b64: bufferToBase64url(assertion.response.authenticatorData),
        signature_b64: bufferToBase64url(assertion.response.signature),
      });
      finishAuthNavigation(verifyRes.data, rememberMe);
    } catch (err) {
      if (err?.response) {
        setErrorInfo(parseAuthError(err, t, { context: 'login' }));
      } else {
        setErrorInfo({
          code: 'passkey_cancelled',
          message: 'Passkey sign-in was cancelled or no passkey is registered for this device.',
          retryable: false,
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleGuestDemo = async () => {
    if (isLoading) return;
    lastRetryRef.current = handleGuestDemo;
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const res = await api.post('/auth/guest-demo');
      toast.info('Signed into isolated Farmer Demo mode');
      finishAuthNavigation(res.data, false);
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'login' }));
    } finally {
      setIsLoading(false);
    }
  };

  const hasMoreOptions = Boolean(providers.email_otp || providers.webauthn_passkey);
  const displayedErrorInfo =
    errorInfo ||
    (providers.unavailable
      ? {
          code: 'unavailable',
          message: t('auth_err_unavailable', 'Our service is temporarily unavailable. Please try again later.'),
          retryable: true,
        }
      : null);

  const handleRetryAction = async () => {
    if (!providers.loaded || providers.unavailable) {
      await providers.refresh?.();
    }
    if (lastRetryRef.current) {
      lastRetryRef.current();
    } else if (errorInfo?.code === 'service_unavailable') {
      const recovered = await providers.refresh?.();
      if (recovered) setErrorInfo(null);
    }
  };

  const inputBase =
    'w-full pl-11 pr-4 py-3 min-h-[48px] bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/70 rounded-xl text-slate-900 dark:text-white focus:bg-white dark:focus:bg-[#0A221A] focus:ring-2 focus:ring-[#096B50] dark:focus:ring-[#D3F881] outline-none transition font-medium placeholder:text-slate-400 dark:placeholder:text-emerald-200/40';

  return (
    <div className="w-full">
      <SEO title="Sign In | Dr Agri AI" pathname="/login" noindex nofollow trackView={false} />

      <AuthControlsHeader
        title={
          mfaChallenge
            ? t('auth_two_factor_title', 'Two-Factor Verification')
            : t('auth_welcome_back', 'Welcome Back')
        }
        subtitle={
          mfaChallenge
            ? `${t('auth_two_factor_subtitle', 'Verify your identity to finish signing in')}${
                mfaChallenge.email_hint ? ` (${mfaChallenge.email_hint})` : ''
              }`
            : t('auth_enter_details', 'Sign in to manage your farm, crops, and alerts.')
        }
      />

      <AuthErrorAlert
        errorInfo={displayedErrorInfo}
        onRetry={displayedErrorInfo?.retryable ? handleRetryAction : null}
      />

      {mfaChallenge ? (
        <form onSubmit={handleVerifyMfaSubmit} className="space-y-4">
          <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-[#071A14] border border-[#096B50]/20 dark:border-emerald-800/70 flex items-center gap-3">
            <ShieldCheck size={20} className="text-[#096B50] dark:text-[#D3F881] shrink-0" />
            <p className="text-xs font-medium text-[#103D32] dark:text-emerald-100">
              Select a verification method to unlock your session.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-[#071A14] rounded-xl border border-slate-200 dark:border-emerald-900/60">
            {[
              { id: 'totp', label: t('auth_authenticator', 'Authenticator') },
              { id: 'backup_code', label: t('auth_backup_code', 'Backup Code') },
              ...(mfaChallenge.mfa_methods?.includes('email_otp') && providers.email_otp
                ? [{ id: 'email_otp', label: t('auth_email_code', 'Email Code') }]
                : []),
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMfaMethod(m.id);
                  setMfaCode('');
                  setErrorInfo(null);
                }}
                className={`min-h-[44px] px-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                  mfaMethod === m.id
                    ? 'bg-white dark:bg-[#096B50] text-[#103D32] dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-emerald-100/75'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {mfaMethod === 'email_otp' && (
            <div>
              <button
                type="button"
                onClick={handleRequestMfaEmailOtp}
                disabled={isLoading}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-50 dark:bg-[#071A14] border border-[#096B50]/25 dark:border-emerald-800 text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:bg-emerald-100/60 transition cursor-pointer disabled:opacity-60"
              >
                {mfaEmailSent ? t('auth_resend_code', 'Resend code') : 'Send 2FA Code to Email'}
              </button>
            </div>
          )}

          <div>
            <label
              htmlFor="mfa-code"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {mfaMethod === 'totp'
                ? '6-Digit Authenticator Code'
                : mfaMethod === 'backup_code'
                  ? 'Single-Use Recovery Code'
                  : 'Email Verification Code'}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <KeyRound size={18} />
              </div>
              <input
                id="mfa-code"
                type="text"
                required
                inputMode={mfaMethod === 'backup_code' ? 'text' : 'numeric'}
                autoComplete="one-time-code"
                maxLength={mfaMethod === 'backup_code' ? 16 : 6}
                placeholder={mfaMethod === 'backup_code' ? 'ABCD-EFGH' : '000000'}
                className={`${inputBase} tracking-widest font-bold`}
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading || !mfaCode.trim()}
            className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-xl font-bold transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {isLoading ? (
              <>
                <Loader2 className="animate-spin" size={18} />
                <span>{t('auth_signing_in', 'Signing in...')}</span>
              </>
            ) : (
              t('auth_verify_signin', 'Verify & Sign In')
            )}
          </button>

          <button
            type="button"
            onClick={handleCancelMfa}
            className="w-full min-h-[44px] text-xs font-bold text-slate-600 dark:text-emerald-100/80 hover:text-[#103D32] dark:hover:text-white flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft size={14} />
            {t('auth_back_to_signin', 'Back to sign-in methods')}
          </button>
        </form>
      ) : (
        <>
          {/* Primary Switcher ONLY shown when Mobile SMS OTP is genuinely operational */}
          {providers.mobile_otp && authMode !== 'email_otp' && (
            <div
              className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/60 rounded-xl mb-5"
              role="tablist"
              aria-label="Sign in method"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'otp'}
                onClick={() => switchMode('otp')}
                className={`min-h-[44px] px-3 rounded-lg text-sm font-semibold transition cursor-pointer ${
                  authMode === 'otp'
                    ? 'bg-white dark:bg-[#096B50] text-[#103D32] dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-emerald-100/80'
                }`}
              >
                {t('auth_mobile_otp', 'Mobile OTP')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'email'}
                onClick={() => switchMode('email')}
                className={`min-h-[44px] px-3 rounded-lg text-sm font-semibold transition cursor-pointer ${
                  authMode === 'email'
                    ? 'bg-white dark:bg-[#096B50] text-[#103D32] dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-emerald-100/80'
                }`}
              >
                {t('auth_email_password', 'Email & Password')}
              </button>
            </div>
          )}

          {authMode === 'otp' && providers.mobile_otp ? (
            <form onSubmit={handleVerifyMobileOtp} noValidate className="space-y-4">
              <div>
                <label
                  htmlFor="login-mobile"
                  className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
                >
                  {t('auth_mobile_number', 'Mobile Number')}
                </label>
                <div className="flex items-stretch gap-2">
                  <div className="px-3.5 min-h-[48px] rounded-xl bg-slate-100 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/70 flex items-center gap-1.5 text-sm font-bold text-[#103D32] dark:text-white shrink-0">
                    <Phone size={15} className="text-[#096B50] dark:text-[#D3F881]" />
                    <span>+91</span>
                  </div>
                  <input
                    id="login-mobile"
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="tel-national"
                    maxLength={10}
                    required
                    disabled={otpSent}
                    placeholder="9876543210"
                    className="flex-1 min-w-0 px-4 py-3 min-h-[48px] bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/70 rounded-xl text-slate-900 dark:text-white focus:bg-white dark:focus:bg-[#0A221A] focus:ring-2 focus:ring-[#096B50] outline-none font-medium disabled:opacity-70"
                    value={phoneDigits}
                    aria-invalid={Boolean(fieldErrors.phone)}
                    aria-describedby={fieldErrors.phone ? 'login-mobile-error' : undefined}
                    onChange={(e) => {
                      setPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 10));
                      clearFieldAndBannerErrors('phone');
                    }}
                  />
                </div>
                {fieldErrors.phone && (
                  <p id="login-mobile-error" className="mt-1.5 text-sm font-medium text-red-700 dark:text-red-300">
                    {fieldErrors.phone}
                  </p>
                )}
                {otpSent && (
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtp('');
                      setOtpExpirySecs(0);
                      setOtpResendCooldown(0);
                      setErrorInfo(null);
                      setFieldErrors({});
                    }}
                    className="mt-1.5 min-h-[44px] text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline cursor-pointer"
                  >
                    {t('auth_change_mobile', 'Change mobile number')}
                  </button>
                )}
              </div>

              <label className="min-h-[44px] inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 accent-[#096B50] dark:accent-[#D3F881] rounded dark:[color-scheme:dark]"
                />
                <span className="text-sm font-medium text-slate-700 dark:text-emerald-100">
                  {t('remember_me', 'Remember me')}
                </span>
              </label>

              {!otpSent ? (
                <button
                  type="button"
                  onClick={handleRequestMobileOtp}
                  disabled={isLoading || phoneDigits.length < 10}
                  className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-xl font-bold transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {isLoading ? (
                    <Loader2 className="animate-spin" size={18} />
                  ) : (
                    t('auth_send_otp', 'Send 6-Digit Code')
                  )}
                </button>
              ) : (
                <>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="login-mobile-otp"
                        className="text-slate-700 dark:text-emerald-100 text-sm font-bold"
                      >
                        Enter 6-Digit Code
                      </label>
                      {otpExpirySecs > 0 && (
                        <span className="text-xs font-semibold text-slate-500 dark:text-emerald-200/80 inline-flex items-center gap-1">
                          <Clock size={12} />
                          {t('auth_code_expires_in', {
                            time: formatMMSS(otpExpirySecs),
                            defaultValue: `Code expires in ${formatMMSS(otpExpirySecs)}`,
                          })}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                        <KeyRound size={18} />
                      </div>
                      <input
                        id="login-mobile-otp"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        placeholder="000000"
                        className={`${inputBase} tracking-widest font-bold`}
                        value={otp}
                        aria-invalid={Boolean(fieldErrors.otp)}
                        onChange={(e) => {
                          setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                          clearFieldAndBannerErrors('otp');
                        }}
                      />
                    </div>
                    {fieldErrors.otp && (
                      <p className="mt-1.5 text-sm font-medium text-red-700 dark:text-red-300">
                        {fieldErrors.otp}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRequestMobileOtp}
                      disabled={isLoading || otpResendCooldown > 0}
                      className="min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-emerald-900/70 text-xs font-bold text-slate-700 dark:text-emerald-100 hover:bg-slate-50 dark:hover:bg-[#071A14] disabled:opacity-60 cursor-pointer shrink-0"
                    >
                      {otpResendCooldown > 0
                        ? t('auth_resend_in', {
                            seconds: otpResendCooldown,
                            defaultValue: `Resend in ${otpResendCooldown}s`,
                          })
                        : t('auth_resend_code', 'Resend code')}
                    </button>
                    <button
                      type="submit"
                      disabled={isLoading || otp.length < 4}
                      className="flex-1 min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-xl font-bold transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                    >
                      {isLoading ? (
                        <Loader2 className="animate-spin" size={18} />
                      ) : (
                        t('auth_verify_signin', 'Verify & Sign In')
                      )}
                    </button>
                  </div>
                </>
              )}
            </form>
          ) : authMode === 'email_otp' ? (
            <form onSubmit={handleVerifyEmailOtp} noValidate className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#103D32] dark:text-[#D3F881]">
                  {t('auth_email_otp', 'Email OTP')}
                </h2>
                <button
                  type="button"
                  onClick={() => switchMode('email')}
                  className="min-h-[44px] text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft size={13} />
                  {t('auth_back_to_signin', 'Back to sign-in methods')}
                </button>
              </div>

              <div>
                <label
                  htmlFor="login-email-otp-addr"
                  className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
                >
                  {t('email_address', 'Email Address')}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                    <Mail size={18} />
                  </div>
                  <input
                    id="login-email-otp-addr"
                    type="email"
                    required
                    disabled={emailOtpSent}
                    autoComplete="email"
                    placeholder="Enter your registered email"
                    className={`${inputBase} disabled:opacity-70`}
                    value={email}
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={fieldErrors.email ? 'login-email-otp-error' : undefined}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearFieldAndBannerErrors('email');
                    }}
                  />
                </div>
                {fieldErrors.email && (
                  <p id="login-email-otp-error" className="mt-1.5 text-sm font-medium text-red-700 dark:text-red-300">
                    {fieldErrors.email}
                  </p>
                )}
                {emailOtpSent && (
                  <button
                    type="button"
                    onClick={() => {
                      setEmailOtpSent(false);
                      setEmailOtp('');
                      setEmailOtpExpirySecs(0);
                      setEmailOtpCooldown(0);
                      setErrorInfo(null);
                      setFieldErrors({});
                    }}
                    className="mt-1.5 min-h-[44px] text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline cursor-pointer"
                  >
                    {t('auth_change_email', 'Change email address')}
                  </button>
                )}
              </div>

              <label className="min-h-[44px] inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 accent-[#096B50] dark:accent-[#D3F881] rounded dark:[color-scheme:dark]"
                />
                <span className="text-sm font-medium text-slate-700 dark:text-emerald-100">
                  {t('remember_me', 'Remember me')}
                </span>
              </label>

              {!emailOtpSent ? (
                <button
                  type="button"
                  onClick={handleRequestEmailOtp}
                  disabled={isLoading || emailOtpCooldown > 0}
                  className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-xl font-bold transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="animate-spin" size={18} />
                      <span>{t('auth_sending_code', 'Sending code...')}</span>
                    </>
                  ) : (
                    t('auth_send_otp', 'Send 6-Digit Code')
                  )}
                </button>
              ) : (
                <>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="login-email-otp-code"
                        className="text-slate-700 dark:text-emerald-100 text-sm font-bold"
                      >
                        Enter 6-Digit Email Code
                      </label>
                      {emailOtpExpirySecs > 0 && (
                        <span className="text-xs font-semibold text-slate-500 dark:text-emerald-200/80 inline-flex items-center gap-1">
                          <Clock size={12} />
                          {formatMMSS(emailOtpExpirySecs)}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                        <KeyRound size={18} />
                      </div>
                      <input
                        id="login-email-otp-code"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        placeholder="000000"
                        className={`${inputBase} tracking-widest font-bold`}
                        value={emailOtp}
                        onChange={(e) => {
                          setEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                          clearFieldAndBannerErrors('emailOtp');
                        }}
                      />
                    </div>
                    {fieldErrors.emailOtp && (
                      <p className="mt-1.5 text-sm font-medium text-red-700 dark:text-red-300">
                        {fieldErrors.emailOtp}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRequestEmailOtp}
                      disabled={isLoading || emailOtpCooldown > 0}
                      className="min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-emerald-900/70 text-xs font-bold text-slate-700 dark:text-emerald-100 disabled:opacity-60 cursor-pointer shrink-0"
                    >
                      {emailOtpCooldown > 0
                        ? t('auth_resend_in', {
                            seconds: emailOtpCooldown,
                            defaultValue: `Resend in ${emailOtpCooldown}s`,
                          })
                        : t('auth_resend_code', 'Resend code')}
                    </button>
                    <button
                      type="submit"
                      disabled={isLoading || emailOtp.length < 4}
                      className="flex-1 min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-xl font-bold transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                    >
                      {isLoading ? (
                        <Loader2 className="animate-spin" size={18} />
                      ) : (
                        t('auth_verify_signin', 'Verify & Sign In')
                      )}
                    </button>
                  </div>
                </>
              )}
            </form>
          ) : (
            <form onSubmit={handleEmailSubmit} noValidate className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
                >
                  {t('email_address', 'Email Address')}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                    <Mail size={18} />
                  </div>
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="Enter your email"
                    className={`${inputBase} ${fieldErrors.email ? 'border-red-400 dark:border-red-600 focus:ring-red-500' : ''}`}
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearFieldAndBannerErrors('email');
                    }}
                  />
                </div>
                {fieldErrors.email && (
                  <p id="login-email-error" className="mt-1.5 text-sm font-medium text-red-700 dark:text-red-300">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
                >
                  {t('password', 'Password')}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                    <Lock size={18} />
                  </div>
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className={`${inputBase} pr-12 ${fieldErrors.password ? 'border-red-400 dark:border-red-600 focus:ring-red-500' : ''}`}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldAndBannerErrors('password');
                    }}
                    onKeyDown={handleCapsLockEvent}
                    onKeyUp={handleCapsLockEvent}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 min-w-[44px] min-h-[44px] px-3 flex items-center justify-center text-slate-500 hover:text-[#096B50] dark:hover:text-[#D3F881] cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p id="login-password-error" className="mt-1.5 text-sm font-medium text-red-700 dark:text-red-300">
                    {fieldErrors.password}
                  </p>
                )}
                {capsLockOn && (
                  <p
                    className="mt-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5"
                    role="status"
                  >
                    <AlertTriangle size={13} />
                    {t('auth_caps_lock_on', 'Caps Lock is on')}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="min-h-[44px] inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 accent-[#096B50] rounded"
                  />
                  <span className="text-sm font-medium text-slate-700 dark:text-emerald-100">
                    {t('remember_me', 'Remember me')}
                  </span>
                </label>

                <Link
                  to="/forgot-password"
                  className="min-h-[44px] inline-flex items-center text-sm font-bold text-[#096B50] dark:text-[#D3F881] hover:underline"
                >
                  {t('forgot_password_', 'Forgot Password?')}
                </Link>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-xl font-bold transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="animate-spin" size={18} />
                    <span>{t('auth_signing_in', 'Signing in...')}</span>
                  </>
                ) : (
                  t('auth_sign_in', 'Sign In')
                )}
              </button>
            </form>
          )}

          {/* Secondary Google OAuth Action (only when configured on backend) */}
          {providers.google_oauth && (
            <div className="mt-5">
              <div className="flex items-center gap-3 mb-4">
                <div className="h-px flex-1 bg-slate-200 dark:bg-emerald-900/60" />
                <span className="text-xs font-semibold text-slate-500 dark:text-emerald-200/70 uppercase tracking-wider">
                  {t('or continue with', 'or')}
                </span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-emerald-900/60" />
              </div>

              <a
                href={resolveOAuthUrl('/oauth/login/google')}
                className="w-full min-h-[48px] flex items-center justify-center gap-2.5 py-3 px-4 bg-white dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/70 rounded-xl hover:bg-slate-50 dark:hover:bg-[#103D32] transition font-bold text-slate-800 dark:text-white text-sm"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>{t('auth_continue_google', 'Continue with Google')}</span>
              </a>
            </div>
          )}

          {/* Progressive Disclosure: Email OTP & Passkey inside More Sign-In Options */}
          {hasMoreOptions && authMode !== 'email_otp' && (
            <div className="mt-4">
              <button
                type="button"
                aria-expanded={showMoreOptions}
                onClick={() => setShowMoreOptions((prev) => !prev)}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-bold text-slate-600 dark:text-emerald-100/80 hover:text-[#096B50] dark:hover:text-[#D3F881] cursor-pointer"
              >
                <span>{t('auth_more_options', 'More sign-in options')}</span>
                <ChevronDown
                  size={15}
                  className={`transition-transform duration-150 ${showMoreOptions ? 'rotate-180' : ''}`}
                />
              </button>

              {showMoreOptions && (
                <div className="mt-2 pt-2 border-t border-slate-100 dark:border-emerald-900/50 space-y-2">
                  {providers.email_otp && (
                    <button
                      type="button"
                      onClick={() => switchMode('email_otp')}
                      className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/60 text-xs font-bold text-slate-800 dark:text-emerald-50 hover:bg-slate-100 dark:hover:bg-[#103D32] transition cursor-pointer"
                    >
                      <Mail size={15} className="text-[#096B50] dark:text-[#D3F881]" />
                      <span>{t('auth_email_otp', 'Email OTP')}</span>
                    </button>
                  )}
                  {providers.webauthn_passkey && (
                    <button
                      type="button"
                      onClick={handlePasskeyLogin}
                      disabled={isLoading}
                      className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/60 text-xs font-bold text-slate-800 dark:text-emerald-50 hover:bg-slate-100 dark:hover:bg-[#103D32] transition cursor-pointer disabled:opacity-60"
                    >
                      <Fingerprint size={15} className="text-[#096B50] dark:text-[#D3F881]" />
                      <span>{t('auth_passkey_signin', 'Sign in with Passkey')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Simple Text Links: Create Account + Explore Demo */}
          <div className="mt-6 pt-4 border-t border-slate-100 dark:border-emerald-900/50 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-slate-600 dark:text-emerald-100/80 font-medium">
              {t('auth_no_account', 'New to Dr Agri AI?')}{' '}
              <Link
                to="/register"
                state={{ from: location.state?.from }}
                className="inline-flex items-center min-h-[44px] font-bold text-[#096B50] dark:text-[#D3F881] hover:underline"
              >
                {t('auth_create_account', 'Create Account')}
              </Link>
            </span>

            {providers.guest_demo && (
              <button
                type="button"
                onClick={handleGuestDemo}
                disabled={isLoading}
                className="min-h-[44px] inline-flex items-center text-xs font-bold text-slate-600 dark:text-emerald-200 hover:text-[#096B50] dark:hover:text-[#D3F881] hover:underline cursor-pointer disabled:opacity-60"
              >
                {t('auth_explore_demo', 'Explore Demo')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default Login;
