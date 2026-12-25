import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import api from '../services/api';
import { useSelector } from 'react-redux';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Scan,
  Camera,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Store,
  Video,
  CloudSun,
  Globe,
  Download,
  ChevronDown,
  Phone,
  Mail,
  MapPin,
  Sprout,
  MessageCircle,
  Calculator,
  BookOpen,
  Landmark,
  TrendingUp
} from 'lucide-react';
import SEO from '../seo/SEO.jsx';
import { getRouteMetadata } from '../seo/routeMetadata.js';
import {
  buildOrganizationSchema,
  buildWebSiteSchema,
  buildSoftwareApplicationSchema,
  buildFAQSchema,
} from '../seo/structuredData.js';
import { SEO_SITE_URL } from '../seo/seoConfig.js';
import { trackLanguageChanged } from '../seo/analytics.js';
import { normalizeAppUiLang, applyDocumentLanguage } from '../utils/languageUtils.js';
import ConsentBanner from '../components/common/ConsentBanner.jsx';
import Footer from '../components/layout/Footer';
import { LogoIcon } from '../components/common/AppLogo';
import { usePwaInstall } from '../hooks/usePwaInstall';

const SAMPLE_REPORTS = [
  {
    id: 'tomato',
    label: 'Tomato — Early Blight',
    crop: 'Tomato',
    disease: 'Early Blight',
    severity: 'Moderate',
    confidence: '88% similarity',
    status: 'Preliminary AI Assessment',
    uncertain: false,
    symptoms: 'Concentric dark brown rings with yellow halo on lower leaves',
    treatment: 'Prune affected lower foliage; spray Neem oil (3-5 ml/L) or reviewed copper fungicide in calm morning wind.',
    prevention: 'Avoid overhead evening watering and rotate away from solanaceous crops.',
  },
  {
    id: 'rice',
    label: 'Paddy — Leaf Blast',
    crop: 'Paddy (Rice)',
    disease: 'Leaf Blast',
    severity: 'High',
    confidence: '84% similarity',
    status: 'Preliminary AI Assessment',
    uncertain: false,
    symptoms: 'Spindle-shaped diamond lesions with gray centers and brown margins',
    treatment: 'Balance nitrogen dose; apply recommended bio-control or reviewed fungicide and drain excess standing water.',
    prevention: 'Use resistant seed varieties and maintain adequate spacing.',
  },
  {
    id: 'uncertain',
    label: 'Unclear / Blurry Photo',
    crop: 'Unconfirmed',
    disease: 'Needs Clearer Photo',
    severity: 'Unconfirmed',
    confidence: 'Low confidence',
    status: 'Retake or Expert Review Recommended',
    uncertain: true,
    symptoms: 'Image blur or low light hides diagnostic leaf patterns',
    treatment: 'Product recommendations are withheld until the cause is confirmed.',
    prevention: 'Capture a well-lit close-up of a single affected leaf or share with an agronomist.',
  },
];

const FAQS = [
  {
    q: 'Can I preview how a crop scan works before creating an account?',
    a: 'Yes. Explore the interactive sample report right here or click View Demo to inspect sample diagnoses and uncertainty handling before signing in.',
  },
  {
    q: 'Which languages does Dr Agri AI support?',
    a: 'You can switch between English, Kannada (ಕನ್ನಡ), and Hindi (हिंदी) before signing in, during onboarding, and inside every scan and voice assistant screen.',
  },
  {
    q: 'What happens if the AI is unsure about my crop photo?',
    a: 'Instead of guessing, Dr Agri AI clearly flags uncertainty, explains why the image could not be assessed, withholds product prompts, and lets you retake the photo or ask a verified expert.',
  },
  {
    q: 'Does it work on slow rural internet connections?',
    a: 'Yes. Photos are automatically compressed before upload, and when offline you can consent to queue scans locally and sync them once connectivity returns.',
  },
];

const Home = ({ forcedLang = null }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAuthenticated, isInitializing, authLoading } = useSelector((state) => state.auth);
  const { canInstall, promptInstall } = usePwaInstall();
  const [activeSampleId, setActiveSampleId] = useState('tomato');
  const [openFaq, setOpenFaq] = useState(0);
  const [publicStats, setPublicStats] = useState(null);

  const activeLang = normalizeAppUiLang(forcedLang || i18n?.language || 'en');

  useEffect(() => {
    if (forcedLang) {
      applyDocumentLanguage(forcedLang);
      if (i18n?.language !== forcedLang) {
        i18n?.changeLanguage?.(forcedLang);
      }
    }
  }, [forcedLang, i18n]);

  useEffect(() => {
    let active = true;
    api?.get?.('/public/stats')
      .then((res) => {
        if (active && res?.data) setPublicStats(res.data);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  if (isInitializing || authLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#103D32] text-white select-none">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-full border-2 border-emerald-500/20 border-t-[#D3F881] animate-spin"></div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-200/70">Loading Dr Agri AI...</p>
        </div>
      </div>
    );
  }

  if (isAuthenticated) {
    const role = user?.role?.toUpperCase() || 'FARMER';
    if (role === 'AGRONOMY_EXPERT') return <Navigate to="/expert-dashboard" replace />;
    if (role === 'ADVERTISER') return <Navigate to="/advertiser" replace />;
    if (role === 'DELIVERY_PARTNER') return <Navigate to="/deliveries" replace />;
    if (role === 'WAREHOUSE_MANAGER') return <Navigate to="/inventory" replace />;
    return <Navigate to="/dashboard" replace />;
  }

  const handleLanguageSwitch = (lang) => {
    applyDocumentLanguage(lang);
    i18n?.changeLanguage?.(lang);
    trackLanguageChanged(lang, 'home_header');
    if (forcedLang) {
      navigate(`/${lang}`);
    }
  };

  const handleScanCta = () => {
    try {
      sessionStorage.setItem('post_auth_redirect', '/scan');
    } catch {}
    navigate('/scan');
  };

  const activeSample = SAMPLE_REPORTS.find((r) => r.id === activeSampleId) || SAMPLE_REPORTS[0];
  const seoMeta = getRouteMetadata('home', forcedLang ? activeLang : 'root');
  const seoPath = forcedLang ? `/${forcedLang}` : (location?.pathname || '/');
  const homeSchemas = [
    buildOrganizationSchema(),
    buildWebSiteSchema({ lang: activeLang }),
    buildSoftwareApplicationSchema({
      lang: activeLang,
      url: `${SEO_SITE_URL}${seoPath === '/' ? '/' : seoPath}`,
      description: seoMeta.description,
    }),
    buildFAQSchema(FAQS.map((f) => ({ question: f.q, answer: f.a }))),
  ];

  const PUBLIC_RESOURCE_CARDS = [
    {
      title: 'AI Crop Disease Detection',
      desc: 'How daylight leaf photo analysis screens Tomato, Paddy, Ragi, and Chilli problems.',
      to: `/${activeLang}/crop-disease-detection`,
      icon: Camera,
    },
    {
      title: 'Crop Knowledge Centre',
      desc: 'Symptom & prevention guides grounded in ICAR, UAS Bengaluru, TNAU & IRRI literature.',
      to: `/${activeLang}/crop-library`,
      icon: BookOpen,
    },
    {
      title: 'Today Mandi Prices',
      desc: 'Live & synced AGMARKNET APMC commodity rates with Karnataka district filters.',
      to: `/${activeLang}/mandi-prices`,
      icon: TrendingUp,
    },
    {
      title: 'Farm Weather & Spray Windows',
      desc: '7-day agricultural rainfall forecast, fungal risk, and calm spray timing.',
      to: `/${activeLang}/farm-weather`,
      icon: CloudSun,
    },
    {
      title: 'Free Farm Calculators',
      desc: 'Acre to gunta area, crop yield per acre, break-even price, seed rate & drip calculators.',
      to: `/${activeLang}/farm-calculators`,
      icon: Calculator,
    },
    {
      title: 'Ask an Agronomist',
      desc: 'Consult verified crop experts in Kannada, Hindi, or English for ambiguous cases.',
      to: `/${activeLang}/ask-an-agronomist`,
      icon: Video,
    },
    {
      title: 'Government Schemes',
      desc: 'Explore PM-KISAN, PMFBY crop insurance, and Karnataka agricultural subsidies.',
      to: `/${activeLang}/government-schemes`,
      icon: Landmark,
    },
    {
      title: 'Digital Farm Management',
      desc: 'Track crop plots, field calendars, harvest output, and farming expenses together.',
      to: `/${activeLang}/farm-management`,
      icon: Sprout,
    },
    {
      title: 'Agriculture AI Assistant',
      desc: 'Text and voice farming guidance designed for Kannada, Hindi, and English speakers.',
      to: `/${activeLang}/agriculture-ai-assistant`,
      icon: MessageCircle,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F7F9F4] dark:bg-[#071A14] text-[#103D32] dark:text-[#F7F9F4] font-sans transition-colors duration-200">
      <SEO
        title={seoMeta.title}
        description={seoMeta.description}
        pathname={seoPath}
        lang={activeLang}
        ogImage={seoMeta.ogImage}
        jsonLd={homeSchemas}
      />
      {/* 02.01 Sticky Navigation Bar */}
      <nav
        className="sticky top-0 w-full bg-white dark:bg-[#103D32] z-40 border-b border-[#096B50]/10"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center min-h-[56px] sm:min-h-[64px] py-1.5 gap-2 sm:gap-3">
            <Link to="/" className="flex items-center gap-2 group shrink-0 min-h-[44px]">
              <LogoIcon size={32} className="sm:w-10 sm:h-10" />
              <div className="flex items-center gap-1.5">
                <span className="text-lg sm:text-2xl font-black tracking-tight text-[#103D32] dark:text-white">{t('dr_agri')}</span>
                <span className="px-1.5 py-0.5 rounded-md text-xs font-bold uppercase tracking-wider bg-[#096B50] text-[#D3F881]">AI</span>
              </div>
            </Link>

            <div className="hidden lg:flex items-center gap-6 text-sm font-bold text-[#103D32]/80 dark:text-gray-200">
              <a href="#how-it-works" className="hover:text-[#096B50] dark:hover:text-[#D3F881] transition">How It Works</a>
              <a href="#features" className="hover:text-[#096B50] dark:hover:text-[#D3F881] transition">{t('platform')}</a>
              <a href="#previews" className="hover:text-[#096B50] dark:hover:text-[#D3F881] transition">Previews</a>
              <a href="#pricing" className="hover:text-[#096B50] dark:hover:text-[#D3F881] transition">Plans</a>
              <a href="#faq" className="hover:text-[#096B50] dark:hover:text-[#D3F881] transition">FAQ</a>
              <a href="#about" className="hover:text-[#096B50] dark:hover:text-[#D3F881] transition">About</a>
            </div>

            <div className="flex items-center gap-2 sm:gap-3">
              {/* 02.03 Language Selection Before Sign-In */}
              <div className="inline-flex items-center bg-[#F7F9F4] dark:bg-[#071A14] rounded-xl p-1 border border-[#096B50]/15">
                {[
                  { code: 'en', label: 'EN' },
                  { code: 'kn', label: 'ಕನ್ನಡ' },
                  { code: 'hi', label: 'हिंदी' },
                ].map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => handleLanguageSwitch(l.code)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      (i18n?.language || 'en').startsWith(l.code)
                        ? 'bg-[#096B50] text-white'
                        : 'text-[#103D32] dark:text-gray-300 hover:bg-white dark:hover:bg-[#103D32]'
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>

              {/* 02.22 Install App Button where supported */}
              {canInstall && (
                <button
                  type="button"
                  onClick={promptInstall}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#096B50]/30 text-[#096B50] dark:text-[#D3F881] text-xs font-bold hover:bg-[#096B50]/5 transition cursor-pointer"
                >
                  <Download size={14} /> Install App
                </button>
              )}

              <Link
                to="/login"
                className="min-h-[42px] bg-[#096B50] hover:bg-[#103D32] text-white px-4 sm:px-5 py-2 rounded-2xl text-sm font-bold shadow-sm transition inline-flex items-center gap-1.5"
              >
                {t('login')} <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </div>
      </nav>

      {/* 02.04–02.07 Full-width Agricultural Hero */}
      <section className="relative overflow-hidden bg-[#103D32] text-white py-10 sm:py-16 lg:py-20">
        <picture>
          <source srcSet="/dr_agri_banner.webp" type="image/webp" />
          <img
            src="/dr_agri_banner.png"
            alt="Farmer inspecting healthy green crops in the field"
            width="1200"
            height="675"
            fetchPriority="high"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none select-none"
          />
        </picture>
        <div className="absolute inset-0 bg-gradient-to-br from-[#103D32]/95 via-[#103D32]/85 to-[#096B50]/80 pointer-events-none" />

        <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="space-y-6">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-[#D3F881]/30 text-[#D3F881] text-xs font-bold"
            >
              <Globe size={14} />
              <span>Kannada • Hindi • English</span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.05 }}
              className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight leading-[1.08]"
            >
              {seoMeta.h1}
            </motion.h1>

            <p className="text-base sm:text-lg text-emerald-50/90 max-w-2xl leading-relaxed font-medium">
              {seoMeta.description}
            </p>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={handleScanCta}
                className="min-h-[52px] px-7 py-3.5 rounded-2xl bg-[#D3F881] text-[#103D32] font-black text-base shadow-lg hover:brightness-95 transition inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Camera size={20} />
                <span>{t('get_start')}</span>
              </button>
              <Link
                to="/demo"
                className="min-h-[52px] px-7 py-3.5 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/25 text-white font-bold text-base transition inline-flex items-center justify-center gap-2"
              >
                <Sparkles size={18} />
                <span>{t('explore_platform')}</span>
              </Link>
              {canInstall && (
                <button
                  type="button"
                  onClick={promptInstall}
                  className="sm:hidden min-h-[48px] px-5 py-3 rounded-2xl bg-white text-[#103D32] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download size={16} /> Install App
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 02.08 Interactive Sample AI Report */}
      <section className="py-14 sm:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-[#096B50] dark:text-[#D3F881]">Interactive Sample AI Report</span>
            <h2 className="text-2xl sm:text-4xl font-black mt-1">See Every Field Before You Sign In</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {SAMPLE_REPORTS.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setActiveSampleId(r.id)}
                className={`min-h-[42px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold border transition cursor-pointer ${
                  activeSampleId === r.id
                    ? 'bg-[#096B50] text-white border-[#096B50]'
                    : 'bg-white dark:bg-[#0F2920] border-[#096B50]/20 hover:border-[#096B50]'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 sm:p-8 border border-[#096B50]/15 shadow-sm grid md:grid-cols-12 gap-6">
          <div className="md:col-span-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-[#096B50] dark:text-[#D3F881]">{activeSample.crop}</span>
              <span className={`px-3 py-1 rounded-full text-xs font-bold ${activeSample.uncertain ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                Severity: {activeSample.severity}
              </span>
            </div>
            <h3 className="text-2xl font-black">{activeSample.disease}</h3>
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-300">{activeSample.status} • {activeSample.confidence}</p>
            {activeSample.uncertain && (
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                <span>When unsure, Dr Agri AI recommends a retake or expert review and hides product prompts.</span>
              </div>
            )}
          </div>
          <div className="md:col-span-7 grid sm:grid-cols-2 gap-4 text-sm">
            <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50">
              <p className="text-xs font-bold uppercase text-[#096B50] dark:text-[#D3F881] mb-1">Visible Symptoms</p>
              <p>{activeSample.symptoms}</p>
            </div>
            <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50">
              <p className="text-xs font-bold uppercase text-[#096B50] dark:text-[#D3F881] mb-1">Reviewed Treatment</p>
              <p>{activeSample.treatment}</p>
            </div>
            <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50 sm:col-span-2">
              <p className="text-xs font-bold uppercase text-[#096B50] dark:text-[#D3F881] mb-1">Prevention & Next Action</p>
              <p>{activeSample.prevention}</p>
            </div>
          </div>
        </div>
      </section>

      {/* 02.09 Three-Step Scan Explanation */}
      <section id="how-it-works" className="py-14 bg-white dark:bg-[#0F2920] border-y border-[#096B50]/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <h2 className="text-2xl sm:text-4xl font-black">How a Crop Scan Works in Three Steps</h2>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {[
              { step: '01', title: 'Capture Clear Leaf Photos', desc: 'Take 1–3 photos with automatic compression and instant blur/lighting feedback.', icon: Camera },
              { step: '02', title: 'AI Screens Crop & Uncertainty', desc: 'Automatic crop recognition checks disease, pest, or nutrient signs with fallback protection.', icon: Scan },
              { step: '03', title: 'Act Safely With Local Guidance', desc: 'View reviewed treatments, weather spray windows, or connect to an agricultural expert.', icon: CheckCircle2 },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="rounded-3xl p-6 bg-[#F7F9F4] dark:bg-[#103D32]/60 border border-[#096B50]/15 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-[#096B50] dark:text-[#D3F881]">STEP {item.step}</span>
                    <div className="w-10 h-10 rounded-xl bg-[#096B50] text-[#D3F881] flex items-center justify-center">
                      <Icon size={20} />
                    </div>
                  </div>
                  <h3 className="text-lg font-black">{item.title}</h3>
                  <p className="text-sm text-gray-600 dark:text-gray-300">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 02.10 Interactive Feature Cards & 02.11-02.13 Platform Previews */}
      <section id="features" className="py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div>
          <h2 className="text-2xl sm:text-4xl font-black mb-2">{t('enterprise_grade_int')}</h2>
          <p className="text-gray-600 dark:text-gray-300 max-w-2xl">{t('built_for_commercial')}</p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[
            { title: 'AI Crop Scan & PDF Reports', desc: t('our_pytorch_powered_'), icon: Scan },
            { title: 'Voice & Chat Assistant', desc: t('24_7_fine_tuned_llm_'), icon: MessageCircle },
            { title: 'Plot & Weather Alerts', desc: t('connect_soil_moistur'), icon: CloudSun },
            { title: 'My Crops & Calendar', desc: 'Keep sowing dates, irrigation, and fertilizer tasks isolated per plot.', icon: Sprout },
            { title: 'Agricultural Marketplace', desc: t('when_a_disease_is_fo'), icon: Store },
            { title: 'Expert Video Consults', desc: 'Choose verified specialists by language, view fees clearly, and share reports with consent.', icon: Video },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.title} className="premium-card p-6 space-y-3">
                <div className="w-11 h-11 rounded-2xl bg-[#096B50]/10 dark:bg-[#D3F881]/15 text-[#096B50] dark:text-[#D3F881] flex items-center justify-center">
                  <Icon size={22} />
                </div>
                <h3 className="text-lg font-black">{card.title}</h3>
                <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{card.desc}</p>
              </div>
            );
          })}
        </div>

        {/* 02.11–02.13 Previews */}
        <div id="previews" className="grid md:grid-cols-3 gap-6 pt-4">
          <div className="bg-[#103D32] text-white rounded-3xl p-6 space-y-3">
            <span className="text-xs font-bold text-[#D3F881] uppercase">Dashboard Preview</span>
            <h3 className="text-xl font-black">Tasks, Weather & Scan in Reach</h3>
            <p className="text-sm text-emerald-100">See today’s weather timestamp, crop health trends, due irrigation tasks, and quick scan CTA.</p>
          </div>
          <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 border border-[#096B50]/15 space-y-3">
            <span className="text-xs font-bold text-[#096B50] dark:text-[#D3F881] uppercase">Expert Preview</span>
            <h3 className="text-xl font-black">Verified Agronomist Consults</h3>
            <p className="text-sm text-gray-600 dark:text-gray-300">Filter experts speaking Kannada, Hindi, or English, inspect fees upfront, and share scans only with consent.</p>
          </div>
          <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 border border-[#096B50]/15 space-y-3">
            <span className="text-xs font-bold text-[#096B50] dark:text-[#D3F881] uppercase">Marketplace Preview</span>
            <h3 className="text-xl font-black">Transparent Cost & Stock</h3>
            <p className="text-sm text-gray-600 dark:text-gray-300">Verified catalog pricing, Razorpay/UPI checkout, GST invoices, and clear labeling of sponsored items.</p>
          </div>
        </div>
      </section>

      {/* 02.14 Stats & 02.15 Verified Feedback */}
      <section className="py-12 bg-[#103D32] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
            {[
              {
                value: publicStats ? `${publicStats.scans_completed}` : '—',
                label: 'Verified Disease Scans',
              },
              {
                value: publicStats ? `${publicStats.verified_experts}` : '—',
                label: 'Verified Agronomists',
              },
              {
                value: publicStats ? `${publicStats.marketplace_products}` : '—',
                label: 'Marketplace Inputs',
              },
              {
                value: '3 Languages',
                label: 'Kannada, Hindi & English',
              },
            ].map((stat) => (
              <div key={stat.label} className="bg-white/10 rounded-2xl p-5 border border-white/10">
                <div className="text-xl sm:text-2xl font-black text-[#D3F881]">{stat.value}</div>
                <div className="text-xs text-emerald-100 mt-1">{stat.label}</div>
              </div>
            ))}
          </div>

          {Array.isArray(publicStats?.verified_reviews) && publicStats.verified_reviews.length > 0 ? (
            <div className="grid md:grid-cols-2 gap-6">
              {publicStats.verified_reviews.slice(0, 2).map((review) => (
                <div key={review.id} className="bg-white/10 rounded-3xl p-6 border border-white/10 space-y-2">
                  <p className="text-sm italic text-emerald-50">“{review.comment}”</p>
                  <p className="text-xs font-bold text-[#D3F881]">
                    — {review.reviewer_name} ({review.rating}/5 verified review)
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-white/5 rounded-3xl p-6 border border-white/10 text-center">
              <p className="text-sm text-emerald-100">
                Verified farmer reviews and regional scan statistics appear automatically as platform activity is recorded.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 02.16 Subscription Comparison */}
      <section id="pricing" className="py-16 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-10">
          <h2 className="text-2xl sm:text-4xl font-black">Transparent Plans</h2>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">Clear scan limits, benefits, and no hidden automatic renewals.</p>
        </div>
        <div className="grid md:grid-cols-3 gap-6">
          {[
            { name: 'Free Plan', price: '₹0', period: 'Forever', features: ['5 AI crop scans', 'Marketplace & weather updates', 'Multilingual assistant', 'Sponsored partner cards'] },
            { name: 'Premium Monthly', price: '₹99', period: 'per month', features: ['Unlimited AI scans', '100% Ad-free experience', 'Priority expert queue', 'PDF AgriCredit dossiers'] },
            { name: 'Premium Yearly', price: '₹799', period: 'per year (Save 33%)', highlight: true, features: ['Unlimited AI scans all year', '100% Ad-free experience', 'VIP agronomy consults', 'Seasonal price & yield exports'] },
          ].map((plan) => (
            <div
              key={plan.name}
              className={`rounded-3xl p-6 border space-y-4 ${
                plan.highlight
                  ? 'bg-[#103D32] text-white border-[#096B50] shadow-xl'
                  : 'bg-white dark:bg-[#0F2920] border-[#096B50]/15'
              }`}
            >
              <div>
                <h3 className="text-lg font-black">{plan.name}</h3>
                <div className="text-3xl font-black mt-2">{plan.price} <span className="text-xs font-medium opacity-75">/ {plan.period}</span></div>
              </div>
              <ul className="space-y-2 text-sm">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <CheckCircle2 size={16} className={plan.highlight ? 'text-[#D3F881]' : 'text-[#096B50]'} />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Link
                to="/register"
                className={`block text-center py-3 rounded-2xl font-bold text-sm transition ${
                  plan.highlight
                    ? 'bg-[#D3F881] text-[#103D32]'
                    : 'bg-[#096B50] text-white hover:bg-[#103D32]'
                }`}
              >
                {t('get_started')}
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* 02.17 FAQ & 02.18 About / Founder & 02.19 Contact */}
      <section id="faq" className="py-14 bg-white dark:bg-[#0F2920] border-t border-[#096B50]/10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div>
            <h2 className="text-2xl sm:text-3xl font-black mb-6 text-center">Frequently Asked Questions</h2>
            <div className="space-y-3">
              {FAQS.map((item, idx) => (
                <div key={item.q} className="rounded-2xl border border-[#096B50]/15 bg-[#F7F9F4] dark:bg-[#103D32]/50 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(openFaq === idx ? -1 : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between text-left font-bold text-sm sm:text-base cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown size={18} className={`transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
                  </button>
                  {openFaq === idx && (
                    <div className="px-5 pb-4 text-sm text-gray-600 dark:text-gray-300">{item.a}</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div id="about" className="grid md:grid-cols-2 gap-6">
            <div className="rounded-3xl p-6 bg-[#F7F9F4] dark:bg-[#103D32]/50 border border-[#096B50]/15 space-y-2">
              <span className="text-xs font-bold uppercase text-[#096B50] dark:text-[#D3F881]">About Dr Agri AI</span>
              <h3 className="text-xl font-black">Built for Practical Field Decisions</h3>
              <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                Founded by Shreyas Gowda HG, Dr Agri AI combines transparent crop disease screening, multilingual voice assistance, plot-level farm logs, Agmarknet market data, and verified agronomy consultations in Kannada, Hindi, and English.
              </p>
            </div>
            <div className="rounded-3xl p-6 bg-[#F7F9F4] dark:bg-[#103D32]/50 border border-[#096B50]/15 space-y-3">
              <span className="text-xs font-bold uppercase text-[#096B50] dark:text-[#D3F881]">Contact & Support</span>
              <h3 className="text-xl font-black">Need Field or Account Help?</h3>
              <div className="space-y-2 text-sm">
                <p className="flex items-center gap-2"><Mail size={16} className="text-[#096B50] dark:text-[#D3F881]" /> <a href="mailto:support@dragri.ai" className="underline">support@dragri.ai</a></p>
                <p className="flex items-center gap-2"><Phone size={16} className="text-[#096B50] dark:text-[#D3F881]" /> <a href="tel:+91900343432">+91 900 343 432</a></p>
                <p className="flex items-center gap-2"><MapPin size={16} className="text-[#096B50] dark:text-[#D3F881]" /> Bengaluru, Karnataka, India</p>
              </div>
              <div className="flex gap-4 text-xs font-bold pt-1">
                <Link to="/privacy" className="text-[#096B50] dark:text-[#D3F881] underline">Privacy Policy</Link>
                <Link to="/terms" className="text-[#096B50] dark:text-[#D3F881] underline">Terms of Service</Link>
              </div>
            </div>
          </div>

          <div id="resources" className="space-y-5">
            <div className="text-center max-w-2xl mx-auto">
              <span className="text-xs font-bold uppercase tracking-wider text-[#096B50] dark:text-[#D3F881]">Open Farmer Knowledge &amp; Tools</span>
              <h2 className="text-2xl sm:text-3xl font-black mt-1">Explore Farming Guides, Mandi Prices &amp; Calculators</h2>
              <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">Read educational guides, check market prices, view weather forecasts, and run farming calculations without logging in.</p>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {PUBLIC_RESOURCE_CARDS.map((item) => {
                const IconComp = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="group p-5 rounded-2xl border border-[#096B50]/15 bg-[#F7F9F4] dark:bg-[#103D32]/50 hover:border-[#096B50] transition flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="w-10 h-10 rounded-xl bg-[#096B50]/10 dark:bg-[#D3F881]/15 text-[#096B50] dark:text-[#D3F881] flex items-center justify-center">
                        <IconComp size={20} />
                      </div>
                      <h3 className="font-black text-base text-[#103D32] dark:text-white group-hover:text-[#096B50] dark:group-hover:text-[#D3F881] transition">
                        {item.title}
                      </h3>
                      <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">{item.desc}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[#096B50] dark:text-[#D3F881]">
                      Open Guide <ArrowRight size={14} />
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <Footer forceVisible />
      <ConsentBanner />
    </div>
  );
};

export default Home;
