import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSelector } from 'react-redux';
import {
  Megaphone, Plus, TrendingUp, Eye, MousePointerClick, IndianRupee,
  Pause, Play, Trash2, ExternalLink, X, Sparkles, Loader2, Edit3,
  Upload, Search, Download, BarChart3
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';
import ConfirmModal from '../components/ui/ConfirmModal';
import { exportRowsToCsv } from '../utils/adminHelpers';

const CATEGORIES = ['General', 'Seeds', 'Fertilizers', 'Crop Protection', 'Farm Equipment', 'Nursery & Saplings', 'Insurance & Credit'];
const STATUS_FILTERS = ['all', 'active', 'pending', 'paused', 'rejected', 'expired'];

function defaultFormState() {
  return {
    title: '',
    description: '',
    image_url: '',
    destination_url: '',
    call_to_action: 'Learn More',
    placement: 'all',
    category: 'General',
    target_crops_text: '',
    target_states_text: '',
    budget_inr: 500,
    daily_cap_inr: '',
    start_date: new Date().toISOString().split('T')[0],
    end_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
  };
}

const AdvertiserDashboard = () => {
  const { user } = useSelector((state) => state.auth);

  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [showModal, setShowModal] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState(null);
  const [form, setForm] = useState(() => defaultFormState());
  const [submitting, setSubmitting] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);

  const [previewAd, setPreviewAd] = useState(null);
  const [statsAd, setStatsAd] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [deleteId, setDeleteId] = useState(null);

  const fetchCampaigns = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/ads/my-campaigns');
      setCampaigns(Array.isArray(res.data) ? res.data : []);
    } catch {
      toast.error('Failed to load campaigns');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCampaigns();
  }, [fetchCampaigns]);

  const openCreateModal = () => {
    setEditingCampaign(null);
    setForm(defaultFormState());
    setShowModal(true);
  };

  const openEditModal = (c) => {
    setEditingCampaign(c);
    setForm({
      title: c.title || '',
      description: c.description || '',
      image_url: c.image_url || '',
      destination_url: c.destination_url || '',
      call_to_action: c.call_to_action || 'Learn More',
      placement: c.placement || 'all',
      category: c.category || 'General',
      target_crops_text: Array.isArray(c.target_crops) ? c.target_crops.join(', ') : '',
      target_states_text: Array.isArray(c.target_states) ? c.target_states.join(', ') : '',
      budget_inr: c.budget_inr ?? 500,
      daily_cap_inr: c.daily_cap_inr ?? '',
      start_date: c.start_date ? String(c.start_date).split('T')[0] : new Date().toISOString().split('T')[0],
      end_date: c.end_date ? String(c.end_date).split('T')[0] : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    });
    setShowModal(true);
  };

  const handleUploadCreative = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { data } = await api.post('/ads/upload-image', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (data?.url) {
        setForm((prev) => ({ ...prev, image_url: data.url }));
        toast.success('Banner creative uploaded');
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Creative upload failed');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveCampaign = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.destination_url.trim() || !form.image_url.trim()) {
      toast.error('Please fill in campaign title, creative image URL, and destination URL');
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        image_url: form.image_url.trim(),
        destination_url: form.destination_url.trim(),
        call_to_action: form.call_to_action.trim() || 'Learn More',
        placement: form.placement,
        category: form.category || 'General',
        target_crops: form.target_crops_text.split(',').map((s) => s.trim()).filter(Boolean),
        target_states: form.target_states_text.split(',').map((s) => s.trim()).filter(Boolean),
        budget_inr: Number(form.budget_inr),
        daily_cap_inr: form.daily_cap_inr ? Number(form.daily_cap_inr) : (editingCampaign ? 0 : null),
        start_date: new Date(form.start_date).toISOString(),
        end_date: new Date(form.end_date).toISOString(),
      };

      if (editingCampaign) {
        await api.put(`/ads/campaigns/${editingCampaign.id}`, payload);
        toast.success('Campaign updated and submitted for admin review');
      } else {
        await api.post('/ads/campaigns', payload);
        toast.success('Campaign submitted for admin approval');
      }
      setShowModal(false);
      await fetchCampaigns();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save campaign');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePause = async (campaign) => {
    try {
      if (campaign.status === 'active') {
        await api.patch(`/ads/campaigns/${campaign.id}/pause`);
        toast.info('Campaign paused');
      } else if (campaign.status === 'paused') {
        await api.patch(`/ads/campaigns/${campaign.id}/resume`);
        toast.success('Campaign resumed');
      }
      fetchCampaigns();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update status');
    }
  };

  const executeDelete = async () => {
    if (!deleteId) return;
    try {
      await api.delete(`/ads/campaigns/${deleteId}`);
      toast.success('Campaign removed');
      setCampaigns((prev) => prev.filter((c) => c.id !== deleteId));
    } catch {
      toast.error('Failed to delete campaign');
    } finally {
      setDeleteId(null);
    }
  };

  const openCampaignStats = async (campaign) => {
    setStatsLoading(true);
    setStatsAd({ ad_id: campaign.id, title: campaign.title, daily_series: [], placement_breakdown: [] });
    try {
      const { data } = await api.get(`/ads/campaigns/${campaign.id}/stats`);
      setStatsAd(data);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load campaign analytics');
      setStatsAd(null);
    } finally {
      setStatsLoading(false);
    }
  };

  const filteredCampaigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (statusFilter !== 'all' && String(c.status || '').toLowerCase() !== statusFilter) return false;
      if (!q) return true;
      return (
        String(c.title || '').toLowerCase().includes(q) ||
        String(c.description || '').toLowerCase().includes(q) ||
        String(c.category || '').toLowerCase().includes(q) ||
        (Array.isArray(c.target_crops) && c.target_crops.some((crop) => crop.toLowerCase().includes(q)))
      );
    });
  }, [campaigns, search, statusFilter]);

  const totalImpressions = campaigns.reduce((acc, c) => acc + (c.impressions_count || 0), 0);
  const totalClicks = campaigns.reduce((acc, c) => acc + (c.clicks_count || 0), 0);
  const totalSpent = campaigns.reduce((acc, c) => acc + (c.spent_inr || 0), 0);
  const overallCtr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : '0.00';
  const activeCount = campaigns.filter((c) => c.status === 'active').length;

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 space-y-6">
      <ConfirmModal
        isOpen={Boolean(deleteId)}
        title="Delete Campaign"
        message="Permanently delete this advertising campaign and stop future ad delivery?"
        onConfirm={executeDelete}
        onClose={() => setDeleteId(null)}
      />

      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="agri-page-title text-[#0F172A] dark:text-white flex items-center gap-3">
            <Megaphone className="w-7 h-7 text-[#047857] shrink-0" />
            Advertiser Portal
          </h1>
          <p className="agri-page-subtitle text-[#64748B] dark:text-slate-400 mt-1">
            Promote verified agricultural seeds, tools, and crop services to eligible free-tier accounts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportRowsToCsv('my-ad-campaigns', filteredCampaigns)}
            disabled={filteredCampaigns.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-slate-200 disabled:opacity-50 cursor-pointer"
          >
            <Download size={15} /> Export CSV
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus size={16} /> Create Campaign
          </button>
        </div>
      </div>

      {/* KPI Metrics Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="agri-kpi-label text-[#64748B] dark:text-slate-400">Active Campaigns</span>
            <Sparkles size={16} className="text-[#047857]" />
          </div>
          <p className="agri-kpi-value text-[#0F172A] dark:text-white">{activeCount}</p>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="agri-kpi-label text-[#64748B] dark:text-slate-400">Total Impressions</span>
            <Eye size={16} className="text-blue-600" />
          </div>
          <p className="agri-kpi-value text-[#0F172A] dark:text-white">{totalImpressions.toLocaleString()}</p>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="agri-kpi-label text-[#64748B] dark:text-slate-400">Total Clicks</span>
            <MousePointerClick size={16} className="text-teal-600" />
          </div>
          <p className="agri-kpi-value text-[#0F172A] dark:text-white">{totalClicks.toLocaleString()}</p>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="agri-kpi-label text-[#64748B] dark:text-slate-400">Average CTR</span>
            <TrendingUp size={16} className="text-indigo-600" />
          </div>
          <p className="agri-kpi-value text-[#0F172A] dark:text-white">{overallCtr}%</p>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between mb-2">
            <span className="agri-kpi-label text-[#64748B] dark:text-slate-400">Total Spend</span>
            <IndianRupee size={16} className="text-amber-600" />
          </div>
          <p className="agri-kpi-value text-[#0F172A] dark:text-white">₹{totalSpent.toFixed(2)}</p>
        </div>
      </div>

      {/* Campaigns Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition cursor-pointer ${
                  statusFilter === st
                    ? 'bg-[#047857] text-white'
                    : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#64748B] dark:text-slate-300 hover:text-[#0F172A]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <div className="relative min-w-[220px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search campaigns, category, or crops..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-xs"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center items-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-[#047857]" />
          </div>
        ) : filteredCampaigns.length === 0 ? (
          <div className="py-16 text-center text-[#64748B] dark:text-slate-400">
            <Megaphone className="w-12 h-12 mx-auto mb-3 opacity-30 text-[#047857]" />
            <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
              {campaigns.length === 0 ? 'No advertising campaigns created yet.' : 'No campaigns match your search or status filter.'}
            </p>
            <p className="text-xs mt-1">
              Click &quot;Create Campaign&quot; to submit a sponsored agricultural ad for review.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] dark:bg-slate-800/70 text-[#64748B] dark:text-slate-400 border-b border-[#E2E8F0] dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-semibold">Campaign</th>
                  <th className="py-3 px-4 font-semibold">Placement &amp; Targeting</th>
                  <th className="py-3 px-4 font-semibold">Budget &amp; Spend</th>
                  <th className="py-3 px-4 font-semibold">Impressions</th>
                  <th className="py-3 px-4 font-semibold">Clicks &amp; CTR</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {filteredCampaigns.map((c) => {
                  const spendPercent = Math.min(100, (c.spent_inr / (c.budget_inr || 1)) * 100);
                  return (
                    <tr key={c.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/50 transition">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={c.image_url}
                            alt={c.title}
                            onError={(e) => { e.target.style.display = 'none'; }}
                            className="w-11 h-11 rounded-lg object-cover bg-slate-100 shrink-0 border border-[#E2E8F0] dark:border-slate-700"
                          />
                          <div>
                            <p className="font-bold text-[#0F172A] dark:text-white line-clamp-1">{c.title}</p>
                            <p className="text-xs text-[#64748B] dark:text-slate-400 line-clamp-1 mt-0.5">{c.description}</p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="capitalize font-semibold text-[#0F172A] dark:text-slate-200">{c.placement} • {c.category || 'General'}</p>
                        {(c.target_crops?.length > 0 || c.target_states?.length > 0) && (
                          <p className="text-[11px] text-[#64748B] mt-0.5">
                            {[c.target_crops?.join(', '), c.target_states?.join(', ')].filter(Boolean).join(' | ')}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="font-bold text-[#0F172A] dark:text-white">
                          ₹{Number(c.spent_inr || 0).toFixed(2)} <span className="text-[#64748B] font-normal">/ ₹{c.budget_inr}</span>
                        </p>
                        {c.daily_cap_inr && (
                          <p className="text-[11px] text-[#64748B]">Daily cap: ₹{c.daily_cap_inr}</p>
                        )}
                        <div className="w-24 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full mt-1 overflow-hidden">
                          <div className="h-full bg-[#047857] rounded-full" style={{ width: `${spendPercent}%` }} />
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-medium text-[#0F172A] dark:text-slate-200">
                        {Number(c.impressions_count || 0).toLocaleString()}
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="font-medium text-[#0F172A] dark:text-slate-200">{Number(c.clicks_count || 0).toLocaleString()} clicks</p>
                        <p className="font-bold text-[#047857] dark:text-emerald-400">{c.ctr_percent ?? 0}% CTR</p>
                      </td>

                      <td className="py-3.5 px-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider ${
                          c.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : c.status === 'pending'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : c.status === 'paused'
                                ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                                : c.status === 'rejected'
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}>
                          {c.status}
                        </span>
                        {c.rejection_reason && (
                          <p className="text-[11px] text-rose-600 mt-0.5 max-w-[180px]" title={c.rejection_reason}>
                            {c.rejection_reason}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {(c.status === 'active' || c.status === 'paused') && (
                            <button
                              type="button"
                              onClick={() => handleTogglePause(c)}
                              title={c.status === 'active' ? 'Pause Campaign' : 'Resume Campaign'}
                              className="p-1.5 rounded-lg text-[#64748B] hover:text-[#047857] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {c.status === 'active' ? <Pause size={14} /> : <Play size={14} />}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            title="Edit Campaign"
                            aria-label={`Edit ${c.title}`}
                            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#047857] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openCampaignStats(c)}
                            title="View 14-Day Telemetry"
                            aria-label={`Analytics ${c.title}`}
                            className="p-1.5 rounded-lg text-[#64748B] hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <BarChart3 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewAd(c)}
                            title="Preview Ad"
                            aria-label={`Preview ${c.title}`}
                            className="p-1.5 rounded-lg text-[#64748B] hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteId(c.id)}
                            title="Delete Campaign"
                            aria-label={`Delete ${c.title}`}
                            className="p-1.5 rounded-lg text-[#64748B] hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
      </div>

      {/* Create / Edit Campaign Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-[#E2E8F0] dark:border-slate-800 my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-[#E2E8F0] dark:border-slate-800">
              <h3 className="text-lg font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                <Megaphone size={18} className="text-[#047857]" />
                {editingCampaign ? 'Edit & Resubmit Campaign' : 'Submit New Advertisement'}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="text-[#64748B] hover:text-[#0F172A] dark:hover:text-white cursor-pointer">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveCampaign} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Campaign Title *</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    placeholder="e.g. Bio-NPK Organic Growth Booster 1L"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  >
                    {CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Description *</label>
                <textarea
                  required
                  minLength={10}
                  rows={2}
                  placeholder="Clear, verifiable value proposition for farmers..."
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Creative Banner Image URL or Upload *</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      placeholder="https://example.com/ad-banner.jpg"
                      value={form.image_url}
                      onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                      className="flex-1 px-3 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                    />
                    <label className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 font-semibold cursor-pointer hover:border-[#047857]">
                      <Upload size={14} /> {uploadingImg ? '...' : 'Upload'}
                      <input type="file" accept="image/*" className="hidden" onChange={handleUploadCreative} />
                    </label>
                  </div>
                </div>

                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Destination URL *</label>
                  <input
                    type="text"
                    required
                    placeholder="https://yourstore.com/product or /marketplace/product/123"
                    value={form.destination_url}
                    onChange={(e) => setForm({ ...form, destination_url: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Target Crops (comma-separated, optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Tomato, Paddy, Ragi"
                    value={form.target_crops_text}
                    onChange={(e) => setForm({ ...form, target_crops_text: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Target States (comma-separated, optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Karnataka, Maharashtra"
                    value={form.target_states_text}
                    onChange={(e) => setForm({ ...form, target_states_text: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">CTA Label</label>
                  <input
                    type="text"
                    value={form.call_to_action}
                    onChange={(e) => setForm({ ...form, call_to_action: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Placement</label>
                  <select
                    value={form.placement}
                    onChange={(e) => setForm({ ...form, placement: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  >
                    <option value="all">All Placements</option>
                    <option value="dashboard">Farmer Dashboard</option>
                    <option value="marketplace">Marketplace</option>
                    <option value="prices">Mandi Prices</option>
                    <option value="pdp">Product Detail Pages</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Total Budget (₹) *</label>
                  <input
                    type="number"
                    min={50}
                    step={50}
                    required
                    value={form.budget_inr}
                    onChange={(e) => setForm({ ...form, budget_inr: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Daily Cap (₹)</label>
                  <input
                    type="number"
                    min={10}
                    step={10}
                    placeholder="Optional"
                    value={form.daily_cap_inr}
                    onChange={(e) => setForm({ ...form, daily_cap_inr: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">Start Date *</label>
                  <input
                    type="date"
                    required
                    value={form.start_date}
                    onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-[#0F172A] dark:text-slate-200">End Date *</label>
                  <input
                    type="date"
                    required
                    value={form.end_date}
                    onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                  />
                </div>
              </div>

              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-xl text-xs text-[#047857] dark:text-emerald-300 leading-relaxed">
                Billing: ₹20 CPM (₹0.02/impression) and ₹2 CPC per unique debounced click. Campaigns enter admin review before delivery and remain hidden from premium subscribers.
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-[#E2E8F0] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 font-semibold text-[#64748B] dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : editingCampaign ? 'Save & Resubmit' : 'Submit for Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Live Preview Modal */}
      {previewAd && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#E2E8F0] dark:border-slate-800">
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-bold text-[#64748B] uppercase">Live Farmer Preview</span>
              <button type="button" onClick={() => setPreviewAd(null)} className="text-[#64748B] hover:text-[#0F172A] cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="rounded-2xl border border-[#E2E8F0] dark:border-slate-700 border-l-4 border-l-amber-500 p-4 bg-[#F8FAFC] dark:bg-slate-800/50">
              <div className="flex items-center gap-1.5 mb-2">
                <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-amber-100 text-amber-800 border border-amber-200">
                  Sponsored
                </span>
                <span className="text-xs text-[#64748B]">{previewAd.advertiser_name || user?.name}</span>
              </div>
              <img
                src={previewAd.image_url}
                alt={previewAd.title}
                onError={(e) => { e.target.style.display = 'none'; }}
                className="w-full h-36 object-cover rounded-xl mb-3 border border-[#E2E8F0] bg-white"
              />
              <h4 className="text-sm font-bold text-[#0F172A] dark:text-white leading-tight mb-1">{previewAd.title}</h4>
              <p className="text-xs text-[#64748B] dark:text-slate-300 mb-3">{previewAd.description}</p>
              <button type="button" className="w-full py-2 rounded-xl bg-[#047857] text-white text-xs font-bold flex items-center justify-center gap-1">
                <span>{previewAd.call_to_action || 'Learn More'}</span>
                <ExternalLink size={12} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Campaign Telemetry Modal */}
      {statsAd && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-[#E2E8F0] dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F172A] dark:text-white">Campaign Telemetry — {statsAd.title}</h3>
              <button type="button" onClick={() => setStatsAd(null)} className="text-[#64748B] cursor-pointer"><X size={18} /></button>
            </div>
            {statsLoading ? (
              <div className="py-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-[#047857]" /></div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-800">
                    <p className="text-[11px] text-[#64748B]">Remaining Budget</p>
                    <p className="font-bold text-sm text-[#047857]">₹{Number(statsAd.remaining_budget_inr || 0).toFixed(2)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-800">
                    <p className="text-[11px] text-[#64748B]">Today&apos;s Spend</p>
                    <p className="font-bold text-sm">₹{Number(statsAd.today_spent_inr || 0).toFixed(2)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-800">
                    <p className="text-[11px] text-[#64748B]">CTR</p>
                    <p className="font-bold text-sm text-indigo-600">{statsAd.ctr_percent ?? 0}%</p>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase text-[#64748B] mb-2">Placement Breakdown</h4>
                  {(statsAd.placement_breakdown || []).length === 0 ? (
                    <p className="text-xs text-[#64748B]">No placement events recorded yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {statsAd.placement_breakdown.map((row) => (
                        <div key={row.placement} className="flex justify-between text-xs p-2 rounded-lg bg-[#F8FAFC] dark:bg-slate-800">
                          <span className="capitalize font-semibold">{row.placement}</span>
                          <span>{row.impressions} views · {row.clicks} clicks</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase text-[#64748B] mb-2">Daily Breakdown (Last 14 Days)</h4>
                  {(statsAd.daily_series || []).length === 0 ? (
                    <p className="text-xs text-[#64748B]">No impression or click activity recorded in the last 14 days.</p>
                  ) : (
                    <div className="max-h-40 overflow-y-auto space-y-1.5">
                      {statsAd.daily_series.map((d) => (
                        <div key={d.date} className="flex justify-between text-xs p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-800">
                          <span className="font-medium">{d.date}</span>
                          <span>{d.impressions} views · {d.clicks} clicks · ₹{Number(d.spent_inr || 0).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AdvertiserDashboard;
