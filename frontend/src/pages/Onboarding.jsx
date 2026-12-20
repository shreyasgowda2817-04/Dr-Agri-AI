import { useTranslation } from 'react-i18next';
import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { fetchUser } from '../store/slices/authSlice';
import api from '../services/api';
import { motion, AnimatePresence } from 'framer-motion';
import { MapPin, ArrowRight, CheckCircle, Leaf, Target, Sparkles, Building2, User, Navigation, Globe } from 'lucide-react';
import { toast } from 'react-toastify';

const Onboarding = () => {
  const { t, i18n } = useTranslation();
  const [step, setStep] = useState(1);
  const [preferredLanguage, setPreferredLanguage] = useState(i18n?.language || 'en');
  const [district, setDistrict] = useState('');
  const [village, setVillage] = useState('');
  const [locationStr, setLocationStr] = useState('');
  const [farmType, setFarmType] = useState('individual');
  const [crops, setCrops] = useState([]);
  const [farmSize, setFarmSize] = useState('');
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);

  const { user } = useSelector((state) => state.auth);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const routeLocation = useLocation();

  const resolveDestination = () => {
    const stateFrom = routeLocation.state?.from?.pathname;
    let storedFrom = null;
    try {
      storedFrom = sessionStorage.getItem('post_auth_redirect');
    } catch {}
    return stateFrom || storedFrom || '/dashboard';
  };

  useEffect(() => {
    if (user && user.is_onboarded) {
      const dest = resolveDestination();
      try { sessionStorage.removeItem('post_auth_redirect'); } catch {}
      navigate(dest, { replace: true });
    }
  }, [user, navigate]);

  const cropOptions = ['Tomato', 'Rice / Paddy', 'Wheat', 'Maize', 'Potato', 'Cotton', 'Sugarcane', 'Chilli', 'Onion', 'Soybean'];

  const toggleCrop = (crop) => {
    setCrops((prev) => (prev.includes(crop) ? prev.filter((c) => c !== crop) : [...prev, crop]));
  };

  const handleLanguagePick = (lang) => {
    setPreferredLanguage(lang);
    try { localStorage.setItem('selectedLanguage', lang); } catch {}
    i18n?.changeLanguage?.(lang);
  };

  const detectGps = () => {
    if (!navigator.geolocation) {
      toast.info('GPS unavailable — enter your village and district manually.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${pos.coords.latitude}&lon=${pos.coords.longitude}&accept-language=en`);
          const data = await res.json();
          const addr = data?.address || {};
          const v = addr.village || addr.town || addr.suburb || addr.city || '';
          const d = addr.state_district || addr.county || addr.city || '';
          const s = addr.state || '';
          if (v) setVillage(v);
          if (d) setDistrict(d);
          setLocationStr([v, d, s].filter(Boolean).join(', '));
        } catch {
          toast.info('Could not look up village name; please type it below.');
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        toast.info('Location permission declined. Enter your village and district manually.');
      },
      { timeout: 6000 }
    );
  };

  const handleComplete = async () => {
    setLoading(true);
    const fullLocation = locationStr.trim() || [village.trim(), district.trim()].filter(Boolean).join(', ');
    const langCode = preferredLanguage.startsWith('kn') ? 'kn-IN' : preferredLanguage.startsWith('hi') ? 'hi-IN' : 'en-US';
    try {
      await api.post('/auth/onboarding', {
        location: fullLocation,
        district: district.trim() || undefined,
        village: village.trim() || undefined,
        preferred_language: langCode,
        crops,
        farm_size: farmSize || '5',
      });
      await api.put('/auth/profile', {
        preferred_language: langCode,
        district: district.trim() || undefined,
        village: village.trim() || undefined,
        farm_details: {
          primary_crop: crops[0] || 'Mixed',
          crops,
          total_acreage: farmSize || '5',
          type: farmType,
        },
      });
      await dispatch(fetchUser());
      const dest = resolveDestination();
      try { sessionStorage.removeItem('post_auth_redirect'); } catch {}
      navigate(dest, { replace: true });
    } catch (error) {
      console.error('Onboarding failed', error);
      toast.error('Could not save onboarding profile. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F9F4] dark:bg-[#071A14] flex font-sans transition-colors duration-200">
      <div className="w-full lg:w-[58%] flex flex-col justify-center px-6 sm:px-14 lg:px-20 py-10 relative">
        <div className="flex items-center gap-3 mb-8">
          <div className="bg-[#096B50] p-2 rounded-xl text-[#D3F881] shadow-sm">
            <Leaf className="w-5 h-5" />
          </div>
          <span className="text-xl font-black tracking-tight text-[#103D32] dark:text-white">{t('dr_agri')}</span>
        </div>

        <div className="flex items-center gap-2 mb-8 max-w-lg">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex-1 h-2 rounded-full overflow-hidden bg-gray-200 dark:bg-gray-800">
              <motion.div
                className="h-full bg-[#096B50] dark:bg-[#D3F881]"
                initial={{ width: 0 }}
                animate={{ width: step >= i ? '100%' : '0%' }}
                transition={{ duration: 0.25 }}
              />
            </div>
          ))}
        </div>

        <div className="max-w-lg w-full bg-white dark:bg-[#0F2920] rounded-3xl p-6 sm:p-8 border border-[#096B50]/15 shadow-sm">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.div key="step1" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="space-y-6">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-[#103D32] dark:text-white mb-2">{t('welcome_to_dr_agri_')}</h1>
                  <p className="text-sm text-gray-600 dark:text-gray-300">{t('let_s_set_up_your_wo')}</p>
                </div>

                {/* 03.07 Language preference */}
                <div>
                  <label className="block text-sm font-bold text-[#103D32] dark:text-gray-200 mb-2 flex items-center gap-1.5">
                    <Globe size={16} className="text-[#096B50]" /> Preferred Language
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { code: 'en', label: 'English' },
                      { code: 'kn', label: 'ಕನ್ನಡ' },
                      { code: 'hi', label: 'हिंदी' },
                    ].map((lang) => (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => handleLanguagePick(lang.code)}
                        className={`min-h-[44px] rounded-2xl border-2 font-bold text-sm transition cursor-pointer ${
                          preferredLanguage.startsWith(lang.code)
                            ? 'border-[#096B50] bg-[#096B50] text-white'
                            : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-[#103D32] dark:text-gray-200 mb-2">{t('workspace_type')}</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button type="button" onClick={() => setFarmType('individual')} className={`p-4 rounded-2xl border-2 flex flex-col gap-1.5 transition cursor-pointer ${farmType === 'individual' ? 'border-[#096B50] bg-[#F7F9F4] dark:bg-[#103D32]' : 'border-gray-200 dark:border-gray-700'}`}>
                      <User className="text-[#096B50] dark:text-[#D3F881]" size={22} />
                      <span className="font-bold text-sm">{t('individual_farm') || 'Individual Farm'}</span>
                    </button>
                    <button type="button" onClick={() => setFarmType('enterprise')} className={`p-4 rounded-2xl border-2 flex flex-col gap-1.5 transition cursor-pointer ${farmType === 'enterprise' ? 'border-[#096B50] bg-[#F7F9F4] dark:bg-[#103D32]' : 'border-gray-200 dark:border-gray-700'}`}>
                      <Building2 className="text-[#096B50] dark:text-[#D3F881]" size={22} />
                      <span className="font-bold text-sm">{t('enterprise___co_op') || 'FPO / Co-op'}</span>
                    </button>
                  </div>
                </div>

                {/* 03.09 Farm location selection (GPS + manual village/district) */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-bold text-[#103D32] dark:text-gray-200">Farm Location</label>
                    <button
                      type="button"
                      onClick={detectGps}
                      disabled={locating}
                      className="text-xs font-bold text-[#096B50] dark:text-[#D3F881] inline-flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <Navigation size={13} /> {locating ? 'Detecting...' : 'Use GPS'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      placeholder="Village / Town"
                      value={village}
                      onChange={(e) => setVillage(e.target.value)}
                      className="px-3.5 py-3 bg-[#F7F9F4] dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl text-sm font-medium outline-none focus:ring-2 focus:ring-[#096B50]"
                    />
                    <input
                      type="text"
                      placeholder="District"
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      className="px-3.5 py-3 bg-[#F7F9F4] dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl text-sm font-medium outline-none focus:ring-2 focus:ring-[#096B50]"
                    />
                  </div>
                  <div className="relative">
                    <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                    <input
                      type="text"
                      placeholder="Full location (e.g. Mandya, Karnataka)"
                      value={locationStr}
                      onChange={(e) => setLocationStr(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 bg-[#F7F9F4] dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl text-sm font-medium outline-none focus:ring-2 focus:ring-[#096B50]"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setStep(2)}
                  disabled={!locationStr.trim() && !village.trim() && !district.trim()}
                  className="w-full min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white py-3.5 rounded-2xl font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {t('continue') || 'Continue'} <ArrowRight size={18} />
                </button>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div key="step2" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="space-y-6">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-[#103D32] dark:text-white mb-1">{t('crop_configuration') || 'Select Your Crops'}</h1>
                  <p className="text-sm text-gray-600 dark:text-gray-300">Pick one or more crops you grow this season.</p>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {cropOptions.map((crop) => (
                    <button
                      key={crop}
                      type="button"
                      onClick={() => toggleCrop(crop)}
                      className={`min-h-[44px] p-3 rounded-2xl border-2 font-bold text-sm transition cursor-pointer ${
                        crops.includes(crop)
                          ? 'border-[#096B50] bg-[#096B50]/10 text-[#096B50] dark:text-[#D3F881]'
                          : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                      }`}
                    >
                      {crop}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-sm font-bold mb-1.5">Total Farm Size (Acres, optional)</label>
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    placeholder="e.g. 5"
                    className="w-full px-4 py-3 bg-[#F7F9F4] dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl text-sm font-medium outline-none focus:ring-2 focus:ring-[#096B50]"
                    value={farmSize}
                    onChange={(e) => setFarmSize(e.target.value)}
                  />
                </div>

                <div className="flex gap-3">
                  <button type="button" onClick={() => setStep(1)} className="w-1/3 min-h-[48px] bg-gray-100 dark:bg-gray-800 rounded-2xl font-bold text-sm cursor-pointer">
                    {t('back') || 'Back'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    disabled={crops.length === 0}
                    className="w-2/3 min-h-[48px] bg-[#096B50] hover:bg-[#103D32] text-white rounded-2xl font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {t('next_step') || 'Next Step'} <ArrowRight size={18} />
                  </button>
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div key="step3" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="space-y-6 text-center py-4">
                <div className="w-16 h-16 rounded-3xl bg-[#096B50] text-[#D3F881] mx-auto flex items-center justify-center shadow-lg">
                  <CheckCircle size={32} />
                </div>
                <h2 className="text-2xl sm:text-3xl font-black text-[#103D32] dark:text-white">{t('workspace_ready') || 'Farm Profile Ready'}</h2>
                <p className="text-sm text-gray-600 dark:text-gray-300">
                  Selected: {crops.join(', ')} • {locationStr || [village, district].filter(Boolean).join(', ')}
                </p>
                <button
                  type="button"
                  onClick={handleComplete}
                  disabled={loading}
                  className="w-full min-h-[52px] bg-[#096B50] hover:bg-[#103D32] text-white rounded-2xl font-bold text-base flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles size={18} />
                  <span>{loading ? 'Saving Profile...' : 'Continue to App'}</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="hidden lg:flex w-[42%] bg-[#103D32] text-white items-center justify-center p-12 relative overflow-hidden">
        <div className="relative z-10 max-w-md text-center space-y-6">
          <div className="w-20 h-20 rounded-3xl bg-white/10 border border-[#D3F881]/30 mx-auto flex items-center justify-center text-[#D3F881]">
            <Target size={36} />
          </div>
          <h2 className="text-3xl font-black leading-tight">Personalized in Your Language</h2>
          <p className="text-emerald-100/90 text-sm leading-relaxed">
            Your language, farm location, and crop selection power local weather advisories, task reminders, and crop scan guidance.
          </p>
        </div>
      </div>
    </div>
  );
};

export default Onboarding;
