import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Megaphone, Check, X, Pause, Play, ExternalLink, Loader2
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { AdminDataToolbar, AdminModuleError, AdminPagination, AdminSkeletonRows } from './AdminSharedUI';
import { parseAdminApiError, exportRowsToCsv } from '../../utils/adminHelpers';

const AdminAdsManagement = () => {
  const [analytics, setAnalytics] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorInfo, setErrorInfo] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Rejection Modal State
  const [rejectingAd, setRejectingAd] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const searchRef = useRef(search);
  searchRef.current = search;

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setErrorInfo(null);
      const [analyticsRes, campaignsRes] = await Promise.all([
        api.get('/ads/admin/analytics'),
        api.get(`/ads/admin/all?status=${statusFilter}&search=${encodeURIComponent(searchRef.current)}`),
      ]);
      setAnalytics(analyticsRes.data);
      setCampaigns(Array.isArray(campaignsRes.data) ? campaignsRes.data : []);
    } catch (err) {
      setErrorInfo(parseAdminApiError(err, 'advertising campaigns'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredCampaigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (!q) return true;
      return (
        String(c.title || '').toLowerCase().includes(q) ||
        String(c.advertiser_name || '').toLowerCase().includes(q) ||
        String(c.description || '').toLowerCase().includes(q)
      );
    });
  }, [campaigns, search]);

  const pagedCampaigns = useMemo(
    () => filteredCampaigns.slice((page - 1) * pageSize, page * pageSize),
    [filteredCampaigns, page, pageSize]
  );

  const handleUpdateStatus = async (adId, newStatus, reason = null) => {
    try {
      setActionLoading(true);
      await api.patch(`/ads/admin/${adId}/status`, {
        status: newStatus,
        rejection_reason: reason,
      });
      toast.success(`Campaign marked as ${newStatus}`);
      if (rejectingAd) {
        setRejectingAd(null);
        setRejectReason('');
      }
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update campaign status');
    } finally {
      setActionLoading(false);
    }
  };

  if (!loading && errorInfo) {
    return <AdminModuleError errorInfo={errorInfo} onRetry={fetchData} />;
  }

  return (
    <div className="space-y-6">
      {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={fetchData} />}

      {/* Analytics KPI Ribbon */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="agri-kpi-label text-slate-500 dark:text-slate-400 block mb-1">Total Campaigns</span>
          <span className="agri-kpi-value text-slate-900 dark:text-white">{analytics?.total_campaigns ?? 0}</span>
        </div>

        <div
          className={`p-4 rounded-2xl border shadow-xs ${
            (analytics?.pending_count || 0) > 0
              ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <span className="text-sm font-medium text-amber-700 dark:text-amber-300 block mb-1">Pending Review</span>
          <span className="text-2xl font-bold tracking-tight text-amber-700 dark:text-amber-300 leading-8">{analytics?.pending_count ?? 0}</span>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="text-sm font-medium text-emerald-600 dark:text-emerald-400 block mb-1">Active Running</span>
          <span className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400 leading-8">{analytics?.active_count ?? 0}</span>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="agri-kpi-label text-slate-500 dark:text-slate-400 block mb-1">Total Impressions</span>
          <span className="agri-kpi-value text-slate-900 dark:text-white">{(analytics?.total_impressions ?? 0).toLocaleString()}</span>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="agri-kpi-label text-slate-500 dark:text-slate-400 block mb-1">Average CTR</span>
          <span className="agri-kpi-value text-slate-900 dark:text-white">{analytics?.average_ctr_percent ?? 0}%</span>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="agri-kpi-label text-slate-500 dark:text-slate-400 block mb-1">Ad Revenue</span>
          <span className="agri-kpi-value text-slate-900 dark:text-white">₹{Number(analytics?.total_spent_inr ?? 0).toFixed(2)}</span>
        </div>
      </div>

      {/* Campaigns Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <AdminDataToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search campaign or advertiser..."
          filters={[
            {
              key: 'status',
              label: 'Filter campaign status',
              value: statusFilter,
              onChange: (val) => {
                setStatusFilter(val);
                setPage(1);
              },
              options: [
                { value: 'all', label: 'All Campaigns' },
                { value: 'pending', label: 'Pending Review' },
                { value: 'active', label: 'Active' },
                { value: 'paused', label: 'Paused' },
                { value: 'rejected', label: 'Rejected' },
                { value: 'expired', label: 'Expired' },
              ],
            },
          ]}
          onRefresh={fetchData}
          onExport={() => exportRowsToCsv('admin-sponsored-ads', filteredCampaigns)}
          exportDisabled={filteredCampaigns.length === 0}
        />

        {loading ? (
          <AdminSkeletonRows rows={4} />
        ) : errorInfo ? null : pagedCampaigns.length === 0 ? (
          <div className="py-16 text-center text-slate-400">
            <Megaphone className="w-10 h-10 mx-auto mb-2 opacity-30 text-indigo-500" />
            <p className="text-xs font-medium">No advertising campaigns match the current criteria.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="py-3.5 px-4 font-semibold">Ad Creative</th>
                  <th className="py-3.5 px-4 font-semibold">Advertiser</th>
                  <th className="py-3.5 px-4 font-semibold">Placement</th>
                  <th className="py-3.5 px-4 font-semibold">Budget / Spent</th>
                  <th className="py-3.5 px-4 font-semibold">Performance</th>
                  <th className="py-3.5 px-4 font-semibold">Status</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Moderation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pagedCampaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <img
                          src={c.image_url}
                          alt={c.title}
                          onError={(e) => {
                            e.target.style.display = 'none';
                          }}
                          className="w-11 h-11 rounded-xl object-cover bg-slate-100 shrink-0 border border-slate-200 dark:border-slate-700"
                        />
                        <div>
                          <p className="font-bold text-slate-900 dark:text-white line-clamp-1">{c.title}</p>
                          <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">{c.description}</p>
                          <a
                            href={c.destination_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-indigo-600 hover:underline flex items-center gap-1 mt-0.5"
                          >
                            <span>Target Link</span>
                            <ExternalLink size={12} />
                          </a>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      <p className="font-bold text-slate-800 dark:text-slate-200">{c.advertiser_name}</p>
                      <p className="text-xs text-slate-400">{c.advertiser_email || 'No email'}</p>
                    </td>

                    <td className="py-3.5 px-4 capitalize font-medium text-slate-700 dark:text-slate-300">{c.placement}</td>

                    <td className="py-3.5 px-4">
                      <p className="font-bold text-slate-900 dark:text-white">
                        ₹{Number(c.spent_inr || 0).toFixed(2)}{' '}
                        <span className="text-slate-400 font-normal">/ ₹{c.budget_inr}</span>
                      </p>
                    </td>

                    <td className="py-3.5 px-4">
                      <p className="text-slate-800 dark:text-slate-200">
                        {Number(c.impressions_count || 0).toLocaleString()} views • {c.clicks_count ?? 0} clicks
                      </p>
                      <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">{c.ctr_percent ?? 0}% CTR</p>
                    </td>

                    <td className="py-3.5 px-4">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider ${
                          c.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : c.status === 'pending'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-300'
                              : c.status === 'paused'
                                ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
                                : c.status === 'rejected'
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {c.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(c.id, 'active')}
                              title="Approve Campaign"
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1 shadow-xs transition cursor-pointer"
                            >
                              <Check size={12} /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectingAd(c)}
                              title="Reject Campaign"
                              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs flex items-center gap-1 shadow-xs transition cursor-pointer"
                            >
                              <X size={12} /> Reject
                            </button>
                          </>
                        )}

                        {c.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(c.id, 'paused')}
                            title="Pause Campaign"
                            className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition cursor-pointer"
                          >
                            <Pause size={14} />
                          </button>
                        )}

                        {c.status === 'paused' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(c.id, 'active')}
                            title="Resume Campaign"
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition cursor-pointer"
                          >
                            <Play size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <AdminPagination
          page={page}
          pageSize={pageSize}
          totalItems={filteredCampaigns.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Reject Modal */}
      {rejectingAd && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800">
            <h3 className="agri-section-title text-slate-900 dark:text-white mb-2">Reject Campaign: {rejectingAd.title}</h3>
            <p className="text-sm text-slate-500 mb-4">
              Provide feedback explaining why this advertisement was rejected so the advertiser can rectify it.
            </p>

            <textarea
              rows={3}
              placeholder="e.g. Broken landing page link, or non-agricultural promotional product..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 dark:bg-slate-800 text-sm mb-4"
            />

            <div className="flex justify-end gap-2 text-sm">
              <button
                type="button"
                onClick={() => setRejectingAd(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => handleUpdateStatus(rejectingAd.id, 'rejected', rejectReason || 'Did not meet agricultural quality guidelines')}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold hover:bg-rose-700 flex items-center gap-1.5"
              >
                {actionLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminAdsManagement;
