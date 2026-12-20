import React from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, AlertTriangle } from 'lucide-react';

const PreventionAndSafety = ({ result, ui }) => {
  const preventionItems = Array.isArray(result?.prevention) && result.prevention.length > 0
    ? result.prevention
    : Array.isArray(ui?.tips)
      ? ui.tips
      : [];

  const safetyItems = Array.isArray(result?.safety_precautions) && result.safety_precautions.length > 0
    ? result.safety_precautions
    : [];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="grid grid-cols-1 gap-4"
    >
      <div className="bg-white dark:bg-[#13261F] rounded-2xl p-5 sm:p-6 shadow-xs border border-gray-200/80 dark:border-[#1E3B2F]">
        <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2 mb-4">
          <ShieldCheck className="text-[#047857] dark:text-[#D3F881]" size={20} />
          {ui?.preventionTitle || 'Prevention Tips'}
        </h3>
        {preventionItems.length > 0 ? (
          <ul className="space-y-2.5">
            {preventionItems.map((tip, idx) => (
              <li key={idx} className="flex items-start gap-3">
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/50 dark:text-[#D3F881] text-xs font-bold flex items-center justify-center mt-0.5">
                  {idx + 1}
                </span>
                <p className="text-sm text-gray-700 dark:text-gray-200 leading-relaxed">
                  {typeof tip === 'object' ? (tip.purpose || tip.name || '') : tip}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            No crop-specific prevention steps were generated for this scan.
          </p>
        )}
      </div>

      <div className="bg-white dark:bg-[#13261F] rounded-2xl p-5 sm:p-6 shadow-xs border border-gray-200/80 dark:border-[#1E3B2F]">
        <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2 mb-4">
          <AlertTriangle className="text-amber-500" size={20} />
          {ui?.safetyTitle || 'Safety First'}
        </h3>

        {safetyItems.length > 0 && (
          <ul className="space-y-2 mb-4">
            {safetyItems.map((s, idx) => (
              <li key={idx} className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                {typeof s === 'object' ? (s.note || s.name || '') : s}
              </li>
            ))}
          </ul>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="bg-[#F8FAFC] dark:bg-[#0D1A15] p-4 rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
            <h4 className="font-bold text-gray-900 dark:text-white text-sm">{ui?.ppeTitle || 'Wear Protection'}</h4>
            <p className="text-xs text-gray-600 dark:text-gray-300 mt-1.5 leading-relaxed">
              {ui?.ppeDesc || 'Use gloves and a mask when mixing or spraying any crop medicine.'}
            </p>
          </div>
          <div className="bg-[#F8FAFC] dark:bg-[#0D1A15] p-4 rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
            <h4 className="font-bold text-gray-900 dark:text-white text-sm">{ui?.rainTitle || 'Check Weather'}</h4>
            <p className="text-xs text-gray-600 dark:text-gray-300 mt-1.5 leading-relaxed">
              {ui?.rainDesc || 'Avoid spraying when strong wind or rain is expected within a few hours.'}
            </p>
          </div>
          <div className="bg-[#F8FAFC] dark:bg-[#0D1A15] p-4 rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
            <h4 className="font-bold text-gray-900 dark:text-white text-sm">{ui?.childTitle || 'Keep Away From Children'}</h4>
            <p className="text-xs text-gray-600 dark:text-gray-300 mt-1.5 leading-relaxed">
              {ui?.childDesc || 'Store bottles locked away from children, food, water, and livestock.'}
            </p>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

export default PreventionAndSafety;
