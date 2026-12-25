import { useState } from 'react';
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

const AccountSecurityCards = ({
  user,
  securityEvents = [],
  eventsLoading = false,
  onRefreshEvents,
  onSessionRotated,
  onUserRefresh,
}) => {
  // Email verification state
  const [verifyOtpSent, setVerifyOtpSent] = useState(false);
  const [verifyOtp, setVerifyOtp] = useState('');
  const [verifyDevHint, setVerifyDevHint] = useState('');
  const [emailVerifyLoading, setEmailVerifyLoading] = useState(false);

  // 2FA setup & management state
  const [twoFaSetup, setTwoFaSetup] = useState(null); // { secret, otpauth_uri, issuer }
  const [setupCode, setSetupCode] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [twoFaLoading, setTwoFaLoading] = useState(false);
  const [generatedBackupCodes, setGeneratedBackupCodes] = useState([]);
  const [mfaActionMode, setMfaActionMode] = useState(null); // null | 'regen' | 'disable'
  const [actionCode, setActionCode] = useState('');
  const [actionPassword, setActionPassword] = useState('');

  const hasSyntheticEmail = !user?.email || String(user.email).endsWith('.dragri.local');

  const handleRequestEmailVerify = async () => {
    setEmailVerifyLoading(true);
    try {
      const res = await api.post('/auth/verify-email/request');
      setVerifyOtpSent(true);
      setVerifyDevHint(res.data?.dev_otp_preview || '');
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
      setVerifyDevHint('');
      onUserRefresh?.();
      onRefreshEvents?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Invalid or expired verification code.');
    } finally {
      setEmailVerifyLoading(false);
    }
  };

  const handleStartTwoFaSetup = async () => {
    setTwoFaLoading(true);
    try {
      const res = await api.post('/auth/2fa/setup');
      setTwoFaSetup(res.data);
      setSetupCode('');
      setSetupPassword('');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not start 2FA setup.');
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleEnableTwoFa = async (e) => {
    e.preventDefault();
    if (!setupCode.trim()) return;
    setTwoFaLoading(true);
    try {
      const res = await api.post('/auth/2fa/enable', {
        code: setupCode.trim(),
        current_password: setupPassword || undefined,
      });
      setGeneratedBackupCodes(res.data?.backup_codes || []);
      setTwoFaSetup(null);
      setSetupCode('');
      setSetupPassword('');
      onSessionRotated?.(res.data);
      onRefreshEvents?.();
      toast.success('Two-factor authentication is now enabled!');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Invalid authenticator code or password.');
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleManageTwoFaSubmit = async (e) => {
    e.preventDefault();
    if (!actionCode.trim() || !mfaActionMode) return;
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
        onSessionRotated?.(res.data);
        onRefreshEvents?.();
        toast.success('Two-factor authentication disabled.');
      }
      setMfaActionMode(null);
      setActionCode('');
      setActionPassword('');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Verification failed. Check your code and password.');
    } finally {
      setTwoFaLoading(false);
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

  return (
    <div className="space-y-6">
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
            {verifyDevHint && (
              <p className="text-xs font-semibold text-[#096B50]">
                Sandbox Preview Code: <span className="font-mono font-black">{verifyDevHint}</span>
              </p>
            )}
          </div>
        )}
      </div>

      {/* TWO-FACTOR AUTHENTICATION (TOTP + BACKUP CODES) */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 sm:p-7 border border-gray-100 dark:border-gray-700 shadow-sm space-y-5">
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

        {generatedBackupCodes.length > 0 && (
          <div className="p-4 sm:p-5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  Save Your Single-Use Backup Codes
                </h3>
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  These codes are shown only once. Save them offline in case you lose your authenticator phone.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleCopyBackupCodes}
                  className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-amber-900 flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy size={13} /> Copy
                </button>
                <button
                  type="button"
                  onClick={handleDownloadBackupCodes}
                  className="px-3 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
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

        {!user?.two_factor_enabled ? (
          !twoFaSetup ? (
            <button
              type="button"
              onClick={handleStartTwoFaSetup}
              disabled={twoFaLoading}
              className="px-5 py-2.5 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white text-xs font-bold transition flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {twoFaLoading ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
              Set Up Authenticator App
            </button>
          ) : (
            <form onSubmit={handleEnableTwoFa} className="grid grid-cols-1 md:grid-cols-2 gap-5 p-4 rounded-2xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700">
              <div className="flex flex-col items-center justify-center p-4 bg-white rounded-xl border border-gray-200">
                <QRCodeSVG value={twoFaSetup.otpauth_uri} size={156} level="M" />
                <p className="text-[11px] font-medium text-gray-500 mt-3 text-center">
                  Manual Setup Key:
                </p>
                <p className="font-mono text-xs font-bold text-gray-900 break-all mt-0.5 select-all">
                  {twoFaSetup.secret}
                </p>
              </div>
              <div className="space-y-3">
                <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
                  1. Scan the QR code with Google Authenticator or Authy.
                  <br />
                  2. Enter the 6-digit code shown in your app to confirm activation.
                </p>
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                    Current Password (if password sign-in is set)
                  </label>
                  <input
                    type="password"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Current password"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm outline-none focus:ring-2 focus:ring-[#096B50]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                    6-Digit Authenticator Code
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={8}
                    value={setupCode}
                    onChange={(e) => setSetupCode(e.target.value)}
                    placeholder="000000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm font-mono font-bold tracking-widest outline-none focus:ring-2 focus:ring-[#096B50]"
                  />
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={twoFaLoading || !setupCode.trim()}
                    className="px-4 py-2.5 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {twoFaLoading ? 'Activating...' : 'Verify & Enable 2FA'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTwoFaSetup(null)}
                    className="px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 cursor-pointer"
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
