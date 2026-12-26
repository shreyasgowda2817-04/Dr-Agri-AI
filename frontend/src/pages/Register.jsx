import { useTranslation } from 'react-i18next';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, Navigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { loginSuccess } from '../store/slices/authSlice';
import api from '../services/api';
import {
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Phone,
  KeyRound,
  Clock,
} from 'lucide-react';
import { toast } from 'react-toastify';
import SEO from '../seo/SEO.jsx';
import AuthControlsHeader from '../components/auth/AuthControlsHeader';
import AuthErrorAlert from '../components/auth/AuthErrorAlert';
import PasswordPolicyChecklist from '../components/PasswordPolicyChecklist.jsx';
import { evaluatePasswordPolicy } from '../utils/passwordPolicy';
import { applyDocumentLanguage } from '../utils/languageUtils';
import useAuthProviders from '../hooks/useAuthProviders';
import { getRoleHomeRoute } from '../utils/roleRouting';
import { parseAuthError, validateEmailFormat } from '../utils/authErrors';
import { resolveOAuthUrl } from '../utils/apiConfig';

function formatMMSS(totalSeconds) {
  const s = Math.max(0, Number(totalSeconds) || 0);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const Register = () => {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const providers = useAuthProviders();
  const { user, isAuthenticated, isInitializing, authLoading } = useSelector((state) => state.auth);

  const [regMode, setRegMode] = useState('email'); // 'email' | 'mobile_otp'
  const userSelectedModeRef = useRef(false);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [phoneDigits, setPhoneDigits] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpExpirySecs, setOtpExpirySecs] = useState(0);
  const [otpResendCooldown, setOtpResendCooldown] = useState(0);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorInfo, setErrorInfo] = useState(null);
  const lastRetryRef = useRef(null);

  // Prioritize Mobile OTP registration on mobile when SMS delivery is active
  useEffect(() => {
    if (
      !userSelectedModeRef.current &&
      providers.mobile_otp &&
      typeof window !== 'undefined' &&
      window.innerWidth < 1024
    ) {
      setRegMode('mobile_otp');
    }
  }, [providers.mobile_otp]);

  useEffect(() => {
    if (otpExpirySecs <= 0 && otpResendCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setOtpExpirySecs((s) => (s > 0 ? s - 1 : 0));
      setOtpResendCooldown((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpExpirySecs, otpResendCooldown]);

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
    return <Navigate to={getRoleHomeRoute(user)} replace />;
  }

  const currentLang = String(i18n?.language || 'en');

  const handleLangSelect = (code) => {
    applyDocumentLanguage(code);
    try {
      localStorage.setItem('selectedLanguage', code);
    } catch {}
    i18n?.changeLanguage?.(code);
  };

  const handleChange = (e) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    if (errorInfo) setErrorInfo(null);
  };

  const passwordEval = evaluatePasswordPolicy(formData.password, {
    email: formData.email,
    name: formData.name,
  });

  const completeSignup = (resData) => {
    if (resData?.access_token) {
      dispatch(loginSuccess({ ...resData, remember_me: true }));
      let redirectTarget = location.state?.from?.pathname || '/dashboard';
      try {
        redirectTarget = sessionStorage.getItem('post_auth_redirect') || redirectTarget;
      } catch {}
      navigate('/onboarding', { state: { from: { pathname: redirectTarget } }, replace: true });
    } else {
      navigate('/login');
    }
  };

  const handleEmailSubmit = async (e, resend = false) => {
    e.preventDefault();
    if (isLoading) return;
    setErrorInfo(null);

    if (!formData.name.trim()) {
      setErrorInfo({ message: t('auth_err_full_name', 'Please enter your full name.') });
      return;
    }
    if (!validateEmailFormat(formData.email)) {
      setErrorInfo({ message: t('auth_err_invalid_email', 'Please enter a valid email address.') });
      return;
    }
    if (!passwordEval.valid) {
      setErrorInfo({ message: passwordEval.errorMessage || 'Please choose a stronger password.' });
      return;
    }
    if (formData.password !== formData.confirmPassword) {
      setErrorInfo({ message: t('auth_err_password_mismatch', 'Passwords do not match.') });
      return;
    }
    if (!acceptedTerms) {
      setErrorInfo({ message: 'Please accept the Terms of Service and Privacy Policy to continue.' });
      return;
    }

    const requesting = !otpSent || resend;
    if (resend && otpResendCooldown > 0) return;
    if (!requesting && (otp.length !== 6 || !otpExpirySecs)) return;
    lastRetryRef.current = null;
    setIsLoading(true);
    try {
      const langLocale = currentLang.startsWith('kn')
        ? 'kn-IN'
        : currentLang.startsWith('hi')
          ? 'hi-IN'
          : 'en-US';
      const data = {
        name: formData.name.trim(),
        email: formData.email.trim(),
        password: formData.password,
        preferred_language: langLocale,
        accepted_terms: true,
      };
      if (requesting) {
        const { data: challenge } = await api.post('/auth/register/request-otp', data);
        setOtp('');
        setOtpSent(true);
        setOtpExpirySecs(Number(challenge.expires_in_seconds || 300));
        setOtpResendCooldown(Number(challenge.resend_after_seconds || 60));
        toast.success(t('auth_otp_sent_toast', 'Verification code sent to your email.'));
        return;
      }
      const response = await api.post('/auth/register', { ...data, otp });
      completeSignup(response.data);
    } catch (err) {
      const errCtx = otpSent || err?.response?.status === 429 ? 'otp' : 'register';
      setErrorInfo(parseAuthError(err, t, { context: errCtx }));
    } finally {
      setIsLoading(false);
    }
  };

  const normalizedPhone = () => {
    const clean = phoneDigits.replace(/\D/g, '');
    return clean.length === 10 ? `+91${clean}` : phoneDigits.trim();
  };

  const handleRequestMobileSignupOtp = async () => {
    if (isLoading || otpResendCooldown > 0) return;
    if (!formData.name.trim()) {
      setErrorInfo({ message: t('auth_err_full_name', 'Please enter your full name.') });
      return;
    }
    if (phoneDigits.replace(/\D/g, '').length !== 10) {
      setErrorInfo({ message: t('auth_err_invalid_mobile', 'Please enter a valid 10-digit Indian mobile number.') });
      return;
    }
    if (!acceptedTerms) {
      setErrorInfo({ message: 'Please accept the Terms of Service and Privacy Policy to continue.' });
      return;
    }

    lastRetryRef.current = handleRequestMobileSignupOtp;
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const res = await api.post('/auth/otp/request', {
        phone: normalizedPhone(),
        preferred_language: i18n?.language || 'en-US',
      });
      setOtpSent(true);
      setOtp('');
      setOtpExpirySecs(Number(res.data?.expires_in_seconds || 300));
      setOtpResendCooldown(Number(res.data?.resend_after_seconds || 60));
      toast.success('6-digit OTP sent to your mobile number.');
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'otp' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestEmailSignupOtp = async () => {
    if (isLoading || otpResendCooldown > 0) return;
    if (!formData.name.trim()) {
      setErrorInfo({ message: t('auth_err_full_name', 'Please enter your full name.') });
      return;
    }
    if (!validateEmailFormat(formData.email)) {
      setErrorInfo({ message: t('auth_err_invalid_email', 'Please enter a valid email address.') });
      return;
    }
    if (!acceptedTerms) {
      setErrorInfo({ message: 'Please accept the Terms of Service and Privacy Policy to continue.' });
      return;
    }
    lastRetryRef.current = handleRequestEmailSignupOtp;
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const langLocale = currentLang.startsWith('kn')
        ? 'kn-IN'
        : currentLang.startsWith('hi')
          ? 'hi-IN'
          : 'en-US';
      const res = await api.post('/auth/email-otp/request', {
        email: formData.email.trim(),
        preferred_language: langLocale,
      });
      setOtpSent(true);
      setOtp('');
      setOtpExpirySecs(Number(res.data?.expires_in_seconds || 300));
      setOtpResendCooldown(Number(res.data?.resend_after_seconds || 60));
      toast.success(t('auth_otp_sent_toast', 'Verification code sent to your email.'));
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'otp' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyEmailSignup = async (e) => {
    e.preventDefault();
    if (isLoading || !otp.trim()) return;
    lastRetryRef.current = () => handleVerifyEmailSignup({ preventDefault: () => {} });
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const langLocale = currentLang.startsWith('kn')
        ? 'kn-IN'
        : currentLang.startsWith('hi')
          ? 'hi-IN'
          : 'en-US';
      const res = await api.post('/auth/email-otp/verify', {
        email: formData.email.trim(),
        otp: otp.trim(),
        name: formData.name.trim(),
        preferred_language: langLocale,
        remember_me: true,
        is_registration: true,
        accepted_terms: true,
      });
      completeSignup(res.data);
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'otp' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyMobileSignup = async (e) => {
    e.preventDefault();
    if (isLoading || !otp.trim()) return;
    lastRetryRef.current = () => handleVerifyMobileSignup({ preventDefault: () => {} });
    setErrorInfo(null);
    setIsLoading(true);
    try {
      const langLocale = currentLang.startsWith('kn')
        ? 'kn-IN'
        : currentLang.startsWith('hi')
          ? 'hi-IN'
          : 'en-US';
      const res = await api.post('/auth/otp/verify', {
        phone: normalizedPhone(),
        otp: otp.trim(),
        name: formData.name.trim(),
        preferred_language: langLocale,
        remember_me: true,
        is_registration: true,
        accepted_terms: true,
      });
      completeSignup(res.data);
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'otp' }));
    } finally {
      setIsLoading(false);
    }
  };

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
    lastRetryRef.current?.();
  };

  const inputBase =
    'w-full pl-11 pr-4 py-3 min-h-[48px] bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/70 rounded-xl text-slate-900 dark:text-white focus:bg-white dark:focus:bg-[#0A221A] focus:ring-2 focus:ring-[#096B50] dark:focus:ring-[#D3F881] outline-none transition font-medium placeholder:text-slate-400 dark:placeholder:text-emerald-200/40';

  return (
    <div className="w-full">
      <SEO title="Create Account | Dr Agri AI" pathname="/register" noindex nofollow trackView={false} />

      <AuthControlsHeader
        title={t('reg_create_account', 'Create Your Farmer Account')}
        subtitle={t('reg_subtitle', 'Get started in under a minute — basic details only.')}
      />

      <AuthErrorAlert
        errorInfo={displayedErrorInfo}
        onRetry={
          displayedErrorInfo?.retryable && (lastRetryRef.current || providers.unavailable)
            ? handleRetryAction
            : null
        }
      />

      {(providers.mobile_otp || providers.email_otp) && (
        <div
          className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/60 rounded-xl mb-5"
          role="tablist"
          aria-label="Registration method"
        >
          {providers.mobile_otp && (
            <button
              type="button"
              role="tab"
              disabled={isLoading}
              aria-selected={regMode === 'mobile_otp'}
              onClick={() => {
                userSelectedModeRef.current = true;
                setRegMode('mobile_otp');
                setOtpSent(false);
                setOtp('');
                setOtpExpirySecs(0);
                setOtpResendCooldown(0);
                setErrorInfo(null);
              }}
              className={`min-h-[44px] px-3 rounded-lg text-sm font-semibold transition cursor-pointer ${
                regMode === 'mobile_otp'
                  ? 'bg-white dark:bg-[#096B50] text-[#103D32] dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-emerald-100/80'
              }`}
            >
              {t('auth_mobile_otp', 'Mobile OTP')}
            </button>
          )}
          <button
            type="button"
            role="tab"
            disabled={isLoading}
            aria-selected={regMode === 'email'}
            onClick={() => {
              userSelectedModeRef.current = true;
              setRegMode('email');
              setOtpSent(false);
              setOtp('');
              setOtpExpirySecs(0);
              setOtpResendCooldown(0);
              setErrorInfo(null);
            }}
            className={`min-h-[44px] px-3 rounded-lg text-sm font-semibold transition cursor-pointer ${
              regMode === 'email'
                ? 'bg-white dark:bg-[#096B50] text-[#103D32] dark:text-white shadow-2xs'
                : 'text-slate-600 dark:text-emerald-100/80'
            }`}
          >
            {t('auth_email_password', 'Email & Password')}
          </button>
          {providers.email_otp && (
            <button
              type="button"
              role="tab"
              disabled={isLoading}
              aria-selected={regMode === 'email_otp'}
              onClick={() => {
                userSelectedModeRef.current = true;
                setRegMode('email_otp');
                setOtpSent(false);
                setOtp('');
                setOtpExpirySecs(0);
                setOtpResendCooldown(0);
                setErrorInfo(null);
              }}
              className={`min-h-[44px] px-3 rounded-lg text-sm font-semibold transition cursor-pointer ${
                regMode === 'email_otp'
                  ? 'bg-white dark:bg-[#096B50] text-[#103D32] dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-emerald-100/80'
              }`}
            >
              {t('auth_email_otp', 'Email OTP')}
            </button>
          )}
        </div>
      )}

      {regMode === 'email_otp' && providers.email_otp ? (
        <form onSubmit={handleVerifyEmailSignup} noValidate className="space-y-3.5">
          <div>
            <label htmlFor="reg-otp-name" className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5">
              {t('reg_full_name', 'Full Name')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <User size={18} />
              </div>
              <input
                id="reg-otp-name"
                type="text"
                name="name"
                required
                disabled={otpSent}
                placeholder="Enter your full name"
                className={`${inputBase} disabled:opacity-70`}
                value={formData.name}
                onChange={handleChange}
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-otp-email" className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5">
              {t('email_address', 'Email Address')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Mail size={18} />
              </div>
              <input
                id="reg-otp-email"
                type="email"
                name="email"
                required
                disabled={otpSent}
                autoComplete="email"
                placeholder="Enter your email"
                className={`${inputBase} disabled:opacity-70`}
                value={formData.email}
                onChange={handleChange}
              />
            </div>
            {otpSent && (
              <button
                type="button"
                onClick={() => {
                  setOtpSent(false);
                  setOtp('');
                  setOtpExpirySecs(0);
                  setOtpResendCooldown(0);
                  setErrorInfo(null);
                }}
                className="mt-1.5 min-h-[40px] text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline cursor-pointer"
              >
                {t('auth_change_email', 'Change email address')}
              </button>
            )}
          </div>

          <label className="min-h-[44px] flex items-start gap-2.5 cursor-pointer py-1">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="w-4 h-4 mt-1 accent-[#096B50] dark:accent-[#D3F881] rounded shrink-0 dark:[color-scheme:dark]"
            />
            <span className="text-xs text-slate-600 dark:text-emerald-100/85 leading-relaxed">
              {t('reg_terms_prefix', 'I agree to the')}{' '}
              <Link to="/terms" className="font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
                {t('reg_terms_service', 'Terms of Service')}
              </Link>{' '}
              &{' '}
              <Link to="/privacy" className="font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
                {t('reg_privacy_policy', 'Privacy Policy')}
              </Link>
            </span>
          </label>

          {!otpSent ? (
            <button
              type="button"
              onClick={handleRequestEmailSignupOtp}
              disabled={isLoading}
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
                  <label htmlFor="reg-email-otp-code" className="text-slate-700 dark:text-emerald-100 text-sm font-bold">
                    Enter 6-Digit Email Code
                  </label>
                  {otpExpirySecs > 0 && (
                    <span className="text-xs font-semibold text-slate-500 dark:text-emerald-200/80 inline-flex items-center gap-1">
                      <Clock size={12} />
                      {formatMMSS(otpExpirySecs)}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                    <KeyRound size={18} />
                  </div>
                  <input
                    id="reg-email-otp-code"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    placeholder="000000"
                    className={`${inputBase} tracking-widest font-bold`}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRequestEmailSignupOtp}
                  disabled={isLoading || otpResendCooldown > 0}
                  className="min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-emerald-900/70 text-xs font-bold text-slate-700 dark:text-emerald-100 disabled:opacity-60 cursor-pointer shrink-0"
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
                    t('reg_complete_signup', 'Complete Registration')
                  )}
                </button>
              </div>
            </>
          )}
        </form>
      ) : regMode === 'mobile_otp' && providers.mobile_otp ? (
        <form onSubmit={handleVerifyMobileSignup} className="space-y-4">
          <div>
            <label
              htmlFor="reg-mobile-name"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {t('reg_full_name', 'Full Name')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <User size={18} />
              </div>
              <input
                id="reg-mobile-name"
                name="name"
                type="text"
                required
                autoComplete="name"
                placeholder="Enter your full name"
                className={inputBase}
                value={formData.name}
                onChange={handleChange}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-mobile-phone"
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
                id="reg-mobile-phone"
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
                onChange={(e) => setPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 10))}
              />
            </div>
            {otpSent && (
              <button
                type="button"
                onClick={() => {
                  setOtpSent(false);
                  setOtp('');
                  setOtpExpirySecs(0);
                  setOtpResendCooldown(0);
                  setErrorInfo(null);
                }}
                className="mt-1.5 min-h-[44px] text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline cursor-pointer"
              >
                {t('auth_change_mobile', 'Change mobile number')}
              </button>
            )}
          </div>

          <div>
            <label
              htmlFor="reg-mobile-lang"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {t('reg_preferred_language', 'Preferred Language')}
            </label>
            <select
              id="reg-mobile-lang"
              value={currentLang.startsWith('kn') ? 'kn' : currentLang.startsWith('hi') ? 'hi' : 'en'}
              onChange={(e) => handleLangSelect(e.target.value)}
              className="w-full px-4 py-3 min-h-[48px] bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/70 rounded-xl text-slate-900 dark:text-white font-medium outline-none focus:ring-2 focus:ring-[#096B50]"
            >
              <option value="en">English</option>
              <option value="kn">ಕನ್ನಡ (Kannada)</option>
              <option value="hi">हिंदी (Hindi)</option>
            </select>
          </div>

          <label className="min-h-[44px] flex items-start gap-2.5 cursor-pointer py-1">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="w-4 h-4 mt-1 accent-[#096B50] dark:accent-[#D3F881] rounded shrink-0 dark:[color-scheme:dark]"
            />
            <span className="text-xs text-slate-600 dark:text-emerald-100/85 leading-relaxed">
              {t('reg_terms_prefix', 'I agree to the')}{' '}
              <Link to="/terms" className="font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
                {t('reg_terms_service', 'Terms of Service')}
              </Link>{' '}
              &{' '}
              <Link to="/privacy" className="font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
                {t('reg_privacy_policy', 'Privacy Policy')}
              </Link>
            </span>
          </label>

          {!otpSent ? (
            <button
              type="button"
              onClick={handleRequestMobileSignupOtp}
              disabled={isLoading}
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
                    htmlFor="reg-mobile-otp-code"
                    className="text-slate-700 dark:text-emerald-100 text-sm font-bold"
                  >
                    Enter 6-Digit OTP
                  </label>
                  {otpExpirySecs > 0 && (
                    <span className="text-xs font-semibold text-slate-500 dark:text-emerald-200/80 inline-flex items-center gap-1">
                      <Clock size={12} />
                      {formatMMSS(otpExpirySecs)}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                    <KeyRound size={18} />
                  </div>
                  <input
                    id="reg-mobile-otp-code"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    placeholder="000000"
                    className={`${inputBase} tracking-widest font-bold`}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRequestMobileSignupOtp}
                  disabled={isLoading || otpResendCooldown > 0}
                  className="min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-emerald-900/70 text-xs font-bold text-slate-700 dark:text-emerald-100 disabled:opacity-60 cursor-pointer shrink-0"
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
                    t('reg_complete_signup', 'Complete Registration')
                  )}
                </button>
              </div>
            </>
          )}
        </form>
      ) : (
        <form onSubmit={handleEmailSubmit} noValidate className="space-y-3">
          <div>
            <label
              htmlFor="reg-name"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {t('reg_full_name', 'Full Name')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <User size={18} />
              </div>
              <input
                id="reg-name"
                type="text"
                name="name"
                required
                autoComplete="name"
                placeholder="Enter your full name"
                className={inputBase}
                value={formData.name}
                onChange={handleChange}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-email"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {t('email_address', 'Email Address')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Mail size={18} />
              </div>
              <input
                id="reg-email"
                readOnly={isLoading || otpSent}
                type="email"
                name="email"
                required
                autoComplete="email"
                placeholder="Enter your email"
                className={inputBase}
                value={formData.email}
                onChange={handleChange}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-lang"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {t('reg_preferred_language', 'Preferred Language')}
            </label>
            <select
              id="reg-lang"
              value={currentLang.startsWith('kn') ? 'kn' : currentLang.startsWith('hi') ? 'hi' : 'en'}
              onChange={(e) => handleLangSelect(e.target.value)}
              className="w-full px-4 py-3 min-h-[48px] bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/70 rounded-xl text-slate-900 dark:text-white font-medium outline-none focus:ring-2 focus:ring-[#096B50]"
            >
              <option value="en">English</option>
              <option value="kn">ಕನ್ನಡ (Kannada)</option>
              <option value="hi">हिंदी (Hindi)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="reg-password"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {t('password', 'Password')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Lock size={18} />
              </div>
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                name="password"
                required
                autoComplete="new-password"
                placeholder="Minimum 8 characters"
                className={`${inputBase} pr-12`}
                value={formData.password}
                onChange={handleChange}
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
            <PasswordPolicyChecklist
              password={formData.password}
              email={formData.email}
              name={formData.name}
            />
          </div>

          <div>
            <label
              htmlFor="reg-confirm-password"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {t('confirm_password', 'Confirm Password')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Lock size={18} />
              </div>
              <input
                id="reg-confirm-password"
                type={showPassword ? 'text' : 'password'}
                name="confirmPassword"
                required
                autoComplete="new-password"
                placeholder="Confirm your password"
                className={inputBase}
                value={formData.confirmPassword}
                onChange={handleChange}
              />
            </div>
          </div>

          <label className="min-h-[44px] flex items-start gap-2.5 cursor-pointer py-1">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="w-4 h-4 mt-1 accent-[#096B50] dark:accent-[#D3F881] rounded shrink-0 dark:[color-scheme:dark]"
            />
            <span className="text-xs text-slate-600 dark:text-emerald-100/85 leading-relaxed">
              {t('reg_terms_prefix', 'I agree to the')}{' '}
              <Link to="/terms" className="font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
                {t('reg_terms_service', 'Terms of Service')}
              </Link>{' '}
              &{' '}
              <Link to="/privacy" className="font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
                {t('reg_privacy_policy', 'Privacy Policy')}
              </Link>
            </span>
          </label>

          {otpSent && (
            <>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="password-signup-code" className="text-slate-700 dark:text-emerald-100 text-sm font-bold">
                    {otpExpirySecs ? t('signup_enter_code', 'Enter the 6-digit email code') : t('signup_expired', 'Code expired. Request another code.')}
                  </label>
                  {otpExpirySecs > 0 && (
                    <span className="text-xs font-semibold text-slate-500 dark:text-emerald-200/80 inline-flex items-center gap-1">
                      <Clock size={12} />
                      {formatMMSS(otpExpirySecs)}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                    <KeyRound size={18} />
                  </div>
                  <input
                    id="password-signup-code"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="one-time-code"
                    maxLength={6}
                    disabled={isLoading || !otpExpirySecs}
                    placeholder="000000"
                    className={`${inputBase} tracking-widest font-bold`}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                </div>
              </div>

              <div className="flex justify-between gap-3 text-sm font-semibold">
                <button
                  type="button"
                  disabled={isLoading || otpResendCooldown > 0}
                  className="min-h-[44px] disabled:opacity-60 text-[#096B50] dark:text-[#D3F881] cursor-pointer"
                  onClick={(e) => handleEmailSubmit(e, true)}
                >
                  {otpResendCooldown > 0
                    ? t('auth_resend_in', {
                        seconds: otpResendCooldown,
                        defaultValue: `Resend in ${otpResendCooldown}s`,
                      })
                    : t('signup_resend', 'Resend code')}
                </button>
                <button
                  type="button"
                  disabled={isLoading}
                  className="min-h-[44px] text-slate-600 dark:text-emerald-100/85 hover:underline cursor-pointer"
                  onClick={() => {
                    setOtpSent(false);
                    setOtp('');
                    setOtpExpirySecs(0);
                    setOtpResendCooldown(0);
                    setErrorInfo(null);
                  }}
                >
                  {t('signup_change_email', 'Change email')}
                </button>
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={isLoading || (otpSent && (otp.length !== 6 || !otpExpirySecs))}
            className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-xl font-bold transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {isLoading ? (
              <Loader2 className="animate-spin" size={18} />
            ) : (
              <>
                <ShieldCheck size={18} />
                <span>{otpSent ? t('signup_verify_create', 'Verify and create account') : t('signup_send_code', 'Send verification code')}</span>
              </>
            )}
          </button>
        </form>
      )}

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
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            <span>{t('auth_continue_google', 'Continue with Google')}</span>
          </a>
        </div>
      )}

      <p className="mt-4 text-xs text-slate-500 dark:text-emerald-200/75 leading-relaxed">
        {t(
          'reg_farmer_note',
          'Public sign-up creates a Farmer account. Sellers, Experts & Delivery Partners apply inside their portal after sign-in.'
        )}
      </p>

      <p className="mt-4 pt-4 border-t border-slate-100 dark:border-emerald-900/50 text-center text-slate-600 dark:text-emerald-100/80 font-medium text-sm">
        {t('auth_already_account', 'Already have an account?')}{' '}
        <Link
          to="/login"
          className="inline-flex items-center min-h-[44px] text-[#096B50] dark:text-[#D3F881] font-bold hover:underline"
        >
          {t('auth_sign_in', 'Sign In')}
        </Link>
      </p>
    </div>
  );
};

export default Register;
