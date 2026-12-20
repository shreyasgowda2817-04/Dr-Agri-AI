import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertCircle, ArrowLeft, BookOpen, Calculator, TrendingUp } from 'lucide-react';
import PublicPageLayout from '../../components/layout/PublicPageLayout.jsx';
import SEO from '../../seo/SEO.jsx';

const NotFound = () => {
  const location = useLocation();
  const path = location?.pathname || '/404';

  return (
    <PublicPageLayout lang="en" preserveAuthTarget="/dashboard">
      <SEO
        title="Page Not Found (404) | Dr Agri AI"
        description="The requested Dr Agri AI page could not be found. Browse our crop library, mandi prices, farm calculators, or homepage."
        pathname={path}
        noindex
        nofollow
        includeAlternates={false}
        trackView={false}
      />
      <section className="max-w-2xl mx-auto bg-white dark:bg-[#0F2920] rounded-3xl p-8 sm:p-10 border border-[#096B50]/15 text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto">
          <AlertCircle size={30} />
        </div>
        <h1 className="text-2xl sm:text-3xl font-black text-[#103D32] dark:text-white">
          404 — Page Not Found
        </h1>
        <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
          We could not find <code className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800">{path}</code>. Explore Dr Agri AI public farming resources below or return home.
        </p>
        <div className="grid sm:grid-cols-3 gap-3 pt-2 text-left">
          <Link to="/en/crop-library" className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32] border border-[#096B50]/15 hover:border-[#096B50] transition">
            <BookOpen size={18} className="text-[#096B50] dark:text-[#D3F881] mb-1.5" />
            <span className="block font-bold text-xs">Crop Library</span>
          </Link>
          <Link to="/en/mandi-prices" className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32] border border-[#096B50]/15 hover:border-[#096B50] transition">
            <TrendingUp size={18} className="text-[#096B50] dark:text-[#D3F881] mb-1.5" />
            <span className="block font-bold text-xs">Mandi Prices</span>
          </Link>
          <Link to="/en/farm-calculators" className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32] border border-[#096B50]/15 hover:border-[#096B50] transition">
            <Calculator size={18} className="text-[#096B50] dark:text-[#D3F881] mb-1.5" />
            <span className="block font-bold text-xs">Farm Calculators</span>
          </Link>
        </div>
        <div className="pt-2">
          <Link
            to="/"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#096B50] text-white font-bold text-sm hover:bg-[#103D32] transition"
          >
            <ArrowLeft size={16} /> Back to Dr Agri AI Home
          </Link>
        </div>
      </section>
    </PublicPageLayout>
  );
};

export default NotFound;
