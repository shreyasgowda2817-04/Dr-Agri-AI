import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Layers,
  MapPin,
  Maximize2,
  ShieldAlert,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';

const isPlaceholderText = (val) => {
  const low = String(val || '').trim().toLowerCase();
  return !low || [
    'unknown',
    'none',
    'null',
    'n/a',
    'unconfirmed',
    'unconfirmed crop',
    'unconfirmed condition',
    'unverified image',
    'unclear leaf',
    'uncertain leaf image',
    'potential foliar stress (unconfirmed)',
    'crop plant (verification recommended)',
  ].includes(low);
};

const AnalysisCard = ({ result, onRetake, onRequestExpert }) => {
  const { t, i18n } = useTranslation();
  const copy = (en, kn, hi) => ({kn,hi})[i18n?.language?.slice(0,2)] || en;
  const [showTech, setShowTech] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [fullscreenImg, setFullscreenImg] = useState(null);

  if (!result) return null;

  const diagnosticStatus = String(
    result.diagnostic_status || (result.status === 'uncertain_crop' || result.status === 'unsupported_image' ? 'needs_retake' : 'preliminary')
  ).toLowerCase();

  const rawStatus = String(result.status || '').toLowerCase();
  const isUnclearImage = rawStatus === 'unsupported_image' || result.crop_detected === false;

  const rawConf = result.confidence_score ?? result.diagnosis?.confidence;
  const hasRealConf = rawConf !== undefined && rawConf !== null && !Number.isNaN(Number(rawConf));
  const confNum = hasRealConf ? Number(rawConf) : null;

  const isUncertain = Boolean(
    result.is_uncertain ||
    isUnclearImage ||
    rawStatus === 'uncertain_crop' ||
    diagnosticStatus === 'needs_retake' ||
    diagnosticStatus === 'unavailable' ||
    (confNum !== null && confNum < 55)
  );

  const rawCrop = result.crop_name || result.crop?.name;
  const cropDisplay = isPlaceholderText(rawCrop) ? 'Crop not clearly identified' : String(rawCrop).trim();

  const rawDisease = result.disease_name || result.diagnosis?.disease_name;
  const diseaseDisplay = isPlaceholderText(rawDisease)
    ? (isUnclearImage ? 'Could not identify crop problem' : isUncertain ? 'Problem not confirmed' : 'No specific disease identified')
    : String(rawDisease).replace(/___/g, ' ').trim();

  const rawSeverity = result.severity ?? result.diagnosis?.severity;
  const hasValidatedSeverity = Boolean(
    !isUncertain &&
    result.is_validated_severity !== false &&
    rawSeverity &&
    !['unconfirmed', 'unknown', 'none', 'n/a', 'not assessed'].includes(String(rawSeverity).trim().toLowerCase())
  );
  const severityDisplay = hasValidatedSeverity ? String(rawSeverity) : t('not_assessed', 'Not assessed');

  const nextAction = isUnclearImage
    ? t('retake_daylight_step', 'Take another clear photo of a single leaf in natural daylight.')
    : isUncertain
      ? t('closer_photo_or_expert_step', 'Try taking a closer photo or ask a crop expert before spraying.')
      : (result.recovery_plan?.immediate_actions?.[0] ||
        (diseaseDisplay.toLowerCase().includes('healthy')
          ? 'Keep regular watering and check leaves weekly.'
          : 'Check the Treatment tab for safe care steps.'));

  const headlineWarning = isUnclearImage
    ? (result.uncertainty_warning || t('crop_unclear_msg', 'We could not clearly identify your crop. Please take another photo in natural daylight.'))
    : isUncertain
      ? (result.uncertainty_warning || t('problem_uncertain_msg', 'We could not confidently identify the problem. Try another photo or consult an expert.'))
      : result.uncertainty_warning;

  const imagesList = Array.isArray(result.images) && result.images.length > 0
    ? result.images
    : result.image_url
      ? [result.image_url]
      : [];

  const getStatusBadge = () => {
    switch (diagnosticStatus) {
      case 'expert_confirmed':
        return {
          cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
          icon: <CheckCircle2 size={14} />,
          label: 'Confirmed by Expert',
        };
      case 'unavailable':
        return {
          cls: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
          icon: <ShieldAlert size={14} />,
          label: 'Analysis Unavailable',
        };
      case 'needs_retake':
        return {
          cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
          icon: <AlertTriangle size={14} />,
          label: isUnclearImage ? 'Needs Clearer Photo' : 'Needs Confirmation',
        };
      default:
        return {
          cls: 'bg-[#047857]/10 text-[#047857] border-[#047857]/25 dark:bg-emerald-950/40 dark:text-[#D3F881] dark:border-emerald-800',
          icon: <Sparkles size={14} />,
          label: 'AI Preliminary Check',
        };
    }
  };

  const getSeverityCls = () => {
    if (!hasValidatedSeverity) return 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
    const s = severityDisplay.toLowerCase();
    if (s.includes('high') || s.includes('crit') || s.includes('sev')) return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
    if (s.includes('mod') || s.includes('med')) return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
  };

  const statusBadge = getStatusBadge();
  const plotName = result.farm_plot_name || result.plot_name;
  const differentialDiagnoses = !isUncertain && Array.isArray(result.differential_diagnoses)
    ? result.differential_diagnoses
    : [];
  const affectedArea = !isUncertain && result.affected_area_percentage != null
    ? `${result.affected_area_percentage}%`
    : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white dark:bg-[#13261F] rounded-2xl p-5 sm:p-6 shadow-xs border border-gray-200/80 dark:border-[#1E3B2F]"
    >
      {/* Uncertainty / Unclear Photo Banner */}
      {isUncertain && (
        <div className="mb-5 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" size={20} />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                {copy('Diagnosis Uncertain — Product Recommendations Withheld', 'ರೋಗ ಖಚಿತವಾಗಿಲ್ಲ. ಉತ್ಪನ್ನಗಳನ್ನು ಸೂಚಿಸಿಲ್ಲ.', 'रोग की पुष्टि नहीं हुई। उत्पाद सुझाए नहीं गए हैं।')}
              </h3>
              <p className="text-sm text-amber-800 dark:text-amber-300 leading-relaxed">
                {headlineWarning}
              </p>
              {result.image_quality_issues?.length > 0 && (
                <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
                  Photo issue noted: {result.image_quality_issues.join(', ').replace(/_/g, ' ')}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5 pl-8">
            {onRetake && (
              <button
                type="button"
                onClick={onRetake}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#065f46] transition cursor-pointer"
              >
                <Camera size={14} /> {copy('Retake Leaf Photo', 'ಎಲೆಯ ಫೋಟೋ ಮತ್ತೆ ತೆಗೆಯಿರಿ', 'पत्ते की फोटो फिर लें')}
              </button>
            )}
            {onRequestExpert && (
              <button
                type="button"
                onClick={onRequestExpert}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-[#0D1A15] border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-950/50 transition cursor-pointer"
              >
                <UserCheck size={14} /> {copy('Request Expert Review', 'ತಜ್ಞರ ಸಲಹೆ ಪಡೆಯಿರಿ', 'विशेषज्ञ की राय लें')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Compact Two-Column Summary */}
      <div className="flex flex-col md:flex-row gap-5">
        {/* Actual Uploaded Image(s) */}
        {imagesList.length > 0 && (
          <div className="md:w-56 shrink-0 space-y-2">
            <button
              type="button"
              onClick={() => setFullscreenImg(imagesList[0])}
              className="relative w-full h-44 md:h-48 rounded-xl overflow-hidden bg-gray-100 dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] group cursor-pointer block"
              aria-label="View uploaded photo fullscreen"
            >
              <img
                src={imagesList[0]}
                alt={cropDisplay}
                className="w-full h-full object-cover"
              />
              <span className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-black/60 text-white opacity-90 group-hover:opacity-100">
                <Maximize2 size={14} />
              </span>
            </button>
            {imagesList.length > 1 && (
              <div className="flex gap-2">
                {imagesList.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setFullscreenImg(imgUrl)}
                    className="w-12 h-12 rounded-lg overflow-hidden border border-gray-200 dark:border-[#1E3B2F] cursor-pointer"
                  >
                    <img src={imgUrl} alt={`Angle ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Primary Summary Info */}
        <div className="flex-1 min-w-0 flex flex-col justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2.5">
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${statusBadge.cls}`}>
                {statusBadge.icon}
                {statusBadge.label}
              </span>
              {plotName && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-gray-100 dark:bg-[#0D1A15] text-gray-700 dark:text-gray-300">
                  <MapPin size={12} className="text-[#047857]" />
                  {plotName}
                </span>
              )}
            </div>

            <p className="text-xs font-bold uppercase tracking-wider text-[#047857] dark:text-[#D3F881]">
              {cropDisplay}
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white tracking-tight mt-0.5 leading-tight">
              {diseaseDisplay}
            </h2>

            {!isUncertain && result.evidence_notes && (
              <p className="mt-2 text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                {result.evidence_notes}
              </p>
            )}
            {!isUncertain && headlineWarning && (
              <p className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800 rounded-lg px-3 py-2">
                {headlineWarning}
              </p>
            )}
          </div>

          {/* Clean 3-Stat Farmer Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F]">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{t('severity_label', 'Severity')}</p>
              <span className={`mt-1 inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold border ${getSeverityCls()}`}>
                {severityDisplay}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F]">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{t('leaf_affected_label', 'Leaf Affected')}</p>
              <p className="mt-1 text-sm font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                <Layers size={14} className="text-[#047857]" />
                {affectedArea || t('not_measured', 'Not measured')}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-[#047857]/20 dark:border-emerald-900">
              <p className="text-xs font-medium text-[#047857] dark:text-[#D3F881]">{t('recommended_next_step', 'Recommended Next Step')}</p>
              <p className="mt-1 text-xs font-semibold text-gray-900 dark:text-white leading-snug">
                {nextAction}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Alternative possibilities (only for non-uncertain scans) */}
      {differentialDiagnoses.length > 0 && (
        <div className="mt-4 pt-4 border-t border-gray-100 dark:border-[#1E3B2F]">
          <button
            type="button"
            onClick={() => setShowDiff((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-200 hover:text-[#047857] cursor-pointer"
          >
            <span>Other Similar Conditions ({differentialDiagnoses.length})</span>
            {showDiff ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
          <AnimatePresence>
            {showDiff && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5"
              >
                {differentialDiagnoses.map((d, i) => (
                  <div key={i} className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F] text-xs">
                    <p className="font-bold text-gray-900 dark:text-white">{d.condition || d.condition_name}</p>
                    {(d.distinguishing_factors || d.distinguishing_markers) && (
                      <p className="text-gray-600 dark:text-gray-400 mt-1">{d.distinguishing_factors || d.distinguishing_markers}</p>
                    )}
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Expandable Technical Details (hidden by default for farmers) */}
      <div className="mt-4 pt-3 border-t border-gray-100 dark:border-[#1E3B2F]">
        <button
          type="button"
          onClick={() => setShowTech((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-medium text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Cpu size={14} /> {t('technical_details', 'Technical Details')}
          </span>
          {showTech ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
        <AnimatePresence>
          {showTech && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F]">
                <div>
                  <dt className="text-gray-500 dark:text-gray-400">Scan ID</dt>
                  <dd className="font-mono font-semibold text-gray-900 dark:text-white mt-0.5 break-all">
                    {result.scan_id || result.id || result._id || 'Not assigned'}
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-500 dark:text-gray-400">AI Service / Model</dt>
                  <dd className="font-semibold text-gray-900 dark:text-white mt-0.5">
                    {result.model_info?.provider || 'Unavailable'}
                    {result.model_info?.model_id ? ` (${result.model_info.model_id})` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-500 dark:text-gray-400">Model Score (Uncalibrated)</dt>
                  <dd className="font-semibold text-gray-900 dark:text-white mt-0.5">
                    {confNum !== null ? `${confNum.toFixed(1)}%` : 'Not available'}
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-500 dark:text-gray-400">Scanned On</dt>
                  <dd className="font-semibold text-gray-900 dark:text-white mt-0.5 inline-flex items-center gap-1">
                    <Clock size={12} />
                    {result.created_at ? new Date(result.created_at).toLocaleString() : 'Just now'}
                  </dd>
                </div>
              </dl>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Fullscreen Image Lightbox */}
      <AnimatePresence>
        {fullscreenImg && (
          <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs">
            <button
              type="button"
              onClick={() => setFullscreenImg(null)}
              aria-label="Close image preview"
              className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
            >
              <X size={22} />
            </button>
            <img
              src={fullscreenImg}
              alt="Uploaded crop specimen"
              className="max-h-[88vh] max-w-full rounded-2xl object-contain"
            />
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

export default AnalysisCard;
