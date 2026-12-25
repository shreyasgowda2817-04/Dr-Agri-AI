import { useTranslation } from "react-i18next";
import { useState, useEffect } from 'react';
import ConfirmModal from '../components/ui/ConfirmModal';
import { Activity, AlertOctagon, TrendingDown, RefreshCw, Cpu, Database, AlertTriangle } from 'lucide-react';
import api from '../services/api';
import { toast } from 'react-toastify';
import {LineChart, Line, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer} from 'recharts';

const MLOpsDashboard = () => {
  const { t } = useTranslation();
  

  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [retraining, setRetraining] = useState(false);
  const [progress, setProgress] = useState(0);
  const [confirmModal, setConfirmModal] = useState(false);

  useEffect(() => {
    fetchMetrics();
  }, []);

  const fetchMetrics = async () => {
    

    try {
      const res = await api.get('/mlops/drift-metrics');
      setMetrics(res.data);
    } catch {
      toast.error('Failed to load MLOps metrics');
    } finally {
      setLoading(false);
    }
  };

  const handleRetrainClick = () => {
    

    setConfirmModal(true);
  };

  const executeRetrain = async () => {
    setConfirmModal(false);
    setRetraining(true);
    try {
      const res = await api.post('/mlops/retrain');
      toast.success(res.data.message);
    } catch (err) {
      toast.info(err.response?.data?.detail || 'Automated GPU retraining pipeline is blocked by external cloud infrastructure dependencies.');
    } finally {
      setRetraining(false);
      setProgress(0);
    }
  };

  if (loading) {
    return <div className="flex justify-center items-center h-[70vh]"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-500"></div></div>;
  }

  const accuracyPoints = (metrics?.accuracy_history || []).filter((p) => p.accuracy !== null);

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <ConfirmModal
        isOpen={confirmModal}
        onClose={() => setConfirmModal(false)}
        onConfirm={executeRetrain}
        title="Model Retraining Status"
        message={metrics?.retraining_blocker || "Automated GPU retraining requires a configured cloud training pipeline and curated dataset."}
        confirmText="Submit Audit Request"
        isDanger={false}
      />

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h1 className="text-[20px] sm:text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2.5">
            <Cpu className="w-6 h-6 text-red-600 shrink-0" />{t("enterprise_mlops___m")}</h1>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-0.5 font-medium">{t("monitor_ai_inference")}</p>
        </div>
        
        <button 
          type="button"
          onClick={handleRetrainClick}
          disabled={retraining}
          className="bg-slate-800 text-white px-4 min-h-[44px] py-2 rounded-xl font-bold text-sm flex items-center gap-2 hover:bg-slate-900 transition disabled:opacity-70 cursor-pointer shrink-0"
        >
          <RefreshCw size={16} className={retraining ? "animate-spin" : ""} />
          Check Retraining Pipeline
        </button>
      </div>

      {metrics?.retraining_blocker && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 p-3.5 rounded-2xl text-sm">
          <strong>Retraining Pipeline Status (Blocked):</strong> {metrics.retraining_blocker}
        </div>
      )}

      {metrics?.status === 'alert' && metrics?.current_accuracy !== null && (
        <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded-r-xl mb-8 flex items-start gap-4">
          <AlertOctagon className="text-red-500 w-6 h-6 mt-0.5 shrink-0" />
          <div>
            <h3 className="text-red-800 font-bold">{t("critical_concept_dri")}</h3>
            <p className="text-red-600 text-sm mt-1">Observed average confidence: <strong>{metrics.current_accuracy}%</strong></p>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6 mb-6">
        {/* Accuracy Chart */}
        <div className="bg-white p-6 rounded-3xl border border-gray-200 shadow-sm">
          <h2 className="font-bold text-gray-900 mb-6 flex items-center gap-2">
            <Activity className="text-blue-500" />{t("model_accuracy__6_mo")}</h2>
          {accuracyPoints.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-gray-500 text-center px-6">
              No disease scan telemetry recorded in the past 6 months. Confidence trends populate automatically as real scans are saved.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={accuracyPoints}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                  <Tooltip 
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                    labelStyle={{ fontWeight: 'bold', color: '#374151' }}
                  />
                  <Line 
                    type="monotone" 
                    dataKey="accuracy" 
                    stroke="#ef4444" 
                    strokeWidth={3} 
                    dot={{ fill: '#ef4444', strokeWidth: 2, r: 4 }} 
                    activeDot={{ r: 6, fill: '#b91c1c' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Regional Drift Bar Chart */}
        <div className="bg-white p-6 rounded-3xl border border-gray-200 shadow-sm">
          <h2 className="font-bold text-gray-900 mb-6 flex items-center gap-2">
            <Database className="text-purple-500" />{t("data_drift_by_region")}</h2>
          {(metrics?.regional_drift || []).length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-gray-500 text-center px-6">
              No region-tagged scan uncertainty data available yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.regional_drift} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f3f4f6" />
                  <XAxis type="number" hide />
                  <YAxis dataKey="region" type="category" tick={{ fontSize: 12, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                  <Tooltip 
                    cursor={{ fill: '#f9fafb' }}
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                  />
                  <Bar dataKey="drift_score" radius={[0, 4, 4, 0]}>
                    {metrics.regional_drift.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.drift_score > 20 ? '#ef4444' : '#8b5cf6'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-gray-100 bg-gray-50/50 flex justify-between items-center">
          <h2 className="font-bold text-gray-900 flex items-center gap-2">
            <AlertTriangle className="text-amber-500" />{t("specific_class_failu")}</h2>
        </div>
        <div className="divide-y divide-gray-100">
          {(metrics?.class_failures || []).length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-500">
              No low-confidence disease classes (&lt; 85%) observed in stored scan reports.
            </div>
          ) : metrics.class_failures.map((failure, idx) => (
            <div key={idx} className="p-6 flex items-center justify-between hover:bg-gray-50 transition">
              <div>
                <h3 className="font-bold text-gray-900">{failure.disease}</h3>
                <p className="text-sm text-gray-500">Samples: {failure.sample_count} • Avg Confidence: {failure.avg_confidence}%</p>
              </div>
              <div className="bg-red-100 text-red-700 px-4 py-2 rounded-xl font-bold flex items-center gap-2">
                <TrendingDown size={18} />
                - {failure.confidence_drop}{t("accuracy")}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default MLOpsDashboard;
