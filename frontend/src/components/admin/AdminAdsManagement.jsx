import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Megaphone, Check, X, Pause, Play, ExternalLink, Loader2,
  Eye, BarChart3, Trash2, AlertTriangle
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

  const [rejectingAd, setRejectingAd] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const [inspectAd, setInspectAd] = useState(null);
  const [inspectStats, setInspectStats] = useState(null);
  const [inspectLoading, setInspectLoading] = useState(false);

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
        String(c.description || '').toLowerCase().includes(q) ||
        String(c.category || '').toLowerCase().includes(q)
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

  const handleDeleteCampaign = async (adId) => {
    try {
      await api.delete(`/ads/campaigns/${adId}`);
      toast.success('Campaign deleted');
      setCampaigns((prev) => prev.filter((c) => c.id !== adId));
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to delete campaign');
    }
  };

  const openInspect = async (campaign) => {
    setInspectAd(campaign);
    setInspectStats(null);
    setInspectLoading(true);
    try {
      const { data } = await api.get(`/ads/admin/${campaign.id}/stats`);
      setInspectStats(data);
    } catch {
      setInspectStats(null);
    } finally {
      setInspectLoading(false);
    }
  };

  if (!loading && errorInfo) {
    return <AdminModuleError errorInfo={errorInfo} onRetry={fetchData} />;
  }

  return (
    <div className="space-y-6">
      {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={fetchData} />}

      {/* Analytics KPI Ribbon */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs">
          <span className="agri-kpi-label text-[#64748B] dark:text-slate-400 block mb-1">Total Campaigns</span>
          <span className="agri-kpi-value text-[#0F172A] dark:text-white">{analytics?.total_campaigns ?? 0}</span>
        </div>

        <div
          className={`p-4 rounded-2xl border shadow-2xs ${
            (analytics?.pending_count || 0) > 0
              ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
              : 'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-800'
          }`}
        >
          <span className="text-sm font-medium text-amber-700 dark:text-amber-300 block mb-1">Pending Review</span>
          <span className="text-2xl font-bold tracking-tight text-amber-700 dark:text-amber-300 leading-8">{analytics?.pending_count ?? 0}</span>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs">
          <span className="text-sm font-medium text-[#047857] dark:text-emerald-400 block mb-1">Active Running</span>
          <span className="text-2xl font-bold tracking-tight text-[#047857] dark:text-emerald-400 leading-8">{analytics?.active_count ?? 0}</span>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs">
          <span className="agri-kpi-label text-[#64748B] dark:text-slate-400 block mb-1">Total Impressions</span>
          <span className="agri-kpi-value text-[#0F172A] dark:text-white">{(analytics?.total_impressions ?? 0).toLocaleString()}</span>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs">
          <span className="agri-kpi-label text-[#64748B] dark:text-slate-400 block mb-1">Average CTR</span>
          <span className="agri-kpi-value text-[#0F172A] dark:text-white">{analytics?.average_ctr_percent ?? 0}%</span>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs">
          <span className="agri-kpi-label text-[#64748B] dark:text-slate-400 block mb-1">Ad Revenue</span>
          <span className="agri-kpi-value text-[#0F172A] dark:text-white">₹{Number(analytics?.total_spent_inr ?? 0).toFixed(2)}</span>
        </div>
      </div>

      {/* Campaigns Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs overflow-hidden">
        <AdminDataToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search campaign, advertiser, or category..."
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
          <div className="py-16 text-center text-[#64748B]">
            <Megaphone className="w-10 h-10 mx-auto mb-2 opacity-30 text-[#047857]" />
            <p className="text-xs font-medium">No advertising campaigns match the current criteria.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] dark:bg-slate-800/60 text-[#64748B] dark:text-slate-400 border-b border-[#E2E8F0] dark:border-slate-800">
                <tr>
                  <th className="py-3.5 px-4 font-semibold">Ad Creative</th>
                  <th className="py-3.5 px-4 font-semibold">Advertiser</th>
                  <th className="py-3.5 px-4 font-semibold">Targeting &amp; Slot</th>
                  <th className="py-3.5 px-4 font-semibold">Budget / Spent</th>
                  <th className="py-3.5 px-4 font-semibold">Performance</th>
                  <th className="py-3.5 px-4 font-semibold">Status</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Moderation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {pagedCampaigns.map((c) => {
                  const pct = Math.min(100, (Number(c.spent_inr || 0) / Math.max(1, Number(c.budget_inr || 1))) * 100);
                  return (
                    <tr key={c.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40 transition">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={c.image_url}
                            alt={c.title}
                            onError={(e) => { e.target.style.display = 'none'; }}
                            className="w-11 h-11 rounded-xl object-cover bg-slate-100 shrink-0 border border-[#E2E8F0] dark:border-slate-700"
                          />
                          <div>
                            <p className="font-bold text-[#0F172A] dark:text-white line-clamp-1">{c.title}</p>
                            <p className="text-xs text-[#64748B] line-clamp-1 mt-0.5">{c.description}</p>
                            <a
                              href={c.destination_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-[#047857] hover:underline inline-flex items-center gap-1 mt-0.5"
                            >
                              <span>Target Link</span>
                              <ExternalLink size={12} />
                            </a>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="font-bold text-[#0F172A] dark:text-slate-200">{c.advertiser_name}</p>
                        <p className="text-xs text-[#64748B]">{c.advertiser_email || 'No email'}</p>
                        {(c.advertiser_active === false || c.advertiser_verified === false) && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-rose-600 font-semibold mt-0.5">
                            <AlertTriangle size={11} /> Restricted Account
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="capitalize font-medium text-[#0F172A] dark:text-slate-300">{c.placement} • {c.category || 'General'}</p>
                        {(c.target_crops?.length > 0 || c.target_states?.length > 0) && (
                          <p className="text-[11px] text-[#64748B] mt-0.5">
                            {[c.target_crops?.join(', '), c.target_states?.join(', ')].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="font-bold text-[#0F172A] dark:text-white">
                          ₹{Number(c.spent_inr || 0).toFixed(2)}{' '}
                          <span className="text-[#64748B] font-normal">/ ₹{c.budget_inr}</span>
                        </p>
                        <div className="w-20 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full mt-1 overflow-hidden">
                          <div className="h-full bg-[#047857]" style={{ width: `${pct}%` }} />
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="text-[#0F172A] dark:text-slate-200">
                          {Number(c.impressions_count || 0).toLocaleString()} views • {c.clicks_count ?? 0} clicks
                        </p>
                        <p className="text-xs font-bold text-[#047857] dark:text-emerald-400 mt-0.5">{c.ctr_percent ?? 0}% CTR</p>
                      </td>

                      <td className="py-3.5 px-4">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider ${
                            c.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : c.status === 'pending'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300'
                                : c.status === 'paused'
                                  ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                                  : c.status === 'rejected'
                                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                    : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {c.status}
                        </span>
                        {c.rejection_reason && (
                          <p className="text-[11px] text-rose-600 mt-0.5 max-w-[160px]">{c.rejection_reason}</p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openInspect(c)}
                            title="Preview & Telemetry"
                            aria-label={`Inspect ${c.title}`}
                            className="p-1.5 rounded-lg text-[#64748B] hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Eye size={14} />
                          </button>

                          {c.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleUpdateStatus(c.id, 'active')}
                                title="Approve Campaign"
                                className="px-2.5 py-1 rounded-lg bg-[#047857] hover:bg-emerald-800 text-white font-semibold text-xs flex items-center gap-1 cursor-pointer"
                              >
                                <Check size={12} /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectingAd(c)}
                                title="Reject Campaign"
                                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs flex items-center gap-1 cursor-pointer"
                              >
                                <X size={12} /> Reject
                              </button>
                            </>
                          )}

                          {c.status === 'active' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleUpdateStatus(c.id, 'paused')}
                                title="Pause Campaign"
                                className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                              >
                                <Pause size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectingAd(c)}
                                title="Take Down / Reject Campaign"
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                              >
                                <X size={14} />
                              </button>
                            </>
                          )}

                          {c.status === 'paused' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(c.id, 'active')}
                              title="Resume Campaign"
                              className="p-1.5 rounded-lg text-[#047857] hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                            >
                              <Play size={14} />
                            </button>
                          )}

                          {c.status === 'rejected' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(c.id, 'active')}
                              title="Re-approve Campaign"
                              className="px-2 py-1 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer"
                            >
                              Approve
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleDeleteCampaign(c.id)}
                            title="Delete Campaign"
                            aria-label={`Delete ${c.title}`}
                            className="p-1.5 rounded-lg text-[#64748B] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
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

      {/* Inspect / Preview & Stats Modal */}
      {inspectAd && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-[#E2E8F0] dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                <BarChart3 size={17} className="text-[#047857]" /> Creative Preview &amp; Telemetry
              </h3>
              <button type="button" onClick={() => setInspectAd(null)} className="text-[#64748B] cursor-pointer"><X size={18} /></button>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-700 border-l-4 border-l-amber-500 p-4 bg-[#F8FAFC] dark:bg-slate-800/40">
              <div className="flex items-center gap-2 mb-2">
                <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-amber-100 text-amber-800">Sponsored</span>
                <span className="text-xs text-[#64748B]">{inspectAd.advertiser_name}</span>
              </div>
              <img src={inspectAd.image_url} alt={inspectAd.title} onError={(e) => { e.target.style.display = 'none'; }} className="w-full h-36 object-cover rounded-lg mb-3" />
              <p className="font-bold text-sm">{inspectAd.title}</p>
              <p className="text-xs text-[#64748B] mt-0.5">{inspectAd.description}</p>
            </div>

            {inspectLoading ? (
              <div className="py-6 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#047857]" /></div>
            ) : inspectStats ? (
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800">
                  <p className="text-[#64748B]">Remaining</p>
                  <p className="font-bold text-[#047857]">₹{Number(inspectStats.remaining_budget_inr || 0).toFixed(2)}</p>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800">
                  <p className="text-[#64748B]">Today&apos;s Spend</p>
                  <p className="font-bold">₹{Number(inspectStats.today_spent_inr || 0).toFixed(2)}</p>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800">
                  <p className="text-[#64748B]">Placements</p>
                  <p className="font-bold">{(inspectStats.placement_breakdown || []).map((p) => `${p.placement}:${p.impressions}`).join(', ') || 'None yet'}</p>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectingAd && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#E2E8F0] dark:border-slate-800">
            <h3 className="agri-section-title text-[#0F172A] dark:text-white mb-2">Reject Campaign: {rejectingAd.title}</h3>
            <p className="text-sm text-[#64748B] mb-4">
              Provide feedback explaining why this advertisement was rejected so the advertiser can fix and resubmit.
            </p>

            <textarea
              rows={3}
              required
              placeholder="e.g. Broken landing page link, or misleading agricultural claim..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full p-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 dark:bg-slate-800 text-sm mb-4"
            />

            <div className="flex justify-end gap-2 text-sm">
              <button
                type="button"
                onClick={() => setRejectingAd(null)}
                className="px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 font-semibold text-[#64748B] dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => handleUpdateStatus(rejectingAd.id, 'rejected', rejectReason || 'Did not meet agricultural quality guidelines')}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold hover:bg-rose-700 flex items-center gap-1.5 cursor-pointer"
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
