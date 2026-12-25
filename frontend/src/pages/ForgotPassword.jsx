import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { Mail, Loader2, ArrowLeft, CheckCircle2, AlertTriangle } from 'lucide-react';
import SEO from '../seo/SEO.jsx';
import AuthControlsHeader from '../components/auth/AuthControlsHeader';

const ForgotPassword = () => {
  const { t } = useTranslation();

  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLoading || !email.trim()) return;
    setError('');
    setIsLoading(true);

    try {
      await api.post('/auth/forgot-password', { email: email.trim() });
      setSuccess(true);
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          'Unable to process reset request right now. Please check your connection and try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="w-full">
      <SEO title="Reset Password | Dr Agri AI" pathname="/forgot-password" noindex nofollow trackView={false} />

      <AuthControlsHeader
        title={t('rec_forgot_title', 'Reset Your Password')}
        subtitle={t(
          'rec_forgot_subtitle',
          'Enter the email linked to your account and we will send a single-use reset link.'
        )}
      />

      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/80 text-red-800 dark:text-red-200 p-3.5 rounded-xl mb-5 text-sm font-medium flex items-start gap-2.5"
        >
          <AlertTriangle size={18} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {success ? (
        <div className="bg-emerald-50/80 dark:bg-[#071A14] border border-emerald-200 dark:border-emerald-800 text-[#103D32] dark:text-emerald-100 p-6 rounded-2xl text-center">
          <div className="w-12 h-12 bg-emerald-100 dark:bg-[#096B50] text-[#096B50] dark:text-[#D3F881] rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 size={24} />
          </div>
          <h2 className="text-lg font-bold mb-2">{t('rec_check_inbox', 'Check Your Inbox')}</h2>
          <p className="text-sm text-slate-600 dark:text-emerald-100/80 mb-6 leading-relaxed">
            If an account exists for <strong>{email}</strong>, a reset link valid for 15 minutes has been dispatched.
          </p>
          <Link
            to="/login"
            className="inline-flex items-center justify-center min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white px-6 py-2.5 rounded-xl font-bold transition shadow-xs"
          >
            {t('back_to_login', 'Back to Login')}
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="forgot-email"
              className="block text-slate-700 dark:text-emerald-100 text-sm font-bold mb-1.5"
            >
              {t('email_address', 'Email Address')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                <Mail size={18} />
              </div>
              <input
                id="forgot-email"
                type="email"
                required
                autoComplete="email"
                placeholder="Enter your registered email"
                className="w-full pl-11 pr-4 py-3 min-h-[48px] bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/70 rounded-xl text-slate-900 dark:text-white focus:bg-white dark:focus:bg-[#0A221A] focus:ring-2 focus:ring-[#096B50] dark:focus:ring-[#D3F881] outline-none transition font-medium placeholder:text-slate-400 dark:placeholder:text-emerald-200/40"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading || !email.trim()}
            className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-xl font-bold transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {isLoading ? (
              <Loader2 className="animate-spin" size={18} />
            ) : (
              t('rec_send_link', 'Send Reset Link')
            )}
          </button>
        </form>
      )}

      {!success && (
        <div className="mt-6 text-center">
          <Link
            to="/login"
            className="inline-flex items-center gap-2 min-h-[44px] text-sm font-bold text-slate-600 dark:text-emerald-100/80 hover:text-[#096B50] dark:hover:text-[#D3F881] transition"
          >
            <ArrowLeft size={16} />
            <span>{t('back_to_sign_in', 'Back to Sign In')}</span>
          </Link>
        </div>
      )}
    </div>
  );
};

export default ForgotPassword;
