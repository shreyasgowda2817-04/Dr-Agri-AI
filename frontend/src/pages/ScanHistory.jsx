import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  History,
  Search,
  Scan,
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  RefreshCw,
  Share2,
  ExternalLink,
  Trash2
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';
import { LoadingState, EmptyState, ErrorState } from '../components/ui/StateFeedback';
import { getQueuedScans, removeQueuedScan, dataUrlToFile } from '../utils/offlineScanQueue';

const ScanHistory = ({
  embedded = false,
  filterPreset = 'all',
  onSelectReport = null,
  onStartNewScan = null,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [reports, setReports] = useState([]);
  const [queuedScans, setQueuedScans] = useState([]);
  const [regionalOutbreaks, setRegionalOutbreaks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [syncingOffline, setSyncingOffline] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, queued, outbreakRes] = await Promise.all([
        api.get('/reports/history', { params: { limit: 50 } }),
        getQueuedScans(),
        api.get('/reports/regional-outbreaks').catch(() => ({ data: { regions: [] } })),
      ]);
      const data = Array.isArray(res.data) ? res.data : res.data?.items || [];
      setReports(data);
      setQueuedScans(queued || []);
      setRegionalOutbreaks(Array.isArray(outbreakRes?.data?.regions) ? outbreakRes.data.regions : []);
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not load scan history right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleSyncQueued = async () => {
    if (!navigator.onLine) {
      toast.info('Still offline. Connect to mobile data or Wi-Fi to upload queued scans.');
      return;
    }
    setSyncingOffline(true);
    let synced = 0;
    try {
      for (const item of queuedScans) {
        if (!item.files?.length) continue;
        const formData = new FormData();
        const restored = item.files.map((f) => dataUrlToFile(f.dataUrl, f.name, f.type));
        formData.append('file', restored[0]);
        for (const extra of restored.slice(1)) {
          formData.append('files', extra);
        }
        if (item.plotId) formData.append('plot_id', item.plotId);
        if (item.location?.latitude) formData.append('latitude', String(item.location.latitude));
        if (item.location?.longitude) formData.append('longitude', String(item.location.longitude));

        await api.post('/ml/predict', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        await removeQueuedScan(item.id);
        synced++;
      }
      if (synced > 0) {
        toast.success(`Synced ${synced} offline scan${synced > 1 ? 's' : ''} successfully.`);
        await loadHistory();
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to sync queued scan.');
    } finally {
      setSyncingOffline(false);
    }
  };

  const handleDeleteQueued = async (id) => {
    await removeQueuedScan(id);
    setQueuedScans((prev) => prev.filter((q) => q.id !== id));
    toast.info('Removed offline scan from queue.');
  };

  const handleShareToggle = async (report) => {
    const id = report.id || report._id;
    const isCurrentlyShared = Boolean(report.is_public || report.share_consent);
    try {
      await api.post(`/reports/${id}/share`, { is_public: !isCurrentlyShared });
      setReports((prev) =>
        prev.map((r) =>
          (r.id || r._id) === id ? { ...r, is_public: !isCurrentlyShared, share_consent: !isCurrentlyShared } : r
        )
      );
      if (!isCurrentlyShared) {
        const shareUrl = `${window.location.origin}/report/${id}`;
        await navigator.clipboard?.writeText(shareUrl);
        toast.success('Public share link enabled and copied.');
      } else {
        toast.info('Report switched back to private.');
      }
    } catch {
      toast.error('Failed to update report privacy.');
    }
  };

  const filteredReports = reports.filter((r) => {
    const crop = (r.crop_name || r.crop || '').toLowerCase();
    const disease = (r.disease_name || r.disease || '').toLowerCase();
    const term = searchTerm.trim().toLowerCase();
    const matchesSearch = !term || crop.includes(term) || disease.includes(term);

    const status = r.diagnostic_status || (r.is_uncertain ? 'needs_retake' : 'confirmed');
    const isHealthy = disease.includes('healthy') || disease.includes('normal');
    if (statusFilter === 'healthy') return matchesSearch && isHealthy && !r.is_uncertain;
    if (statusFilter === 'uncertain') return matchesSearch && (r.is_uncertain || status === 'needs_retake' || status === 'unavailable');
    if (statusFilter === 'issue') return matchesSearch && !isHealthy && !r.is_uncertain;
    return matchesSearch;
  });

  if (loading) {
    return (
      <div className={embedded ? 'py-4' : 'max-w-5xl mx-auto px-4 py-8'}>
        <LoadingState message="Loading your crop scan history..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className={embedded ? 'py-4' : 'max-w-5xl mx-auto px-4 py-8'}>
        <ErrorState title="Scan History Unavailable" message={error} onRetry={loadHistory} />
      </div>
    );
  }

  return (
    <div className={embedded ? 'space-y-6' : 'max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-28 space-y-6'}>
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#103D32] dark:text-white flex items-center gap-2.5">
              <History className="text-[#096B50] dark:text-[#D3F881]" size={26} />
              {t('scan_history', 'Scan History')}
            </h1>
            <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
              Review past crop diagnoses, track recovery, or upload queued offline photos.
            </p>
          </div>
          <Link
            to="/scan"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-[#096B50] text-white font-bold text-sm hover:bg-[#103D32] transition shadow-sm"
          >
            <Scan size={16} /> New Crop Scan
          </Link>
        </div>
      )}

      {/* Offline Queue Banner */}
      {queuedScans.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200 font-bold text-sm">
              <CloudOff size={18} />
              {queuedScans.length} Scan{queuedScans.length > 1 ? 's' : ''} Waiting Offline on Device
            </div>
            <button
              type="button"
              onClick={handleSyncQueued}
              disabled={syncingOffline}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#096B50] text-white text-xs font-bold hover:bg-[#103D32] disabled:opacity-50"
            >
              <RefreshCw size={14} className={syncingOffline ? 'animate-spin' : ''} />
              {syncingOffline ? 'Uploading...' : 'Upload All Now'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {queuedScans.map((q) => (
              <div key={q.id} className="flex items-center justify-between bg-white dark:bg-[#13261F] rounded-xl p-2.5 border border-amber-200/70 dark:border-amber-900/50">
                <div className="flex items-center gap-2.5 min-w-0">
                  {q.files?.[0]?.dataUrl && (
                    <img src={q.files[0].dataUrl} alt="Queued crop" className="w-10 h-10 rounded-lg object-cover shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-gray-900 dark:text-white truncate">{q.cropHint || 'Crop Scan'} ({q.files?.length || 1} photo)</div>
                    <div className="text-xs text-gray-500">{new Date(q.createdAt).toLocaleString()}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteQueued(q.id)}
                  className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg"
                  aria-label="Remove queued scan"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search + Status Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter by crop or disease name..."
            className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#096B50]"
          />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {[
            { id: 'all', label: 'All' },
            { id: 'issue', label: 'Needs Care' },
            { id: 'healthy', label: 'Healthy' },
            { id: 'uncertain', label: 'Retake / Unsure' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                statusFilter === tab.id
                  ? 'bg-[#096B50] text-white shadow-sm'
                  : 'bg-white dark:bg-[#13261F] text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-[#1E3B2F]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filteredReports.length === 0 ? (
        <EmptyState
          title={filterPreset === 'reports' ? 'No Saved Disease Reports' : 'No Matching Scan Reports'}
          description={reports.length === 0 ? 'Take a clear leaf photo to receive your first AI diagnosis report.' : 'Try clearing your search filter.'}
          actionLabel="Start New Scan"
          onAction={() => (onStartNewScan ? onStartNewScan() : navigate('/scan'))}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredReports.map((report) => {
            const id = report.id || report._id;
            const rawDisease = String(report.disease_name || report.disease || '').trim();
            const disease = (rawDisease ? rawDisease.replace(/___/g, ' - ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim() : '') || 'Unknown Diagnosis';
            const rawCrop = String(report.crop_name || report.crop || '').trim();
            const crop = (rawCrop ? rawCrop.replace(/___/g, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim() : '') || 'Unidentified Crop';
            const diseaseIsGeneric = /^(unknown|unknown diagnosis|unconfirmed|potential foliar stress.*|crop plant.*|none|n\/a)$/i.test(disease);
            const cropIsGeneric = /^(unknown|unidentified crop|crop|crop plant.*)$/i.test(crop);
            const isUncertain = Boolean(
              report.is_uncertain ||
              report.diagnostic_status === 'needs_retake' ||
              report.diagnostic_status === 'unavailable' ||
              diseaseIsGeneric ||
              cropIsGeneric
            );
            const isHealthy = !isUncertain && (disease.toLowerCase().includes('healthy') || disease.toLowerCase().includes('normal'));
            const confidence = !isUncertain ? (report.confidence_score ?? report.confidence ?? 0) : 0;
            const created = report.created_at ? new Date(report.created_at).toLocaleDateString() : '';

            return (
              <div
                key={id}
                className="bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F] rounded-2xl p-4 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-lg bg-[#096B50]/10 text-[#096B50] dark:text-[#D3F881]">
                        {crop}
                      </span>
                      {isUncertain ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                          <AlertTriangle size={12} /> Needs Retake
                        </span>
                      ) : isHealthy ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                          <CheckCircle2 size={12} /> Healthy
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300">
                          Severity: {report.severity || 'Detected'}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-extrabold text-gray-900 dark:text-white mt-2 truncate">{disease}</h3>
                    <div className="flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400 mt-1">
                      <span className="inline-flex items-center gap-1"><Clock size={12} /> {created}</span>
                      {!isUncertain && confidence > 0 && <span>Confidence: {Number(confidence).toFixed(0)}%</span>}
                      {isUncertain && <span>Clearer photo recommended</span>}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-[#1E3B2F] gap-2">
                  <button
                    type="button"
                    onClick={() => handleShareToggle(report)}
                    className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border transition ${
                      report.is_public || report.share_consent
                        ? 'border-[#096B50] bg-[#096B50]/10 text-[#096B50] dark:text-[#D3F881]'
                        : 'border-gray-200 dark:border-[#1E3B2F] text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                    }`}
                  >
                    <Share2 size={13} />
                    {report.is_public || report.share_consent ? 'Shared Publicly' : 'Share (Private)'}
                  </button>

                  <div className="flex items-center gap-3">
                    {onSelectReport && (
                      <button
                        type="button"
                        onClick={() => onSelectReport(report)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline cursor-pointer"
                      >
                        Open Report
                      </button>
                    )}
                    <Link
                      to={`/reports/${id}`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline"
                    >
                      View Report <ExternalLink size={13} />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {/* Regional Disease Activity Monitor (Privacy-Masked Aggregate) */}
      {regionalOutbreaks.length > 0 && (
        <div className="bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F] rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-gray-900 dark:text-white">Regional Outbreak Monitor (Anonymized)</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">Aggregated verified detections across participating districts; individual farms stay private.</p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {regionalOutbreaks.map((reg) => (
              <div key={reg.region} className="p-3 rounded-xl bg-gray-50 dark:bg-[#0D1E18] border border-gray-100 dark:border-[#1E3B2F] text-xs space-y-1">
                <div className="font-bold text-gray-900 dark:text-white flex justify-between gap-2">
                  <span className="truncate">{reg.region}</span>
                  <span className="text-[#096B50] dark:text-[#D3F881] shrink-0">{reg.total_detections} alerts</span>
                </div>
                <div className="text-gray-500 dark:text-gray-400">
                  {(reg.top_diseases || []).map((d) => `${d.disease} (${d.count})`).join(', ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default ScanHistory;
