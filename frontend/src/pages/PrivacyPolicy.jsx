import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { LogoIcon } from '../components/common/AppLogo';
import SEO from '../seo/SEO.jsx';
import { getRouteMetadata } from '../seo/routeMetadata.js';
import { buildWebPageSchema } from '../seo/structuredData.js';
import { SEO_SITE_URL } from '../seo/seoConfig.js';
import Footer from '../components/layout/Footer';

const PrivacyPolicy = () => {
  const meta = getRouteMetadata('privacy', 'en');
  return (
  <div className="min-h-screen bg-[#F7F9F4] dark:bg-[#071A14] text-[#103D32] dark:text-[#F7F9F4] pt-4 sm:pt-6">
    <SEO
      title={meta.title}
      description={meta.description}
      pathname="/privacy"
      lang="en"
      ogImage={meta.ogImage}
      includeAlternates={false}
      jsonLd={[buildWebPageSchema({ title: meta.title, description: meta.description, url: `${SEO_SITE_URL}/privacy`, lang: 'en', dateModified: '2026-12-20' })]}
    />
    <div className="px-4 sm:px-6 lg:px-8 pb-10">
    <div className="max-w-3xl mx-auto bg-white dark:bg-[#0F2920] rounded-2xl p-5 sm:p-8 border border-[#096B50]/15 shadow-sm space-y-5">
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 dark:border-gray-800 pb-4">
        <Link to="/" className="flex items-center gap-2">
          <LogoIcon size={32} />
          <span className="text-lg font-bold">Dr Agri AI</span>
        </Link>
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
          <ArrowLeft size={16} /> Back Home
        </Link>
      </div>

      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[#096B50]/10 dark:bg-[#D3F881]/15 text-[#096B50] dark:text-[#D3F881] flex items-center justify-center">
          <ShieldCheck size={24} />
        </div>
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold">Privacy Policy</h1>
          <p className="text-xs text-gray-500 dark:text-gray-400">Updated December 2026</p>
        </div>
      </div>

      <div className="space-y-4 text-sm leading-relaxed text-gray-700 dark:text-gray-300">
        <section>
          <h2 className="font-bold text-base text-[#103D32] dark:text-white mb-1">1. Crop Photos & Farm Data</h2>
          <p>Crop leaf photos, plot coordinates, and farm activity records belong to you. Disease reports remain private to your account unless you explicitly enable sharing or consent to send a report to an agronomist.</p>
        </section>
        <section>
          <h2 className="font-bold text-base text-[#103D32] dark:text-white mb-1">2. Location & Weather Forecasts</h2>
          <p>GPS coordinates are requested only to fetch local weather, spray-window guidance, and nearby mandi prices. You may decline GPS access and manually select your village or district at any time.</p>
        </section>
        <section>
          <h2 className="font-bold text-base text-[#103D32] dark:text-white mb-1">3. Account Security & Deletion</h2>
          <p>Sessions use encrypted HTTPS and hashed refresh tokens. You can inspect active devices, revoke sessions, or permanently delete your account and associated farm records from Settings.</p>
        </section>
        <section>
          <h2 className="font-bold text-base text-[#103D32] dark:text-white mb-1">4. Contact</h2>
          <p>For privacy requests, contact <a href="mailto:support@dragri.ai" className="text-[#096B50] dark:text-[#D3F881] font-bold underline">support@dragri.ai</a>.</p>
        </section>
      </div>
    </div>
    </div>
    <Footer forceVisible />
  </div>
  );
};

export default PrivacyPolicy;
