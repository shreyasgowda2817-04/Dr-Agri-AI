import { useTranslation } from 'react-i18next';
import { useState, useEffect } from 'react';
import { useNavigate, Link, Navigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { loginSuccess } from '../store/slices/authSlice';
import api from '../services/api';
import { motion } from 'framer-motion';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  Phone,
  KeyRound,
  Sparkles,
  Fingerprint,
  ShieldCheck,
  AlertTriangle,
  ArrowLeft,
} from 'lucide-react';
import { toast } from 'react-toastify';
import SEO from '../seo/SEO.jsx';
import { readPendingMfa, storePendingMfa, clearPendingMfa } from '../utils/authStorage';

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

const Login = () => {
  const { t, i18n } = useTranslation();
  const [authMode, setAuthMode] = useState('email'); // 'email' | 'email_otp' | 'otp'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState('');
  const [emailOtp, setEmailOtp] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailDevOtpHint, setEmailDevOtpHint] = useState('');
  const [mfaChallenge, setMfaChallenge] = useState(null);
  const [mfaMethod, setMfaMethod] = useState('totp');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaEmailSent, setMfaEmailSent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAuthenticated, isInitializing, authLoading } = useSelector((state) => state.auth);

  const resolveDestination = (targetUser = null) => {
    const queryNext = new URLSearchParams(location.search || '').get('next');
    const safeNext = queryNext && queryNext.startsWith('/') && !queryNext.startsWith('//') ? queryNext : null;
    const stateFrom = location.state?.from?.pathname
      ? `${location.state.from.pathname}${location.state.from.search || ''}`
      : null;
    let storedFrom = null;
    try {
      storedFrom = sessionStorage.getItem('post_auth_redirect');
    } catch {}
    if (safeNext || stateFrom || storedFrom) return safeNext || stateFrom || storedFrom;
    const roleVal = String(targetUser?.role || '').toUpperCase();
    if (roleVal === 'DELIVERY_PARTNER') return '/deliveries';
    if (roleVal === 'ADMIN' || roleVal === 'SUPER_ADMIN') return '/admin/overview';
    return '/dashboard';
  };

  useEffect(() => {
    try {
      const savedEmail = localStorage.getItem('rememberedEmail');
      const savedRemember = localStorage.getItem('rememberMe');
      if (savedEmail) {
        setEmail(savedEmail);
        setRememberMe(savedRemember !== 'false');
      }
      const pending = readPendingMfa();
      if (pending?.mfa_token) {
        setMfaChallenge(pending);
        setMfaMethod(pending.mfa_methods?.[0] || 'totp');
      }
    } catch {}
  }, []);

  if (isInitializing || authLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-[#096B50]"></div>
          <p className="text-sm font-medium text-gray-500">Verifying session...</p>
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
        mfa_methods: Array.isArray(data.mfa_methods) ? data.mfa_methods : ['totp', 'backup_code', 'email_otp'],
        remember_me: rmOverride,
      };
      storePendingMfa(challengePayload);
      setMfaChallenge(challengePayload);
      setMfaMethod(challengePayload.mfa_methods[0] || 'totp');
      setMfaCode('');
      setMfaEmailSent(false);
      setError('');
      return;
    }
    finishAuthNavigation(data, rmOverride);
  };

  const handleCapsLockEvent = (e) => {
    if (e && typeof e.getModifierState === 'function') {
      setCapsLockOn(Boolean(e.getModifierState('CapsLock')));
    }
  };

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    if (isLoading) return;
    setError('');
    setIsLoading(true);
    try {
      const formData = new URLSearchParams();
      formData.append('username', email.trim());
      formData.append('password', password);
      formData.append('remember_me', String(rememberMe));
      const response = await api.post('/auth/login', formData, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      try {
        if (rememberMe) {
          localStorage.setItem('rememberedEmail', email.trim());
          localStorage.setItem('rememberMe', 'true');
        } else {
          localStorage.removeItem('rememberedEmail');
          localStorage.setItem('rememberMe', 'false');
        }
      } catch {}
      handleAuthResponse(response.data, rememberMe);
    } catch (err) {
      const errorMsg = err.response?.data?.detail;
      setError(typeof errorMsg === 'string' ? errorMsg : 'Login failed. Please check your Email/Password.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestEmailOtp = async () => {
    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      const res = await api.post('/auth/email-otp/request', {
        email: email.trim(),
        preferred_language: i18n?.language || 'en-US',
      });
      setEmailOtpSent(true);
      setEmailDevOtpHint(res.data?.dev_otp_preview || '');
      toast.success('Sign-in code sent to your email.');
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not send email sign-in code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyEmailOtp = async (e) => {
    e.preventDefault();
    if (!emailOtp.trim()) return;
    setError('');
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
      setError(err.response?.data?.detail || 'Invalid or expired email verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestOtp = async () => {
    if (!phone.trim()) {
      setError('Please enter your mobile number.');
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      const res = await api.post('/auth/otp/request', {
        phone: phone.trim(),
        preferred_language: i18n?.language || 'en-US',
      });
      setOtpSent(true);
      setDevOtpHint(res.data?.dev_otp_preview || '');
      toast.success('OTP sent! Check your mobile messages.');
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not send OTP.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (!otp.trim()) return;
    setError('');
    setIsLoading(true);
    try {
      const res = await api.post('/auth/otp/verify', {
        phone: phone.trim(),
        otp: otp.trim(),
        preferred_language: i18n?.language || 'en-US',
        remember_me: rememberMe,
      });
      handleAuthResponse(res.data, rememberMe);
    } catch (err) {
      setError(err.response?.data?.detail || 'Invalid or expired OTP.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestMfaEmailOtp = async () => {
    if (!mfaChallenge?.mfa_token || isLoading) return;
    setError('');
    setIsLoading(true);
    try {
      const res = await api.post('/auth/2fa/email-otp', {
        mfa_token: mfaChallenge.mfa_token,
      });
      setMfaEmailSent(true);
      setDevOtpHint(res.data?.dev_otp_preview || '');
      toast.success('Two-factor verification code sent to your email.');
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to send 2FA email code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyMfaSubmit = async (e) => {
    e.preventDefault();
    if (!mfaChallenge?.mfa_token || !mfaCode.trim() || isLoading) return;
    setError('');
    setIsLoading(true);
    try {
      const res = await api.post('/auth/2fa/verify-login', {
        mfa_token: mfaChallenge.mfa_token,
        method: mfaMethod,
        code: mfaCode.trim(),
        remember_me: mfaChallenge.remember_me !== undefined ? mfaChallenge.remember_me : rememberMe,
      });
      finishAuthNavigation(res.data, mfaChallenge.remember_me !== undefined ? mfaChallenge.remember_me : rememberMe);
    } catch (err) {
      setError(err.response?.data?.detail || 'Invalid two-factor authentication code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancelMfa = () => {
    clearPendingMfa();
    setMfaChallenge(null);
    setMfaCode('');
    setMfaEmailSent(false);
    setDevOtpHint('');
    setError('');
  };

  const handleGuestDemo = async () => {
    setError('');
    setIsLoading(true);
    try {
      const res = await api.post('/auth/guest-demo');
      toast.info('Signed into Guest Demo mode');
      finishAuthNavigation(res.data);
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not launch guest demo.');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasskeyLogin = async () => {
    if (!window.PublicKeyCredential) {
      toast.error('Passkeys are not supported on this browser.');
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      const optRes = await api.post('/auth/passkey/login/options', { email: email.trim() || undefined });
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
      finishAuthNavigation(verifyRes.data);
    } catch (err) {
      setError(err.response?.data?.detail || 'Biometric passkey sign-in cancelled or not registered.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLangChange = (code) => {
    try {
      localStorage.setItem('selectedLanguage', code);
    } catch {}
    i18n?.changeLanguage?.(code);
  };

  const supportsWebAuthn = typeof window !== 'undefined' && Boolean(window.PublicKeyCredential);
  const showGuestDemo = !import.meta.env.PROD || import.meta.env.VITE_ALLOW_DEMO_AUTH === 'true';

  return (
    <motion.div className="w-full" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <SEO title="Login | Dr Agri AI" pathname="/login" noindex nofollow trackView={false} />
      <div className="flex items-center justify-between gap-2 mb-6">
        <div className="text-left">
          <h2 className="text-2xl sm:text-3xl font-bold text-[#103D32] tracking-tight leading-tight">
            {mfaChallenge ? 'Two-Factor Verification' : t('Welcome Back')}
          </h2>
          <p className="text-gray-500 text-sm">
            {mfaChallenge
              ? `Enter a verification code${mfaChallenge.email_hint ? ` for ${mfaChallenge.email_hint}` : ''}`
              : t('Enter Your Details')}
          </p>
        </div>
        <div className="inline-flex bg-gray-100 rounded-xl p-1">
          {['en', 'kn', 'hi'].map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => handleLangChange(l)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                (i18n?.language || 'en').startsWith(l) ? 'bg-[#096B50] text-white' : 'text-gray-600'
              }`}
            >
              {l === 'en' ? 'EN' : l === 'kn' ? 'ಕನ್ನಡ' : 'हिंदी'}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 p-3.5 rounded-2xl mb-5 text-sm font-medium flex items-center gap-2.5">
          <div className="w-1.5 h-1.5 rounded-full bg-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {mfaChallenge ? (
        <form onSubmit={handleVerifyMfaSubmit} className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-[#F7F9F4] border border-[#096B50]/20 flex items-center gap-3">
            <ShieldCheck size={20} className="text-[#096B50] shrink-0" />
            <p className="text-xs font-medium text-[#103D32]">
              Your account is protected with two-factor authentication. Choose a verification method below.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-1.5 p-1 bg-gray-100 rounded-2xl">
            {[
              { id: 'totp', label: 'Authenticator' },
              { id: 'backup_code', label: 'Backup Code' },
              { id: 'email_otp', label: 'Email Code' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMfaMethod(m.id);
                  setMfaCode('');
                  setError('');
                }}
                className={`min-h-[38px] rounded-xl text-xs font-bold transition cursor-pointer ${
                  mfaMethod === m.id ? 'bg-white text-[#103D32] shadow-xs' : 'text-gray-500'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {mfaMethod === 'email_otp' && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleRequestMfaEmailOtp}
                disabled={isLoading}
                className="px-4 py-2.5 rounded-xl bg-[#F7F9F4] border border-[#096B50]/25 text-xs font-bold text-[#096B50] hover:bg-[#096B50]/10 cursor-pointer"
              >
                {mfaEmailSent ? 'Resend Email Code' : 'Send 2FA Code to Email'}
              </button>
              {devOtpHint && (
                <span className="text-xs text-[#096B50] font-mono font-bold">
                  Preview: {devOtpHint}
                </span>
              )}
            </div>
          )}

          <div>
            <label className="block text-gray-700 text-sm font-bold mb-1.5">
              {mfaMethod === 'totp'
                ? '6-Digit Authenticator Code'
                : mfaMethod === 'backup_code'
                  ? 'Single-Use Recovery Code'
                  : 'Email Verification Code'}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
                <KeyRound size={18} />
              </div>
              <input
                type="text"
                required
                autoComplete="one-time-code"
                maxLength={mfaMethod === 'backup_code' ? 16 : 8}
                placeholder={mfaMethod === 'backup_code' ? 'e.g. ABCD-EFGH' : '000000'}
                className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none font-bold tracking-widest"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading || !mfaCode.trim()}
            className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3.5 rounded-2xl font-bold transition shadow-md flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
          >
            {isLoading ? <Loader2 className="animate-spin" size={20} /> : 'Verify & Complete Sign In'}
          </button>

          <button
            type="button"
            onClick={handleCancelMfa}
            className="w-full py-2.5 text-xs font-bold text-gray-500 hover:text-[#103D32] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft size={14} />
            Back to sign-in methods
          </button>
        </form>
      ) : (
        <>
          {/* Mode Switcher: Password vs Email OTP vs Mobile OTP */}
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-gray-100 rounded-2xl mb-6">
            <button
              type="button"
              onClick={() => { setAuthMode('email'); setError(''); }}
              className={`min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
                authMode === 'email' ? 'bg-white text-[#103D32] shadow-xs' : 'text-gray-500'
              }`}
            >
              Password
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode('email_otp'); setError(''); }}
              className={`min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
                authMode === 'email_otp' ? 'bg-white text-[#103D32] shadow-xs' : 'text-gray-500'
              }`}
            >
              Email OTP
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode('otp'); setError(''); }}
              className={`min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
                authMode === 'otp' ? 'bg-white text-[#103D32] shadow-xs' : 'text-gray-500'
              }`}
            >
              Mobile OTP
            </button>
          </div>

      {authMode === 'email' ? (
        <form onSubmit={handleEmailSubmit} className="space-y-4">
          <div>
            <label className="block text-gray-700 text-sm font-bold mb-1.5">{t('email_address')}</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
                <Mail size={18} />
              </div>
              <input
                type="email"
                required
                placeholder="Enter your email"
                className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none transition font-medium"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-gray-700 text-sm font-bold mb-1.5">{t('password')}</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
                <Lock size={18} />
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                placeholder="Enter your password"
                className="w-full pl-11 pr-12 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none transition font-medium"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={handleCapsLockEvent}
                onKeyUp={handleCapsLockEvent}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 pr-4 flex items-center text-gray-400 hover:text-[#096B50]"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {capsLockOn && (
              <p className="mt-1.5 text-xs font-semibold text-amber-600 flex items-center gap-1.5" role="status">
                <AlertTriangle size={13} />
                Caps Lock is on
              </p>
            )}
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 accent-[#096B50]"
              />
              <span className="text-sm font-medium text-gray-600">{t('remember_me')}</span>
            </label>
            <Link to="/forgot-password" className="text-sm font-bold text-[#096B50] hover:underline">{t('forgot_password_')}</Link>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3.5 rounded-2xl font-bold transition shadow-md flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
          >
            {isLoading ? <Loader2 className="animate-spin" size={20} /> : 'Sign In'}
          </button>
        </form>
      ) : authMode === 'email_otp' ? (
        <form onSubmit={handleVerifyEmailOtp} className="space-y-4">
          <div>
            <label className="block text-gray-700 text-sm font-bold mb-1.5">{t('email_address')}</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
                <Mail size={18} />
              </div>
              <input
                type="email"
                required
                placeholder="Enter your registered email"
                className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none transition font-medium"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 accent-[#096B50]"
              />
              <span className="text-sm font-medium text-gray-600">{t('remember_me')}</span>
            </label>
          </div>

          {!emailOtpSent ? (
            <button
              type="button"
              onClick={handleRequestEmailOtp}
              disabled={isLoading}
              className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3.5 rounded-2xl font-bold transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoading ? <Loader2 className="animate-spin" size={18} /> : 'Send Sign-In Code to Email'}
            </button>
          ) : (
            <>
              <div>
                <label className="block text-gray-700 text-sm font-bold mb-1.5">Enter 6-Digit Email Code</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
                    <KeyRound size={18} />
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={8}
                    autoComplete="one-time-code"
                    placeholder="6-digit code"
                    className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none font-bold tracking-widest"
                    value={emailOtp}
                    onChange={(e) => setEmailOtp(e.target.value)}
                  />
                </div>
                {emailDevOtpHint && (
                  <p className="text-xs text-[#096B50] font-semibold mt-1.5">
                    Sandbox Preview Code: <span className="font-mono font-black">{emailDevOtpHint}</span>
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleRequestEmailOtp}
                  disabled={isLoading}
                  className="px-4 py-3 rounded-2xl border border-gray-200 text-xs font-bold text-gray-600 cursor-pointer"
                >
                  Resend
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex-1 min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-2xl font-bold transition cursor-pointer"
                >
                  Verify & Sign In
                </button>
              </div>
            </>
          )}
        </form>
      ) : (
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <div>
            <label className="block text-gray-700 text-sm font-bold mb-1.5">Mobile Number</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
                <Phone size={18} />
              </div>
              <input
                type="tel"
                required
                placeholder="+91 9876543210"
                className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none font-medium"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          {!otpSent ? (
            <button
              type="button"
              onClick={handleRequestOtp}
              disabled={isLoading}
              className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3.5 rounded-2xl font-bold transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoading ? <Loader2 className="animate-spin" size={18} /> : 'Send One-Time Password (OTP)'}
            </button>
          ) : (
            <>
              <div>
                <label className="block text-gray-700 text-sm font-bold mb-1.5">Enter 6-Digit OTP</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
                    <KeyRound size={18} />
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={8}
                    placeholder="6-digit code"
                    className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none font-bold tracking-widest"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                  />
                </div>
                {devOtpHint && (
                  <p className="text-xs text-[#096B50] font-semibold mt-1.5">
                    Sandbox Preview OTP: <span className="font-mono font-black">{devOtpHint}</span>
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleRequestOtp}
                  className="px-4 py-3 rounded-2xl border border-gray-200 text-xs font-bold text-gray-600 cursor-pointer"
                >
                  Resend
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex-1 min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-2xl font-bold transition cursor-pointer"
                >
                  Verify & Sign In
                </button>
              </div>
            </>
          )}
        </form>
      )}

      <div className="mt-6 flex items-center gap-4 before:h-px before:flex-1 before:bg-gray-200 after:h-px after:flex-1 after:bg-gray-200">
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">{t('or continue with')}</span>
      </div>

      <div className="mt-4 space-y-2.5">
        <a
          href={`${import.meta.env.VITE_API_URL || 'https://dr-agri-ai.onrender.com/api/v1'}/oauth/login/google`}
          className="w-full min-h-[46px] flex items-center justify-center gap-2 py-3 px-4 bg-white border border-gray-200 rounded-2xl hover:bg-gray-50 transition font-bold text-gray-700 shadow-2xs text-sm"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
          </svg>
          <span>{t('google')}</span>
        </a>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {supportsWebAuthn && (
            <button
              type="button"
              onClick={handlePasskeyLogin}
              disabled={isLoading}
              className="min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 bg-[#F7F9F4] border border-[#096B50]/20 rounded-2xl hover:bg-[#096B50]/5 transition font-bold text-xs text-[#103D32] cursor-pointer"
            >
              <Fingerprint size={16} className="text-[#096B50]" />
              <span>Passkey Sign-In</span>
            </button>
          )}
          {showGuestDemo && (
            <button
              type="button"
              onClick={handleGuestDemo}
              disabled={isLoading}
              className="min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 bg-[#F7F9F4] border border-[#096B50]/20 rounded-2xl hover:bg-[#096B50]/5 transition font-bold text-xs text-[#103D32] cursor-pointer"
            >
              <Sparkles size={16} className="text-[#096B50]" />
              <span>Guest Demo</span>
            </button>
          )}
        </div>
      </div>

      <p className="mt-8 text-center text-gray-500 font-medium text-sm">
        {t('don_t_have_an_accoun')}{' '}
        <Link to="/register" state={{ from: location.state?.from }} className="text-[#096B50] font-bold hover:underline">
          {t('register_here') || 'Register here'}
        </Link>
      </p>
        </>
      )}
    </motion.div>
  );
};

export default Login;
