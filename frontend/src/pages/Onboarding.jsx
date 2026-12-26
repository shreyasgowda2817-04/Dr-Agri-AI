import { useTranslation } from 'react-i18next';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { fetchUser, setUser } from '../store/slices/authSlice';
import {
  MapPin,
  ArrowRight,
  ArrowLeft,
  CheckCircle,
  Navigation,
  Globe,
  Building2,
  User,
  Droplets,
  Sprout,
  AlertTriangle,
  RefreshCw,
  WifiOff,
  Loader2,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { LogoIcon } from '../components/common/AppLogo';
import { applyDocumentLanguage } from '../utils/languageUtils';
import { getRoleHomeRoute } from '../utils/roleRouting';
import { isOfflineBrowser } from '../utils/apiConfig';
import {
  readOnboardingDraft,
  writeOnboardingDraft,
  clearOnboardingDraft,
  getPendingOnboardingSync,
  queuePendingOnboardingSync,
  clearPendingOnboardingSync,
  markOnboardingPostponed,
  clearOnboardingPostponed,
  generateOnboardingIdempotencyKey,
  submitOnboardingProfile,
} from '../utils/onboardingSync';

const INDIAN_STATES = [
  'Karnataka',
  'Maharashtra',
  'Tamil Nadu',
  'Andhra Pradesh',
  'Telangana',
  'Kerala',
  'Madhya Pradesh',
  'Uttar Pradesh',
  'Rajasthan',
  'Gujarat',
  'Punjab',
  'Haryana',
  'West Bengal',
  'Odisha',
  'Bihar',
  'Other',
];
const CROP_OPTIONS = [
  'Tomato',
  'Rice / Paddy',
  'Ragi',
  'Maize',
  'Wheat',
  'Chilli',
  'Potato',
  'Onion',
  'Arecanut',
  'Coconut',
  'Cotton',
  'Sugarcane',
];
const SOIL_OPTIONS = ['Red Soil', 'Black Soil', 'Alluvial', 'Laterite', 'Sandy Loam', 'Mixed'];
const IRRIGATION_OPTIONS = ['Drip', 'Sprinkler', 'Canal', 'Borewell / Tube Well', 'Rainfed'];
const ALERT_TOPICS = [
  { id: 'disease', label: 'Crop Disease & Pest Alerts' },
  { id: 'weather', label: 'Local Weather & Spray Windows' },
  { id: 'market', label: 'Daily Mandi Prices' },
  { id: 'schemes', label: 'Government Schemes' },
];

const Onboarding = () => {
  const { t, i18n } = useTranslation();
  const { user, isAuthenticated } = useSelector((state) => state.auth);
  const userId = user?.id || user?._id || null;
  const draft = readOnboardingDraft(userId);
  const pendingQueued = getPendingOnboardingSync(userId);

  const [step, setStep] = useState(Number(draft.step) >= 1 && Number(draft.step) <= 5 ? Number(draft.step) : 1);
  const [preferredLanguage, setPreferredLanguage] = useState(
    draft.preferredLanguage || i18n?.language || 'en'
  );
  const [stateName, setStateName] = useState(draft.stateName || '');
  const [district, setDistrict] = useState(draft.district || '');
  const [village, setVillage] = useState(draft.village || '');
  const [farmType, setFarmType] = useState(draft.farmType || '');
  const [farmSize, setFarmSize] = useState(draft.farmSize || '');
  const [crops, setCrops] = useState(Array.isArray(draft.crops) ? draft.crops : []);
  const [soilType, setSoilType] = useState(draft.soilType || '');
  const [irrigation, setIrrigation] = useState(draft.irrigation || '');
  const [alertPrefs, setAlertPrefs] = useState(
    Array.isArray(draft.alertPrefs) ? draft.alertPrefs : ['disease', 'weather', 'market']
  );
  const [loading, setLoading] = useState(false);
  const [loadingAction, setLoadingAction] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [locating, setLocating] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [isOffline, setIsOffline] = useState(() => isOfflineBrowser());

  const submittingRef = useRef(false);
  const pendingIdemKeyRef = useRef(pendingQueued?.idempotencyKey || null);
  const pendingPayloadRef = useRef(null);
  const mountedDraftEffectRef = useRef(false);

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const routeLocation = useLocation();

  const resolveDestination = useCallback((targetUser = user) => {
    const stateFrom = routeLocation.state?.from?.pathname;
    let storedFrom = null;
    try {
      storedFrom = sessionStorage.getItem('post_auth_redirect');
    } catch {}
    if (stateFrom && stateFrom !== '/onboarding') return stateFrom;
    if (storedFrom && storedFrom !== '/onboarding') return storedFrom;
    return getRoleHomeRoute(targetUser);
  }, [routeLocation.state, user]);

  useEffect(() => {
    if (user && user.is_onboarded) {
      const dest = resolveDestination(user);
      clearOnboardingDraft(userId);
      clearPendingOnboardingSync(userId);
      clearOnboardingPostponed(userId);
      try {
        sessionStorage.removeItem('post_auth_redirect');
      } catch {}
      navigate(dest, { replace: true });
    }
  }, [user, userId, navigate, resolveDestination]);

  // Persist onboarding progress automatically so farmers never lose step state
  useEffect(() => {
    if (!userId) return;
    if (mountedDraftEffectRef.current) {
      pendingIdemKeyRef.current = null;
    } else {
      mountedDraftEffectRef.current = true;
    }
    writeOnboardingDraft(userId, {
      step,
      preferredLanguage,
      stateName,
      district,
      village,
      farmType,
      farmSize,
      crops,
      soilType,
      irrigation,
      alertPrefs,
    });
  }, [userId, step, preferredLanguage, stateName, district, village, farmType, farmSize, crops, soilType, irrigation, alertPrefs]);

  const handleLanguagePick = (lang) => {
    setPreferredLanguage(lang);
    applyDocumentLanguage(lang);
    try {
      localStorage.setItem('selectedLanguage', lang);
    } catch {}
    i18n?.changeLanguage?.(lang);
  };

  const toggleCrop = (crop) => {
    setCrops((prev) => (prev.includes(crop) ? prev.filter((c) => c !== crop) : [...prev, crop]));
  };

  const toggleAlertPref = (id) => {
    setAlertPrefs((prev) => (prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]));
  };

  const detectGps = () => {
    if (!navigator.geolocation) {
      toast.info('GPS unavailable — please enter your district and village manually.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${pos.coords.latitude}&lon=${pos.coords.longitude}&accept-language=en`
          );
          const data = await res.json();
          const addr = data?.address || {};
          const v = addr.village || addr.town || addr.suburb || addr.city || '';
          const d = addr.state_district || addr.county || addr.city || '';
          const s = addr.state || '';
          if (v) setVillage(v);
          if (d) setDistrict(d);
          if (s && INDIAN_STATES.includes(s)) setStateName(s);
        } catch {
          toast.info('Could not resolve address automatically; please type it below.');
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        toast.info('Location permission declined. Enter your district and village manually.');
      },
      { timeout: 6000 }
    );
  };

  const buildPayload = useCallback((action = 'complete') => {
    const langLocale = preferredLanguage.startsWith('kn')
      ? 'kn-IN'
      : preferredLanguage.startsWith('hi')
        ? 'hi-IN'
        : 'en-US';
    const loc = [village.trim(), district.trim(), stateName].filter(Boolean).join(', ');
    if (!pendingIdemKeyRef.current) {
      pendingIdemKeyRef.current = generateOnboardingIdempotencyKey(userId);
    }
    return {
      location: loc,
      state: stateName || undefined,
      district: district.trim() || undefined,
      village: village.trim() || undefined,
      preferred_language: langLocale,
      crops: Array.isArray(crops) ? crops : [],
      farm_size: farmSize ? String(farmSize) : null,
      farm_type: farmType || null,
      soil_type: soilType || undefined,
      irrigation: irrigation || undefined,
      alert_preferences: alertPrefs,
      onboarding_step: step,
      is_onboarded: true,
      onboarding_skipped: action === 'skip',
      idempotency_key: pendingIdemKeyRef.current,
    };
  }, [preferredLanguage, village, district, stateName, userId, crops, farmSize, farmType, soilType, irrigation, alertPrefs, step]);

  const classifyOnboardingError = useCallback((err, action) => {
    const status = err?.response?.status;
    const detail = err?.response?.data?.detail;
    if (status === 401) {
      return {
        code: 'session_expired',
        messageKey: 'auth_err_session_expired',
        fallbackMessage: 'Your session has expired. Please sign in again.',
        message: t('auth_err_session_expired', 'Your session has expired. Please sign in again.'),
        retryable: false,
        canPostpone: false,
        action,
      };
    }
    if (isOfflineBrowser() || err?.isOffline) {
      const fb =
        'You are offline. Your farm preferences are saved on this device and will sync automatically when you reconnect.';
      return {
        code: 'offline',
        messageKey: 'onb_err_offline',
        fallbackMessage: fb,
        message: t('onb_err_offline', fb),
        retryable: true,
        canPostpone: Boolean(isAuthenticated && userId),
        action,
      };
    }
    if (err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT') {
      const fb = 'Saving is taking longer than expected. Please try again.';
      return {
        code: 'timeout',
        messageKey: 'onb_err_timeout',
        fallbackMessage: fb,
        message: t('onb_err_timeout', fb),
        retryable: true,
        canPostpone: Boolean(isAuthenticated && userId),
        action,
      };
    }
    if (!err?.response || status === 502 || status === 503 || status === 504) {
      const fb =
        'Unable to reach the server right now. Your preferences are safely kept on this device—retry or continue to your dashboard and we will sync them once connected.';
      return {
        code: 'backend_unreachable',
        messageKey: 'onb_err_backend_unreachable',
        fallbackMessage: fb,
        message: t('onb_err_backend_unreachable', fb),
        retryable: true,
        canPostpone: Boolean(isAuthenticated && userId),
        action,
      };
    }
    const fb = 'Could not save onboarding profile yet. Please try again.';
    return {
      code: 'server_error',
      messageKey: typeof detail === 'string' && detail.trim() ? null : 'onb_err_save_generic',
      fallbackMessage: typeof detail === 'string' && detail.trim() ? detail.trim() : fb,
      message:
        typeof detail === 'string' && detail.trim()
          ? detail.trim()
          : t('onb_err_save_generic', fb),
      retryable: status >= 500,
      canPostpone: false,
      action,
    };
  }, [t, isAuthenticated, userId]);

  const handlePostponeToDashboard = useCallback(() => {
    if (!isAuthenticated || !userId) {
      navigate('/login?session_expired=1', { replace: true });
      return;
    }
    const pendingPayload = pendingPayloadRef.current || buildPayload('complete');
    queuePendingOnboardingSync(userId, pendingPayload, saveError?.action || 'complete');
    markOnboardingPostponed(userId);
    toast.info(
      t('onb_postponed_notice', 'Saved on this device. We will sync your profile when the server is reachable.')
    );
    navigate(resolveDestination(user), { replace: true });
  }, [isAuthenticated, userId, navigate, buildPayload, saveError?.action, t, resolveDestination, user]);

  const handleFinish = useCallback(async (action = 'complete') => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setLoading(true);
    setLoadingAction(action);
    setSaveError(null);
    setStatusMessage('');

    const payload = buildPayload(action);
    pendingPayloadRef.current = payload;
    if (userId) {
      queuePendingOnboardingSync(userId, payload, action);
    }

    try {
      const res = await submitOnboardingProfile(payload, {
        retryOptions: {
          onRetry: () => {
            setStatusMessage(t('onb_retrying', 'Retrying connection...'));
          },
        },
      });
      const savedProfile = res?.data;
      let updatedUser = savedProfile && typeof savedProfile === 'object' ? savedProfile : null;
      if (updatedUser) {
        dispatch(setUser(updatedUser));
      } else {
        const userRes = await dispatch(fetchUser());
        updatedUser = userRes?.payload && typeof userRes.payload === 'object' ? userRes.payload : user;
      }
      clearOnboardingDraft(userId);
      clearPendingOnboardingSync(userId);
      clearOnboardingPostponed(userId);
      try {
        sessionStorage.removeItem('post_auth_redirect');
      } catch {}
      navigate(resolveDestination(updatedUser), { replace: true });
    } catch (err) {
      const errInfo = classifyOnboardingError(err, action);
      setSaveError(errInfo);
      if (errInfo.code === 'session_expired') {
        clearPendingOnboardingSync(userId);
        toast.error(errInfo.message);
        navigate('/login?session_expired=1', { replace: true });
        return;
      }
      if (action === 'skip' && errInfo.canPostpone) {
        markOnboardingPostponed(userId);
        toast.info(
          t('onb_postponed_notice', 'Saved on this device. We will sync your profile when the server is reachable.')
        );
        navigate(resolveDestination(user), { replace: true });
        return;
      }
      toast.error(errInfo.message);
    } finally {
      submittingRef.current = false;
      setLoading(false);
      setLoadingAction(null);
      setStatusMessage('');
    }
  }, [
    buildPayload,
    userId,
    t,
    dispatch,
    user,
    navigate,
    resolveDestination,
    classifyOnboardingError,
  ]);

  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => {
      setIsOffline(false);
      if (userId && getPendingOnboardingSync(userId) && saveError?.retryable && !submittingRef.current) {
        handleFinish(saveError.action || 'complete');
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [userId, saveError, handleFinish]);

  const inputClass =
    'w-full px-4 py-3 min-h-[48px] bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/70 rounded-xl text-slate-900 dark:text-white text-sm font-medium outline-none focus:ring-2 focus:ring-[#096B50]';

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#071A14] text-[#0F172A] dark:text-white flex font-sans transition-colors duration-200 overflow-x-hidden">
      <div className="w-full lg:w-[60%] flex flex-col justify-center px-4 sm:px-10 lg:px-16 py-6 sm:py-10 min-w-0">
        <div className="max-w-lg w-full mx-auto">
          {/* Header with Brand + Skip to Dashboard */}
          <div className="flex items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-2.5">
              <LogoIcon size={36} />
              <span className="text-lg font-extrabold tracking-tight text-[#103D32] dark:text-white">
                {t('dr_agri', 'Dr Agri AI')}
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleFinish('skip')}
              disabled={loading}
              className="min-h-[44px] px-3 text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {loading && loadingAction === 'skip' && <Loader2 size={14} className="animate-spin" />}
              <span>{loading && loadingAction === 'skip' ? (statusMessage || 'Saving...') : t('onb_skip_dashboard', 'Skip to Dashboard')}</span>
            </button>
          </div>

          {isOffline && (
            <div
              role="status"
              className="mb-4 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-100 text-xs sm:text-sm font-medium flex items-center gap-2"
            >
              <WifiOff size={16} className="shrink-0" />
              <span>{t('onb_err_offline', 'You are offline. Your farm preferences are saved on this device and will sync automatically when you reconnect.')}</span>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              aria-live="assertive"
              className="mb-4 p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 text-red-900 dark:text-red-100 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={18} className="text-red-700 dark:text-red-300 shrink-0 mt-0.5" />
                <p className="text-sm font-medium leading-relaxed">
                  {saveError.messageKey ? t(saveError.messageKey, saveError.fallbackMessage) : saveError.message}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {saveError.retryable && (
                  <button
                    type="button"
                    onClick={() => handleFinish(saveError.action || 'complete')}
                    disabled={loading}
                    className="min-h-[44px] px-4 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                    <span>{loading ? (statusMessage || t('onb_retrying', 'Retrying connection...')) : t('onb_retry_save', 'Retry Save')}</span>
                  </button>
                )}
                {saveError.canPostpone && (
                  <button
                    type="button"
                    onClick={handlePostponeToDashboard}
                    disabled={loading}
                    className="min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#071A14] border border-red-200 dark:border-red-800 text-slate-900 dark:text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-[#103D32] disabled:opacity-60 cursor-pointer"
                  >
                    <span>{t('onb_postpone_dashboard', 'Continue & Sync Later')}</span>
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 5-Step Progress Indicator */}
          <div className="mb-6">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-emerald-200/80 mb-2">
              <span>{t('onb_step_of', { step, total: 5, defaultValue: `Step ${step} of 5` })}</span>
              <span>{Math.round((step / 5) * 100)}%</span>
            </div>
            <div className="flex items-center gap-1.5" role="progressbar" aria-valuenow={step} aria-valuemin={1} aria-valuemax={5}>
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className={`flex-1 h-2 rounded-full transition-colors duration-200 ${
                    step >= i
                      ? 'bg-[#096B50] dark:bg-[#D3F881]'
                      : 'bg-slate-200 dark:bg-emerald-950'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Card */}
          <div className="bg-white dark:bg-[#0F2920] rounded-2xl sm:rounded-3xl p-5 sm:p-8 border border-slate-200 dark:border-emerald-900/60 shadow-xs space-y-6">
            {step === 1 && (
              <div className="space-y-5">
                <div>
                  <h1 className="text-2xl font-bold text-[#103D32] dark:text-white flex items-center gap-2">
                    <Globe size={22} className="text-[#096B50] dark:text-[#D3F881]" />
                    <span>{t('onb_step1_title', 'Choose Your Language')}</span>
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-emerald-100/80 mt-1">
                    {t('onb_step1_desc', 'All crop advice, weather warnings, and alerts will appear in your chosen language.')}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    { code: 'en', label: 'English', native: 'English' },
                    { code: 'kn', label: 'ಕನ್ನಡ', native: 'Kannada' },
                    { code: 'hi', label: 'हिंदी', native: 'Hindi' },
                  ].map((lang) => {
                    const active = preferredLanguage.startsWith(lang.code);
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleLanguagePick(lang.code)}
                        className={`min-h-[56px] p-3 rounded-xl border-2 text-center transition cursor-pointer ${
                          active
                            ? 'border-[#096B50] bg-[#096B50] text-white'
                            : 'border-slate-200 dark:border-emerald-900/60 text-slate-800 dark:text-emerald-100 hover:border-[#096B50]/50'
                        }`}
                      >
                        <div className="font-bold text-base">{lang.label}</div>
                        <div className={`text-xs ${active ? 'text-emerald-100' : 'text-slate-500 dark:text-emerald-200/70'}`}>
                          {lang.native}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{t('continue', 'Continue')}</span>
                  <ArrowRight size={18} />
                </button>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h1 className="text-2xl font-bold text-[#103D32] dark:text-white flex items-center gap-2">
                      <MapPin size={22} className="text-[#096B50] dark:text-[#D3F881]" />
                      <span>{t('onb_step2_title', 'Where Is Your Farm Located?')}</span>
                    </h1>
                    <p className="text-sm text-slate-600 dark:text-emerald-100/80 mt-1">
                      {t('onb_step2_desc', 'Optional — helps tailor weather alerts and local market prices to your district.')}
                    </p>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={detectGps}
                    disabled={locating}
                    className="min-h-[44px] px-3 rounded-lg bg-emerald-50 dark:bg-[#071A14] text-xs font-bold text-[#096B50] dark:text-[#D3F881] inline-flex items-center gap-1.5 hover:underline cursor-pointer"
                  >
                    <Navigation size={14} />
                    <span>{locating ? 'Detecting location...' : t('onb_use_gps', 'Detect via GPS')}</span>
                  </button>
                </div>

                <div>
                  <label htmlFor="onb-state" className="block text-sm font-bold mb-1">
                    {t('onb_state', 'State')}
                  </label>
                  <select
                    id="onb-state"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">{t('choose_optional','—')}</option>
                      {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="onb-district" className="block text-sm font-bold mb-1">
                      {t('onb_district', 'District')}
                    </label>
                    <input
                      id="onb-district"
                      type="text"
                      placeholder="e.g. Mandya"
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="onb-village" className="block text-sm font-bold mb-1">
                      {t('onb_village', 'Village / Town')}
                    </label>
                    <input
                      id="onb-village"
                      type="text"
                      placeholder="e.g. Maddur"
                      value={village}
                      onChange={(e) => setVillage(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="min-h-[48px] px-4 rounded-xl bg-slate-100 dark:bg-[#071A14] font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft size={16} /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="min-h-[44px] px-3 text-xs font-bold text-slate-600 dark:text-emerald-200 hover:underline cursor-pointer"
                  >
                    {t('onb_skip_step', 'Skip step')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="min-h-[48px] px-6 bg-[#096B50] hover:bg-[#103D32] text-white rounded-xl font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
                  >
                    <span>{t('continue', 'Continue')}</span>
                    <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-5">
                <div>
                  <h1 className="text-2xl font-bold text-[#103D32] dark:text-white flex items-center gap-2">
                    <Sprout size={22} className="text-[#096B50] dark:text-[#D3F881]" />
                    <span>{t('onb_step3_title', 'Farm Size & Crops')}</span>
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-emerald-100/80 mt-1">
                    {t('onb_step3_desc', 'Optional — select crops you grow to personalize disease guidance.')}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setFarmType('individual')}
                    className={`min-h-[56px] p-3 rounded-xl border-2 flex items-center gap-2.5 text-left cursor-pointer ${
                      farmType === 'individual'
                        ? 'border-[#096B50] bg-emerald-50/70 dark:bg-[#103D32]'
                        : 'border-slate-200 dark:border-emerald-900/60'
                    }`}
                  >
                    <User size={18} className="text-[#096B50] dark:text-[#D3F881] shrink-0" />
                    <span className="font-bold text-xs sm:text-sm">Individual Farm</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFarmType('enterprise')}
                    className={`min-h-[56px] p-3 rounded-xl border-2 flex items-center gap-2.5 text-left cursor-pointer ${
                      farmType === 'enterprise'
                        ? 'border-[#096B50] bg-emerald-50/70 dark:bg-[#103D32]'
                        : 'border-slate-200 dark:border-emerald-900/60'
                    }`}
                  >
                    <Building2 size={18} className="text-[#096B50] dark:text-[#D3F881] shrink-0" />
                    <span className="font-bold text-xs sm:text-sm">FPO / Co-op</span>
                  </button>
                </div>

                <div>
                  <label htmlFor="onb-size" className="block text-sm font-bold mb-1">
                    {t('onb_farm_size', 'Total Farm Size (Acres)')}
                  </label>
                  <input
                    id="onb-size"
                    type="number"
                    min="0.5"
                    step="0.5"
                    placeholder="e.g. 4"
                    value={farmSize}
                    onChange={(e) => setFarmSize(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <p className="text-sm font-bold mb-2">Primary Crops</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {CROP_OPTIONS.map((crop) => {
                      const active = crops.includes(crop);
                      return (
                        <button
                          key={crop}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleCrop(crop)}
                          className={`min-h-[44px] px-2.5 py-2 rounded-xl border-2 font-bold text-xs transition cursor-pointer ${
                            active
                              ? 'border-[#096B50] bg-[#096B50] text-white'
                              : 'border-slate-200 dark:border-emerald-900/60 text-slate-700 dark:text-emerald-100'
                          }`}
                        >
                          {crop}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="min-h-[48px] px-4 rounded-xl bg-slate-100 dark:bg-[#071A14] font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft size={16} /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    className="min-h-[44px] px-3 text-xs font-bold text-slate-600 dark:text-emerald-200 hover:underline cursor-pointer"
                  >
                    {t('onb_skip_step', 'Skip step')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    className="min-h-[48px] px-6 bg-[#096B50] hover:bg-[#103D32] text-white rounded-xl font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
                  >
                    <span>{t('continue', 'Continue')}</span>
                    <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-5">
                <div>
                  <h1 className="text-2xl font-bold text-[#103D32] dark:text-white flex items-center gap-2">
                    <Droplets size={22} className="text-[#096B50] dark:text-[#D3F881]" />
                    <span>{t('onb_step4_title', 'Farming Preferences')}</span>
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-emerald-100/80 mt-1">
                    {t('onb_step4_desc', 'Optional — tell us about your soil, irrigation, and alerts you want.')}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="onb-soil" className="block text-sm font-bold mb-1">
                      {t('onb_soil_type', 'Soil Type')}
                    </label>
                    <select
                      id="onb-soil"
                      value={soilType}
                      onChange={(e) => setSoilType(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">{t('choose_optional','—')}</option>
                      {SOIL_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="onb-irrigation" className="block text-sm font-bold mb-1">
                      {t('onb_irrigation', 'Irrigation Method')}
                    </label>
                    <select
                      id="onb-irrigation"
                      value={irrigation}
                      onChange={(e) => setIrrigation(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">{t('choose_optional','—')}</option>
                      {IRRIGATION_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <p className="text-sm font-bold mb-2">{t('onb_alerts_pref', 'Alert Topics')}</p>
                  <div className="space-y-2">
                    {ALERT_TOPICS.map((topic) => (
                      <label
                        key={topic.id}
                        className="min-h-[44px] flex items-center gap-3 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-emerald-900/60 cursor-pointer hover:bg-slate-50 dark:hover:bg-[#071A14]"
                      >
                        <input
                          type="checkbox"
                          checked={alertPrefs.includes(topic.id)}
                          onChange={() => toggleAlertPref(topic.id)}
                          className="w-4 h-4 accent-[#096B50]"
                        />
                        <span className="text-sm font-medium">{topic.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="min-h-[48px] px-4 rounded-xl bg-slate-100 dark:bg-[#071A14] font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft size={16} /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(5)}
                    className="min-h-[44px] px-3 text-xs font-bold text-slate-600 dark:text-emerald-200 hover:underline cursor-pointer"
                  >
                    {t('onb_skip_step', 'Skip step')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(5)}
                    className="min-h-[48px] px-6 bg-[#096B50] hover:bg-[#103D32] text-white rounded-xl font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
                  >
                    <span>{t('continue', 'Continue')}</span>
                    <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            )}

            {step === 5 && (
              <div className="space-y-5 text-center py-2">
                <div className="w-14 h-14 rounded-2xl bg-[#096B50] text-[#D3F881] mx-auto flex items-center justify-center">
                  <CheckCircle size={28} />
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-[#103D32] dark:text-white">
                    {t('onb_step5_title', 'You Are All Set!')}
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-emerald-100/80 mt-1">
                    {t('onb_step5_desc', 'You can update any of these farm preferences anytime from Settings.')}
                  </p>
                </div>

                <div className="text-left p-4 rounded-2xl bg-slate-50 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/60 space-y-1.5 text-xs sm:text-sm">
                  <p>
                    <strong>Language:</strong>{' '}
                    {preferredLanguage.startsWith('kn') ? 'ಕನ್ನಡ (Kannada)' : preferredLanguage.startsWith('hi') ? 'हिंदी (Hindi)' : 'English'}
                  </p>
                  <p>
                    <strong>Location:</strong>{' '}
                    {[village, district, stateName].filter(Boolean).join(', ') || 'Not set (edit later)'}
                  </p>
                  <p>
                    <strong>Crops:</strong> {crops.length > 0 ? crops.join(', ') : 'None selected yet'}
                  </p>
                  <p>
                    <strong>Preferences:</strong> {[soilType,irrigation].filter(Boolean).join(' • ') || '—'}
                  </p>
                </div>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    className="min-h-[48px] px-4 rounded-xl bg-slate-100 dark:bg-[#071A14] font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft size={16} /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFinish('complete')}
                    disabled={loading}
                    className="flex-1 min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {loading && loadingAction === 'complete' && <Loader2 size={16} className="animate-spin" />}
                    <span>
                      {loading && loadingAction === 'complete'
                        ? (statusMessage || 'Saving Profile...')
                        : t('onb_open_dashboard', 'Open Farmer Dashboard')}
                    </span>
                    <ArrowRight size={18} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Desktop Guidance Side Panel */}
      <div className="hidden lg:flex w-[40%] bg-[#072B1F] text-white items-center justify-center p-12 relative overflow-hidden">
        <img
          src="/dashboard-banner.webp"
          alt="Cultivated green farmland"
          loading="lazy"
          decoding="async"
          className="absolute inset-0 w-full h-full object-cover opacity-25"
        />
        <div className="relative z-10 max-w-sm space-y-4">
          <h2 className="text-3xl font-bold leading-tight text-white">
            Tailored for Your Land
          </h2>
          <p className="text-emerald-50 text-sm leading-relaxed">
            Your district, crops, and soil preferences personalize local spray weather advisories, task reminders, and disease scan reports.
          </p>
        </div>
      </div>
    </div>
  );
};

export default Onboarding;
