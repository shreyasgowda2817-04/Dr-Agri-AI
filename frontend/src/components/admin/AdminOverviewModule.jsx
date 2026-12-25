import { useState, useMemo, useRef } from 'react';
import {
  Users, ShoppingBag, IndianRupee, Activity, Cpu, Server, RefreshCw, Download, Upload,
  RotateCcw, CheckCircle2, ArrowUpRight, AlertTriangle, Calendar, Clock, ShieldCheck, Mail, Send
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  AreaChart, Area, PieChart, Pie, Cell
} from 'recharts';
import { AdminDataToolbar, AdminModuleError, AdminPagination, AdminSkeletonRows } from './AdminSharedUI';
import { exportRowsToCsv } from '../../utils/adminHelpers';

const CHART_COLORS = ['#047857', '#0F766E', '#0284C7', '#D97706', '#6366F1', '#DC2626'];

const STATUS_BADGE = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'completed' || s === 'delivered' || s === 'paid') {
    return 'bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
  }
  if (s === 'cancelled' || s === 'refunded' || s === 'failed') {
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
  }
  return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
};

/**
 * Renders:
 * - 'overview': Clean SaaS Dashboard (4 primary clickable KPIs + Revenue & User Growth charts + Recent Orders + Pending Approvals + Recent Activities + System Health)
 * - 'analytics': System -> API Monitoring (AI usage, Gemini health + cooldown reset, disease breakdown, role distribution)
 * - 'error-logs': System -> Error Logs (dedicated filterable HTTP/runtime error log table)
 */
const AdminOverviewModule = ({
  mode = 'overview',
  analytics,
  errorLogs = [],
  aiHealth,
  emailHealth,
  loading,
  errorInfo,
  dateRange = 'all',
  onDateRangeChange,
  autoRefresh,
  onToggleAutoRefresh,
  onRefresh,
  onNavigateTab,
  onResetAiHealth,
  onSendTestEmail,
  onResolveError,
  onSyncMarketData,
  onImportMarketCsv,
}) => {
  const [errorSearch, setErrorSearch] = useState('');
  const [errorStatusFilter, setErrorStatusFilter] = useState('all');
  const [errorPage, setErrorPage] = useState(1);
  const [errorPageSize, setErrorPageSize] = useState(10);
  const [syncingMarket, setSyncingMarket] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);
  const [testEmailTarget, setTestEmailTarget] = useState('');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const csvInputRef = useRef(null);

  const handleSendTestEmailClick = async (e) => {
    e.preventDefault();
    if (!onSendTestEmail || sendingTestEmail) return;
    setSendingTestEmail(true);
    try {
      await onSendTestEmail(testEmailTarget.trim());
    } finally {
      setSendingTestEmail(false);
    }
  };

  const agmarknet = analytics?.agmarknet_monitoring || {
    data_gov_api_configured: Boolean(analytics?.system_health?.data_gov_api_configured),
    counts: {},
  };

  const handleTriggerMarketSync = async () => {
    if (!onSyncMarketData || syncingMarket) return;
    setSyncingMarket(true);
    try {
      await onSyncMarketData();
    } finally {
      setSyncingMarket(false);
    }
  };

  const handleCsvFileSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !onImportMarketCsv || importingCsv) return;
    setImportingCsv(true);
    try {
      await onImportMarketCsv(file);
    } finally {
      setImportingCsv(false);
      e.target.value = '';
    }
  };

  // Strictly 4 primary KPI cards for Dashboard Overview (Section 4 specification)
  const primaryKpis = useMemo(() => {
    const a = analytics || {};
    return [
      {
        label: 'Total Users',
        value: a.total_users ?? 0,
        hint: `${a.active_farmers ?? 0} active farmers`,
        icon: Users,
        tab: 'farmers',
      },
      {
        label: 'Total Orders',
        value: a.orders_total ?? 0,
        hint: `${a.active_subscriptions ?? 0} active subscriptions`,
        icon: ShoppingBag,
        tab: 'orders',
      },
      {
        label: 'Total Revenue',
        value: `₹${Number(a.orders_revenue_inr ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        hint: a.revenue_breakdown
          ? `Collected ₹${Number(a.revenue_breakdown.collected_payments_inr ?? 0).toLocaleString('en-IN')} • Sub ₹${Number(a.revenue_breakdown.subscription_revenue_inr ?? 0).toLocaleString('en-IN')}`
          : 'Collected marketplace orders',
        icon: IndianRupee,
        tab: 'payments',
      },
      {
        label: 'Disease Scans',
        value: a.total_scans ?? 0,
        hint: `${a.uncertain_scans ?? 0} uncertain flagged`,
        icon: Activity,
        tab: 'disease-scans',
      },
    ];
  }, [analytics]);

  const filteredErrors = useMemo(() => {
    const q = errorSearch.trim().toLowerCase();
    return errorLogs.filter((item) => {
      if (errorStatusFilter === 'open' && item.resolved) return false;
      if (errorStatusFilter === 'resolved' && !item.resolved) return false;
      if (!q) return true;
      return (
        String(item.path || '').toLowerCase().includes(q) ||
        String(item.method || '').toLowerCase().includes(q) ||
        String(item.error || '').toLowerCase().includes(q)
      );
    });
  }, [errorLogs, errorSearch, errorStatusFilter]);

  const pagedErrors = useMemo(() => {
    const start = (errorPage - 1) * errorPageSize;
    return filteredErrors.slice(start, start + errorPageSize);
  }, [filteredErrors, errorPage, errorPageSize]);

  if (loading && !analytics && mode !== 'error-logs') {
    return <AdminSkeletonRows rows={6} />;
  }

  if (errorInfo && !analytics && mode !== 'error-logs') {
    return <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />;
  }

  const charts = analytics?.charts || {};
  const revenueSeries = Array.isArray(charts.revenue_by_day) ? charts.revenue_by_day : [];
  const userGrowthSeries = Array.isArray(charts.user_growth_by_day) ? charts.user_growth_by_day : [];
  const roleSeries = Array.isArray(charts.users_by_role) ? charts.users_by_role : [];
  const diseaseSeries = Array.isArray(charts.scans_by_disease) ? charts.scans_by_disease : [];
  const recentOrders = Array.isArray(analytics?.recent_orders) ? analytics.recent_orders : [];
  const pendingApprovals = Array.isArray(analytics?.pending_approvals) ? analytics.pending_approvals : [];
  const recentActivities = Array.isArray(analytics?.recent_activities) ? analytics.recent_activities : [];
  const sysHealth = analytics?.system_health || {};
  const modelMap = aiHealth?.diagnostics?.models || analytics?.ai_diagnostics?.models || {};

  if (mode === 'error-logs') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="agri-page-title text-[#0F172A] dark:text-white">
              Error Logs
            </h1>
            <p className="agri-page-subtitle text-[#64748B] dark:text-slate-400 mt-1">
              HTTP and runtime error incidents captured by backend monitoring
            </p>
          </div>
        </div>

        {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden shadow-2xs">
          <div className="px-4 sm:px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white flex items-center gap-2">
              <Server size={18} className="text-rose-600" /> Recorded Incidents ({filteredErrors.length})
            </h2>
          </div>

          <AdminDataToolbar
            searchValue={errorSearch}
            onSearchChange={(val) => {
              setErrorSearch(val);
              setErrorPage(1);
            }}
            searchPlaceholder="Filter by endpoint path, method, or exception..."
            filters={[
              {
                key: 'status',
                label: 'Filter error status',
                value: errorStatusFilter,
                onChange: (val) => {
                  setErrorStatusFilter(val);
                  setErrorPage(1);
                },
                options: [
                  { value: 'all', label: 'All Incidents' },
                  { value: 'open', label: 'Unresolved' },
                  { value: 'resolved', label: 'Resolved' },
                ],
              },
            ]}
            onRefresh={onRefresh}
            onExport={() => exportRowsToCsv('backend-error-logs', filteredErrors)}
            exportDisabled={filteredErrors.length === 0}
          />

          {loading ? (
            <AdminSkeletonRows rows={5} />
          ) : pagedErrors.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#64748B] dark:text-slate-400">
              No backend error logs match the current filter.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {pagedErrors.map((errItem) => {
                const eid = errItem.id || errItem._id;
                return (
                  <div key={eid} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40 transition">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-semibold tabular-nums">
                          {errItem.method} {errItem.path} ({errItem.status_code})
                        </span>
                        {errItem.resolved ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950 text-[#047857] dark:text-emerald-300 text-xs font-semibold">
                            <CheckCircle2 size={13} /> Resolved
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-xs font-semibold">
                            <AlertTriangle size={13} /> Active
                          </span>
                        )}
                        <span className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                          {errItem.timestamp ? new Date(errItem.timestamp).toLocaleString() : ''}
                        </span>
                      </div>
                      <p className="text-sm text-[#0F172A] dark:text-slate-200 mt-1.5 break-all leading-relaxed">{errItem.error}</p>
                    </div>

                    {!errItem.resolved && onResolveError && (
                      <button
                        type="button"
                        onClick={() => onResolveError(eid)}
                        className="px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-emerald-800 text-white text-sm font-semibold shrink-0 cursor-pointer transition"
                      >
                        Mark Resolved
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <AdminPagination
            page={errorPage}
            pageSize={errorPageSize}
            totalItems={filteredErrors.length}
            onPageChange={setErrorPage}
            onPageSizeChange={setErrorPageSize}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

      {/* Compact SaaS Dashboard Header (Matched Farmer Dashboard Typography Scale) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="agri-page-title text-[#0F172A] dark:text-white">
            {mode === 'overview' ? 'Dashboard' : 'API Monitoring'}
          </h1>
          <p className="agri-page-subtitle text-[#64748B] dark:text-slate-400 mt-1">
            {mode === 'overview'
              ? 'Live platform activity, order revenue, and operational queues'
              : 'Gemini inference diagnostics, runtime model status, and crop disease metrics'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'overview' && onDateRangeChange && (
            <div className="relative inline-flex items-center">
              <Calendar size={15} className="absolute left-3 text-[#64748B] pointer-events-none" />
              <select
                aria-label="Date range filter"
                value={dateRange}
                onChange={(e) => onDateRangeChange(e.target.value)}
                className="pl-9 pr-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-[#0F172A] dark:text-slate-200 focus:ring-2 focus:ring-[#047857]/30 focus:border-[#047857] outline-none cursor-pointer"
              >
                <option value="all">All Time</option>
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
              </select>
            </div>
          )}

          {mode === 'analytics' && onToggleAutoRefresh && (
            <button
              type="button"
              onClick={onToggleAutoRefresh}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition cursor-pointer ${
                autoRefresh
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-[#047857] dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-white dark:bg-slate-900 text-[#64748B] dark:text-slate-300 border-[#E2E8F0] dark:border-slate-700'
              }`}
            >
              Auto-Refresh: {autoRefresh ? 'ON' : 'OFF'}
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[#0F172A] dark:text-slate-200 text-sm font-medium transition cursor-pointer"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin text-[#047857]' : ''} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() =>
              exportRowsToCsv(
                'admin-dashboard-metrics',
                primaryKpis.map((k) => ({ metric: k.label, value: k.value, notes: k.hint })),
                [
                  { key: 'metric', label: 'Metric' },
                  { key: 'value', label: 'Value' },
                  { key: 'notes', label: 'Notes' },
                ]
              )
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#047857] hover:bg-emerald-800 text-white text-sm font-semibold transition cursor-pointer"
          >
            <Download size={15} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {mode === 'overview' ? (
        <>
          {/* Strictly Four Primary Clickable KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {primaryKpis.map((kpi) => {
              const Icon = kpi.icon;
              return (
                <button
                  key={kpi.label}
                  type="button"
                  onClick={() => onNavigateTab?.(kpi.tab)}
                  className="text-left bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 hover:border-[#047857] dark:hover:border-emerald-600 transition-colors duration-150 group cursor-pointer shadow-2xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="agri-kpi-label text-[#64748B] dark:text-slate-400">
                      {kpi.label}
                    </span>
                    <div className="w-9 h-9 rounded-lg bg-[#047857]/10 text-[#047857] dark:bg-emerald-500/15 dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <Icon size={18} />
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 mt-2.5">
                    <p className="agri-kpi-value text-[#0F172A] dark:text-white">
                      {kpi.value}
                    </p>
                    <ArrowUpRight size={16} className="text-[#64748B] group-hover:text-[#047857] transition shrink-0" />
                  </div>
                  <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 mt-1.5 leading-snug">{kpi.hint}</p>
                </button>
              );
            })}
          </div>

          {/* Analytics Charts Row: Revenue Area + User Growth */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-2xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="agri-section-title text-[#0F172A] dark:text-white">Revenue Analytics</h2>
                  <p className="text-sm text-[#64748B] dark:text-slate-400 mt-0.5">Daily completed order volume (INR)</p>
                </div>
              </div>
              {revenueSeries.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-sm text-[#64748B] dark:text-slate-400 border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-lg">
                  No completed order revenue recorded in this period.
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={revenueSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.6} />
                      <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748B' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#64748B' }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="revenue" stroke="#047857" fill="#047857" fillOpacity={0.14} strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-2xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="agri-section-title text-[#0F172A] dark:text-white">User Growth</h2>
                  <p className="text-sm text-[#64748B] dark:text-slate-400 mt-0.5">New account registrations by date</p>
                </div>
              </div>
              {userGrowthSeries.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-sm text-[#64748B] dark:text-slate-400 border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-lg">
                  No dated registration records in this period.
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={userGrowthSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.6} />
                      <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748B' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#64748B' }} allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="users" fill="#047857" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Recent Orders + Pending Approvals */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
                <h2 className="agri-section-title text-[#0F172A] dark:text-white">Recent Orders</h2>
                <button
                  type="button"
                  onClick={() => onNavigateTab?.('orders')}
                  className="text-xs sm:text-sm font-bold text-[#047857] hover:underline cursor-pointer"
                >
                  View all orders
                </button>
              </div>
              {recentOrders.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#64748B]">No recent marketplace orders recorded.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="bg-[#F8FAFC] dark:bg-slate-800/50 border-b border-[#E2E8F0] dark:border-slate-800 text-xs uppercase tracking-wider text-[#64748B]">
                        <th className="px-4 py-3 font-bold">Order</th>
                        <th className="px-4 py-3 font-bold">Customer</th>
                        <th className="px-4 py-3 font-bold">Amount</th>
                        <th className="px-4 py-3 font-bold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {recentOrders.map((ord) => (
                        <tr
                          key={ord.id || ord.order_ref}
                          onClick={() => onNavigateTab?.('orders')}
                          className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40 cursor-pointer transition"
                        >
                          <td className="px-4 py-3.5 font-bold text-[#0F172A] dark:text-white tabular-nums">
                            {ord.order_ref}
                          </td>
                          <td className="px-4 py-3.5 text-[#64748B] dark:text-slate-300">{ord.buyer_name}</td>
                          <td className="px-4 py-3.5 font-semibold text-[#0F172A] dark:text-white tabular-nums">
                            ₹{Number(ord.total_amount || 0).toFixed(2)}
                          </td>
                          <td className="px-4 py-3.5">
                            <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border ${STATUS_BADGE(ord.status)}`}>
                              {ord.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden shadow-2xs flex flex-col">
              <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
                <h2 className="agri-section-title text-[#0F172A] dark:text-white">Pending Approvals</h2>
                <span className="text-sm font-semibold text-[#64748B]">{pendingApprovals.length}</span>
              </div>
              {pendingApprovals.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#64748B] flex-1 flex items-center justify-center">
                  All moderation and verification queues are clear.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 max-h-80 overflow-y-auto">
                  {pendingApprovals.map((item) => (
                    <button
                      key={`${item.type}-${item.id}`}
                      type="button"
                      onClick={() => onNavigateTab?.(item.tab || 'overview')}
                      className="w-full text-left px-4 py-3.5 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40 flex items-start justify-between gap-2 transition cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F172A] dark:text-white break-words leading-snug">{item.title}</p>
                        <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">{item.subtitle}</p>
                      </div>
                      <ArrowUpRight size={15} className="text-[#64748B] shrink-0 mt-0.5" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent Activities + System Health Indicators */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
                <h2 className="agri-section-title text-[#0F172A] dark:text-white">Recent Activities</h2>
                <button
                  type="button"
                  onClick={() => onNavigateTab?.('audit')}
                  className="text-xs sm:text-sm font-bold text-[#047857] hover:underline cursor-pointer"
                >
                  Audit ledger
                </button>
              </div>
              {recentActivities.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#64748B]">No recent administrative actions logged.</div>
              ) : (
                <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {recentActivities.map((act) => (
                    <div key={act.id} className="px-4 py-3.5 flex items-center justify-between gap-3 text-sm">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Clock size={15} className="text-[#64748B] shrink-0 mt-1" />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0F172A] dark:text-white">{act.action}</p>
                          <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                            {act.admin_email} • {act.target_type}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs text-[#64748B] tabular-nums shrink-0">
                        {act.created_at ? new Date(act.created_at).toLocaleDateString() : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-2xs space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="agri-section-title text-[#0F172A] dark:text-white">System Health Indicators</h2>
                <button
                  type="button"
                  onClick={() => onNavigateTab?.('analytics')}
                  className="text-xs sm:text-sm font-bold text-[#047857] hover:underline cursor-pointer"
                >
                  API Monitoring
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="p-4 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/40 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-medium text-[#64748B]">MongoDB</p>
                    <p className="font-bold text-[#0F172A] dark:text-white mt-0.5 capitalize">
                      {sysHealth.database || 'connected'}
                    </p>
                  </div>
                  <ShieldCheck size={20} className="text-[#047857]" />
                </div>

                <div className="p-4 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/40 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-medium text-[#64748B]">Gemini AI Service</p>
                    <p className="font-bold text-[#0F172A] dark:text-white mt-0.5">
                      {sysHealth.gemini_configured ? 'Configured' : 'Key Missing'}
                    </p>
                  </div>
                  <Cpu size={20} className={sysHealth.gemini_configured ? 'text-[#047857]' : 'text-amber-600'} />
                </div>

                <button
                  type="button"
                  onClick={() => onNavigateTab?.('analytics')}
                  className="text-left p-4 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/40 hover:border-[#047857] transition cursor-pointer flex items-center justify-between"
                >
                  <div>
                    <p className="text-xs font-medium text-[#64748B]">Agmarknet API</p>
                    <p className="font-bold text-[#0F172A] dark:text-white mt-0.5">
                      {agmarknet.data_gov_api_configured ? 'Configured' : 'DATA_GOV_API_KEY Missing'}
                    </p>
                  </div>
                  <Server size={20} className={agmarknet.data_gov_api_configured ? 'text-[#047857]' : 'text-amber-600'} />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigateTab?.('analytics')}
                  className="text-left p-4 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/40 hover:border-[#047857] transition cursor-pointer"
                >
                  <p className="text-xs font-medium text-[#64748B]">Runtime AI Requests</p>
                  <p className="font-bold text-[#0F172A] dark:text-white mt-0.5">
                    {sysHealth.ai_runtime_requests ?? 0} total • {sysHealth.ai_runtime_successes ?? 0} ok
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigateTab?.('error-logs')}
                  className="text-left p-4 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/40 hover:border-[#047857] transition cursor-pointer"
                >
                  <p className="text-xs font-medium text-[#64748B]">Logged Errors</p>
                  <p className="font-bold text-[#0F172A] dark:text-white mt-0.5">
                    {sysHealth.error_logs_count ?? errorLogs.length} incidents
                  </p>
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        /* API Monitoring & Analytics Mode */
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-2xs">
              <h2 className="agri-section-title text-[#0F172A] dark:text-white mb-1">Top Detected Crop Conditions</h2>
              <p className="text-sm text-[#64748B] dark:text-slate-400 mb-4">Aggregated from verified `disease_reports` records</p>
              {diseaseSeries.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-sm text-[#64748B] border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-lg">
                  No disease scan reports recorded yet.
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={diseaseSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.6} />
                      <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748B' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#64748B' }} allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#047857" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-2xs">
              <h2 className="agri-section-title text-[#0F172A] dark:text-white mb-1">Users by Role</h2>
              <p className="text-sm text-[#64748B] dark:text-slate-400 mb-4">Live role distribution across accounts</p>
              {roleSeries.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-sm text-[#64748B] border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-lg">
                  No role distribution data available yet.
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={roleSeries} dataKey="count" nameKey="role" outerRadius={75} label={({ role, count }) => `${role}: ${count}`}>
                        {roleSeries.map((entry, idx) => (
                          <Cell key={entry.role} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="agri-section-title text-[#0F172A] dark:text-white flex items-center gap-2">
                  <Cpu size={18} className="text-[#047857]" /> Gemini AI Model Health
                </h2>
                <p className="text-sm text-[#64748B] dark:text-slate-400 mt-0.5">
                  Primary model: {aiHealth?.primaryModel || 'gemini-2.5-flash'}
                </p>
              </div>
              {onResetAiHealth && (
                <button
                  type="button"
                  onClick={onResetAiHealth}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-sm font-semibold hover:bg-amber-100 transition cursor-pointer"
                >
                  <RotateCcw size={14} />
                  <span>Reset Cooldowns</span>
                </button>
              )}
            </div>

            {Object.keys(modelMap).length === 0 ? (
              <div className="p-5 rounded-lg border border-dashed border-[#E2E8F0] dark:border-slate-800 text-sm text-[#64748B] dark:text-slate-400">
                No runtime Gemini inference calls recorded since last server boot. Total DB scans: {analytics?.total_scans ?? 0}.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Object.entries(modelMap).map(([mName, info]) => {
                  const reqs = info?.totalRequests ?? info?.total_requests ?? 0;
                  const succ = info?.totalSuccesses ?? info?.total_successes ?? 0;
                  const st = reqs === 0 && info?.status === 'HEALTHY' ? 'IDLE' : (info?.status || 'UNKNOWN');
                  return (
                  <div
                    key={mName}
                    className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700 flex items-center justify-between text-sm"
                  >
                    <div>
                      <p className="font-bold text-[#0F172A] dark:text-white">{mName}</p>
                      <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 mt-0.5">
                        {reqs === 0
                          ? 'No Requests Recorded'
                          : `Requests: ${reqs} • Success: ${succ}`}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-semibold uppercase text-xs ${
                        st === 'HEALTHY'
                          ? 'bg-emerald-50 text-[#047857] dark:bg-emerald-950 dark:text-emerald-300'
                          : st === 'IDLE'
                            ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            : 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {st === 'IDLE' ? 'No Requests Recorded' : st}
                    </span>
                  </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="agri-section-title text-[#0F172A] dark:text-white flex items-center gap-2">
                  <Mail size={18} className="text-[#047857]" /> Transactional Email Service
                </h2>
                <p className="text-sm text-[#64748B] dark:text-slate-400 mt-0.5">
                  Primary provider: {(emailHealth?.active_primary_provider || 'none').toUpperCase()} (Pref: {emailHealth?.configured_provider || 'auto'})
                </p>
              </div>
              {(() => {
                const issues = Array.isArray(emailHealth?.config_issues) ? emailHealth.config_issues : [];
                const hasEmailIssues = issues.length > 0;
                const smtpBlocked =
                  emailHealth?.active_primary_provider === 'smtp' &&
                  /oserror|timeout|network/i.test(String(emailHealth?.last_sanitized_error || ''));
                const smtpOnlyWarning = issues.some((issue) => /smtp/i.test(String(issue)));
                const sandboxOnly =
                  Boolean(emailHealth?.providers?.resend?.sandbox_only) &&
                  !emailHealth?.providers?.sendgrid?.configured &&
                  !emailHealth?.providers?.brevo?.configured;
                if (!emailHealth?.configured) {
                  return (
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold border bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800">
                      Not Configured
                    </span>
                  );
                }
                if (smtpBlocked || smtpOnlyWarning) {
                  return (
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold border bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                      SMTP Blocked · Use HTTPS API
                    </span>
                  );
                }
                if (sandboxOnly) {
                  return (
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold border bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                      Sandbox Mode · Verify Domain
                    </span>
                  );
                }
                if (hasEmailIssues) {
                  return (
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold border bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                      Action Required
                    </span>
                  );
                }
                return (
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold border bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                    Configured &amp; Ready
                  </span>
                );
              })()}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700">
                <p className="text-xs text-[#64748B] dark:text-slate-400">Active Chain</p>
                <p className="text-sm font-bold text-[#0F172A] dark:text-white mt-0.5">
                  {(emailHealth?.available_providers || []).length > 0
                    ? emailHealth.available_providers.join(' → ')
                    : 'None'}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700">
                <p className="text-xs text-[#64748B] dark:text-slate-400">Successful Submissions</p>
                <p className="text-lg font-bold text-[#047857] dark:text-emerald-300 mt-0.5 tabular-nums">
                  {emailHealth?.successful_submissions ?? 0}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700">
                <p className="text-xs text-[#64748B] dark:text-slate-400">Failed Submissions</p>
                <p className="text-lg font-bold text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums">
                  {emailHealth?.failed_submissions ?? 0}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700">
                <p className="text-xs text-[#64748B] dark:text-slate-400">Last Accepted</p>
                <p className="text-xs font-semibold text-[#0F172A] dark:text-white mt-1 truncate">
                  {emailHealth?.last_successful_submission
                    ? new Date(emailHealth.last_successful_submission).toLocaleString()
                    : 'No submissions yet'}
                </p>
              </div>
            </div>

            {Array.isArray(emailHealth?.config_issues) && emailHealth.config_issues.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                {emailHealth.config_issues.map((issue, idx) => (
                  <p key={idx} className="font-medium flex items-center gap-1.5">
                    <AlertTriangle size={14} className="shrink-0" />
                    <span>{issue}</span>
                  </p>
                ))}
              </div>
            )}

            {emailHealth?.last_sanitized_error && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg px-3 py-2">
                <strong>Last Sanitized Error:</strong> {emailHealth.last_sanitized_error}
              </p>
            )}

            {onSendTestEmail && (
              <form onSubmit={handleSendTestEmailClick} className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="email"
                  value={testEmailTarget}
                  onChange={(e) => setTestEmailTarget(e.target.value)}
                  placeholder="Recipient email (blank uses your admin email)"
                  aria-label="Test email recipient"
                  className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm text-[#0F172A] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={sendingTestEmail}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer"
                >
                  <Send size={14} />
                  <span>{sendingTestEmail ? 'Sending...' : 'Send Test Email'}</span>
                </button>
              </form>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="agri-section-title text-[#0F172A] dark:text-white flex items-center gap-2">
                  <Server size={18} className="text-[#047857]" /> Agmarknet Market Data &amp; API Monitoring
                </h2>
                <p className="text-sm text-[#64748B] dark:text-slate-400 mt-0.5">
                  Daily India OGD synchronization status and commodity catalog coverage
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                    agmarknet.data_gov_api_configured
                      ? 'bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                  }`}
                >
                  {agmarknet.data_gov_api_configured ? 'API Key Configured' : 'DATA_GOV_API_KEY Missing'}
                </span>
                {onSyncMarketData && (
                  <button
                    type="button"
                    disabled={syncingMarket}
                    onClick={handleTriggerMarketSync}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer"
                  >
                    <RefreshCw size={14} className={syncingMarket ? 'animate-spin' : ''} />
                    <span>{syncingMarket ? 'Syncing...' : 'Sync Market Data Now'}</span>
                  </button>
                )}
                {onImportMarketCsv && (
                  <>
                    <input
                      ref={csvInputRef}
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={handleCsvFileSelected}
                    />
                    <button
                      type="button"
                      disabled={importingCsv}
                      onClick={() => csvInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 text-[#0F172A] dark:text-slate-200 text-sm font-semibold transition cursor-pointer"
                    >
                      <Upload size={14} />
                      <span>{importingCsv ? 'Importing...' : 'Import Verified CSV'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {!agmarknet.data_gov_api_configured && (
              <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-sm text-amber-900 dark:text-amber-200">
                <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                <span>
                  {agmarknet.config_warning ||
                    'Set DATA_GOV_API_KEY on the backend to enable live Agmarknet daily sync from data.gov.in.'}
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700">
                <p className="text-xs text-[#64748B] font-medium">Stored Commodities</p>
                <p className="font-bold text-[#0F172A] dark:text-white mt-0.5">{agmarknet.counts?.commodities ?? 0}</p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700">
                <p className="text-xs text-[#64748B] font-medium">Covered States &amp; Mandis</p>
                <p className="font-bold text-[#0F172A] dark:text-white mt-0.5">
                  {agmarknet.counts?.states ?? 0} states • {agmarknet.counts?.markets ?? 0} mandis
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700">
                <p className="text-xs text-[#64748B] font-medium">Total Price Observations</p>
                <p className="font-bold text-[#0F172A] dark:text-white mt-0.5">{agmarknet.counts?.total_records ?? 0}</p>
              </div>
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700">
                <p className="text-xs text-[#64748B] font-medium">Last Successful Sync</p>
                <p className="font-bold text-[#0F172A] dark:text-white mt-0.5">
                  {agmarknet.last_successful_sync_at
                    ? new Date(agmarknet.last_successful_sync_at).toLocaleString()
                    : 'Not synced yet'}
                </p>
              </div>
            </div>

            {agmarknet.last_error && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                Last sync error: {agmarknet.last_error}
              </p>
            )}

            {Array.isArray(agmarknet.sync_logs) && agmarknet.sync_logs.length > 0 && (
              <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                  Recent Synchronization Runs &amp; Error Logs
                </h3>
                <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/30">
                  {agmarknet.sync_logs.slice(0, 6).map((log, idx) => (
                    <div key={`${log.timestamp || idx}-${idx}`} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold uppercase ${
                            log.status === 'ok'
                              ? 'bg-emerald-50 text-[#047857] dark:bg-emerald-950/40 dark:text-emerald-300'
                              : log.status === 'error'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                          }`}
                        >
                          {log.status || 'info'}
                        </span>
                        <span className="font-semibold text-[#0F172A] dark:text-white">
                          {log.records_synced ?? 0} records • {log.pages_fetched ?? 0} pages
                        </span>
                        {log.error && <span className="text-rose-600 dark:text-rose-400">— {log.error}</span>}
                      </div>
                      <span className="text-[#64748B] tabular-nums">
                        {log.timestamp ? new Date(log.timestamp).toLocaleString() : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default AdminOverviewModule;
