import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Camera,
  CheckCircle2,
  XCircle,
  Clock,
  ChevronRight,
  UserCheck,
  Sprout,
  Sun,
  AlertTriangle,
} from 'lucide-react';

const SUPPORTED_CROPS = [
  'Tomato', 'Rice / Paddy', 'Maize', 'Potato', 'Chili', 'Cotton',
  'Onion', 'Wheat', 'Sugarcane', 'Banana', 'Mango', 'Soybean',
  'Coriander', 'Groundnut', 'Brinjal', 'Okra', 'Grapes', 'Citrus',
];

const isPlaceholder = (val) => {
  const low = String(val || '').trim().toLowerCase();
  return !low || ['unknown', 'none', 'unconfirmed', 'unconfirmed crop', 'unverified image'].includes(low);
};

const ScanPhotoGuide = ({ recentScans = [], loadingRecent = false, onOpenReport }) => {
  const { t } = useTranslation();
  const [guideMode, setGuideMode] = useState('good');

  const guideExamples = [
    {
      id: 'good',
      label: t('clear_daylight_photo', 'Clear Daylight Photo'),
      good: true,
      tip: 'Hold 20–30 cm away so the whole leaf fills most of the frame in natural daylight.',
      checklist: ['Sharp focus on spots', 'Even daylight, no harsh glare', 'One leaf in front of simple background'],
    },
    {
      id: 'bad',
      label: t('blurry_dark_photo', 'Blurry / Dark Photo'),
      good: false,
      tip: 'Shaky hands, deep shadows, or photos taken far away hide leaf spots and colors.',
      checklist: ['Out of focus / motion blur', 'Taken in dim light or night flash', 'Too far showing whole field'],
    },
  ];

  const activeGuide = guideExamples.find((g) => g.id === guideMode) || guideExamples[0];

  return (
    <div className="space-y-4">
      {/* 3 Simple Steps */}
      <div className="bg-white dark:bg-[#13261F] rounded-2xl p-5 border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs">
        <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
          <Sprout size={16} className="text-[#047857] dark:text-[#D3F881]" />
          {t('how_it_works', 'How It Works')}
        </h3>
        <ol className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-2.5 text-sm">
          {[
            { step: '1', title: t('step1_title', 'Take a clear photo'), desc: t('step1_desc', 'Focus on one affected leaf in daylight.') },
            { step: '2', title: t('step2_title', 'Upload & analyse'), desc: t('step2_desc', 'Add optional crop or plot details.') },
            { step: '3', title: t('step3_title', 'Get next steps'), desc: t('step3_desc', 'Review care tips or ask an expert.') },
          ].map((item) => (
            <li key={item.step} className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-[#047857]/10 text-[#047857] dark:bg-[#047857]/30 dark:text-[#D3F881] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                {item.step}
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-gray-900 dark:text-white leading-snug">{item.title}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{item.desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      {/* Interactive Photo-Taking Guide */}
      <div className="bg-white dark:bg-[#13261F] rounded-2xl p-5 border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Sun size={16} className="text-[#047857] dark:text-[#D3F881]" />
            {t('photo_quality_guide', 'Photo Quality Guide')}
          </h3>
          <div className="flex bg-gray-100 dark:bg-[#0D1A15] rounded-lg p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setGuideMode('good')}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                guideMode === 'good'
                  ? 'bg-white dark:bg-[#13261F] text-[#047857] dark:text-[#D3F881] shadow-2xs'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              {t('good_label', 'Good')}
            </button>
            <button
              type="button"
              onClick={() => setGuideMode('bad')}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                guideMode === 'bad'
                  ? 'bg-white dark:bg-[#13261F] text-rose-600 dark:text-rose-400 shadow-2xs'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              {t('avoid_label', 'Avoid')}
            </button>
          </div>
        </div>

        {/* Visual SVG Leaf Illustration */}
        <div
          className={`rounded-xl p-4 border mb-3 flex items-center gap-4 ${
            activeGuide.good
              ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900'
              : 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900'
          }`}
        >
          <div
            className={`w-20 h-20 rounded-xl flex items-center justify-center shrink-0 relative overflow-hidden ${
              activeGuide.good ? 'bg-white dark:bg-[#0D1A15]' : 'bg-slate-800'
            }`}
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 80 80"
              className={`w-14 h-14 ${activeGuide.good ? '' : 'opacity-45 blur-[1.5px] scale-75 -rotate-12'}`}
            >
              <path
                d="M40 10 C62 18, 66 48, 40 70 C14 48, 18 18, 40 10 Z"
                fill={activeGuide.good ? '#16a34a' : '#365314'}
                stroke={activeGuide.good ? '#14532d' : '#1a2e05'}
                strokeWidth="2"
              />
              <path d="M40 14 L40 68" stroke="#dcfce7" strokeWidth="1.8" opacity="0.8" />
              <path d="M40 30 L52 25 M40 42 L55 37 M40 30 L28 25 M40 42 L25 37" stroke="#dcfce7" strokeWidth="1.4" opacity="0.7" />
              <circle cx="48" cy="46" r="4" fill="#92400e" />
              <circle cx="33" cy="36" r="3" fill="#b45309" />
            </svg>
            <span
              className={`absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center text-white ${
                activeGuide.good ? 'bg-[#047857]' : 'bg-rose-600'
              }`}
            >
              {activeGuide.good ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
            </span>
          </div>
          <div className="min-w-0">
            <p className={`text-sm font-bold ${activeGuide.good ? 'text-emerald-900 dark:text-emerald-200' : 'text-rose-900 dark:text-rose-200'}`}>
              {activeGuide.label}
            </p>
            <p className="text-xs text-gray-600 dark:text-gray-300 mt-1 leading-relaxed">{activeGuide.tip}</p>
          </div>
        </div>

        <ul className="space-y-1.5 text-xs text-gray-600 dark:text-gray-300">
          {activeGuide.checklist.map((line) => (
            <li key={line} className="flex items-center gap-2">
              {activeGuide.good ? (
                <CheckCircle2 size={14} className="text-[#047857] shrink-0" />
              ) : (
                <AlertTriangle size={14} className="text-rose-500 shrink-0" />
              )}
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Supported Crops */}
      <div className="bg-white dark:bg-[#13261F] rounded-2xl p-5 border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs">
        <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-2.5">{t('supported_crops', 'Supported Crops')}</h3>
        <div className="flex flex-wrap gap-1.5">
          {SUPPORTED_CROPS.map((crop) => (
            <span
              key={crop}
              className="px-2.5 py-1 rounded-full text-xs font-medium bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-700 dark:text-gray-300 border border-gray-200/80 dark:border-[#1E3B2F]"
            >
              {crop}
            </span>
          ))}
        </div>
      </div>

      {/* Recent Scans from MongoDB */}
      <div className="bg-white dark:bg-[#13261F] rounded-2xl p-5 border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Clock size={16} className="text-[#047857] dark:text-[#D3F881]" />
            {t('recent_scans', 'Recent Scans')}
          </h3>
          <span className="text-xs text-gray-500 dark:text-gray-400">{t('saved_history', 'Saved history')}</span>
        </div>

        {loadingRecent ? (
          <div className="space-y-2.5">
            {[1, 2].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-gray-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : recentScans.length === 0 ? (
          <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-dashed border-gray-200 dark:border-[#1E3B2F] text-center">
            <Camera size={20} className="mx-auto text-gray-400 mb-1.5" />
            <p className="text-xs font-medium text-gray-600 dark:text-gray-300">{t('no_saved_scans_yet', 'No saved scans yet')}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{t('analyzed_photos_hint', 'Your analyzed photos will appear here.')}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {recentScans.slice(0, 4).map((scan) => {
              const id = scan.id || scan._id;
              const cropLabel = isPlaceholder(scan.crop_name) ? 'Crop not identified' : scan.crop_name;
              const diseaseLabel = isPlaceholder(scan.disease_name)
                ? (scan.is_uncertain ? 'Needs clearer photo' : 'Assessment saved')
                : String(scan.disease_name).replace(/___/g, ' ');
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onOpenReport?.(scan)}
                  className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] hover:bg-emerald-50/70 dark:hover:bg-emerald-950/20 border border-gray-200/70 dark:border-[#1E3B2F] transition text-left cursor-pointer"
                >
                  {scan.image_url ? (
                    <img
                      src={scan.image_url}
                      alt={cropLabel}
                      className="w-11 h-11 rounded-lg object-cover shrink-0 border border-gray-200 dark:border-[#1E3B2F]"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center shrink-0">
                      <Sprout size={18} className="text-[#047857]" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{cropLabel}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                      {diseaseLabel}
                      {scan.created_at ? ` · ${new Date(scan.created_at).toLocaleDateString()}` : ''}
                    </p>
                  </div>
                  <ChevronRight size={16} className="text-gray-400 shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Expert Assistance Shortcut */}
      <Link
        to="/consult"
        className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-[#047857]/10 dark:bg-emerald-950/30 border border-[#047857]/25 dark:border-emerald-800 hover:bg-[#047857]/15 transition"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#047857] text-white flex items-center justify-center shrink-0">
            <UserCheck size={19} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-gray-900 dark:text-white">{t('need_help_expert', 'Need Help From an Expert?')}</p>
            <p className="text-xs text-gray-600 dark:text-gray-300">{t('talk_agronomist_anytime', 'Talk to a qualified agronomist anytime.')}</p>
          </div>
        </div>
        <ChevronRight size={18} className="text-[#047857] dark:text-[#D3F881] shrink-0" />
      </Link>
    </div>
  );
};

export default ScanPhotoGuide;
