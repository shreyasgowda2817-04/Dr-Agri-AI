import { useState, useRef, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import {
  ShieldCheck,
  ShieldAlert,
  Mail,
  KeyRound,
  Copy,
  Download,
  RefreshCw,
  CheckCircle2,
  History,
  Loader2,
  ArrowRight,
  Sprout,
  AlertTriangle,
  Eye,
  EyeOff,
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../../services/api';

const EVENT_LABELS = {
  LOGIN_SUCCESS: 'Password sign-in succeeded',
  LOGIN_FAILED: 'Failed password sign-in attempt',
  LOGIN_LOCKED: 'Temporary lockout after repeated failed attempts',
  LOGIN_EMAIL_OTP_SUCCESS: 'Email OTP sign-in succeeded',
  LOGIN_MOBILE_OTP_SUCCESS: 'Mobile OTP sign-in succeeded',
  LOGIN_PASSKEY_SUCCESS: 'Biometric passkey sign-in succeeded',
  LOGIN_2FA_SUCCESS: 'Two-factor verification succeeded',
  LOGIN_2FA_FAILED: 'Failed two-factor verification attempt',
  PASSWORD_CHANGED: 'Account password changed (other sessions revoked)',
  PASSWORD_RESET: 'Password reset completed',
  MFA_ENABLED: 'Two-factor authentication enabled',
  MFA_DISABLED: 'Two-factor authentication disabled',
  MFA_BACKUP_REGENERATED: 'Backup recovery codes regenerated',
  EMAIL_VERIFIED: 'Email address verified',
  LOGOUT_ALL_DEVICES: 'Signed out of all devices',
  REFRESH_REPLAY_DETECTED: 'Refresh token reuse blocked — session family revoked',
  OAUTH_GOOGLE_SUCCESS: 'Google sign-in succeeded',
};

function classifyMfaError(err, t, phase = 'enable') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return t('mfa_err_network', 'Network connection error. Please check your internet and try again.');
  }
  const errCode = String(err?.code || '').toUpperCase();
  if (!err?.response || errCode === 'ECONNABORTED' || errCode === 'ERR_NETWORK') {
    return t('mfa_err_network', 'Network connection error. Please check your internet and try again.');
  }
  const status = err.response.status;
  const rawDetail = String(err.response?.data?.detail || '');
  if (status === 403) {
    return t('mfa_err_permission_denied', 'You do not have permission to perform this action.');
  }
  if (status === 401) {
    if (phase === 'setup' || /expired|revoked|credentials|session/i.test(rawDetail)) {
      return t('mfa_err_session_expired', 'Your session has expired. Please sign in again.');
    }
    if (/password/i.test(rawDetail)) {
      return rawDetail;
    }
    return t(
      'mfa_err_invalid_code',
      'Invalid 6-digit verification code. Check your authenticator app clock and try again.'
    );
  }
  if (phase === 'setup' || status >= 500 || status === 400) {
    return rawDetail && status === 400
      ? rawDetail
      : t('mfa_err_setup_failed', 'Unable to initialize 2FA setup. Please try again.');
  }
  return rawDetail || t('mfa_err_setup_failed', 'Unable to initialize 2FA setup. Please try again.');
}

const AccountSecurityCards = ({
  user,
  securityEvents = [],
  eventsLoading = false,
  onRefreshEvents,
  onSessionRotated,
  onUserRefresh,
  requireMfaNotice = false,
  highlightTwoFa = false,
  twoFaSectionRef = null,
  intendedDestination = null,
  canReturnFarmerDashboard = false,
  onReturnFarmerDashboard,
  onContinueToDestination,
  autoRedirectSeconds = null,
  onCancelAutoRedirect,
  profileVerificationState = 'idle',
  onRetryProfileVerification,
}) => {
  const { t } = useTranslation();
  const fieldPrefix = useId();
  const internalTwoFaRef = useRef(null);
  const resolvedTwoFaRef = twoFaSectionRef || internalTwoFaRef;

  // Email verification state
  const [verifyOtpSent, setVerifyOtpSent] = useState(false);
  const [verifyOtp, setVerifyOtp] = useState('');
  const [emailVerifyLoading, setEmailVerifyLoading] = useState(false);

  // 2FA setup & management state
  const [twoFaSetup, setTwoFaSetup] = useState(null); // { secret, otpauth_uri, issuer, requires_current_password }
  const [setupCode, setSetupCode] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);
  const [setupReauthMode, setSetupReauthMode] = useState('password'); // 'password' | 'email_otp'
  const [setupEmailOtp, setSetupEmailOtp] = useState('');
  const [setupEmailOtpSent, setSetupEmailOtpSent] = useState(false);
  const [setupEmailOtpLoading, setSetupEmailOtpLoading] = useState(false);
  const [twoFaLoading, setTwoFaLoading] = useState(false);
  const [twoFaError, setTwoFaError] = useState(null);
  const [generatedBackupCodes, setGeneratedBackupCodes] = useState([]);
  const [mfaActionMode, setMfaActionMode] = useState(null); // null | 'regen' | 'disable'
  const [actionCode, setActionCode] = useState('');
  const [actionPassword, setActionPassword] = useState('');

  const hasSyntheticEmail = !user?.email || String(user.email).endsWith('.dragri.local');

  const handleRequestEmailVerify = async () => {
    setEmailVerifyLoading(true);
    try {
      await api.post('/auth/verify-email/request');
      setVerifyOtpSent(true);
      toast.success('Verification code sent to your email.');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not send email verification code.');
    } finally {
      setEmailVerifyLoading(false);
    }
  };

  const handleConfirmEmailVerify = async (e) => {
    e.preventDefault();
    if (!verifyOtp.trim()) return;
    setEmailVerifyLoading(true);
    try {
      await api.post('/auth/verify-email/confirm', { otp: verifyOtp.trim() });
      toast.success('Email address verified!');
      setVerifyOtpSent(false);
      setVerifyOtp('');
      onUserRefresh?.();
      onRefreshEvents?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Invalid or expired verification code.');
    } finally {
      setEmailVerifyLoading(false);
    }
  };

  const handleStartTwoFaSetup = async () => {
    if (twoFaLoading) return;
    setTwoFaError(null);
    setTwoFaLoading(true);
    try {
      const res = await api.post('/auth/2fa/setup');
      setTwoFaSetup(res.data);
      setSetupCode('');
      setSetupPassword('');
      setShowSetupPassword(false);
      setSetupReauthMode('password');
      setSetupEmailOtp('');
      setSetupEmailOtpSent(false);
    } catch (err) {
      const msg = classifyMfaError(err, t, 'setup');
      setTwoFaError(msg);
      toast.error(msg);
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleNoticeSetupClick = () => {
    if (resolvedTwoFaRef.current && typeof resolvedTwoFaRef.current.scrollIntoView === 'function') {
      resolvedTwoFaRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (!twoFaSetup && !user?.two_factor_enabled) {
      handleStartTwoFaSetup();
    }
  };

  const handleSendSetupEmailOtp = async () => {
    if (setupEmailOtpLoading) return;
    setTwoFaError(null);
    setSetupEmailOtpLoading(true);
    try {
      await api.post('/auth/2fa/setup-email-otp');
      setSetupEmailOtpSent(true);
      setSetupReauthMode('email_otp');
      toast.success('Verification code sent to your email address.');
    } catch (err) {
      const msg = classifyMfaError(err, t, 'setup');
      setTwoFaError(msg);
      toast.error(msg);
    } finally {
      setSetupEmailOtpLoading(false);
    }
  };

  const handleEnableTwoFa = async (e) => {
    e.preventDefault();
    if (twoFaLoading) return;
    const normalizedCode = setupCode.replace(/\s+/g, '').trim();
    if (!normalizedCode || normalizedCode.length < 6) {
      const msg = t(
        'mfa_err_invalid_code',
        'Invalid 6-digit verification code. Check your authenticator app clock and try again.'
      );
      setTwoFaError(msg);
      toast.error(msg);
      return;
    }
    setTwoFaError(null);
    setTwoFaLoading(true);
    try {
      const payload = {
        code: normalizedCode,
      };
      if (twoFaSetup?.requires_current_password !== false) {
        if (setupReauthMode === 'email_otp') {
          payload.email_otp = setupEmailOtp.trim();
        } else if (setupPassword) {
          payload.current_password = setupPassword;
        }
      }
      const res = await api.post('/auth/2fa/enable', payload);
      setGeneratedBackupCodes(res.data?.backup_codes || []);
      setTwoFaSetup(null);
      setSetupCode('');
      setSetupPassword('');
      setSetupEmailOtp('');
      setSetupEmailOtpSent(false);
      await Promise.resolve(onSessionRotated?.(res.data));
      onRefreshEvents?.();
      toast.success('Two-factor authentication is now enabled!');
    } catch (err) {
      const msg = classifyMfaError(err, t, 'enable');
      setTwoFaError(msg);
      toast.error(msg);
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleManageTwoFaSubmit = async (e) => {
    e.preventDefault();
    if (twoFaLoading || !actionCode.trim() || !mfaActionMode) return;
    setTwoFaError(null);
    setTwoFaLoading(true);
    try {
      if (mfaActionMode === 'regen') {
        const res = await api.post('/auth/2fa/backup-codes/regenerate', {
          code: actionCode.trim(),
          current_password: actionPassword || undefined,
        });
        setGeneratedBackupCodes(res.data?.backup_codes || []);
        onUserRefresh?.();
        onRefreshEvents?.();
        toast.success('New backup recovery codes generated.');
      } else if (mfaActionMode === 'disable') {
        const res = await api.post('/auth/2fa/disable', {
          code: actionCode.trim(),
          current_password: actionPassword || undefined,
        });
        setGeneratedBackupCodes([]);
        await Promise.resolve(onSessionRotated?.(res.data));
        onRefreshEvents?.();
        toast.success('Two-factor authentication disabled.');
      }
      setMfaActionMode(null);
      setActionCode('');
      setActionPassword('');
    } catch (err) {
      const msg = classifyMfaError(err, t, 'manage');
      setTwoFaError(msg);
      toast.error(msg);
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleCopySetupKey = async () => {
    if (!twoFaSetup?.secret) return;
    try {
      await navigator.clipboard.writeText(twoFaSetup.secret);
      toast.success('Authenticator setup key copied.');
    } catch {
      toast.error('Clipboard unavailable. Select and copy the setup key manually.');
    }
  };

  const handleCopyBackupCodes = async () => {
    try {
      await navigator.clipboard.writeText(generatedBackupCodes.join('\n'));
      toast.success('Backup codes copied to clipboard.');
    } catch {
      toast.error('Clipboard copy unavailable. Please write codes down manually.');
    }
  };

  const handleDownloadBackupCodes = () => {
    const content = [
      'Dr Agri AI — Two-Factor Recovery Backup Codes',
      `Account: ${user?.email || user?.phone || user?.id}`,
      'Each code works ONCE. Store this file offline securely.',
      '',
      ...generatedBackupCodes,
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dr-agri-ai-backup-codes.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const wizardSteps = [
    { num: 1, label: t('mfa_step_1', 'Step 1 - Connect Authenticator App') },
    { num: 2, label: t('mfa_step_2', 'Step 2 - Scan QR Code or Enter Setup Key') },
    { num: 3, label: t('mfa_step_3', 'Step 3 - Enter Six-Digit Verification Code') },
    { num: 4, label: t('mfa_step_4', 'Step 4 - Save Backup Codes') },
    { num: 5, label: t('mfa_step_5', 'Step 5 - Continue to Admin Dashboard') },
  ];

  return (
    <div className="space-y-6">
      {/* ADMIN MANDATORY 2FA ENROLLMENT NOTICE */}
      {requireMfaNotice && !user?.two_factor_enabled && (
        <div
          role="alert"
          data-testid="admin-mfa-required-notice"
          className="rounded-2xl p-5 sm:p-6 bg-amber-50 dark:bg-amber-950/35 border-2 border-amber-300 dark:border-amber-700 shadow-sm space-y-4"
        >
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
              <ShieldAlert size={22} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="text-lg sm:text-xl font-extrabold text-amber-950 dark:text-amber-100">
                {t('mfa_secure_admin_title', 'Secure Your Admin Account')}
              </h2>
              <p className="text-sm sm:text-base text-amber-900 dark:text-amber-200 leading-relaxed">
                {t(
                  'mfa_secure_admin_desc',
                  'Two-factor authentication is required to access the Admin Portal. Complete the setup below to continue.'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleNoticeSetupClick}
              disabled={twoFaLoading}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#047857] hover:bg-[#065F46] text-white text-sm font-bold transition inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {twoFaLoading ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
              <span>{t('mfa_setup_cta', 'Set Up Authentication')}</span>
            </button>

            {canReturnFarmerDashboard && onReturnFarmerDashboard && (
              <button
                type="button"
                onClick={onReturnFarmerDashboard}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 text-sm font-bold hover:bg-amber-100/60 dark:hover:bg-amber-900/40 transition inline-flex items-center gap-2 cursor-pointer"
              >
                <Sprout size={16} className="text-[#047857]" />
                <span>{t('mfa_return_dashboard', 'Return to Farmer Dashboard')}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* EMAIL VERIFICATION CARD */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 sm:p-7 border border-gray-100 dark:border-gray-700 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Mail size={19} className="text-[#096B50]" />
              Email Verification
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {hasSyntheticEmail
                ? 'Add a real email address in Profile Information to enable email sign-in and recovery alerts.'
                : `Registered email: ${user.email}`}
            </p>
          </div>
          {!hasSyntheticEmail && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold shrink-0 ${
                user?.email_verified
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {user?.email_verified ? <CheckCircle2 size={14} /> : <ShieldAlert size={14} />}
              {user?.email_verified ? 'Verified' : 'Unverified'}
            </span>
          )}
        </div>

        {!hasSyntheticEmail && !user?.email_verified && (
          <div className="pt-1 space-y-3">
            {!verifyOtpSent ? (
              <button
                type="button"
                onClick={handleRequestEmailVerify}
                disabled={emailVerifyLoading}
                className="px-4 py-2.5 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white text-xs font-bold transition flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {emailVerifyLoading && <Loader2 size={14} className="animate-spin" />}
                Send Verification Code
              </button>
            ) : (
              <form onSubmit={handleConfirmEmailVerify} className="flex flex-col sm:flex-row gap-2.5 max-w-md">
                <input
                  type="text"
                  maxLength={8}
                  required
                  placeholder="Enter 6-digit code"
                  value={verifyOtp}
                  onChange={(e) => setVerifyOtp(e.target.value)}
                  className="flex-1 px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 text-sm font-bold tracking-widest outline-none focus:ring-2 focus:ring-[#096B50]"
                />
                <button
                  type="submit"
                  disabled={emailVerifyLoading}
                  className="px-4 py-2.5 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  Confirm Email
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* TWO-FACTOR AUTHENTICATION (TOTP + BACKUP CODES) */}
      <div
        id="two-factor-auth-card"
        ref={resolvedTwoFaRef}
        data-testid="two-factor-auth-card"
        className={`bg-white dark:bg-gray-800 rounded-2xl p-5 sm:p-7 border shadow-sm space-y-5 transition-all duration-300 ${
          highlightTwoFa
            ? 'border-[#047857] ring-4 ring-[#047857]/20'
            : 'border-gray-100 dark:border-gray-700'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <ShieldCheck size={20} className="text-[#096B50]" />
              Two-Factor Authentication (2FA)
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Protect your account with an authenticator app (Google Authenticator, Authy) and offline backup codes.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold shrink-0 ${
              user?.two_factor_enabled
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200'
            }`}
          >
            {user?.two_factor_enabled ? '2FA Enabled' : '2FA Off'}
          </span>
        </div>

        {/* Guided 5-Step Enrollment Indicator */}
        {(requireMfaNotice || twoFaSetup || generatedBackupCodes.length > 0) && (
          <ol
            aria-label="2FA enrollment steps"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs"
          >
            {wizardSteps.map((st) => {
              const completed = user?.two_factor_enabled
                ? st.num <= (generatedBackupCodes.length > 0 && intendedDestination ? 4 : 4)
                : twoFaSetup
                  ? st.num === 1
                  : false;
              const current =
                (st.num === 1 && !twoFaSetup && !user?.two_factor_enabled) ||
                ((st.num === 2 || st.num === 3) && Boolean(twoFaSetup) && !user?.two_factor_enabled) ||
                (st.num === 4 && Boolean(user?.two_factor_enabled) && generatedBackupCodes.length > 0) ||
                (st.num === 5 && Boolean(user?.two_factor_enabled) && Boolean(intendedDestination));
              return (
                <li
                  key={st.num}
                  className={`px-3 py-2 rounded-xl border font-semibold leading-snug ${
                    completed && !current
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : current
                        ? 'bg-[#047857]/10 dark:bg-emerald-900/40 border-[#047857] text-[#047857] dark:text-emerald-200'
                        : 'bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400'
                  }`}
                >
                  {st.label}
                </li>
              );
            })}
          </ol>
        )}

        {twoFaError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm sm:text-base font-medium text-red-800 dark:text-red-200"
          >
            <AlertTriangle size={18} className="shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <span>{twoFaError}</span>
          </div>
        )}

        {generatedBackupCodes.length > 0 && (
          <div className="p-4 sm:p-5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  {t('mfa_step_4', 'Step 4 - Save Backup Codes')}
                </h3>
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  Save Your Single-Use Backup Codes — shown only once. Store them offline in case you lose your authenticator phone.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyBackupCodes}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-amber-900 flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy size={13} /> Copy
                </button>
                <button
                  type="button"
                  onClick={handleDownloadBackupCodes}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download size={13} /> Download .txt
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {generatedBackupCodes.map((code) => (
                <div
                  key={code}
                  className="px-3 py-2 rounded-lg bg-white dark:bg-gray-900 border border-amber-200 dark:border-amber-700 font-mono text-xs font-bold text-center text-gray-900 dark:text-gray-100"
                >
                  {code}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Step 5: Backend Authorization Verification & Admin Redirect */}
        {user?.two_factor_enabled && (intendedDestination || profileVerificationState === 'error') && (
          <div
            data-testid="mfa-continue-card"
            className="p-4 sm:p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-bold text-emerald-950 dark:text-emerald-100 flex items-center gap-2">
                  <CheckCircle2 size={17} className="text-[#047857]" />
                  {t('mfa_step_5', 'Step 5 - Continue to Admin Dashboard')}
                </p>
                {profileVerificationState === 'verifying' && (
                  <p className="text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                    <Loader2 size={13} className="animate-spin" />
                    Verifying updated admin permissions with server...
                  </p>
                )}
                {profileVerificationState === 'error' && (
                  <p className="text-xs font-semibold text-red-700 dark:text-red-300">
                    {t(
                      'mfa_err_profile_refresh',
                      '2FA is active, but we could not verify your refreshed admin session. Click Retry to confirm and continue.'
                    )}
                  </p>
                )}
                {profileVerificationState !== 'error' && profileVerificationState !== 'verifying' && (
                  <p className="text-xs text-emerald-800 dark:text-emerald-200">
                    {autoRedirectSeconds !== null && autoRedirectSeconds > 0
                      ? `Admin authorization verified. Redirecting in ${autoRedirectSeconds}s...`
                      : 'Admin authorization verified. You can enter the Admin Portal now.'}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {profileVerificationState === 'error' ? (
                  <button
                    type="button"
                    onClick={onRetryProfileVerification}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw size={14} />
                    <span>{t('mfa_verify_profile_retry', 'Retry Profile Verification')}</span>
                  </button>
                ) : (
                  <>
                    {autoRedirectSeconds !== null && autoRedirectSeconds > 0 && onCancelAutoRedirect && (
                      <button
                        type="button"
                        onClick={onCancelAutoRedirect}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-100 text-xs font-bold cursor-pointer"
                      >
                        Stay &amp; Save Codes
                      </button>
                    )}
                    {onContinueToDestination && profileVerificationState !== 'verifying' && (
                      <button
                        type="button"
                        onClick={onContinueToDestination}
                        className="min-h-[44px] px-5 py-2 rounded-xl bg-[#047857] hover:bg-[#065F46] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <span>{t('mfa_continue_admin', 'Continue to Admin Dashboard')}</span>
                        <ArrowRight size={15} />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {!user?.two_factor_enabled ? (
          !twoFaSetup ? (
            <div className="space-y-3">
              <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                {t('mfa_step_1', 'Step 1 - Connect Authenticator App')}: Install Google Authenticator, Authy, or Microsoft Authenticator on your phone.
              </p>
              <button
                type="button"
                onClick={handleStartTwoFaSetup}
                disabled={twoFaLoading}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white text-xs sm:text-sm font-bold transition flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {twoFaLoading ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
                Set Up Authenticator App
              </button>
            </div>
          ) : (
            <form onSubmit={handleEnableTwoFa} className="grid grid-cols-1 md:grid-cols-2 gap-5 p-4 rounded-2xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700">
              <div className="flex flex-col items-center justify-center p-4 bg-white rounded-xl border border-gray-200">
                <p className="text-xs font-bold text-[#047857] mb-3 text-center">
                  {t('mfa_step_2', 'Step 2 - Scan QR Code or Enter Setup Key')}
                </p>
                <QRCodeSVG value={twoFaSetup.otpauth_uri} size={156} level="M" />
                <p className="text-[11px] font-medium text-gray-500 mt-3 text-center">
                  Manual Setup Key:
                </p>
                <p className="font-mono text-xs font-bold text-gray-900 break-all mt-0.5 select-all text-center">
                  {twoFaSetup.secret}
                </p>
                <button
                  type="button"
                  onClick={handleCopySetupKey}
                  className="mt-2 px-3 py-1 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy size={12} /> Copy Key
                </button>
              </div>
              <div className="space-y-3">
                <p className="text-xs font-bold text-[#047857]">
                  {t('mfa_step_3', 'Step 3 - Enter Six-Digit Verification Code')}
                </p>
                <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
                  1. Scan the QR code with Google Authenticator or Authy (or copy the Manual Setup Key).
                  <br />
                  2. Enter the 6-digit code shown in your app to confirm activation.
                </p>
                {twoFaSetup.requires_current_password !== false && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor={`${fieldPrefix}-reauth-input`}
                        className="block text-xs font-bold text-gray-700 dark:text-gray-300"
                      >
                        {setupReauthMode === 'email_otp'
                          ? '6-Digit Email Verification Code'
                          : 'Current Password (if password sign-in is set)'}
                      </label>
                      {!hasSyntheticEmail && (
                        <button
                          type="button"
                          onClick={() => {
                            if (setupReauthMode === 'password') {
                              handleSendSetupEmailOtp();
                            } else {
                              setSetupReauthMode('password');
                              setTwoFaError(null);
                            }
                          }}
                          disabled={setupEmailOtpLoading}
                          className="text-xs font-bold text-[#047857] dark:text-emerald-300 hover:underline cursor-pointer disabled:opacity-60"
                        >
                          {setupEmailOtpLoading
                            ? 'Sending email code...'
                            : setupReauthMode === 'password'
                              ? 'Use email code instead'
                              : 'Use current password instead'}
                        </button>
                      )}
                    </div>

                    {setupReauthMode === 'email_otp' ? (
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <input
                            id={`${fieldPrefix}-reauth-input`}
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            required
                            maxLength={8}
                            value={setupEmailOtp}
                            onChange={(e) => {
                              setSetupEmailOtp(e.target.value);
                              if (twoFaError) setTwoFaError(null);
                            }}
                            placeholder="Enter 6-digit email code"
                            className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm font-mono font-bold tracking-widest outline-none focus:ring-2 focus:ring-[#096B50]"
                          />
                          <button
                            type="button"
                            onClick={handleSendSetupEmailOtp}
                            disabled={setupEmailOtpLoading}
                            className="px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-bold text-gray-700 dark:text-gray-200 cursor-pointer disabled:opacity-60 shrink-0"
                          >
                            {setupEmailOtpSent ? 'Resend' : 'Send Code'}
                          </button>
                        </div>
                        {setupEmailOtpSent && (
                          <p className="text-xs text-emerald-700 dark:text-emerald-300">
                            Verification code sent to {user?.email}.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="relative">
                        <input
                          id={`${fieldPrefix}-reauth-input`}
                          name="mfa_setup_current_password"
                          type={showSetupPassword ? 'text' : 'password'}
                          autoComplete="off"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          value={setupPassword}
                          onChange={(e) => {
                            setSetupPassword(e.target.value);
                            if (twoFaError) setTwoFaError(null);
                          }}
                          placeholder="Current password"
                          className="w-full pr-11 px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm outline-none focus:ring-2 focus:ring-[#096B50]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSetupPassword((v) => !v)}
                          aria-label={showSetupPassword ? 'Hide password' : 'Show password'}
                          className="absolute inset-y-0 right-1.5 my-auto w-9 h-9 flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
                        >
                          {showSetupPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div>
                  <label htmlFor={`${fieldPrefix}-mfa-enable-code`} className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                    6-Digit Authenticator Code
                  </label>
                  <input
                    id={`${fieldPrefix}-mfa-enable-code`}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={8}
                    value={setupCode}
                    onChange={(e) => {
                      setSetupCode(e.target.value);
                      if (twoFaError) setTwoFaError(null);
                    }}
                    placeholder="000000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm font-mono font-bold tracking-widest outline-none focus:ring-2 focus:ring-[#096B50]"
                  />
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={twoFaLoading || !setupCode.trim()}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {twoFaLoading && <Loader2 size={14} className="animate-spin" />}
                    <span>{twoFaLoading ? 'Activating...' : 'Verify & Enable 2FA'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={twoFaLoading}
                    onClick={() => {
                      setTwoFaSetup(null);
                      setTwoFaError(null);
                    }}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          )
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F7F9F4] dark:bg-emerald-950/30 border border-[#096B50]/20">
              <p className="text-xs font-semibold text-[#103D32] dark:text-emerald-200">
                Authenticator 2FA is active. Backup codes remaining:{' '}
                <span className="font-bold">{user?.backup_codes_remaining ?? 0}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMfaActionMode(mfaActionMode === 'regen' ? null : 'regen');
                    setActionCode('');
                    setActionPassword('');
                    setTwoFaError(null);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-700 dark:text-gray-200 cursor-pointer"
                >
                  Regenerate Backup Codes
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMfaActionMode(mfaActionMode === 'disable' ? null : 'disable');
                    setActionCode('');
                    setActionPassword('');
                    setTwoFaError(null);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold cursor-pointer"
                >
                  Disable 2FA
                </button>
              </div>
            </div>

            {mfaActionMode && (
              <form onSubmit={handleManageTwoFaSubmit} className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 space-y-3 max-w-md">
                <p className="text-xs font-bold text-gray-800 dark:text-gray-200">
                  {mfaActionMode === 'regen'
                    ? 'Verify current authenticator code to replace existing backup codes'
                    : 'Verify current authenticator or backup code to disable 2FA'}
                </p>
                <input
                  type="password"
                  value={actionPassword}
                  onChange={(e) => setActionPassword(e.target.value)}
                  placeholder="Current password (if set)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm outline-none"
                />
                <input
                  type="text"
                  required
                  value={actionCode}
                  onChange={(e) => setActionCode(e.target.value)}
                  placeholder="6-digit authenticator or backup code"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm font-mono font-bold outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={twoFaLoading || !actionCode.trim()}
                    className="px-4 py-2 rounded-xl bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {mfaActionMode === 'regen' ? 'Confirm & Regenerate' : 'Confirm Disable 2FA'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMfaActionMode(null)}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-gray-500 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      {/* RECENT SECURITY ACTIVITY TIMELINE */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 sm:p-7 border border-gray-100 dark:border-gray-700 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <History size={19} className="text-[#096B50]" />
              Recent Security Activity
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Immutable audit log of sign-ins, password changes, 2FA updates, and session revocations.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshEvents}
            disabled={eventsLoading}
            className="px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={13} className={eventsLoading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {eventsLoading ? (
          <p className="text-xs text-gray-500">Loading security activity...</p>
        ) : securityEvents.length === 0 ? (
          <p className="text-xs text-gray-500">No recent security events recorded yet.</p>
        ) : (
          <div className="space-y-2">
            {securityEvents.slice(0, 12).map((evt) => (
              <div
                key={evt.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-100 dark:border-gray-700"
              >
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">
                    {EVENT_LABELS[evt.event_type] || evt.event_type}
                  </p>
                  <p className="text-xs text-gray-500 truncate">
                    IP: {evt.ip_address || 'Unknown'} • {evt.user_agent || 'Web Browser'}
                  </p>
                </div>
                <span className="text-xs font-medium text-gray-500 shrink-0">
                  {evt.created_at ? new Date(evt.created_at).toLocaleString() : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default AccountSecurityCards;
