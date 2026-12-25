import { useState, useMemo, useEffect } from 'react';
import {
  CreditCard, Ticket, ScrollText, Settings, Send, X, CheckCircle2,
  ShieldCheck, Save, PlusCircle
} from 'lucide-react';
import { AdminDataToolbar, AdminModuleError, AdminPagination, AdminSkeletonRows } from './AdminSharedUI';
import { exportRowsToCsv } from '../../utils/adminHelpers';

/**
 * Governance & Platform Admin Modules:
 * - Subscriptions Registry ('subscriptions')
 * - Support Desk Tickets ('tickets')
 * - Immutable Audit Logs ('audit')
 * - Persisted System Settings ('settings')
 */
const AdminGovernanceModule = ({
  mode,
  loading,
  errorInfo,
  onRefresh,
  // Subscriptions
  subSummary = { total: 0, expiring_soon_count: 0, subscriptions: [] },
  onUpdateSubscription,
  // Tickets
  tickets = [],
  onUpdateTicketStatus,
  onReplyTicket,
  // Audit Logs
  auditLogs = [],
  // Settings
  systemSettings,
  savingSettings,
  onSaveSystemSettings,
}) => {
  const [search, setSearch] = useState('');
  const [filterA, setFilterA] = useState('all');
  const [filterB, setFilterB] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Ticket conversation modal
  const [activeTicket, setActiveTicket] = useState(null);
  const [ticketReply, setTicketReply] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  // System settings draft state
  const [settingsForm, setSettingsForm] = useState({
    site_name: 'Dr Agri AI',
    support_email: 'support@dragri.ai',
    support_phone: '',
    maintenance_mode: false,
    free_scan_limit: 5,
    default_consultation_fee_inr: 199,
    enable_ai_scan: true,
    enable_consultations: true,
    enable_marketplace: true,
    announcements_banner: '',
  });

  useEffect(() => {
    if (systemSettings) {
      setSettingsForm({
        site_name: systemSettings.site_name ?? 'Dr Agri AI',
        support_email: systemSettings.support_email ?? '',
        support_phone: systemSettings.support_phone ?? '',
        maintenance_mode: Boolean(systemSettings.maintenance_mode),
        free_scan_limit: Number(systemSettings.free_scan_limit ?? 5),
        default_consultation_fee_inr: Number(systemSettings.default_consultation_fee_inr ?? 199),
        enable_ai_scan: systemSettings.enable_ai_scan !== false,
        enable_consultations: systemSettings.enable_consultations !== false,
        enable_marketplace: systemSettings.enable_marketplace !== false,
        announcements_banner: systemSettings.announcements_banner ?? '',
      });
    }
  }, [systemSettings]);

  // Keep activeTicket synced when tickets list updates
  const currentTicket = useMemo(() => {
    if (!activeTicket) return null;
    return tickets.find((t) => t.id === activeTicket.id) || activeTicket;
  }, [activeTicket, tickets]);

  // Subscriptions filtering
  const filteredSubs = useMemo(() => {
    const list = subSummary?.subscriptions || [];
    const q = search.trim().toLowerCase();
    return list.filter((s) => {
      if (filterA === 'expiring' && !s.expiring_soon) return false;
      if (filterA !== 'all' && filterA !== 'expiring' && String(s.status || '').toLowerCase() !== filterA) return false;
      if (!q) return true;
      return (
        String(s.plan_name || '').toLowerCase().includes(q) ||
        String(s.user_email || '').toLowerCase().includes(q) ||
        String(s.user_name || s.user_id || '').toLowerCase().includes(q)
      );
    });
  }, [subSummary, search, filterA]);
  const pagedSubs = useMemo(() => filteredSubs.slice((page - 1) * pageSize, page * pageSize), [filteredSubs, page, pageSize]);

  // Tickets filtering
  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((tk) => {
      if (filterA !== 'all' && String(tk.status || '').toUpperCase() !== filterA) return false;
      if (filterB !== 'all' && String(tk.priority || '').toUpperCase() !== filterB) return false;
      if (!q) return true;
      return (
        String(tk.subject || '').toLowerCase().includes(q) ||
        String(tk.user_name || '').toLowerCase().includes(q) ||
        String(tk.description || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, search, filterA, filterB]);
  const pagedTickets = useMemo(() => filteredTickets.slice((page - 1) * pageSize, page * pageSize), [filteredTickets, page, pageSize]);

  // Audit logs filtering
  const auditTargets = useMemo(() => Array.from(new Set(auditLogs.map((l) => l.target_type).filter(Boolean))), [auditLogs]);
  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (filterA !== 'all' && String(l.target_type || '').toLowerCase() !== filterA.toLowerCase()) return false;
      if (!q) return true;
      return (
        String(l.action || '').toLowerCase().includes(q) ||
        String(l.target_type || '').toLowerCase().includes(q) ||
        String(l.target_id || '').toLowerCase().includes(q) ||
        String(l.admin_name || l.admin_email || l.admin_id || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, search, filterA]);
  const pagedLogs = useMemo(() => filteredLogs.slice((page - 1) * pageSize, page * pageSize), [filteredLogs, page, pageSize]);

  if (!loading && errorInfo) {
    return <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />;
  }

  // ───────────────────────────────────────────────────────────────────────────
  if (mode === 'subscriptions') {
    return (
      <div className="space-y-4">
        {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

        <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
          <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-2 bg-slate-50/50 dark:bg-slate-900/50">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CreditCard size={18} className="text-emerald-600" /> Subscription Registry ({subSummary.total})
            </h2>
            <span className="text-xs font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-3 py-1 rounded-full">
              Expiring within 7 days: {subSummary.expiring_soon_count}
            </span>
          </div>

          <AdminDataToolbar
            searchValue={search}
            onSearchChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            searchPlaceholder="Search plan name, subscriber email, or user ID..."
            filters={[
              {
                key: 'subStatus',
                label: 'Filter subscription status',
                value: filterA,
                onChange: (val) => {
                  setFilterA(val);
                  setPage(1);
                },
                options: [
                  { value: 'all', label: 'All Subscriptions' },
                  { value: 'active', label: 'Active' },
                  { value: 'expiring', label: 'Expiring <= 7d' },
                  { value: 'cancelled', label: 'Cancelled' },
                  { value: 'expired', label: 'Expired' },
                ],
              },
            ]}
            onRefresh={onRefresh}
            onExport={() => exportRowsToCsv('admin-subscriptions', filteredSubs)}
            exportDisabled={filteredSubs.length === 0}
          />

          {loading ? (
            <AdminSkeletonRows rows={4} />
          ) : errorInfo ? null : pagedSubs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No verified subscription transactions match the filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {pagedSubs.map((sub) => {
                const sid = sub.id || sub._id;
                return (
                  <div key={sid} className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">
                        {sub.plan_name} — ₹{sub.amount}
                      </p>
                      <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                        {sub.user_name ? `${sub.user_name} • ` : ''}
                        {sub.user_email || sub.user_id}
                        {sub.end_date ? ` • Ends ${new Date(sub.end_date).toLocaleDateString()}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {sub.expiring_soon && (
                        <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">Expiring soon</span>
                      )}
                      <select
                        aria-label={`Subscription status for ${sid}`}
                        value={String(sub.status || 'active').toLowerCase()}
                        onChange={(e) => onUpdateSubscription(sid, { status: e.target.value })}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold uppercase"
                      >
                        <option value="active">ACTIVE</option>
                        <option value="cancelled">CANCELLED</option>
                        <option value="expired">EXPIRED</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => onUpdateSubscription(sid, { status: 'active', extend_days: 30 })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-100 cursor-pointer"
                      >
                        <PlusCircle size={13} /> +30d
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <AdminPagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredSubs.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  if (mode === 'tickets') {
    const handleSendReply = async (e) => {
      e.preventDefault();
      if (!ticketReply.trim() || !currentTicket) return;
      setSendingReply(true);
      const ok = await onReplyTicket(currentTicket.id, ticketReply.trim());
      if (ok) setTicketReply('');
      setSendingReply(false);
    };

    return (
      <div className="space-y-4">
        {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

        <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
          <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/50 dark:bg-slate-900/50">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Ticket size={18} className="text-blue-600" /> Support Desk Tickets ({filteredTickets.length})
            </h2>
          </div>

          <AdminDataToolbar
            searchValue={search}
            onSearchChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            searchPlaceholder="Search ticket subject, farmer name, or description..."
            filters={[
              {
                key: 'ticketStatus',
                label: 'Filter ticket status',
                value: filterA,
                onChange: (val) => {
                  setFilterA(val);
                  setPage(1);
                },
                options: [
                  { value: 'all', label: 'All Statuses' },
                  { value: 'OPEN', label: 'Open' },
                  { value: 'ASSIGNED', label: 'Assigned' },
                  { value: 'IN_PROGRESS', label: 'In Progress' },
                  { value: 'RESOLVED', label: 'Resolved' },
                  { value: 'CLOSED', label: 'Closed' },
                ],
              },
              {
                key: 'priority',
                label: 'Filter ticket priority',
                value: filterB,
                onChange: (val) => {
                  setFilterB(val);
                  setPage(1);
                },
                options: [
                  { value: 'all', label: 'All Priorities' },
                  { value: 'HIGH', label: 'High' },
                  { value: 'MEDIUM', label: 'Medium' },
                  { value: 'LOW', label: 'Low' },
                ],
              },
            ]}
            onRefresh={onRefresh}
            onExport={() => exportRowsToCsv('admin-support-tickets', filteredTickets)}
            exportDisabled={filteredTickets.length === 0}
          />

          {loading ? (
            <AdminSkeletonRows rows={4} />
          ) : errorInfo ? null : pagedTickets.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No support tickets match the current filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {pagedTickets.map((tk) => (
                <div key={tk.id} className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 dark:text-white text-sm">{tk.subject}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                      {tk.user_name} • {tk.priority} • {tk.description}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`Ticket status ${tk.id}`}
                      value={tk.status || 'OPEN'}
                      onChange={(e) => onUpdateTicketStatus(tk.id, e.target.value)}
                      className="text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="ASSIGNED">ASSIGNED</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="RESOLVED">RESOLVED</option>
                      <option value="CLOSED">CLOSED</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setActiveTicket(tk)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer"
                    >
                      Open Thread ({tk.messages?.length || 0})
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <AdminPagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredTickets.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>

        {/* Ticket Thread Drawer / Modal */}
        {currentTicket && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[85vh]">
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900 dark:text-white truncate">{currentTicket.subject}</h3>
                  <p className="text-xs text-slate-500">{currentTicket.user_name} • {currentTicket.status}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTicket(null)}
                  className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-3 flex-1">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300">
                  <strong className="block mb-1">Original Report:</strong>
                  {currentTicket.description}
                </div>
                {(currentTicket.messages || []).map((msg, i) => (
                  <div
                    key={msg.id || i}
                    className={`p-3 rounded-xl text-xs ${
                      msg.sender_role === 'ADMIN' || msg.sender_role === 'SUPER_ADMIN'
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-900 ml-6'
                        : 'bg-slate-100 dark:bg-slate-800 mr-6'
                    }`}
                  >
                    <p className="font-bold text-slate-900 dark:text-white">
                      {msg.sender_name} ({msg.sender_role})
                    </p>
                    <p className="mt-1 text-slate-700 dark:text-slate-300">{msg.message}</p>
                  </div>
                ))}
              </div>
              <form onSubmit={handleSendReply} className="p-4 border-t border-slate-100 dark:border-slate-800 flex gap-2">
                <input
                  type="text"
                  required
                  value={ticketReply}
                  onChange={(e) => setTicketReply(e.target.value)}
                  placeholder="Write official admin response..."
                  className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none"
                />
                <button
                  type="submit"
                  disabled={sendingReply}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  <Send size={14} /> Send
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  if (mode === 'audit') {
    return (
      <div className="space-y-4">
        {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

        <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
          <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-2 bg-slate-50/50 dark:bg-slate-900/50">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ScrollText size={18} className="text-indigo-600" /> Administrative Audit Trail ({filteredLogs.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Append-only immutable audit log protecting accountability across all admin actions.
              </p>
            </div>
            <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950 px-2.5 py-1 rounded-full">
              {filteredLogs.length} events
            </span>
          </div>

          <AdminDataToolbar
            searchValue={search}
            onSearchChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            searchPlaceholder="Search action, admin actor, target type, or ID..."
            filters={[
              {
                key: 'targetType',
                label: 'Filter target entity',
                value: filterA,
                onChange: (val) => {
                  setFilterA(val);
                  setPage(1);
                },
                options: [
                  { value: 'all', label: 'All Entities' },
                  ...auditTargets.map((t) => ({ value: t, label: t })),
                ],
              },
            ]}
            onRefresh={onRefresh}
            onExport={() => exportRowsToCsv('admin-audit-logs', filteredLogs)}
            exportDisabled={filteredLogs.length === 0}
          />

          {loading ? (
            <AdminSkeletonRows rows={5} />
          ) : errorInfo ? null : pagedLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No administrative actions recorded yet matching this filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {pagedLogs.map((log) => (
                <div key={log.id || log._id} className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">{log.action}</span>
                      <span className="text-slate-500 dark:text-slate-400 text-xs">
                        • {log.target_type} ({log.target_id})
                      </span>
                    </div>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                      By {log.admin_name || log.admin_email || log.admin_id}
                      {log.details && Object.keys(log.details).length > 0 ? ` — ${JSON.stringify(log.details)}` : ''}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
                    {log.timestamp ? new Date(log.timestamp).toLocaleString() : ''}
                  </span>
                </div>
              ))}
            </div>
          )}

          <AdminPagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredLogs.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // mode === 'settings'
  const integrations = systemSettings?.integrations || {};
  return (
    <div className="space-y-6">
      {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

      {loading && !systemSettings ? (
        <AdminSkeletonRows rows={5} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSaveSystemSettings(settingsForm);
            }}
            className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h2 className="agri-section-title text-slate-900 dark:text-white flex items-center gap-2">
                  <Settings size={18} className="text-indigo-600" /> Persisted Platform Configuration
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  Stored in MongoDB `platform_settings` and audited on every update.
                </p>
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition disabled:opacity-60 cursor-pointer"
              >
                <Save size={14} /> {savingSettings ? 'Saving...' : 'Save Settings'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Platform Name</label>
                <input
                  type="text"
                  required
                  value={settingsForm.site_name}
                  onChange={(e) => setSettingsForm({ ...settingsForm, site_name: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Support Email</label>
                <input
                  type="email"
                  value={settingsForm.support_email}
                  onChange={(e) => setSettingsForm({ ...settingsForm, support_email: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Support Helpline</label>
                <input
                  type="text"
                  value={settingsForm.support_phone}
                  onChange={(e) => setSettingsForm({ ...settingsForm, support_phone: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Free Tier Monthly Scan Limit</label>
                <input
                  type="number"
                  min="1"
                  max="500"
                  value={settingsForm.free_scan_limit}
                  onChange={(e) => setSettingsForm({ ...settingsForm, free_scan_limit: Number(e.target.value) })}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Default Consultation Fee (INR)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={settingsForm.default_consultation_fee_inr}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, default_consultation_fee_inr: Number(e.target.value) })
                  }
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Global Announcement Banner</label>
                <input
                  type="text"
                  maxLength="300"
                  placeholder="Optional notice banner..."
                  value={settingsForm.announcements_banner}
                  onChange={(e) => setSettingsForm({ ...settingsForm, announcements_banner: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {[
                { key: 'enable_ai_scan', label: 'Enable AI Crop Disease Scan' },
                { key: 'enable_consultations', label: 'Enable Expert Consultations' },
                { key: 'enable_marketplace', label: 'Enable Marketplace Commerce' },
                { key: 'maintenance_mode', label: 'Maintenance Mode' },
              ].map((toggle) => (
                <label
                  key={toggle.key}
                  className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer"
                >
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{toggle.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settingsForm[toggle.key])}
                    onChange={(e) => setSettingsForm({ ...settingsForm, [toggle.key]: e.target.checked })}
                    className="w-4 h-4 rounded text-indigo-600"
                  />
                </label>
              ))}
            </div>
          </form>

          {/* Service Configuration Readiness */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck size={18} className="text-emerald-600" /> Environment & Integrations
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Runtime environment: <strong className="uppercase">{systemSettings?.environment || 'development'}</strong>.
              Secret credentials remain server-side only.
            </p>
            <div className="space-y-2">
              {Object.entries(integrations).map(([key, enabled]) => (
                <div
                  key={key}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs"
                >
                  <span className="font-semibold text-slate-700 dark:text-slate-300 capitalize">
                    {key.replace(/_/g, ' ').replace(' configured', '')}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold ${
                      enabled
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    {enabled ? <CheckCircle2 size={11} /> : null}
                    {enabled ? 'Configured' : 'Missing Key'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminGovernanceModule;
