import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { useNavigate, Link, Navigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { loginSuccess } from '../store/slices/authSlice';
import api from '../services/api';
import { motion } from 'framer-motion';
import { User, Mail, Lock, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import SEO from '../seo/SEO.jsx';

const Register = () => {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { isAuthenticated, isInitializing, authLoading } = useSelector((state) => state.auth);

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
    return <Navigate to="/dashboard" replace />;
  }

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

  const getPasswordStrength = (pass) => {
    if (pass.length === 0) return 0;
    let strength = 0;
    if (pass.length >= 8) strength += 25;
    if (pass.match(/[A-Z]/)) strength += 25;
    if (pass.match(/[0-9]/)) strength += 25;
    if (pass.match(/[^A-Za-z0-9]/)) strength += 25;
    return strength;
  };

  const strength = getPasswordStrength(formData.password);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLoading) return;
    if (formData.password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (strength < 50) {
      setError('Please include uppercase letters, numbers, or symbols.');
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      const { confirmPassword, ...payload } = formData;
      const response = await api.post('/auth/register', {
        ...payload,
        preferred_language: i18n?.language || 'en-US',
      });
      if (response.data?.access_token) {
        dispatch(loginSuccess(response.data));
        let redirectTarget = location.state?.from?.pathname || '/dashboard';
        try {
          redirectTarget = sessionStorage.getItem('post_auth_redirect') || redirectTarget;
        } catch {}
        navigate('/onboarding', { state: { from: { pathname: redirectTarget } }, replace: true });
      } else {
        navigate('/login');
      }
    } catch (err) {
      setError(err.response?.data?.detail || 'Registration failed. Please try again.');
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

  return (
    <motion.div className="w-full" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <SEO title="Register | Dr Agri AI" pathname="/register" noindex nofollow trackView={false} />
      <div className="flex items-start justify-between gap-2 mb-6">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-[#103D32] tracking-tight leading-tight mb-1">{t('create_account')}</h2>
          <p className="text-gray-500 text-sm">Create your farmer profile in seconds.</p>
        </div>
        <div className="inline-flex bg-gray-100 rounded-xl p-1 shrink-0">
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

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-gray-700 text-sm font-bold mb-1.5">{t('full_name')}</label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
              <User size={18} />
            </div>
            <input
              type="text"
              name="name"
              required
              placeholder="Enter your full name"
              className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none transition font-medium"
              value={formData.name}
              onChange={handleChange}
            />
          </div>
        </div>

        <div>
          <label className="block text-gray-700 text-sm font-bold mb-1.5">{t('email_address')}</label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
              <Mail size={18} />
            </div>
            <input
              type="email"
              name="email"
              required
              placeholder="Enter your email"
              className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none transition font-medium"
              value={formData.email}
              onChange={handleChange}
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
              name="password"
              required
              placeholder="Minimum 8 characters"
              className="w-full pl-11 pr-12 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none transition font-medium"
              value={formData.password}
              onChange={handleChange}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute inset-y-0 right-0 pr-4 flex items-center text-gray-400 hover:text-[#096B50]"
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {formData.password && (
            <div className="mt-2">
              <div className="flex justify-between items-center mb-1 text-xs font-bold text-gray-500">
                <span>{t('password_strength')}</span>
                <span className={strength < 50 ? 'text-red-500' : strength < 75 ? 'text-amber-600' : 'text-[#096B50]'}>
                  {strength < 50 ? 'Weak' : strength < 75 ? 'Good' : 'Strong'}
                </span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-1.5 overflow-hidden">
                <div className={`h-1.5 rounded-full transition-all duration-300 ${strength < 50 ? 'bg-red-500 w-1/4' : strength < 75 ? 'bg-amber-500 w-2/4' : 'bg-[#096B50] w-full'}`} />
              </div>
            </div>
          )}
        </div>

        <div>
          <label className="block text-gray-700 text-sm font-bold mb-1.5">{t('confirm_password')}</label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
              <Lock size={18} />
            </div>
            <input
              type={showPassword ? 'text' : 'password'}
              name="confirmPassword"
              required
              placeholder="Confirm your password"
              className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-gray-900 focus:bg-white focus:ring-2 focus:ring-[#096B50] outline-none transition font-medium"
              value={formData.confirmPassword}
              onChange={handleChange}
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3.5 rounded-2xl font-bold transition shadow-md flex items-center justify-center gap-2 mt-2 disabled:opacity-70 cursor-pointer"
        >
          {isLoading ? <Loader2 className="animate-spin" size={20} /> : <><ShieldCheck size={18} />{t('create_account')}</>}
        </button>
      </form>

      <div className="mt-6 flex items-center gap-4 before:h-px before:flex-1 before:bg-gray-200 after:h-px after:flex-1 after:bg-gray-200">
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">{t('or continue with')}</span>
      </div>

      <div className="mt-4">
        <a
          href={`${import.meta.env.VITE_API_URL || 'https://dr-agri-ai.onrender.com/api/v1'}/oauth/login/google`}
          className="w-full min-h-[46px] flex items-center justify-center gap-2 py-3 px-4 bg-white border border-gray-200 rounded-2xl hover:bg-gray-50 transition font-bold text-gray-700 shadow-2xs text-sm"
        >
          <span>{t('continue_with_google') || 'Continue with Google'}</span>
        </a>
      </div>

      <p className="mt-8 text-center text-gray-500 font-medium text-sm">
        {t('already_have_an_acco')}{' '}
        <Link to="/login" className="text-[#096B50] font-bold hover:underline">
          {t('sign_in_here') || 'Sign in here'}
        </Link>
      </p>
    </motion.div>
  );
};

export default Register;
