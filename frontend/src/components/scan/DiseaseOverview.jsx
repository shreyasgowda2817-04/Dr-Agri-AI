import React from 'react';
import { motion } from 'framer-motion';
import { Info, Bug, Wind, Sprout, ThermometerSun, CheckCircle2 } from 'lucide-react';

const DiseaseOverview = ({ result }) => {
  if (!result) return null;

  const overview = result.disease_overview || {};
  const diagnosis = result.diagnosis || {};

  const symptomsList = Array.isArray(result.symptoms_observed) && result.symptoms_observed.length > 0
    ? result.symptoms_observed
    : Array.isArray(diagnosis.visible_symptoms) && diagnosis.visible_symptoms.length > 0
      ? diagnosis.visible_symptoms
      : [];

  const affectedParts = overview.plant_affected_parts || diagnosis.plant_affected_parts || null;
  const causePathogen = overview.cause_pathogen || diagnosis.causal_organism || null;
  const spreadMechanism = overview.spread || null;
  const favorableConditions = overview.favorable_conditions || null;
  const description = overview.description || null;

  const hasAnyDetails = description || causePathogen || spreadMechanism || favorableConditions || affectedParts || symptomsList.length > 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white dark:bg-[#13261F] rounded-2xl p-5 sm:p-6 shadow-xs border border-gray-200/80 dark:border-[#1E3B2F]"
    >
      <div className="flex items-center gap-2.5 mb-5">
        <div className="w-9 h-9 rounded-xl bg-[#047857]/10 text-[#047857] dark:text-[#D3F881] flex items-center justify-center shrink-0">
          <Info size={18} />
        </div>
        <div>
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">Symptoms & Causes</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Details reported directly from the photo analysis.
          </p>
        </div>
      </div>

      {!hasAnyDetails ? (
        <div className="p-6 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-dashed border-gray-200 dark:border-[#1E3B2F] text-center">
          <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
            Symptoms and causes could not be confirmed from this photo.
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Retake a clear close-up photo in natural daylight or ask a crop expert to review your plant.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            {description && (
              <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">{description}</p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {causePathogen && (
                <div className="flex items-start gap-3 p-3.5 bg-[#F8FAFC] dark:bg-[#0D1A15] rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
                  <div className="p-2 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 rounded-lg shrink-0">
                    <Bug size={16} />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-gray-900 dark:text-white">Likely Cause</h4>
                    <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 leading-snug break-words">{causePathogen}</p>
                  </div>
                </div>
              )}

              {spreadMechanism && (
                <div className="flex items-start gap-3 p-3.5 bg-[#F8FAFC] dark:bg-[#0D1A15] rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
                  <div className="p-2 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-300 rounded-lg shrink-0">
                    <Wind size={16} />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-gray-900 dark:text-white">How It Spreads</h4>
                    <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 leading-snug">{spreadMechanism}</p>
                  </div>
                </div>
              )}

              {affectedParts && (
                <div className="flex items-start gap-3 p-3.5 bg-[#F8FAFC] dark:bg-[#0D1A15] rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
                  <div className="p-2 bg-emerald-50 dark:bg-emerald-950/40 text-[#047857] dark:text-emerald-300 rounded-lg shrink-0">
                    <Sprout size={16} />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-gray-900 dark:text-white">Plant Parts Affected</h4>
                    <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 leading-snug">
                      {Array.isArray(affectedParts) ? affectedParts.join(', ') : affectedParts}
                    </p>
                  </div>
                </div>
              )}

              {favorableConditions && (
                <div className="flex items-start gap-3 p-3.5 bg-[#F8FAFC] dark:bg-[#0D1A15] rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
                  <div className="p-2 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-300 rounded-lg shrink-0">
                    <ThermometerSun size={16} />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-gray-900 dark:text-white">Weather That Helps It Grow</h4>
                    <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 leading-snug">{favorableConditions}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-[#F8FAFC] dark:bg-[#0D1A15] rounded-xl p-4 border border-gray-200/70 dark:border-[#1E3B2F]">
            <h4 className="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wider flex items-center gap-2 mb-3">
              <CheckCircle2 className="text-[#047857] dark:text-[#D3F881]" size={15} />
              Signs Seen on Leaf
            </h4>
            {symptomsList.length > 0 ? (
              <ul className="space-y-2">
                {symptomsList.map((sym, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-xs text-gray-700 dark:text-gray-200 bg-white dark:bg-[#13261F] p-2.5 rounded-lg border border-gray-200/70 dark:border-[#1E3B2F]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#047857] mt-1.5 shrink-0" />
                    <span>{typeof sym === 'string' ? sym : (sym?.name || sym?.description || '')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-gray-500 dark:text-gray-400">No specific leaf signs were listed for this scan.</p>
            )}
          </div>
        </div>
      )}
    </motion.div>
  );
};

export default DiseaseOverview;
