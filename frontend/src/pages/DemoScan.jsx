import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Camera, CheckCircle2, AlertTriangle, ShieldCheck, Sprout, ArrowRight, Sparkles } from 'lucide-react';
import { LogoIcon } from '../components/common/AppLogo';
import SEO from '../seo/SEO.jsx';
import { getRouteMetadata } from '../seo/routeMetadata.js';
import { buildWebPageSchema, buildBreadcrumbSchema } from '../seo/structuredData.js';
import { SEO_SITE_URL } from '../seo/seoConfig.js';
import Footer from '../components/layout/Footer';

const SAMPLE_DEMOS = [
  {
    id: 'early-blight',
    title: 'Tomato — Early Blight',
    crop: 'Tomato',
    disease: 'Early Blight (Alternaria solani)',
    severity: 'Moderate',
    confidence: '88% pattern match',
    uncertain: false,
    symptoms: ['Dark brown concentric target rings on older leaves', 'Yellow chlorotic halo surrounding lesions'],
    causes: 'Fungal spores spreading via warm humid air and rain splash from soil debris.',
    treatment: 'Remove lower infected leaves, apply neem oil (3-5 ml/L) or reviewed copper fungicide during calm morning hours.',
    prevention: 'Drip irrigate instead of overhead sprinklers and maintain 60 cm row spacing.',
    recovery: 'Inspect newly emerging leaves after 7 days for clean green growth.',
  },
  {
    id: 'unsure-blur',
    title: 'Blurry / Unclear Photo Demo',
    crop: 'Unconfirmed Crop',
    disease: 'Image Could Not Be Assessed',
    severity: 'Unconfirmed',
    confidence: 'Low confidence (38%)',
    uncertain: true,
    symptoms: ['Motion blur obscures leaf surface texture and lesion borders'],
    causes: 'Insufficient visual clarity to distinguish fungal spots from nutrient chlorosis.',
    treatment: 'Product recommendations are withheld when the cause is unclear.',
    prevention: 'Capture a well-lit close-up of a single leaf against a plain background.',
    recovery: 'Retake photo or share with a verified agricultural expert for confirmation.',
  },
];

const DemoScan = () => {
  const [selectedId, setSelectedId] = useState('early-blight');
  const navigate = useNavigate();
  const sample = SAMPLE_DEMOS.find((s) => s.id === selectedId) || SAMPLE_DEMOS[0];
  const meta = getRouteMetadata('demo', 'en');
  const demoSchemas = [
    buildWebPageSchema({
      title: meta.title,
      description: meta.description,
      url: `${SEO_SITE_URL}/demo`,
      lang: 'en',
      image: meta.ogImage,
    }),
    buildBreadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Interactive Demo', url: '/demo' },
    ]),
  ];

  const handleStartLiveScan = () => {
    try {
      sessionStorage.setItem('post_auth_redirect', '/scan');
    } catch {}
    navigate('/scan');
  };

  return (
    <div className="min-h-screen bg-[#F7F9F4] dark:bg-[#071A14] text-[#103D32] dark:text-[#F7F9F4]">
      <SEO
        title={meta.title}
        description={meta.description}
        pathname="/demo"
        lang="en"
        ogImage={meta.ogImage}
        jsonLd={demoSchemas}
      />
      <header
        className="sticky top-0 z-40 bg-white dark:bg-[#103D32] border-b border-[#096B50]/10"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="max-w-6xl mx-auto px-3 sm:px-6 min-h-[56px] sm:min-h-[64px] py-1.5 flex items-center justify-between gap-2">
          <Link to="/" className="flex items-center gap-2 min-w-0 min-h-[44px]">
            <LogoIcon size={32} className="sm:w-10 sm:h-10" />
            <span className="font-bold text-base sm:text-lg truncate">Dr Agri AI Demo</span>
          </Link>
          <div className="flex items-center gap-2 shrink-0">
            <Link to="/" className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#096B50] dark:text-[#D3F881] px-2 min-h-[44px] whitespace-nowrap">
              <ArrowLeft size={15} /> Back
            </Link>
            <button
              type="button"
              onClick={handleStartLiveScan}
              className="min-h-[44px] px-3 sm:px-4 py-2 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            >
              <Camera size={16} /> <span>Scan Crop</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
        <div className="bg-white dark:bg-[#0F2920] border border-[#096B50]/15 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881] text-xs font-bold border border-emerald-200 dark:border-emerald-800">
              <Sparkles size={12} /> Guest Preview Mode
            </span>
            <h1 className="text-[20px] sm:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">
              Explore How Dr Agri AI Reports Work
            </h1>
            <p className="text-sm text-gray-600 dark:text-gray-300 max-w-2xl">
              Review both a clear diagnosis and how the app protects you when an image is unclear.
            </p>
          </div>
          <button
            type="button"
            onClick={handleStartLiveScan}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition shrink-0 cursor-pointer"
          >
            <span>Start Real Crop Scan</span>
            <ArrowRight size={16} />
          </button>
        </div>

        <div className="flex flex-wrap gap-3">
          {SAMPLE_DEMOS.map((demo) => (
            <button
              key={demo.id}
              type="button"
              onClick={() => setSelectedId(demo.id)}
              className={`min-h-[44px] px-4 py-2.5 rounded-2xl font-bold text-sm border transition cursor-pointer ${
                selectedId === demo.id
                  ? 'bg-[#096B50] text-white border-[#096B50]'
                  : 'bg-white dark:bg-[#0F2920] text-[#103D32] dark:text-white border-[#096B50]/20'
              }`}
            >
              {demo.title}
            </button>
          ))}
        </div>

        <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 sm:p-8 border border-[#096B50]/15 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 dark:border-gray-800 pb-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#096B50] dark:text-[#D3F881]">{sample.crop}</p>
              <h2 className="text-2xl font-black mt-1">{sample.disease}</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className={`px-3 py-1 rounded-full text-xs font-bold ${sample.uncertain ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                Severity: {sample.severity}
              </span>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">
                {sample.confidence}
              </span>
            </div>
          </div>

          {sample.uncertain && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-3">
              <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={20} />
              <div className="text-sm">
                <p className="font-bold text-amber-900 dark:text-amber-200">When the model is unsure</p>
                <p className="text-amber-800 dark:text-amber-300 mt-0.5">
                  Dr Agri AI explains why the photo could not be assessed, offers a Retake or Expert Review, and withholds product prompts until the cause is verified.
                </p>
              </div>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4 text-sm">
            <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50">
              <h3 className="font-bold mb-2 flex items-center gap-1.5"><Sprout size={16} className="text-[#096B50] dark:text-[#D3F881]" /> Visible Symptoms</h3>
              <ul className="space-y-1 text-gray-700 dark:text-gray-200">
                {sample.symptoms.map((s) => (
                  <li key={s} className="flex items-start gap-2"><CheckCircle2 size={14} className="text-[#096B50] dark:text-[#D3F881] mt-1 shrink-0" /><span>{s}</span></li>
                ))}
              </ul>
            </div>
            <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50">
              <h3 className="font-bold mb-1">Possible Causes</h3>
              <p className="text-gray-700 dark:text-gray-200">{sample.causes}</p>
            </div>
            <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50">
              <h3 className="font-bold mb-1">Reviewed Treatment Guidance</h3>
              <p className="text-gray-700 dark:text-gray-200">{sample.treatment}</p>
            </div>
            <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50">
              <h3 className="font-bold mb-1 flex items-center gap-1.5"><ShieldCheck size={16} className="text-[#096B50] dark:text-[#D3F881]" /> Prevention & Follow-up</h3>
              <p className="text-gray-700 dark:text-gray-200">{sample.prevention} {sample.recovery}</p>
            </div>
          </div>
        </div>
      </main>
      <Footer forceVisible />
    </div>
  );
};

export default DemoScan;
