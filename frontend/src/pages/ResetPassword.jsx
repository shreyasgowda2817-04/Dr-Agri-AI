import { useTranslation } from 'react-i18next';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import api from '../services/api';
import { Lock, Eye, EyeOff, Loader2, ShieldCheck, CheckCircle2 } from 'lucide-react';
import SEO from '../seo/SEO.jsx';
import AuthControlsHeader from '../components/auth/AuthControlsHeader';
import AuthErrorAlert from '../components/auth/AuthErrorAlert';
import PasswordPolicyChecklist from '../components/PasswordPolicyChecklist.jsx';
import { evaluatePasswordPolicy } from '../utils/passwordPolicy';
import { parseAuthError } from '../utils/authErrors';

const ResetPassword = () => {
  const { t } = useTranslation();

  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorInfo, setErrorInfo] = useState(null);
  const [success, setSuccess] = useState(false);
  const retryRef = useRef(null);

  useEffect(() => {
    if (!token) {
      setErrorInfo({ message: 'Invalid or missing password reset link.' });
    }
  }, [token]);

  const passwordEval = evaluatePasswordPolicy(password);

  const submitNewPassword = async () => {
    if (isLoading) return;
    if (!passwordEval.valid) {
      setErrorInfo({ message: passwordEval.errorMessage || 'Please choose a stronger password.' });
      return;
    }
    if (password !== confirmPassword) {
      setErrorInfo({ message: t('auth_err_password_mismatch', 'Passwords do not match.') });
      return;
    }
    retryRef.current = submitNewPassword;
    setErrorInfo(null);
    setIsLoading(true);

    try {
      await api.post('/auth/reset-password', {
        token,
        new_password: password,
      });
      setSuccess(true);
      setTimeout(() => {
        navigate('/login', { replace: true });
      }, 2500);
    } catch (err) {
      setErrorInfo(parseAuthError(err, t, { context: 'reset' }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await submitNewPassword();
  };

  if (!token) {
    return (
      <div className="w-full text-center space-y-4">
        <AuthControlsHeader title={t('invalid_link', 'Invalid Reset Link')} />
        <p className="text-slate-600 dark:text-emerald-100/80 text-sm">
          This password reset link is invalid or incomplete.
        </p>
        <Link
          to="/forgot-password"
          className="inline-flex items-center justify-center min-h-[44px] text-[#096B50] dark:text-[#D3F881] font-bold hover:underline"
        >
          {t('request_a_new_link', 'Request a new link')}
        </Link>
      </div>
    );
  }

  const inputBase =
    'w-full pl-11 pr-12 py-3 min-h-[48px] bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/70 rounded-xl text-slate-900 dark:text-white focus:bg-white dark:focus:bg-[#0A221A] focus:ring-2 focus:ring-[#096B50] dark:focus:ring-[#D3F881] outline-none transition font-medium placeholder:text-slate-400 dark:placeholder:text-emerald-200/40';

  return (
    <div className="w-full">
      <SEO title="Reset Password | Dr Agri AI" pathname="/reset-password" noindex nofollow trackView={false} />

      <AuthControlsHeader
        title={t('rec_reset_title', 'Create New Password')}
        subtitle={t('rec_reset_subtitle', 'Choose a strong unique password you have not used before.')}
      />

      <AuthErrorAlert
        errorInfo={errorInfo}
        onRetry={errorInfo?.retryable ? () => retryRef.current?.() : null}
      />

      {success ? (
        <div className="bg-emerald-50/80 dark:bg-[#071A14] border border-emerald-200 dark:border-emerald-800 text-[#103D32] dark:text-emerald-100 p-6 rounded-2xl text-center">
          <div className="w-12 h-12 bg-emerald-100 dark:bg-[#096B50] text-[#096B50] dark:text-[#D3F881] rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 size={24} />
          </div>
          <h2 className="text-lg font-bold mb-2">{t('password_updated_', 'Password Updated')}</h2>
          <p className="text-sm text-slate-600 dark:text-emerald-100/80 mb-4">
            All older sessions were signed out. Redirecting you to sign in...
          </p>
          <Link
            to="/login"
            className="inline-flex items-center justify-center min-h-[44px] text-sm font-bold text-[#096B50] dark:text-[#D3F881] hover:underline"
          >
            Sign in now
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="reset-password"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {t('rec_new_password', 'New Password')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Lock size={18} />
              </div>
              <input
                id="reset-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                placeholder="Enter new password"
                className={inputBase}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorInfo) setErrorInfo(null);
                }}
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
            <PasswordPolicyChecklist password={password} />
          </div>

          <div>
            <label
              htmlFor="reset-confirm-password"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {t('rec_confirm_password', 'Confirm New Password')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Lock size={18} />
              </div>
              <input
                id="reset-confirm-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                placeholder="Confirm new password"
                className={inputBase}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (errorInfo) setErrorInfo(null);
                }}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading || !password}
            className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-xl font-bold transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {isLoading ? (
              <Loader2 className="animate-spin" size={18} />
            ) : (
              <>
                <ShieldCheck size={18} />
                <span>{t('rec_save_password', 'Save New Password')}</span>
              </>
            )}
          </button>
        </form>
      )}
    </div>
  );
};

export default ResetPassword;
