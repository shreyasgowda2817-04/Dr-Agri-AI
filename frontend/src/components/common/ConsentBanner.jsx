import React, { useState, useEffect } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { GA4_MEASUREMENT_ID } from '../../seo/seoConfig.js';
import { getAnalyticsConsent, setAnalyticsConsent } from '../../seo/analytics.js';

/**
 * Consent-gated privacy banner shown only when optional GA4 measurement is configured
 * and the visitor has not yet recorded an analytics preference.
 */
const ConsentBanner = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!GA4_MEASUREMENT_ID) return;
    if (getAnalyticsConsent() === 'unknown') {
      setVisible(true);
    }
  }, []);

  if (!GA4_MEASUREMENT_ID || !visible) return null;

  const choose = (decision) => {
    setAnalyticsConsent(decision);
    setVisible(false);
  };

  return (
    <aside
      aria-label="Analytics privacy consent"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-50 bg-[#103D32] text-white border border-[#D3F881]/30 rounded-2xl p-4 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <ShieldCheck size={18} className="text-[#D3F881] shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs leading-relaxed text-emerald-100">
            <p className="font-bold text-white text-sm">Respectful Usage Analytics</p>
            <p>
              Allow anonymized page analytics to improve Kannada, Hindi &amp; English crop guides? Crop photos, GPS coordinates, and calculator figures are never tracked.{' '}
              <Link to="/privacy" className="underline text-[#D3F881]">
                Privacy Policy
              </Link>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => choose('denied')}
          aria-label="Close analytics prompt"
          className="text-emerald-200 hover:text-white p-1 cursor-pointer"
        >
          <X size={16} />
        </button>
      </div>
      <div className="flex items-center justify-end gap-2 mt-3">
        <button
          type="button"
          onClick={() => choose('denied')}
          className="px-3 py-1.5 rounded-xl border border-white/25 text-xs font-bold text-emerald-100 hover:bg-white/10 transition cursor-pointer"
        >
          Decline
        </button>
        <button
          type="button"
          onClick={() => choose('granted')}
          className="px-3.5 py-1.5 rounded-xl bg-[#D3F881] text-[#103D32] text-xs font-black hover:brightness-95 transition cursor-pointer"
        >
          Accept Analytics
        </button>
      </div>
    </aside>
  );
};

export default ConsentBanner;
