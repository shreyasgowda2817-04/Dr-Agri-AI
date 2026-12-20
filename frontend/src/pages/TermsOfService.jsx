import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileText } from 'lucide-react';
import { LogoIcon } from '../components/common/AppLogo';

const TermsOfService = () => (
  <div className="min-h-screen bg-[#F7F9F4] dark:bg-[#071A14] text-[#103D32] dark:text-[#F7F9F4] py-10 px-4 sm:px-6 lg:px-8">
    <div className="max-w-3xl mx-auto bg-white dark:bg-[#0F2920] rounded-3xl p-6 sm:p-10 border border-[#096B50]/15 shadow-sm space-y-6">
      <div className="flex items-center justify-between gap-4 border-b border-gray-100 dark:border-gray-800 pb-5">
        <Link to="/" className="flex items-center gap-2.5">
          <LogoIcon size={36} />
          <span className="text-xl font-black">Dr Agri AI</span>
        </Link>
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
          <ArrowLeft size={16} /> Back Home
        </Link>
      </div>

      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[#096B50]/10 dark:bg-[#D3F881]/15 text-[#096B50] dark:text-[#D3F881] flex items-center justify-center">
          <FileText size={24} />
        </div>
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold">Terms of Service</h1>
          <p className="text-xs text-gray-500 dark:text-gray-400">Updated December 2026</p>
        </div>
      </div>

      <div className="space-y-4 text-sm leading-relaxed text-gray-700 dark:text-gray-300">
        <section>
          <h2 className="font-bold text-base text-[#103D32] dark:text-white mb-1">1. Advisory Nature of AI Scans</h2>
          <p>Dr Agri AI provides preliminary plant pathology screening and agronomic guidance. Model uncertainty is displayed alongside results. Always consult a qualified agronomist and read official product labels before applying crop protection inputs.</p>
        </section>
        <section>
          <h2 className="font-bold text-base text-[#103D32] dark:text-white mb-1">2. Marketplace & Subscriptions</h2>
          <p>Product prices, stock availability, and applicable discounts are shown prior to checkout. Paid subscription plans clearly list duration, scan allowances, and cancellation controls with no automatic renewal unless explicitly enabled.</p>
        </section>
        <section>
          <h2 className="font-bold text-base text-[#103D32] dark:text-white mb-1">3. Responsible Use</h2>
          <p>Users must provide accurate information when listing wholesale harvests or requesting consultations. Sponsored placements are always labeled separately from AI guidance.</p>
        </section>
      </div>
    </div>
  </div>
);

export default TermsOfService;
