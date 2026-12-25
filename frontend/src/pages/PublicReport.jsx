import { useTranslation } from "react-i18next";
import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Loader2, ArrowLeft, Lock, Sparkles } from 'lucide-react';
import api from '../services/api';
import { defaultUIStrings } from '../utils/uiStrings';
import SEO from '../seo/SEO.jsx';

import AnalysisCard from '../components/scan/AnalysisCard';
import VisualAnalysis from '../components/scan/VisualAnalysis';
import DiseaseOverview from '../components/scan/DiseaseOverview';
import AIInsights from '../components/scan/AIInsights';
import TreatmentTable from '../components/scan/TreatmentTable';
import RecoveryPlan from '../components/scan/RecoveryPlan';
import RecoveryTracker from '../components/scan/RecoveryTracker';
import PreventionAndSafety from '../components/scan/PreventionAndSafety';

const PublicReport = () => {
  const { t } = useTranslation();

  const { id } = useParams();
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState(null);
  const [uiStrings] = useState(defaultUIStrings);
  const [error, setError] = useState(null);
  const [isPrivateError, setIsPrivateError] = useState(false);

  useEffect(() => {
    const fetchReport = async () => {
      try {
        const search = typeof window !== 'undefined' ? window.location.search : '';
        const res = await api.get(`/reports/public/${id}${search}`);
        setResult(res.data);
      } catch (err) {
        if (err.response?.status === 403) {
          setIsPrivateError(true);
          setError('This crop diagnostic report is private and has not been shared by the owner.');
        } else {
          setError('Report not found or link has expired.');
        }
      } finally {
        setLoading(false);
      }
    };
    fetchReport();
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F9F4] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#096B50]" size={48} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#F7F9F4] flex flex-col items-center justify-center p-4 text-center">
        <div className="max-w-md bg-white border border-gray-200 rounded-3xl p-8 shadow-sm space-y-4">
          {isPrivateError && (
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
              <Lock size={24} />
            </div>
          )}
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">{isPrivateError ? 'Private Report' : 'Report Unavailable'}</h1>
          <p className="text-sm text-gray-600">{error}</p>
          <Link to="/" className="inline-block bg-[#096B50] text-white px-6 py-2.5 rounded-xl font-bold text-sm hover:bg-[#103D32] transition">
            {t("go_to_dr_agri")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F9F4] py-5 sm:py-8 px-4 sm:px-6 lg:px-8">
      <SEO title="Shared Agronomy Report | Dr Agri AI" pathname={`/report/${id || ''}`} noindex nofollow trackView={false} />
      <div className="max-w-[1000px] mx-auto">
        {/* Top bar */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-5 gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 mb-1.5">
              <Sparkles size={13} />
              <span>Public Agronomy Diagnostic Report</span>
            </div>
            <h1 className="text-[20px] sm:text-2xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
              {t("shared_analysis_repo")}
            </h1>
            <p className="text-xs sm:text-sm text-gray-600 mt-0.5">
              Verified pathology biomarkers and 4-stage agronomic recovery protocol.
            </p>
          </div>
          
          <Link
            to="/scan"
            className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 text-xs font-bold text-gray-700 hover:border-indigo-300 hover:text-indigo-600 rounded-xl shadow-xs transition"
          >
            <ArrowLeft size={14} />
            <span>Scan Another Crop</span>
          </Link>
        </div>

        {result && (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-6"
          >
            {/* 1. Primary Diagnosis & Severity */}
            <AnalysisCard result={result} ui={uiStrings} />

            {/* 2. Foliar Visual Inspection */}
            <VisualAnalysis result={result} />

            {/* 3. Deep Disease Profile & Causal Pathogen */}
            <DiseaseOverview result={result} ui={uiStrings} />

            {/* 4. Real-time Weather Context & Verified Spray Window */}
            <AIInsights result={result} ui={uiStrings} />

            {/* 5. Safe Treatment Engine */}
            <TreatmentTable result={result} ui={uiStrings} />

            {/* 6. 4-Stage Recovery Roadmap */}
            <RecoveryPlan result={result} ui={uiStrings} />

            {/* 7. Recovery Milestones History (Read-only for public view) */}
            <RecoveryTracker result={result} readOnly={true} />

            {/* 8. Prevention & Safety */}
            <PreventionAndSafety ui={uiStrings} />
          </motion.div>
        )}
        
        {/* Bottom CTA */}
        <div className="mt-12 text-center p-8 bg-white rounded-3xl border border-gray-100 shadow-sm">
          <h3 className="text-lg font-bold text-gray-900 mb-2">Want to diagnose your own crops with Dr Agri AI?</h3>
          <p className="text-gray-500 text-xs sm:text-sm font-medium mb-5 max-w-md mx-auto">
            Get instant pathogen identification, microclimate-verified spray windows, and active ingredient recommendations.
          </p>
          <Link 
            to="/scan" 
            className="inline-flex items-center justify-center bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-8 rounded-xl shadow-md shadow-indigo-200 transition-all hover:-translate-y-0.5"
          >
            {t("join dr.agri for free scans")}
          </Link>
        </div>
      </div>
    </div>
  );
};

export default PublicReport;
