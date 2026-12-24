import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Share2,
  Lock,
  Loader2,
  Volume2,
  VolumeX,
  Printer,
  CheckCircle2,
  AlertTriangle,
  Copy,
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';
import { defaultUIStrings } from '../utils/uiStrings';
import { speakText, stopSpeaking } from '../utils/languageUtils';

import AnalysisCard from '../components/scan/AnalysisCard';
import VisualAnalysis from '../components/scan/VisualAnalysis';
import DiseaseOverview from '../components/scan/DiseaseOverview';
import AIInsights from '../components/scan/AIInsights';
import TreatmentTable from '../components/scan/TreatmentTable';
import RecoveryPlan from '../components/scan/RecoveryPlan';
import RecoveryTracker from '../components/scan/RecoveryTracker';
import PreventionAndSafety from '../components/scan/PreventionAndSafety';

/**
 * Authenticated Owner & Authorized Agronomist Report Page (/reports/:id).
 * Enforces owner authentication via GET /api/v1/reports/{id}, keeping share links opt-in/revocable.
 */
const OwnerReport = () => {
  const { id } = useParams();
  const { i18n } = useTranslation();

  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [uiStrings] = useState(defaultUIStrings);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [sharingLoading, setSharingLoading] = useState(false);
  const [shareUrl, setShareUrl] = useState('');

  useEffect(() => {
    let active = true;
    const loadOwnerReport = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await api.get(`/reports/${encodeURIComponent(id || '')}`);
        if (!active) return;
        setResult(res.data);
        if ((res.data?.is_public || res.data?.share_consent) && res.data?.share_token) {
          setShareUrl(`${window.location.origin}/report/${id}?token=${res.data.share_token}`);
        }
      } catch (err) {
        if (!active) return;
        const detail = err?.response?.data?.detail;
        setError(detail || 'Report not found or you do not have permission to view it.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadOwnerReport();
    return () => {
      active = false;
      stopSpeaking();
    };
  }, [id]);

  const handleToggleShare = async (expiresInDays = 7) => {
    if (!result || sharingLoading) return;
    const currentlyShared = Boolean(result.is_public || result.share_consent);
    setSharingLoading(true);
    try {
      const res = await api.post(`/reports/${id}/share`, {
        is_public: !currentlyShared,
        include_location: false,
        expires_in_days: !currentlyShared ? expiresInDays : undefined,
      });
      const nextShared = Boolean(res.data?.is_public);
      setResult((prev) => ({
        ...prev,
        is_public: nextShared,
        share_consent: nextShared,
        share_token: res.data?.share_token,
      }));
      if (nextShared && res.data?.share_token) {
        const url = `${window.location.origin}/report/${id}?token=${res.data.share_token}`;
        setShareUrl(url);
        navigator?.clipboard?.writeText?.(url).catch(() => {});
        toast.success('Opt-in share link enabled (7-day expiry) and copied.');
      } else {
        setShareUrl('');
        toast.info('Share link revoked — report is strictly private.');
      }
    } catch {
      toast.error('Could not update report privacy setting.');
    } finally {
      setSharingLoading(false);
    }
  };

  const handleSpeakReport = async () => {
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    if (!result) return;
    const summaryText = [
      `Crop: ${result.crop_name || 'Unconfirmed'}.`,
      `Assessment: ${result.disease_name || 'Review recommended'}.`,
      result.severity ? `Severity: ${result.severity}.` : '',
      Array.isArray(result.symptoms) ? `Symptoms: ${result.symptoms.join(', ')}.` : '',
      result.treatment_summary || result.recommended_action || '',
    ]
      .filter(Boolean)
      .join(' ');
    setIsSpeaking(true);
    await speakText(summaryText, i18n?.language || 'en-IN', {
      onEnd: () => setIsSpeaking(false),
      onError: () => setIsSpeaking(false),
    });
  };

  if (loading) {
    return (
      <div className="min-h-[65vh] flex flex-col items-center justify-center gap-3">
        <Loader2 className="animate-spin text-[#096B50]" size={40} />
        <p className="text-sm font-semibold text-gray-500">Loading your crop report...</p>
      </div>
    );
  }

  if (error || !result) {
    return (
      <div className="max-w-lg mx-auto py-12 px-4">
        <div className="bg-white dark:bg-[#13261F] rounded-3xl p-8 border border-gray-200 dark:border-[#1E3B2F] text-center space-y-4 shadow-sm">
          <AlertTriangle size={36} className="mx-auto text-amber-600" />
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">Unable to Open Report</h1>
          <p className="text-sm text-gray-600 dark:text-gray-300">{error || 'Report unavailable.'}</p>
          <div className="flex justify-center gap-3 pt-2">
            <Link
              to="/scan?tab=history"
              className="px-5 py-2.5 rounded-xl bg-[#096B50] text-white text-xs font-bold"
            >
              Back to Scan History
            </Link>
            <Link
              to="/dashboard"
              className="px-5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold"
            >
              Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isShared = Boolean(result.is_public || result.share_consent);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#13261F] rounded-2xl p-4 sm:p-5 border border-gray-200/80 dark:border-[#1E3B2F] shadow-sm">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/scan?tab=history"
              className="inline-flex items-center gap-1 text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline"
            >
              <ArrowLeft size={14} /> Scan History
            </Link>
            <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
              {isShared ? <CheckCircle2 size={12} /> : <Lock size={12} />}
              {isShared ? 'Shared (Link Active)' : 'Private Owner Report'}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-gray-900 dark:text-white">
            {result.crop_name || 'Crop'} — {result.disease_name || 'Crop Scan Report'}
          </h1>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Preliminary AI visual screening &middot; Recorded {result.created_at ? new Date(result.created_at).toLocaleString('en-IN') : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSpeakReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold hover:bg-gray-50 dark:hover:bg-[#0D1A15] cursor-pointer"
          >
            {isSpeaking ? <VolumeX size={15} className="text-rose-500" /> : <Volume2 size={15} className="text-[#096B50]" />}
            <span>{isSpeaking ? 'Stop Audio' : 'Listen to Report'}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold hover:bg-gray-50 dark:hover:bg-[#0D1A15] cursor-pointer"
          >
            <Printer size={15} /> Print / PDF
          </button>

          <button
            type="button"
            disabled={sharingLoading}
            onClick={() => handleToggleShare(7)}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              isShared
                ? 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                : 'bg-[#096B50] text-white hover:bg-[#103D32]'
            }`}
          >
            <Share2 size={14} />
            <span>{isShared ? 'Revoke Share Link' : 'Share Privately (7d)'}</span>
          </button>
        </div>
      </div>

      {isShared && shareUrl && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-emerald-900 dark:text-emerald-200 font-semibold truncate">
            Active Share Link: <code className="font-mono">{shareUrl}</code>
          </span>
          <button
            type="button"
            onClick={() => {
              navigator?.clipboard?.writeText?.(shareUrl).catch(() => {});
              toast.success('Copied share link');
            }}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#096B50] text-white font-bold cursor-pointer"
          >
            <Copy size={12} /> Copy
          </button>
        </div>
      )}

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
        <AnalysisCard result={result} ui={uiStrings} />
        <VisualAnalysis result={result} />
        <DiseaseOverview result={result} ui={uiStrings} />
        <AIInsights result={result} ui={uiStrings} />
        <TreatmentTable result={result} ui={uiStrings} />
        <RecoveryPlan result={result} ui={uiStrings} />
        <RecoveryTracker result={result} readOnly={false} />
        <PreventionAndSafety ui={uiStrings} />
      </motion.div>
    </div>
  );
};

export default OwnerReport;
