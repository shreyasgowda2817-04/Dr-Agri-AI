import { useState, useEffect, useMemo } from 'react';
import {
  Users, ShieldCheck, Edit3, Trash2, AlertCircle, UserPlus,
  Activity, CheckCircle2, XCircle, Stethoscope, Calendar
} from 'lucide-react';
import { AdminDataToolbar, AdminModuleError, AdminPagination, AdminSkeletonRows } from './AdminSharedUI';
import { exportRowsToCsv } from '../../utils/adminHelpers';

/**
 * Admin Users Management ('users') & Expert Consultations ('experts') tabs.
 * Preserves desktop tables + mobile user card controls with full search, filters, pagination, and CSV export.
 */
const AdminUsersAndExpertsModule = ({
  mode = 'users',
  users = [],
  experts = [],
  consultations = [],
  loading,
  errorInfo,
  onRefresh,
  onOpenRoleModal,
  onOpenUserEditModal,
  onOpenCreateUserModal,
  onToggleUserStatus,
  onRequestDeleteUser,
  onOpenCreateExpertModal,
  onOpenEditExpertModal,
  onToggleVerifyExpert,
  onRequestDeleteExpert,
  onUpdateConsultationStatus,
}) => {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState(() =>
    mode === 'farmers' ? 'FARMER' : mode === 'delivery-partners' ? 'DELIVERY_PARTNER' : 'ALL'
  );
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [expertSubView, setExpertSubView] = useState(mode === 'consultations' ? 'consultations' : 'experts');
  const [consultStatusFilter, setConsultStatusFilter] = useState('all');

  useEffect(() => {
    setPage(1);
    setSearch('');
    setStatusFilter('all');
    if (mode === 'farmers') setRoleFilter('FARMER');
    else if (mode === 'delivery-partners') setRoleFilter('DELIVERY_PARTNER');
    else if (mode === 'users' || mode === 'permissions') setRoleFilter('ALL');
    if (mode === 'consultations') setExpertSubView('consultations');
    else if (mode === 'experts') setExpertSubView('experts');
  }, [mode]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && String(u.role || '').toUpperCase() !== roleFilter) return false;
      if (statusFilter === 'active' && u.is_active === false) return false;
      if (statusFilter === 'blocked' && u.is_active !== false) return false;
      if (!q) return true;
      return (
        String(u.name || '').toLowerCase().includes(q) ||
        String(u.email || '').toLowerCase().includes(q) ||
        String(u.role || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter, statusFilter]);

  const pagedUsers = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredUsers.slice(start, start + pageSize);
  }, [filteredUsers, page, pageSize]);

  const filteredExperts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return experts.filter((exp) => {
      if (statusFilter === 'verified' && exp.is_verified === false) return false;
      if (statusFilter === 'unverified' && exp.is_verified !== false) return false;
      if (!q) return true;
      return (
        String(exp.name || '').toLowerCase().includes(q) ||
        String(exp.email || '').toLowerCase().includes(q) ||
        String(exp.lang || exp.languages || '').toLowerCase().includes(q)
      );
    });
  }, [experts, search, statusFilter]);

  const pagedExperts = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredExperts.slice(start, start + pageSize);
  }, [filteredExperts, page, pageSize]);

  const filteredConsultations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return consultations.filter((c) => {
      if (consultStatusFilter !== 'all' && String(c.status || '').toLowerCase() !== consultStatusFilter) return false;
      if (!q) return true;
      return (
        String(c.farmer_name || c.farmer_id || '').toLowerCase().includes(q) ||
        String(c.expert_name || c.expert_id || '').toLowerCase().includes(q) ||
        String(c.call_type || c.status || '').toLowerCase().includes(q)
      );
    });
  }, [consultations, search, consultStatusFilter]);

  const pagedConsultations = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredConsultations.slice(start, start + pageSize);
  }, [filteredConsultations, page, pageSize]);

  if (!loading && errorInfo) {
    return <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />;
  }

  if (mode === 'experts' || mode === 'consultations') {
    return (
      <div className="space-y-4">
        {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

        <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xs border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-[#F8FAFC] dark:bg-slate-900/50">
            <div className="flex items-center gap-3">
              <h2 className="agri-section-title text-[#0F172A] dark:text-white flex items-center gap-2">
                <Activity size={18} className="text-[#047857] shrink-0" /> Agronomy Experts & Consultations
              </h2>
              <div className="flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setExpertSubView('experts');
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-md transition cursor-pointer ${
                    expertSubView === 'experts'
                      ? 'bg-white dark:bg-slate-900 text-[#047857] dark:text-emerald-300 shadow-2xs'
                      : 'text-[#64748B] dark:text-slate-400'
                  }`}
                >
                  Experts ({experts.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExpertSubView('consultations');
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-md transition cursor-pointer ${
                    expertSubView === 'consultations'
                      ? 'bg-white dark:bg-slate-900 text-[#047857] dark:text-emerald-300 shadow-2xs'
                      : 'text-[#64748B] dark:text-slate-400'
                  }`}
                >
                  Consultations ({consultations.length})
                </button>
              </div>
            </div>

            {expertSubView === 'experts' && (
              <button
                type="button"
                onClick={onOpenCreateExpertModal}
                className="bg-[#047857] text-white px-3.5 py-2 rounded-lg font-semibold text-sm hover:bg-emerald-800 transition flex items-center gap-2 cursor-pointer"
              >
                <UserPlus size={15} /> Add Agronomy Expert
              </button>
            )}
          </div>

          <AdminDataToolbar
            searchValue={search}
            onSearchChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            searchPlaceholder={
              expertSubView === 'experts'
                ? 'Search expert name, email, or spoken languages...'
                : 'Search farmer ID, expert ID, call type, or status...'
            }
            filters={
              expertSubView === 'experts'
                ? [
                    {
                      key: 'verified',
                      label: 'Verification status',
                      value: statusFilter,
                      onChange: (val) => {
                        setStatusFilter(val);
                        setPage(1);
                      },
                      options: [
                        { value: 'all', label: 'All Experts' },
                        { value: 'verified', label: 'Verified Only' },
                        { value: 'unverified', label: 'Pending Verification' },
                      ],
                    },
                  ]
                : [
                    {
                      key: 'consultStatus',
                      label: 'Consultation status',
                      value: consultStatusFilter,
                      onChange: (val) => {
                        setConsultStatusFilter(val);
                        setPage(1);
                      },
                      options: [
                        { value: 'all', label: 'All Consultations' },
                        { value: 'pending', label: 'Pending' },
                        { value: 'active', label: 'Active' },
                        { value: 'completed', label: 'Completed' },
                        { value: 'cancelled', label: 'Cancelled' },
                      ],
                    },
                  ]
            }
            onRefresh={onRefresh}
            onExport={() =>
              exportRowsToCsv(
                expertSubView === 'experts' ? 'admin-experts' : 'admin-consultations',
                expertSubView === 'experts' ? filteredExperts : filteredConsultations
              )
            }
            exportDisabled={expertSubView === 'experts' ? filteredExperts.length === 0 : filteredConsultations.length === 0}
          />

          {loading ? (
            <AdminSkeletonRows rows={5} />
          ) : expertSubView === 'experts' ? (
            <>
              {errorInfo ? null : pagedExperts.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  No verified or registered agronomy experts match your filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-xs uppercase tracking-wider text-slate-500 font-bold">
                        <th className="px-6 py-3.5">Expert Profile</th>
                        <th className="px-6 py-3.5">Languages</th>
                        <th className="px-6 py-3.5">Fee (INR)</th>
                        <th className="px-6 py-3.5">Verification</th>
                        <th className="px-6 py-3.5 text-center">Rating</th>
                        <th className="px-6 py-3.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {pagedExperts.map((expert) => (
                        <tr key={expert.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                          <td className="px-6 py-4">
                            <div>
                              <p className="font-bold text-slate-900 dark:text-white">{expert.name}</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {expert.email || expert.title}
                              </p>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2.5 py-1 rounded-md text-xs font-semibold">
                              {expert.lang || expert.languages || 'English'}
                            </span>
                          </td>
                          <td className="px-6 py-4 font-bold text-slate-900 dark:text-white">
                            ₹{Number(expert.price || 0).toFixed(2)}
                          </td>
                          <td className="px-6 py-4">
                            {expert.is_verified !== false ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                <CheckCircle2 size={12} /> Verified
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                <XCircle size={12} /> Unverified
                              </span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-center">
                            <span className="bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-2 py-1 rounded-md text-xs font-bold">
                              {expert.rating ? `⭐ ${expert.rating} (${expert.review_count || 0})` : 'No ratings yet'}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex justify-end gap-2 items-center">
                              <button
                                type="button"
                                onClick={() => onToggleVerifyExpert(expert)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition cursor-pointer ${
                                  expert.is_verified !== false
                                    ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                }`}
                              >
                                {expert.is_verified !== false ? 'Revoke' : 'Verify'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenEditExpertModal(expert)}
                                className="p-2 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg transition cursor-pointer"
                                title="Edit Expert"
                              >
                                <Edit3 size={16} />
                              </button>
                              <button
                                type="button"
                                onClick={() => onRequestDeleteExpert(expert.id)}
                                className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition cursor-pointer"
                                title="Delete Expert"
                              >
                                <Trash2 size={16} />
                              </button>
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
                totalItems={filteredExperts.length}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 text-xs" aria-label="Loaded consultation metrics">
                {['scheduled','in_progress','completed','missed'].map(status => <div key={status} className="border rounded-xl p-3"><div className="capitalize">{status.replace('_',' ')}</div><strong className="text-lg">{consultations.filter(c => c.status === status).length}</strong></div>)}
              </div>
              <p className="text-xs text-slate-500 px-3 mb-2">Counts from loaded records, not platform-wide totals.</p>
              {errorInfo ? null : pagedConsultations.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  No consultation sessions or appointments found.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedConsultations.map((c) => (
                    <div key={c.id} className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Stethoscope size={15} className="text-indigo-500 shrink-0" />
                          <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                            {c.farmer_name || c.farmer_id || 'Farmer'} → {c.expert_name || c.expert_id || 'Expert'}
                          </p>
                        </div>
                        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2">
                          <Calendar size={14} />
                          <span>{c.call_type || 'video'} • {c.created_at ? new Date(c.created_at).toLocaleString() : ''}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-bold capitalize">{c.status}</span>
                        {!['completed','cancelled','declined','missed'].includes(c.status) && <button className="px-3 py-2 rounded-lg border text-red-700 text-xs font-bold" onClick={() => { if (window.confirm('Cancel this consultation?')) onUpdateConsultationStatus(c.id, 'cancelled'); }}>Cancel</button>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <AdminPagination
                page={page}
                pageSize={pageSize}
                totalItems={filteredConsultations.length}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </>
          )}
        </div>
      </div>
    );
  }

  const usersTitle =
    mode === 'farmers'
      ? 'Farmers'
      : mode === 'delivery-partners'
        ? 'Delivery Partners'
        : mode === 'permissions'
          ? 'Role Permissions'
          : 'Registered Users';

  return (
    <div className="space-y-4">
      {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

      {mode === 'permissions' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-4 text-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { role: 'SUPER_ADMIN', access: 'Full system settings, RBAC permissions, audit, and refunds' },
            { role: 'ADMIN', access: 'Operations, users, catalog, deliveries, ads, and moderation' },
            { role: 'AGRONOMY_EXPERT', access: 'Assigned consultations, prescriptions, and farmer crop triage' },
            { role: 'DELIVERY_PARTNER', access: 'Isolated delivery portal for assigned order fulfillment only' },
            { role: 'SELLER', access: 'Verified vendor portal for products, packing orders, returns, and payouts' },
          ].map((item) => (
            <div key={item.role} className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700">
              <p className="font-semibold text-[#047857] dark:text-emerald-300">{item.role}</p>
              <p className="text-[#64748B] dark:text-slate-400 mt-1 leading-relaxed">{item.access}</p>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xs border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-[#F8FAFC] dark:bg-slate-900/50">
          <div className="flex items-center gap-2.5">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white flex items-center gap-2">
              <Users size={18} className="text-[#047857] shrink-0" />
              <span>{usersTitle}</span>
            </h2>
            <span className="text-xs font-semibold text-[#047857] dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950 px-2.5 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
              {filteredUsers.length} users
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenCreateUserModal}
            className="bg-[#047857] text-white px-3.5 py-2 rounded-lg font-semibold text-sm hover:bg-emerald-800 transition flex items-center gap-2 cursor-pointer"
          >
            <UserPlus size={15} /> {mode === 'delivery-partners' ? 'Add Partner' : 'Add User'}
          </button>
        </div>

        <AdminDataToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search users by name, email, or role..."
          filters={[
            {
              key: 'role',
              label: 'Filter by role',
              value: roleFilter,
              onChange: (val) => {
                setRoleFilter(val);
                setPage(1);
              },
              options: [
                { value: 'ALL', label: 'All Roles' },
                { value: 'FARMER', label: 'Farmer' },
                { value: 'AGRONOMY_EXPERT', label: 'Agronomy Expert' },
                { value: 'DELIVERY_PARTNER', label: 'Delivery Partner' },
                { value: 'WAREHOUSE_MANAGER', label: 'Warehouse Manager' },
                { value: 'NURSERY_MANAGER', label: 'Nursery Manager' },
                { value: 'SELLER', label: 'Seller / Vendor' },
                { value: 'ADVERTISER', label: 'Advertiser' },
                { value: 'ADMIN', label: 'Admin' },
                { value: 'SUPER_ADMIN', label: 'Super Admin' },
              ],
            },
            {
              key: 'status',
              label: 'Filter account status',
              value: statusFilter,
              onChange: (val) => {
                setStatusFilter(val);
                setPage(1);
              },
              options: [
                { value: 'all', label: 'All Statuses' },
                { value: 'active', label: 'Active' },
                { value: 'blocked', label: 'Blocked / Suspended' },
              ],
            },
          ]}
          onRefresh={onRefresh}
          onExport={() =>
            exportRowsToCsv('admin-users', filteredUsers, [
              { key: 'id', label: 'ID' },
              { key: 'name', label: 'Name' },
              { key: 'email', label: 'Email' },
              { key: 'role', label: 'Role' },
              { key: 'tier', label: 'Tier' },
              { key: 'is_active', label: 'Active' },
            ])
          }
          exportDisabled={filteredUsers.length === 0}
        />

        {/* Desktop & Tablet Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-xs uppercase tracking-wider text-slate-500 font-bold">
                <th className="px-6 py-4">User</th>
                <th className="px-6 py-4">Role</th>
                <th className="px-6 py-4">Tier</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan="5" className="p-0">
                    <AdminSkeletonRows rows={4} />
                  </td>
                </tr>
              ) : errorInfo ? null : pagedUsers.length === 0 ? (
                <tr>
                  <td colSpan="5" className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                    No registered users match your current filter.
                  </td>
                </tr>
              ) : (
                pagedUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-950 flex items-center justify-center text-indigo-700 dark:text-indigo-300 font-bold shrink-0">
                          {u.name?.charAt(0).toUpperCase() || 'U'}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 dark:text-white">{u.name}</p>
                          <p className="text-sm text-slate-500 dark:text-slate-400">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                          u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'
                            ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {u.role === 'ADMIN' || u.role === 'SUPER_ADMIN' ? <ShieldCheck size={12} /> : <Users size={12} />} {u.role}
                      </span>
                    </td>
                    <td className="px-6 py-4 font-bold text-slate-500 dark:text-slate-400 uppercase text-xs">{u.tier || 'basic'}</td>
                    <td className="px-6 py-4">
                      {u.is_active === false ? (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                          Blocked
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                          Active
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex justify-end gap-2 items-center">
                        <button
                          type="button"
                          onClick={() => onOpenRoleModal(u)}
                          className="text-xs font-bold text-indigo-600 dark:text-indigo-300 hover:text-indigo-800 transition bg-indigo-50 dark:bg-indigo-950 px-2.5 py-1 rounded-lg cursor-pointer"
                        >
                          Role
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenUserEditModal(u)}
                          className="p-1.5 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded-lg transition cursor-pointer"
                          title="Edit Profile"
                        >
                          <Edit3 size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleUserStatus(u.id, u.is_active)}
                          className={`p-1.5 rounded-lg transition cursor-pointer ${
                            u.is_active === false
                              ? 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950'
                              : 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950'
                          }`}
                          title={u.is_active === false ? 'Unblock User' : 'Block User'}
                        >
                          <AlertCircle size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestDeleteUser(u.id)}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg transition cursor-pointer"
                          title="Delete User"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Responsive User Cards */}
        <div className="block md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {loading ? (
            <AdminSkeletonRows rows={3} />
          ) : errorInfo ? null : pagedUsers.length === 0 ? (
            <div className="p-8 text-center text-slate-500 dark:text-slate-400 text-sm">
              No registered users match your current filter.
            </div>
          ) : (
            pagedUsers.map((u) => (
              <div key={u.id} className="p-4 space-y-3 bg-white dark:bg-slate-900">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-bold text-base shrink-0">
                    {u.name?.charAt(0).toUpperCase() || 'U'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-slate-900 dark:text-white text-sm truncate">{u.name}</p>
                      {u.is_active === false && (
                        <span className="shrink-0 text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                          Blocked
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-500 dark:text-slate-400 truncate break-all mt-0.5">{u.email}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border shrink-0 ${
                      u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'
                        ? 'bg-purple-50 text-purple-700 border-purple-200'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {u.role === 'ADMIN' || u.role === 'SUPER_ADMIN' ? (
                      <ShieldCheck size={12} className="shrink-0" />
                    ) : (
                      <Users size={12} className="shrink-0" />
                    )}
                    <span className="truncate max-w-[140px]">{u.role}</span>
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-100 shrink-0">
                    {u.tier || 'basic'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onOpenRoleModal(u)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-3 py-2 rounded-xl border border-indigo-200/60 transition"
                  >
                    <ShieldCheck size={14} className="shrink-0" />
                    <span>Role</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenUserEditModal(u)}
                    className="p-2 text-indigo-600 bg-slate-50 hover:bg-indigo-50 rounded-xl border border-slate-200 transition"
                    title="Edit Profile"
                    aria-label="Edit Profile"
                  >
                    <Edit3 size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleUserStatus(u.id, u.is_active)}
                    className={`p-2 rounded-xl border transition ${
                      u.is_active === false ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-amber-600 bg-amber-50 border-amber-200'
                    }`}
                    title={u.is_active === false ? 'Unblock User' : 'Block User'}
                    aria-label={u.is_active === false ? 'Unblock User' : 'Block User'}
                  >
                    <AlertCircle size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRequestDeleteUser(u.id)}
                    className="p-2 text-rose-600 bg-rose-50/50 hover:bg-rose-50 rounded-xl border border-rose-200 transition"
                    title="Delete User"
                    aria-label="Delete User"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <AdminPagination
          page={page}
          pageSize={pageSize}
          totalItems={filteredUsers.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>
    </div>
  );
};

export default AdminUsersAndExpertsModule;
