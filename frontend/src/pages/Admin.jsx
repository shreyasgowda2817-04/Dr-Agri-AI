import AssistantManagement from '../components/chat/AssistantManagement';
import { useState, useEffect, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { Navigate, useNavigate, useParams, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'react-toastify';
import { ShieldCheck, Trash2, X, Building } from 'lucide-react';
import api from '../services/api';
import { fetchWithCache } from '../hooks/useFetchWithCache';
import ConfirmModal from '../components/ui/ConfirmModal';
import CMS from './CMS';
import AdminAdsManagement from '../components/admin/AdminAdsManagement';
import AdminOverviewModule from '../components/admin/AdminOverviewModule';
import AdminUsersAndExpertsModule from '../components/admin/AdminUsersAndExpertsModule';
import AdminCatalogAndOpsModule from '../components/admin/AdminCatalogAndOpsModule';
import AdminGovernanceModule from '../components/admin/AdminGovernanceModule';
import AdminOperationsModules from '../components/admin/AdminOperationsModules';
import AdminDeliverySuite from '../components/admin/AdminDeliverySuite';
import AdminDetailDrawer from '../components/admin/AdminDetailDrawer';
import AdminMarketplaceGovModule from '../components/admin/AdminMarketplaceGovModule';
import { normalizeUserRole } from '../config/navigationConfig';

const DELIVERY_SUITE_TABS = new Set([
  'delivery-dashboard',
  'unassigned-orders',
  'delivery-assignments',
  'delivery-partners',
  'active-deliveries',
  'live-tracking',
  'failed-deliveries',
  'delivery-returns',
  'partner-earnings',
  'delivery-reports',
  'delivery-settings',
  'completed-deliveries',
]);
const WAREHOUSE_ALLOWED_TABS = new Set([
  'delivery-dashboard',
  'unassigned-orders',
  'delivery-assignments',
  'active-deliveries',
  'failed-deliveries',
  'delivery-returns',
]);
import { ADMIN_MODULES, VALID_ADMIN_MODULE_IDS, parseAdminApiError } from '../utils/adminHelpers';

const CATEGORIES = [
  'Seeds', 'Nursery', 'Organic Fertilizer', 'Fertilizer',
  'Bio Fertilizer', 'Pesticide', 'Fungicide', 'Equipment',
];

const Admin = ({ defaultTab = 'overview' }) => {
  const { user } = useSelector((state) => state.auth);
  const { tab: routeTab } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const initialTab = routeTab && VALID_ADMIN_MODULE_IDS.has(routeTab) ? routeTab : defaultTab;
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    if (routeTab && VALID_ADMIN_MODULE_IDS.has(routeTab)) {
      setActiveTab(routeTab);
    } else if (location.pathname === '/admin') {
      setActiveTab(defaultTab);
    }
  }, [routeTab, location.pathname, defaultTab]);

  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
    if (location.pathname.startsWith('/admin')) {
      navigate(`/admin/${tabId}`);
    }
  };

  // Module datasets + isolated loading/error states
  const [users, setUsers] = useState([]);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [inventoryLogs, setInventoryLogs] = useState([]);
  const [organizations, setOrganizations] = useState([]);
  const [b2bInquiries, setB2bInquiries] = useState([]);
  const [schemes, setSchemes] = useState([]);
  const [experts, setExperts] = useState([]);
  const [consultations, setConsultations] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [errorLogs, setErrorLogs] = useState([]);
  const [aiHealth, setAiHealth] = useState(null);
  const [emailHealth, setEmailHealth] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [subSummary, setSubSummary] = useState({ total: 0, expiring_soon_count: 0, subscriptions: [] });
  const [tickets, setTickets] = useState([]);
  const [systemSettings, setSystemSettings] = useState(null);
  const [deliveriesData, setDeliveriesData] = useState({ deliveries: [], drivers: [] });
  const [diseaseScans, setDiseaseScans] = useState([]);
  const [feedbackItems, setFeedbackItems] = useState([]);
  const [dateRange, setDateRange] = useState('all');

  const [loadingTab, setLoadingTab] = useState(true);
  const [tabErrors, setTabErrors] = useState({});
  const [autoRefresh, setAutoRefresh] = useState(false);

  // Selections & generic modals
  const [selectedProducts, setSelectedProducts] = useState([]);
  const [saving, setSaving] = useState(false);
  const [confirmModalState, setConfirmModalState] = useState({
    isOpen: false,
    actionType: null,
    payload: null,
    title: '',
    message: '',
  });

  // User Create / Edit / Role / Delete state
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [userForm, setUserForm] = useState({ name: '', email: '', password: '', role: 'FARMER', languages: 'English, Hindi' });
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [roleUser, setRoleUser] = useState(null);
  const [selectedRole, setSelectedRole] = useState('FARMER');

  // Product modal state
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [productForm, setProductForm] = useState({
    name: '',
    category: 'Seeds',
    price: '',
    description: '',
    dosage_per_acre: '',
    is_organic: false,
    image_url: '',
    stock_quantity: 100,
    discount_percentage: 0,
  });

  // Scheme modal state (Create + Edit)
  const [showSchemeModal, setShowSchemeModal] = useState(false);
  const [editingScheme, setEditingScheme] = useState(null);
  const [repairingSchemes, setRepairingSchemes] = useState(false);
  const [schemeForm, setSchemeForm] = useState({
    scheme_code: '',
    title: '',
    category: 'Income Support',
    description: '',
    eligibility: '',
    apply_link: '',
    state: 'All India',
    official_source: '',
    last_verified_at: new Date().toISOString().slice(0, 10),
    kannada_summary: '',
    hindi_summary: '',
    is_approved: true,
    is_active: true,
  });

  // Organization & Members modal state
  const [showOrgModal, setShowOrgModal] = useState(false);
  const [editingOrg, setEditingOrg] = useState(null);
  const [orgForm, setOrgForm] = useState({ name: '', org_type: 'Co-op' });
  const [membersOrg, setMembersOrg] = useState(null);
  const [orgMembers, setOrgMembers] = useState([]);
  const [memberEmailInput, setMemberEmailInput] = useState('');
  const [memberRoleInput, setMemberRoleInput] = useState('worker');

  // Expert Create / Edit modal state
  const [showExpertModal, setShowExpertModal] = useState(false);
  const [expertEmailError, setExpertEmailError] = useState('');
  const [editingExpert, setEditingExpert] = useState(null);
  const [expertForm, setExpertForm] = useState({
    name: '',
    email: '',
    password: '',
    languages: 'English, Hindi, Kannada',
    title: 'Senior Agronomy Specialist',
    fee_per_consultation: 199,
  });

  // Order Refund modal state
  const [refundOrder, setRefundOrder] = useState(null);
  const [refundReason, setRefundReason] = useState('Admin initiated refund');

  const fetchTabData = useCallback(async (tabToLoad = activeTab) => {
    if (tabToLoad === 'cms' || tabToLoad === 'ads') {
      setLoadingTab(false);
      return;
    }

    setLoadingTab(true);
    setTabErrors((prev) => ({ ...prev, [tabToLoad]: null }));

    try {
      if (tabToLoad === 'overview' || tabToLoad === 'analytics' || tabToLoad === 'error-logs') {
        const analyticsUrl =
          tabToLoad === 'overview' && dateRange !== 'all'
            ? `/admin/analytics?days=${encodeURIComponent(dateRange)}`
            : '/admin/analytics';
        const [aRes, eRes, aiRes, emailRes] = await Promise.all([
          fetchWithCache(analyticsUrl),
          fetchWithCache('/admin/error-logs').catch(() => ({ data: [] })),
          fetchWithCache('/admin/ai-health').catch(() => ({ data: null })),
          fetchWithCache('/admin/email-health').catch(() => ({ data: null })),
        ]);
        setAnalytics(aRes.data || {});
        setErrorLogs(Array.isArray(eRes.data) ? eRes.data : []);
        if (aiRes?.data) setAiHealth(aiRes.data);
        if (emailRes?.data) setEmailHealth(emailRes.data);
      } else if (DELIVERY_SUITE_TABS.has(tabToLoad)) {
        // AdminDeliverySuite manages its own live data & WebSocket refreshes directly
      } else if (
        tabToLoad === 'users' ||
        tabToLoad === 'farmers' ||
        tabToLoad === 'permissions'
      ) {
        const res = await fetchWithCache('/admin/users');
        setUsers(Array.isArray(res.data) ? res.data : []);
      } else if (tabToLoad === 'products' || tabToLoad === 'categories') {
        try {
          const res = await fetchWithCache('/admin/products');
          setProducts(Array.isArray(res.data) ? res.data : []);
        } catch (prodErr) {
          const status = prodErr?.response?.status;
          if (status === 405 || status === 404) {
            const fallbackRes = await fetchWithCache('/marketplace/supplies');
            setProducts(Array.isArray(fallbackRes.data) ? fallbackRes.data : []);
          } else {
            throw prodErr;
          }
        }
      } else if (tabToLoad === 'orders' || tabToLoad === 'payments' || tabToLoad === 'refunds') {
        const res = await fetchWithCache('/admin/orders');
        setOrders(Array.isArray(res.data) ? res.data : []);
      } else if (tabToLoad === 'disease-scans') {
        const res = await fetchWithCache('/admin/disease-scans');
        setDiseaseScans(Array.isArray(res.data) ? res.data : []);
      } else if (tabToLoad === 'feedback') {
        const res = await fetchWithCache('/admin/feedback');
        setFeedbackItems(Array.isArray(res.data) ? res.data : []);
      } else if (tabToLoad === 'inventory') {
        const [itemsRes, logsRes] = await Promise.all([
          fetchWithCache('/admin/inventory'),
          fetchWithCache('/admin/inventory/logs'),
        ]);
        setInventoryItems(Array.isArray(itemsRes.data) ? itemsRes.data : []);
        setInventoryLogs(Array.isArray(logsRes.data) ? logsRes.data : []);
      } else if (tabToLoad === 'organizations') {
        const [orgRes, inqRes] = await Promise.all([
          fetchWithCache('/organizations'),
          fetchWithCache('/admin/b2b-inquiries').catch(() => ({ data: [] })),
        ]);
        setOrganizations(Array.isArray(orgRes.data) ? orgRes.data : []);
        setB2bInquiries(Array.isArray(inqRes.data) ? inqRes.data : []);
      } else if (tabToLoad === 'schemes') {
        const res = await fetchWithCache('/schemes/?include_unapproved=true');
        setSchemes(Array.isArray(res.data) ? res.data : []);
      } else if (tabToLoad === 'experts' || tabToLoad === 'consultations') {
        try {
          const [expRes, consRes] = await Promise.all([
            fetchWithCache('/admin/experts'),
            fetchWithCache('/admin/consultations').catch(() => ({ data: [] })),
          ]);
          setExperts(Array.isArray(expRes.data) ? expRes.data : []);
          setConsultations(Array.isArray(consRes.data) ? consRes.data : []);
        } catch (expErr) {
          const status = expErr?.response?.status;
          if (status === 404 || status === 405) {
            const fallbackRes = await fetchWithCache('/consultations/experts');
            setExperts(Array.isArray(fallbackRes.data) ? fallbackRes.data : []);
            setConsultations([]);
          } else {
            throw expErr;
          }
        }
      } else if (tabToLoad === 'audit') {
        const res = await fetchWithCache('/admin/audit-logs');
        setAuditLogs(Array.isArray(res.data) ? res.data : []);
      } else if (tabToLoad === 'subscriptions') {
        const res = await fetchWithCache('/admin/subscriptions');
        setSubSummary(res.data || { total: 0, expiring_soon_count: 0, subscriptions: [] });
      } else if (tabToLoad === 'tickets') {
        const res = await fetchWithCache('/support/');
        setTickets(Array.isArray(res.data) ? res.data : []);
      } else if (tabToLoad === 'settings') {
        const res = await fetchWithCache('/admin/settings');
        setSystemSettings(res.data || null);
      }
    } catch (err) {
      const parsed = parseAdminApiError(err, tabToLoad);
      setTabErrors((prev) => ({ ...prev, [tabToLoad]: parsed }));
    } finally {
      setLoadingTab(false);
    }
  }, [activeTab, dateRange]);

  useEffect(() => {
    const roleCheck = String(user?.role || '').toUpperCase();
    if (roleCheck === 'WAREHOUSE_MANAGER' && !WAREHOUSE_ALLOWED_TABS.has(activeTab)) {
      return;
    }
    setSelectedProducts([]);
    fetchTabData(activeTab);
  }, [activeTab, fetchTabData, user?.role]);

  useEffect(() => {
    if (!autoRefresh || (activeTab !== 'overview' && activeTab !== 'analytics')) return undefined;
    const timer = setInterval(() => {
      fetchTabData(activeTab);
    }, 30000);
    return () => clearInterval(timer);
  }, [autoRefresh, activeTab, fetchTabData]);

  // Guard: role check with uppercase normalization
  const normalizedRole = String(user?.role || '').toUpperCase();
  const isWarehouseManager = normalizedRole === 'WAREHOUSE_MANAGER';
  if (normalizedRole !== 'ADMIN' && normalizedRole !== 'SUPER_ADMIN' && !isWarehouseManager) {
    return <Navigate to="/dashboard" replace />;
  }
  if (isWarehouseManager && !WAREHOUSE_ALLOWED_TABS.has(activeTab)) {
    return <Navigate to="/admin/delivery-dashboard" replace />;
  }

  // ─── Action Handlers ────────────────────────────────────────────────────────
  const handleSaveUser = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingUser) {
        const res = await api.put(`/admin/users/${editingUser.id}`, {
          name: userForm.name,
          email: userForm.email,
          languages: userForm.languages,
        });
        toast.success('User profile updated');
        setUsers((prev) =>
          prev.map((u) => (u.id === editingUser.id ? { ...u, ...(res.data || {}), name: userForm.name, email: userForm.email } : u))
        );
      } else {
        const res = await api.post('/admin/users', userForm);
        toast.success('User account created');
        setUsers((prev) => [res.data, ...prev]);
      }
      setShowUserModal(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save user');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleUserStatus = async (userId, isActive) => {
    try {
      const nextActive = isActive === false;
      await api.put(`/admin/users/${userId}`, { is_active: nextActive });
      toast.success(nextActive ? 'User unblocked successfully' : 'User suspended successfully');
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, is_active: nextActive } : u)));
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update user status');
    }
  };

  const executeDeleteUser = async () => {
    if (!deleteConfirmId) return;
    try {
      await api.delete(`/admin/users/${deleteConfirmId}`);
      toast.success('User deleted permanently');
      setUsers((prev) => prev.filter((u) => u.id !== deleteConfirmId));
      setDeleteConfirmId(null);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to delete user');
    }
  };

  const submitRoleChange = async (e) => {
    e.preventDefault();
    if (!roleUser) return;
    try {
      await api.put(`/admin/users/${roleUser.id}/role`, { role: selectedRole });
      toast.success(`Role updated to ${selectedRole}`);
      setUsers((prev) => prev.map((u) => (u.id === roleUser.id ? { ...u, role: selectedRole } : u)));
      setShowRoleModal(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update role');
    }
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...productForm,
        price: parseFloat(productForm.price),
        stock_quantity: parseInt(productForm.stock_quantity, 10) || 0,
        discount_percentage: parseFloat(productForm.discount_percentage) || 0,
        gst_rate: productForm.gst_rate !== '' && productForm.gst_rate !== undefined ? parseFloat(productForm.gst_rate) : undefined,
      };
      if (editingProduct) {
        const res = await api.put(`/admin/products/${editingProduct.id}`, payload);
        toast.success('Product updated');
        setProducts((prev) => prev.map((p) => (p.id === editingProduct.id ? res.data : p)));
      } else {
        const res = await api.post('/admin/products', payload);
        toast.success('Product created');
        setProducts((prev) => [res.data, ...prev]);
      }
      setShowProductModal(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save product');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyBulkDiscount = async (discountVal) => {
    const discount = parseFloat(discountVal);
    if (isNaN(discount) || discount < 0 || discount > 100) {
      toast.error('Enter a valid discount percentage (0-100)');
      return;
    }
    try {
      await api.post('/admin/products/bulk', {
        product_ids: selectedProducts,
        action: 'discount',
        discount_percentage: discount,
      });
      toast.success(`Applied ${discount}% discount to ${selectedProducts.length} products`);
      setProducts((prev) =>
        prev.map((p) => (selectedProducts.includes(p.id) ? { ...p, discount_percentage: discount } : p))
      );
      setSelectedProducts([]);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Bulk discount update failed');
    }
  };

  const handleSaveScheme = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingScheme) {
        const res = await api.put(`/schemes/${editingScheme.id}`, schemeForm);
        toast.success('Government scheme updated');
        setSchemes((prev) => prev.map((s) => (s.id === editingScheme.id ? res.data : s)));
      } else {
        const res = await api.post('/schemes/', schemeForm);
        toast.success('Government scheme published');
        setSchemes((prev) => [res.data, ...prev]);
      }
      setShowSchemeModal(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save scheme');
    } finally {
      setSaving(false);
    }
  };

  const handleRepairVerifiedSchemes = async () => {
    setRepairingSchemes(true);
    try {
      const res = await api.post('/schemes/repair-verified');
      const fresh = await api.get('/schemes/?include_unapproved=true');
      setSchemes(Array.isArray(fresh.data) ? fresh.data : []);
      toast.success(
        `Verified baseline synced (${res.data?.repaired || 0} updated, ${res.data?.created || 0} added)`
      );
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to sync verified scheme baseline');
    } finally {
      setRepairingSchemes(false);
    }
  };

  const handleSaveOrg = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingOrg) {
        const res = await api.put(`/organizations/${editingOrg.id}`, orgForm);
        toast.success('FPO updated');
        setOrganizations((prev) => prev.map((o) => (o.id === editingOrg.id ? { ...o, ...res.data, ...orgForm } : o)));
      } else {
        const res = await api.post('/organizations', orgForm);
        toast.success('FPO created');
        setOrganizations((prev) => [...prev, { id: res.data.id, ...orgForm, member_count: res.data.member_count ?? 1 }]);
      }
      setShowOrgModal(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save FPO');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenOrgMembers = async (org) => {
    setMembersOrg(org);
    setMemberEmailInput('');
    try {
      const res = await api.get(`/organizations/${org.id}/members`);
      setOrgMembers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load FPO members');
      setOrgMembers([]);
    }
  };

  const handleAddOrgMember = async (e) => {
    e.preventDefault();
    if (!membersOrg || !memberEmailInput.trim()) return;
    try {
      await api.post(`/organizations/${membersOrg.id}/members`, {
        email: memberEmailInput.trim().toLowerCase(),
        role: memberRoleInput,
      });
      toast.success('Member added to FPO');
      setMemberEmailInput('');
      const res = await api.get(`/organizations/${membersOrg.id}/members`);
      const updatedList = Array.isArray(res.data) ? res.data : [];
      setOrgMembers(updatedList);
      setOrganizations((prev) =>
        prev.map((o) => (o.id === membersOrg.id ? { ...o, member_count: updatedList.length } : o))
      );
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to add member');
    }
  };

  const handleRemoveOrgMember = async (memberId) => {
    if (!membersOrg) return;
    try {
      await api.delete(`/organizations/${membersOrg.id}/members/${memberId}`);
      toast.success('Member removed');
      const next = orgMembers.filter((m) => m.id !== memberId);
      setOrgMembers(next);
      setOrganizations((prev) => prev.map((o) => (o.id === membersOrg.id ? { ...o, member_count: next.length } : o)));
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to remove member');
    }
  };

  const handleSaveExpert = async (e) => {
    e.preventDefault();
    if (saving) return;
    setExpertEmailError('');
    setSaving(true);
    try {
      if (editingExpert) {
        const res = await api.put(`/admin/users/${editingExpert.id}`, {
          name: expertForm.name,
          email: expertForm.email.trim() || undefined,
          languages: expertForm.languages,
        });
        if (res.data?.id !== editingExpert.id) throw new Error('Update not confirmed');
        toast.success('Expert updated');
        setExperts((prev) => prev.map((x) => (x.id === editingExpert.id ? { ...x, ...(res.data || {}), lang: expertForm.languages } : x)));
      } else {
        const res = await api.post('/admin/experts', {
          name: expertForm.name,
          email: expertForm.email,
          password: expertForm.password,
          languages: expertForm.languages,
          title: expertForm.title,
          fee_per_consultation: Number(expertForm.fee_per_consultation || 0),
        });
        toast.success('Verified Agronomy Expert created');
        setExperts((prev) => [res.data, ...prev]);
      }
      setShowExpertModal(false);
    } catch (err) {
      const detail = err.response?.data?.detail;
      if ([400,409].includes(err.response?.status) && typeof detail === 'string' && /email/i.test(detail)) {
        setExpertEmailError('Another account already uses this email. Enter an unused address.');
      } else {
        toast.error(typeof detail === 'string' ? detail : 'Could not confirm the save. Check the profile before retrying.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleGenericConfirm = async () => {
    const { actionType, payload } = confirmModalState;
    try {
      if (actionType === 'delete_product') {
        await api.delete(`/admin/products/${payload}`);
        toast.success('Product deleted');
        setProducts((prev) => prev.filter((p) => p.id !== payload));
        setSelectedProducts((prev) => prev.filter((pid) => pid !== payload));
      } else if (actionType === 'bulk_delete_products') {
        await api.post('/admin/products/bulk', { product_ids: payload, action: 'delete' });
        toast.success(`Deleted ${payload.length} products`);
        setProducts((prev) => prev.filter((p) => !payload.includes(p.id)));
        setSelectedProducts([]);
      } else if (actionType === 'delete_org') {
        await api.delete(`/organizations/${payload}`);
        toast.success('FPO deleted');
        setOrganizations((prev) => prev.filter((o) => o.id !== payload));
      } else if (actionType === 'delete_expert') {
        await api.delete(`/admin/users/${payload}`);
        toast.success('Expert deleted');
        setExperts((prev) => prev.filter((x) => x.id !== payload));
      } else if (actionType === 'delete_scheme') {
        await api.delete(`/schemes/${payload}`);
        toast.success('Scheme deleted');
        setSchemes((prev) => prev.filter((s) => s.id !== payload));
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Action failed');
    } finally {
      setConfirmModalState({ isOpen: false, actionType: null, payload: null, title: '', message: '' });
    }
  };

  const activeModuleMeta = ADMIN_MODULES.find((m) => m.id === activeTab) || ADMIN_MODULES[0];
  const isOverviewFamily = activeTab === 'overview' || activeTab === 'analytics' || activeTab === 'error-logs';

  return (
    <div className="max-w-[1440px] mx-auto w-full min-w-0 overflow-x-hidden pb-12">
      <ConfirmModal
        isOpen={confirmModalState.isOpen}
        title={confirmModalState.title}
        message={confirmModalState.message}
        onConfirm={handleGenericConfirm}
        onClose={() => setConfirmModalState({ isOpen: false, actionType: null, payload: null, title: '', message: '' })}
      />

      {!isOverviewFamily && (
        <div className="mb-5">
          <h1 className="agri-page-title text-[#0F172A] dark:text-white">
            {activeModuleMeta.label}
          </h1>
          {activeModuleMeta.description && (
            <p className="agri-page-subtitle text-[#64748B] dark:text-slate-400 mt-1">
              {activeModuleMeta.description}
            </p>
          )}
        </div>
      )}

      {activeTab === 'assistant' && <AssistantManagement />}
      {isOverviewFamily && (
        <AdminOverviewModule
          mode={activeTab}
          analytics={analytics}
          errorLogs={errorLogs}
          aiHealth={aiHealth}
          emailHealth={emailHealth}
          loading={loadingTab}
          errorInfo={tabErrors[activeTab]}
          dateRange={dateRange}
          onDateRangeChange={(nextRange) => setDateRange(nextRange)}
          autoRefresh={autoRefresh}
          onToggleAutoRefresh={() => setAutoRefresh((v) => !v)}
          onRefresh={() => fetchTabData(activeTab)}
          onNavigateTab={handleSelectTab}
          onSendTestEmail={async (recipientEmail) => {
            try {
              const { data } = await api.post('/admin/email-health/test', {
                recipient_email: recipientEmail || undefined,
              });
              if (data?.status) setEmailHealth(data.status);
              if (data?.sent) {
                toast.success(`Provider (${data.provider}) accepted diagnostic email.`);
              } else {
                toast.error(data?.reason || 'Diagnostic email submission failed.');
              }
              return data;
            } catch (err) {
              const msg = err.response?.data?.detail || 'Test email trigger failed';
              toast.error(msg);
              return { sent: false, reason: msg };
            }
          }}
          onResetAiHealth={async () => {
            try {
              await api.post('/admin/ai-health/reset');
              toast.success('AI model cooldowns reset');
              fetchTabData(activeTab);
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to reset AI health');
            }
          }}
          onSyncMarketData={async () => {
            try {
              const { data } = await api.post('/admin/commodity/sync');
              if (!data?.live_api_configured) {
                toast.warning(data?.config_warning || 'DATA_GOV_API_KEY is not configured on backend.');
              } else if (data?.error) {
                toast.error(`Agmarknet sync error: ${data.error}`);
              } else {
                toast.success(`Synced ${data?.synced ?? 0} Agmarknet records (${data?.pages_fetched ?? 0} pages)`);
              }
              fetchTabData(activeTab);
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to trigger Agmarknet sync');
            }
          }}
          onImportMarketCsv={async (file) => {
            try {
              const formData = new FormData();
              formData.append('file', file);
              const { data } = await api.post('/admin/commodity/import-csv', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
              });
              toast.success(`Imported ${data?.imported ?? 0} verified market records (${data?.skipped ?? 0} skipped)`);
              fetchTabData(activeTab);
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to import CSV market dataset');
            }
          }}
          onResolveError={async (eid) => {
            try {
              await api.post(`/admin/error-logs/${eid}/resolve`);
              toast.success('Incident marked resolved');
              setErrorLogs((prev) => prev.map((row) => ((row.id || row._id) === eid ? { ...row, resolved: true } : row)));
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to resolve error');
            }
          }}
        />
      )}

      {(activeTab === 'sellers' ||
        activeTab === 'moderation' ||
        activeTab === 'data-quality' ||
        activeTab === 'coupons' ||
        activeTab === 'reviews' ||
        activeTab === 'settlements') && (
        <AdminMarketplaceGovModule mode={activeTab} />
      )}

      {(activeTab === 'users' ||
        activeTab === 'farmers' ||
        activeTab === 'permissions' ||
        activeTab === 'experts' ||
        activeTab === 'consultations') && (
        <AdminUsersAndExpertsModule
          mode={activeTab}
          users={users}
          experts={experts}
          consultations={consultations}
          loading={loadingTab}
          errorInfo={tabErrors[activeTab]}
          onRefresh={() => fetchTabData(activeTab)}
          onOpenRoleModal={(u) => {
            setRoleUser(u);
            setSelectedRole(normalizeUserRole(u.role));
            setShowRoleModal(true);
          }}
          onOpenUserEditModal={(u) => {
            setEditingUser(u);
            setUserForm({ name: u.name || '', email: u.email || '', password: '', role: u.role || 'FARMER', languages: u.languages || '' });
            setShowUserModal(true);
          }}
          onOpenCreateUserModal={() => {
            setEditingUser(null);
            setUserForm({
              name: '',
              email: '',
              password: '',
              role: activeTab === 'delivery-partners' ? 'DELIVERY_PARTNER' : 'FARMER',
              languages: 'English, Hindi',
            });
            setShowUserModal(true);
          }}
          onToggleUserStatus={handleToggleUserStatus}
          onRequestDeleteUser={(uid) => setDeleteConfirmId(uid)}
          onOpenCreateExpertModal={() => {
            setEditingExpert(null);
            setExpertForm({ name: '', email: '', password: '', languages: 'English, Hindi, Kannada', title: 'Senior Agronomy Specialist', fee_per_consultation: 199 });
            setExpertEmailError('');
            setShowExpertModal(true);
          }}
          onOpenEditExpertModal={(exp) => {
            setEditingExpert(exp);
            setExpertForm({
              name: exp.name || '',
              email: exp.email || '',
              password: '',
              languages: [exp.lang || exp.languages || 'English'].flat().join(', '),
              title: exp.title || 'Senior Agronomy Specialist',
              fee_per_consultation: exp.price || 0,
            });
            setExpertEmailError('');
            setShowExpertModal(true);
          }}
          onToggleVerifyExpert={async (exp) => {
            try {
              const nextVal = exp.is_verified === false;
              await api.patch(`/admin/experts/${exp.id}/verify`, { is_verified: nextVal });
              toast.success(nextVal ? 'Expert verified' : 'Expert verification revoked');
              setExperts((prev) => prev.map((x) => (x.id === exp.id ? { ...x, is_verified: nextVal } : x)));
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to update expert verification');
            }
          }}
          onRequestDeleteExpert={(eid) =>
            setConfirmModalState({
              isOpen: true,
              actionType: 'delete_expert',
              payload: eid,
              title: 'Delete Expert',
              message: "Are you sure you want to permanently delete this expert's account?",
            })
          }
          onUpdateConsultationStatus={async (cid, statusVal) => {
            try {
              await api.patch(`/admin/consultations/${cid}/status`, { status: statusVal });
              toast.success(`Consultation marked ${statusVal}`);
              setConsultations((prev) => prev.map((c) => (c.id === cid ? { ...c, status: statusVal } : c)));
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to update consultation status');
            }
          }}
        />
      )}

      {(activeTab === 'products' ||
        activeTab === 'orders' ||
        activeTab === 'payments' ||
        activeTab === 'refunds' ||
        activeTab === 'inventory' ||
        activeTab === 'organizations' ||
        activeTab === 'schemes') && (
        <AdminCatalogAndOpsModule
          mode={activeTab}
          loading={loadingTab}
          errorInfo={tabErrors[activeTab]}
          onRefresh={() => fetchTabData(activeTab)}
          products={products}
          selectedProducts={selectedProducts}
          onToggleSelectProduct={(id) =>
            setSelectedProducts((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]))
          }
          onToggleSelectAllProducts={() =>
            setSelectedProducts((prev) => (prev.length === products.length ? [] : products.map((p) => p.id)))
          }
          onOpenAddProductModal={() => {
            setEditingProduct(null);
            setProductForm({
              name: '',
              category: 'Seeds',
              brand: '',
              pack_size: '',
              gst_rate: '',
              safety_precautions: '',
              price: '',
              description: '',
              dosage_per_acre: '',
              is_organic: false,
              image_url: '',
              stock_quantity: 100,
              discount_percentage: 0,
            });
            setShowProductModal(true);
          }}
          onOpenEditProductModal={(p) => {
            setEditingProduct(p);
            setProductForm({
              name: p.name || '',
              category: p.category || 'Seeds',
              brand: p.brand || '',
              pack_size: p.pack_size || '',
              gst_rate: p.gst_rate ?? '',
              safety_precautions: p.safety_precautions || '',
              price: p.price ?? '',
              description: p.description || '',
              dosage_per_acre: p.dosage_per_acre || '',
              is_organic: p.is_organic || false,
              image_url: p.image_url || '',
              stock_quantity: p.stock_quantity ?? 100,
              discount_percentage: p.discount_percentage ?? 0,
            });
            setShowProductModal(true);
          }}
          onRequestDeleteProduct={(id) =>
            setConfirmModalState({
              isOpen: true,
              actionType: 'delete_product',
              payload: id,
              title: 'Delete Product',
              message: 'Are you sure you want to permanently delete this product?',
            })
          }
          onRequestBulkDeleteProducts={() =>
            setConfirmModalState({
              isOpen: true,
              actionType: 'bulk_delete_products',
              payload: selectedProducts,
              title: 'Bulk Delete Products',
              message: `Permanently delete ${selectedProducts.length} selected products?`,
            })
          }
          onApplyBulkDiscount={handleApplyBulkDiscount}
          orders={orders}
          onUpdateOrderStatus={async (orderRef, newStatus) => {
            try {
              await api.patch(`/admin/orders/${orderRef}/status`, { status: newStatus });
              toast.success(`Order ${orderRef} marked ${newStatus}`);
              setOrders((prev) => prev.map((o) => (o.order_ref === orderRef ? { ...o, status: newStatus } : o)));
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to update order status');
            }
          }}
          onOpenRefundModal={(ord) => {
            setRefundOrder(ord);
            setRefundReason('Admin processed refund');
          }}
          inventoryItems={inventoryItems}
          inventoryLogs={inventoryLogs}
          organizations={organizations}
          b2bInquiries={b2bInquiries}
          onOpenCreateOrgModal={() => {
            setEditingOrg(null);
            setOrgForm({ name: '', org_type: 'Co-op' });
            setShowOrgModal(true);
          }}
          onOpenEditOrgModal={(org) => {
            setEditingOrg(org);
            setOrgForm({ name: org.name || '', org_type: org.org_type || 'Co-op' });
            setShowOrgModal(true);
          }}
          onRequestDeleteOrg={(id) =>
            setConfirmModalState({
              isOpen: true,
              actionType: 'delete_org',
              payload: id,
              title: 'Delete FPO',
              message: 'Permanently delete this FPO and its member associations?',
            })
          }
          onOpenOrgMembersModal={handleOpenOrgMembers}
          onUpdateB2bInquiryStatus={async (inqId, st) => {
            try {
              await api.patch(`/admin/b2b-inquiries/${inqId}`, { status: st });
              toast.success(`Inquiry marked ${st}`);
              setB2bInquiries((prev) => prev.map((r) => ((r.id || r._id) === inqId ? { ...r, status: st } : r)));
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to update B2B inquiry');
            }
          }}
          schemes={schemes}
          repairingSchemes={repairingSchemes}
          onRepairVerifiedSchemes={handleRepairVerifiedSchemes}
          onOpenCreateSchemeModal={() => {
            setEditingScheme(null);
            setSchemeForm({
              scheme_code: '',
              title: '',
              category: 'Income Support',
              description: '',
              eligibility: '',
              apply_link: '',
              state: 'All India',
              official_source: '',
              last_verified_at: new Date().toISOString().slice(0, 10),
              kannada_summary: '',
              hindi_summary: '',
              is_approved: true,
              is_active: true,
            });
            setShowSchemeModal(true);
          }}
          onOpenEditSchemeModal={(s) => {
            setEditingScheme(s);
            setSchemeForm({
              scheme_code: s.scheme_code || '',
              title: s.title || '',
              category: s.category || 'Income Support',
              description: s.description || '',
              eligibility: s.eligibility || '',
              apply_link: s.apply_link || '',
              state: s.state || 'All India',
              official_source: s.official_source || '',
              last_verified_at: s.last_verified_at || new Date().toISOString().slice(0, 10),
              kannada_summary: s.kannada_summary || '',
              hindi_summary: s.hindi_summary || '',
              is_approved: s.is_approved !== false,
              is_active: s.is_active !== false,
            });
            setShowSchemeModal(true);
          }}
          onRequestDeleteScheme={(sid) =>
            setConfirmModalState({
              isOpen: true,
              actionType: 'delete_scheme',
              payload: sid,
              title: 'Delete Scheme',
              message: 'Are you sure you want to permanently remove this government scheme?',
            })
          }
        />
      )}

      {DELIVERY_SUITE_TABS.has(activeTab) && (
        <AdminDeliverySuite mode={activeTab} onNavigateTab={handleSelectTab} />
      )}

      {(activeTab === 'categories' ||
        activeTab === 'disease-scans' ||
        activeTab === 'feedback') && (
        <AdminOperationsModules
          mode={activeTab}
          loading={loadingTab}
          errorInfo={tabErrors[activeTab]}
          onRefresh={() => fetchTabData(activeTab)}
          products={products}
          deliveriesData={deliveriesData}
          diseaseScans={diseaseScans}
          feedbackItems={feedbackItems}
          onNavigateTab={handleSelectTab}
          onAssignDriver={async (orderId, driverId) => {
            try {
              const res = await api.patch(`/admin/deliveries/${orderId}/assign`, { driver_id: driverId });
              toast.success(`Assigned to ${res.data?.driver_name || 'Delivery Partner'}`);
              setDeliveriesData((prev) => ({
                ...prev,
                deliveries: (prev.deliveries || []).map((d) =>
                  d.order_id === orderId ? { ...d, driver_id: driverId, driver_name: res.data?.driver_name } : d
                ),
              }));
              return true;
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to assign delivery partner');
              return false;
            }
          }}
        />
      )}

      {activeTab === 'cms' && <CMS />}
      {activeTab === 'ads' && <AdminAdsManagement />}

      {(activeTab === 'subscriptions' ||
        activeTab === 'tickets' ||
        activeTab === 'audit' ||
        activeTab === 'settings') && (
        <AdminGovernanceModule
          mode={activeTab}
          loading={loadingTab}
          errorInfo={tabErrors[activeTab]}
          onRefresh={() => fetchTabData(activeTab)}
          subSummary={subSummary}
          onUpdateSubscription={async (subId, payload) => {
            try {
              const res = await api.patch(`/admin/subscriptions/${subId}`, payload);
              toast.success('Subscription updated');
              setSubSummary((prev) => ({
                ...prev,
                subscriptions: (prev.subscriptions || []).map((s) =>
                  (s.id || s._id) === subId ? { ...s, ...res.data } : s
                ),
              }));
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to update subscription');
            }
          }}
          tickets={tickets}
          onUpdateTicketStatus={async (tid, newStatus) => {
            try {
              const res = await api.put(`/support/${tid}/status`, { status: newStatus });
              toast.success(`Ticket marked ${newStatus}`);
              setTickets((prev) => prev.map((x) => (x.id === tid ? res.data : x)));
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to update ticket status');
            }
          }}
          onReplyTicket={async (tid, message) => {
            try {
              const res = await api.post(`/support/${tid}/messages`, { message });
              toast.success('Reply posted to ticket');
              setTickets((prev) =>
                prev.map((x) => (x.id === tid ? { ...x, messages: [...(x.messages || []), res.data] } : x))
              );
              return true;
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to post reply');
              return false;
            }
          }}
          auditLogs={auditLogs}
          systemSettings={systemSettings}
          savingSettings={saving}
          onSaveSystemSettings={async (formValues) => {
            setSaving(true);
            try {
              const res = await api.put('/admin/settings', formValues);
              setSystemSettings(res.data);
              toast.success('Platform settings saved and audited');
            } catch (err) {
              toast.error(err.response?.data?.detail || 'Failed to save system settings');
            } finally {
              setSaving(false);
            }
          }}
        />
      )}

      {/* ─── Slide-Over Side Drawers for Record Editing ───────────────────────── */}
      <AdminDetailDrawer
        open={showUserModal}
        onClose={() => setShowUserModal(false)}
        title={editingUser ? 'Edit User Profile' : 'Create User Account'}
        subtitle={editingUser ? `Updating ${editingUser.email}` : 'Provision a verified platform account'}
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1 text-[#0F172A] dark:text-slate-300">Full Name</label>
            <input required type="text" value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1 text-[#0F172A] dark:text-slate-300">Email Address</label>
            <input required type="email" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-sm" />
          </div>
          {!editingUser && (
            <>
              <div>
                <label className="block text-xs font-semibold mb-1 text-[#0F172A] dark:text-slate-300">Password</label>
                <input required minLength="6" type="password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-[#0F172A] dark:text-slate-300">Role</label>
                <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })} className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-sm">
                  <option value="FARMER">Farmer</option>
                  <option value="AGRONOMY_EXPERT">Agronomy Expert</option>
                  <option value="DELIVERY_PARTNER">Delivery Partner</option>
                  <option value="WAREHOUSE_MANAGER">Warehouse Manager</option>
                  <option value="NURSERY_MANAGER">Nursery Manager</option>
                  <option value="SELLER">Seller / Vendor</option>
                  <option value="ADVERTISER">Advertiser</option>
                  <option value="ADMIN">Admin</option>
                  <option value="SUPER_ADMIN">Super Admin</option>
                </select>
              </div>
            </>
          )}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={() => setShowUserModal(false)} className="flex-1 py-2.5 border border-[#E2E8F0] dark:border-slate-700 rounded-lg font-medium text-sm cursor-pointer">Cancel</button>
            <button type="submit" disabled={saving} className="flex-1 py-2.5 bg-[#047857] text-white rounded-lg font-semibold text-sm hover:bg-emerald-800 disabled:opacity-60 cursor-pointer">{saving ? 'Saving...' : editingUser ? 'Update User' : 'Create User'}</button>
          </div>
        </form>
      </AdminDetailDrawer>

      <AdminDetailDrawer
        open={showRoleModal}
        onClose={() => setShowRoleModal(false)}
        title="Change Role"
        subtitle={`Assign role for ${roleUser?.name || ''}`}
      >
        <form onSubmit={submitRoleChange} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1.5 text-[#0F172A] dark:text-slate-300">Select Role</label>
            <select required value={selectedRole} onChange={(e) => setSelectedRole(e.target.value)} className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-sm font-medium">
              <option value="FARMER">Farmer (Default)</option>
              <option value="AGRONOMY_EXPERT">Agronomy Expert</option>
              <option value="DELIVERY_PARTNER">Delivery Partner</option>
              <option value="WAREHOUSE_MANAGER">Warehouse Manager</option>
              <option value="NURSERY_MANAGER">Nursery Manager</option>
              <option value="SELLER">Seller / Vendor</option>
              <option value="ADVERTISER">Advertiser</option>
              <option value="ADMIN">Admin</option>
              <option value="SUPER_ADMIN">Super Admin</option>
            </select>
          </div>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={() => setShowRoleModal(false)} className="flex-1 py-2.5 border border-[#E2E8F0] dark:border-slate-700 rounded-lg font-medium text-sm cursor-pointer">Cancel</button>
            <button type="submit" className="flex-1 py-2.5 bg-[#047857] text-white rounded-lg font-semibold text-sm hover:bg-emerald-800 cursor-pointer">Update Role</button>
          </div>
        </form>
      </AdminDetailDrawer>

      <AnimatePresence>
        {deleteConfirmId && (
          <motion.div className="fixed inset-0 z-[60] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setDeleteConfirmId(null)} />
            <motion.div initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }} className="relative bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xl w-full max-w-sm p-6 text-center">
              <div className="w-12 h-12 bg-rose-100 rounded-full flex items-center justify-center mx-auto mb-4 text-rose-600"><Trash2 size={22} /></div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-white mb-2">Delete User</h3>
              <p className="text-xs text-[#64748B] mb-6">This action permanently removes the user and revokes all active sessions.</p>
              <div className="flex gap-3">
                <button type="button" onClick={() => setDeleteConfirmId(null)} className="flex-1 py-2 border border-[#E2E8F0] dark:border-slate-700 rounded-lg font-medium text-sm cursor-pointer">Cancel</button>
                <button type="button" onClick={executeDeleteUser} className="flex-1 py-2 bg-rose-600 text-white rounded-lg font-semibold text-sm hover:bg-rose-700 cursor-pointer">Yes, Delete</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AdminDetailDrawer
        open={showProductModal}
        onClose={() => setShowProductModal(false)}
        title={editingProduct ? 'Edit Product' : 'Add New Product'}
        subtitle={editingProduct ? `SKU ID: ${editingProduct.id}` : 'Add item to verified marketplace catalog'}
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Product Name</label>
            <input required type="text" value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} className="w-full px-3.5 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Category</label>
              <select required value={productForm.category} onChange={(e) => setProductForm({ ...productForm, category: e.target.value })} className="w-full px-3.5 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm">
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Price (INR)</label>
              <input required type="number" step="0.01" min="0" value={productForm.price} onChange={(e) => setProductForm({ ...productForm, price: e.target.value })} className="w-full px-3.5 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Stock Quantity</label>
              <input type="number" min="0" value={productForm.stock_quantity} onChange={(e) => setProductForm({ ...productForm, stock_quantity: e.target.value })} className="w-full px-3.5 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Discount (%)</label>
              <input type="number" step="0.1" min="0" max="100" value={productForm.discount_percentage} onChange={(e) => setProductForm({ ...productForm, discount_percentage: e.target.value })} className="w-full px-3.5 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Description</label>
            <textarea rows={2} value={productForm.description} onChange={(e) => setProductForm({ ...productForm, description: e.target.value })} className="w-full px-3.5 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3 items-center">
            <div>
              <label className="block text-xs font-semibold mb-1">Dosage per Acre</label>
              <input type="text" value={productForm.dosage_per_acre} onChange={(e) => setProductForm({ ...productForm, dosage_per_acre: e.target.value })} className="w-full px-3.5 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
            </div>
            <label className="flex items-center gap-2 pt-5 cursor-pointer">
              <input type="checkbox" checked={productForm.is_organic} onChange={(e) => setProductForm({ ...productForm, is_organic: e.target.checked })} className="w-4 h-4 rounded text-[#047857]" />
              <span className="text-xs font-semibold">Organic Certified</span>
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Brand</label>
              <input type="text" value={productForm.brand || ''} onChange={(e) => setProductForm({ ...productForm, brand: e.target.value })} placeholder="Brand" className="w-full px-3 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Pack Size</label>
              <input type="text" value={productForm.pack_size || ''} onChange={(e) => setProductForm({ ...productForm, pack_size: e.target.value })} placeholder="1 kg" className="w-full px-3 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">GST (%)</label>
              <input type="number" step="0.5" min="0" max="28" value={productForm.gst_rate ?? ''} onChange={(e) => setProductForm({ ...productForm, gst_rate: e.target.value })} placeholder="5" className="w-full px-3 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Safety Precautions</label>
            <input type="text" value={productForm.safety_precautions || ''} onChange={(e) => setProductForm({ ...productForm, safety_precautions: e.target.value })} placeholder="Storage & safety instructions..." className="w-full px-3.5 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Image URL</label>
            <input type="url" value={productForm.image_url} onChange={(e) => setProductForm({ ...productForm, image_url: e.target.value })} placeholder="https://..." className="w-full px-3.5 py-2 border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 rounded-lg text-sm" />
          </div>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={() => setShowProductModal(false)} className="flex-1 py-2.5 border border-[#E2E8F0] dark:border-slate-700 rounded-lg font-medium text-sm cursor-pointer">Cancel</button>
            <button type="submit" disabled={saving} className="flex-1 py-2.5 bg-[#047857] text-white rounded-lg font-semibold text-sm hover:bg-emerald-800 disabled:opacity-60 cursor-pointer">{saving ? 'Saving...' : editingProduct ? 'Update Product' : 'Add Product'}</button>
          </div>
        </form>
      </AdminDetailDrawer>

      <AdminDetailDrawer
        open={showExpertModal}
        onClose={() => setShowExpertModal(false)}
        title={editingExpert ? 'Edit Expert Profile' : 'Register Agronomy Expert'}
        subtitle={editingExpert ? `Specialist: ${editingExpert.email || editingExpert.name}` : 'Onboard a verified agronomy specialist'}
      >
        <form onSubmit={handleSaveExpert} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Full Name</label>
            <input required type="text" value={expertForm.name} onChange={(e) => setExpertForm({ ...expertForm, name: e.target.value })} className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-sm" />
          </div>
          <div>
            <label htmlFor="expert-email" className="block text-xs font-semibold mb-1">Email Address</label>
            <input id="expert-email" type="email" required={!editingExpert || Boolean(editingExpert.email)}
              aria-invalid={!!expertEmailError} aria-describedby={expertEmailError ? 'expert-email-error' : undefined}
              value={expertForm.email} disabled={saving}
              onChange={e => { setExpertEmailError(''); setExpertForm({ ...expertForm, email:e.target.value }); }}
              className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 aria-invalid:border-red-500 rounded-lg text-sm" />
            {expertEmailError && <div className="mt-2 text-sm">
              <p id="expert-email-error" role="alert" className="text-red-700 dark:text-red-300">{expertEmailError}</p>
              {editingExpert?.email && expertForm.email !== editingExpert.email &&
                <button type="button" className="min-h-11 underline font-semibold text-emerald-800 dark:text-emerald-300"
                  onClick={() => { setExpertEmailError(''); setExpertForm(prev => ({...prev,email:editingExpert.email})); }}>
                  Keep original email
                </button>}
            </div>}
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Spoken Languages</label>
            <input required type="text" value={expertForm.languages} onChange={(e) => setExpertForm({ ...expertForm, languages: e.target.value })} className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-sm" />
          </div>
          {!editingExpert && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Title</label>
                  <input type="text" value={expertForm.title} onChange={(e) => setExpertForm({ ...expertForm, title: e.target.value })} className="w-full px-3.5 py-2 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Fee (INR)</label>
                  <input type="number" min="0" value={expertForm.fee_per_consultation} onChange={(e) => setExpertForm({ ...expertForm, fee_per_consultation: e.target.value })} className="w-full px-3.5 py-2 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-sm" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Initial Password</label>
                <input required minLength="6" type="password" value={expertForm.password} onChange={(e) => setExpertForm({ ...expertForm, password: e.target.value })} className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-sm" />
              </div>
            </>
          )}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={() => setShowExpertModal(false)} className="flex-1 py-2.5 border border-[#E2E8F0] dark:border-slate-700 rounded-lg font-medium text-sm cursor-pointer">Cancel</button>
            <button type="submit" disabled={saving} className="flex-1 py-2.5 bg-[#047857] text-white rounded-lg font-semibold text-sm hover:bg-emerald-800 disabled:opacity-60 cursor-pointer">{saving ? 'Saving...' : editingExpert ? 'Save Changes' : 'Create Expert'}</button>
          </div>
        </form>
      </AdminDetailDrawer>

      <AnimatePresence>
        {showSchemeModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setShowSchemeModal(false)} />
            <motion.div initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }} className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg overflow-hidden">
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2"><ShieldCheck className="text-blue-600" /> {editingScheme ? 'Edit Government Scheme' : 'Add Government Scheme'}</h3>
                <button type="button" onClick={() => setShowSchemeModal(false)} className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"><X size={18} /></button>
              </div>
              <form onSubmit={handleSaveScheme} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">Scheme Title</label>
                    <input required type="text" value={schemeForm.title} onChange={(e) => setSchemeForm({ ...schemeForm, title: e.target.value })} className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Category</label>
                    <input type="text" value={schemeForm.category} onChange={(e) => setSchemeForm({ ...schemeForm, category: e.target.value })} placeholder="Income Support / Crop Insurance" className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Description (English)</label>
                  <textarea required rows={2} value={schemeForm.description} onChange={(e) => setSchemeForm({ ...schemeForm, description: e.target.value })} className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">Eligibility</label>
                    <input required type="text" value={schemeForm.eligibility} onChange={(e) => setSchemeForm({ ...schemeForm, eligibility: e.target.value })} className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">State / Region</label>
                    <input type="text" value={schemeForm.state} onChange={(e) => setSchemeForm({ ...schemeForm, state: e.target.value })} placeholder="All India / Karnataka" className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">Official Portal URL</label>
                    <input required type="url" value={schemeForm.apply_link} onChange={(e) => setSchemeForm({ ...schemeForm, apply_link: e.target.value })} placeholder="https://..." className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Last Verified Date</label>
                    <input type="date" value={schemeForm.last_verified_at} onChange={(e) => setSchemeForm({ ...schemeForm, last_verified_at: e.target.value })} className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Official Source / Agency</label>
                  <input type="text" value={schemeForm.official_source} onChange={(e) => setSchemeForm({ ...schemeForm, official_source: e.target.value })} placeholder="Ministry of Agriculture / Dept of Agriculture Karnataka" className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">Kannada Summary</label>
                    <textarea rows={2} value={schemeForm.kannada_summary} onChange={(e) => setSchemeForm({ ...schemeForm, kannada_summary: e.target.value })} className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Hindi Summary</label>
                    <textarea rows={2} value={schemeForm.hindi_summary} onChange={(e) => setSchemeForm({ ...schemeForm, hindi_summary: e.target.value })} className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                  </div>
                </div>
                <div className="flex items-center gap-6 pt-1">
                  <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                    <input type="checkbox" checked={schemeForm.is_approved} onChange={(e) => setSchemeForm({ ...schemeForm, is_approved: e.target.checked })} className="w-4 h-4 rounded text-blue-600" />
                    Approved for Public Display
                  </label>
                  <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                    <input type="checkbox" checked={schemeForm.is_active} onChange={(e) => setSchemeForm({ ...schemeForm, is_active: e.target.checked })} className="w-4 h-4 rounded text-blue-600" />
                    Active
                  </label>
                </div>
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => setShowSchemeModal(false)} className="flex-1 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm">Cancel</button>
                  <button type="submit" disabled={saving} className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl font-bold text-sm hover:bg-blue-700 disabled:opacity-60">{saving ? 'Saving...' : editingScheme ? 'Save Scheme' : 'Publish Scheme'}</button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showOrgModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setShowOrgModal(false)} />
            <motion.div initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }} className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md overflow-hidden">
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2"><Building className="text-indigo-600" /> {editingOrg ? 'Edit FPO' : 'Create New FPO'}</h3>
                <button type="button" onClick={() => setShowOrgModal(false)} className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"><X size={18} /></button>
              </div>
              <form onSubmit={handleSaveOrg} className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-bold mb-1">FPO Name</label>
                  <input required type="text" value={orgForm.name} onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Organization Type</label>
                  <select required value={orgForm.org_type} onChange={(e) => setOrgForm({ ...orgForm, org_type: e.target.value })} className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm">
                    <option value="Co-op">Co-operative</option>
                    <option value="Farm">Corporate Farm</option>
                    <option value="Govt">Government Body</option>
                    <option value="Nursery">Nursery Group</option>
                    <option value="NGO">Non-Profit / NGO</option>
                  </select>
                </div>
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => setShowOrgModal(false)} className="flex-1 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm">Cancel</button>
                  <button type="submit" disabled={saving} className="flex-1 py-2.5 bg-indigo-600 text-white rounded-xl font-bold text-sm hover:bg-indigo-700">{saving ? 'Saving...' : editingOrg ? 'Update FPO' : 'Create FPO'}</button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FPO Members Management Modal */}
      {membersOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white truncate">{membersOrg.name} — Members</h3>
              <button type="button" onClick={() => setMembersOrg(null)} className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"><X size={18} /></button>
            </div>
            <form onSubmit={handleAddOrgMember} className="p-4 border-b border-slate-100 dark:border-slate-800 flex gap-2">
              <input required type="email" value={memberEmailInput} onChange={(e) => setMemberEmailInput(e.target.value)} placeholder="Member email address..." className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              <select value={memberRoleInput} onChange={(e) => setMemberRoleInput(e.target.value)} className="px-2 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                <option value="worker">Worker</option>
                <option value="manager">Manager</option>
                <option value="owner">Owner</option>
              </select>
              <button type="submit" className="px-3 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700">Add</button>
            </form>
            <div className="p-4 overflow-y-auto space-y-2 flex-1">
              {orgMembers.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-6">No members listed for this FPO.</p>
              ) : (
                orgMembers.map((m) => (
                  <div key={m.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{m.name}</p>
                      <p className="text-slate-500">{m.email} • {m.org_role}</p>
                    </div>
                    <button type="button" onClick={() => handleRemoveOrgMember(m.id)} className="text-rose-600 font-bold hover:underline">Remove</button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Order Refund Modal */}
      {refundOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Refund Order {refundOrder.order_ref}</h3>
              <button type="button" onClick={() => setRefundOrder(null)} className="p-1 rounded-full hover:bg-slate-100"><X size={18} /></button>
            </div>
            <p className="text-xs text-slate-500">
              Amount: <strong>₹{Number(refundOrder.total_amount || 0).toFixed(2)}</strong> • Method: <strong>{refundOrder.payment_method}</strong>
            </p>
            <textarea
              rows={2}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="w-full px-3.5 py-2 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 rounded-xl text-sm"
              placeholder="Refund reason for audit log..."
            />
            <div className="flex gap-3">
              <button type="button" onClick={() => setRefundOrder(null)} className="flex-1 py-2.5 border border-slate-200 rounded-xl text-sm font-bold">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await api.post(`/admin/orders/${refundOrder.order_ref}/refund`, { reason: refundReason });
                    toast.success(`Refund processed: ${res.data.status}`);
                    setOrders((prev) => prev.map((o) => (o.order_ref === refundOrder.order_ref ? { ...o, status: res.data.status } : o)));
                    setRefundOrder(null);
                  } catch (err) {
                    toast.error(err.response?.data?.detail || 'Refund failed');
                  }
                }}
                className="flex-1 py-2.5 bg-rose-600 text-white rounded-xl text-sm font-bold hover:bg-rose-700"
              >
                Confirm Refund
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Admin;
