import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import {
  Store, Package, Plus,
  Edit3, Trash2, Upload, CheckCircle2, XCircle, AlertTriangle, RefreshCw,
  Download, Search, Send, ShieldCheck, X
} from 'lucide-react';
import api from '../../services/api';
import SafeProductImage from '../../components/marketplace/SafeProductImage';
import { LoadingState } from '../../components/ui/StateFeedback';
import { exportRowsToCsv } from '../../utils/adminHelpers';

const CATEGORIES = ['Seeds', 'Fertilizer', 'Pesticide', 'Nursery', 'Equipment', 'Grains & Cereals', 'Pulses & Lentils', 'Organic Manure'];

const EMPTY_KYC = {
  business_name: '',
  gstin: '',
  pan: '',
  licence_number: '',
  pickup_address: '',
  village: '',
  district: '',
  state: 'Karnataka',
  pincode: '',
  bank_account_holder: '',
  bank_account_number: '',
  ifsc: '',
  bio: '',
};

const EMPTY_PRODUCT = {
  name: '',
  category: 'Seeds',
  brand: '',
  sku: '',
  pack_size: '',
  unit: 'kg',
  price: '',
  mrp: '',
  discount_percentage: 0,
  gst_rate: 5,
  stock_quantity: 25,
  description: '',
  dosage_per_acre: '',
  usage_instructions: '',
  safety_precautions: '',
  return_policy_days: 7,
  is_organic: false,
  image_url: '',
  images: [],
  target_crops: '',
  target_diseases: '',
};

const formatInr = (val) => `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const SellerPortal = () => {
  const { section } = useParams();
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);
  const activeTab = section || 'overview';

  const [loading, setLoading] = useState(true);
  const [profileState, setProfileState] = useState({ applied: false, verification_status: 'not_applied', profile: null });
  const [kycForm, setKycForm] = useState(EMPTY_KYC);
  const [submittingKyc, setSubmittingKyc] = useState(false);

  const [analytics, setAnalytics] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [returns, setReturns] = useState([]);
  const [payoutData, setPayoutData] = useState({ summary: null, payouts: [] });
  const [reviews, setReviews] = useState([]);

  const [prodSearch, setProdSearch] = useState('');
  const [showProdModal, setShowProdModal] = useState(false);
  const [editingProd, setEditingProd] = useState(null);
  const [prodForm, setProdForm] = useState(EMPTY_PRODUCT);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [savingProd, setSavingProd] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState({});

  const loadSellerState = useCallback(async () => {
    setLoading(true);
    try {
      const { data: prof } = await api.get('/seller/profile');
      setProfileState(prof || { applied: false, verification_status: 'not_applied', profile: null });
      if (prof?.profile) {
        setKycForm((prev) => ({
          ...prev,
          business_name: prof.profile.business_name || '',
          gstin: prof.profile.gstin || '',
          pan: prof.profile.pan || '',
          licence_number: prof.profile.licence_number || '',
          pickup_address: prof.profile.pickup_address || '',
          village: prof.profile.village || '',
          district: prof.profile.district || '',
          state: prof.profile.state || 'Karnataka',
          pincode: prof.profile.pincode || '',
          bank_account_holder: prof.profile.bank_account_holder || '',
          ifsc: prof.profile.ifsc || '',
          bio: prof.profile.bio || '',
        }));
      }

      if (prof?.verification_status === 'approved') {
        const [aRes, pRes, oRes, rRes, pyRes, rvRes] = await Promise.all([
          api.get('/seller/analytics').catch(() => ({ data: null })),
          api.get('/seller/products').catch(() => ({ data: [] })),
          api.get('/seller/orders').catch(() => ({ data: [] })),
          api.get('/seller/returns').catch(() => ({ data: [] })),
          api.get('/seller/payouts').catch(() => ({ data: { summary: null, payouts: [] } })),
          api.get('/seller/reviews').catch(() => ({ data: [] })),
        ]);
        setAnalytics(aRes.data);
        setProducts(Array.isArray(pRes.data) ? pRes.data : []);
        setOrders(Array.isArray(oRes.data) ? oRes.data : []);
        setReturns(Array.isArray(rRes.data) ? rRes.data : []);
        setPayoutData(pyRes.data || { summary: null, payouts: [] });
        setReviews(Array.isArray(rvRes.data) ? rvRes.data : []);
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load seller portal');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSellerState();
  }, [loadSellerState]);

  const handleSubmitKyc = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(String(kycForm.pincode || '').trim())) {
      toast.error('Please enter a valid 6-digit PIN code');
      return;
    }
    setSubmittingKyc(true);
    try {
      const endpoint = profileState.applied && profileState.verification_status === 'approved' ? '/seller/profile' : '/seller/apply';
      const method = endpoint === '/seller/profile' ? 'put' : 'post';
      await api[method](endpoint, kycForm);
      toast.success(endpoint === '/seller/profile' ? 'Business profile updated' : 'Seller KYC application submitted for admin review');
      await loadSellerState();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to submit KYC details');
    } finally {
      setSubmittingKyc(false);
    }
  };

  const handleUploadImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { data } = await api.post('/marketplace/upload-image', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (data?.url) {
        setProdForm((prev) => ({
          ...prev,
          image_url: prev.image_url || data.url,
          images: Array.from(new Set([...(prev.images || []), data.url])),
        }));
        toast.success('Image uploaded');
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Image upload failed');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setSavingProd(true);
    try {
      const payload = {
        ...prodForm,
        price: Number(prodForm.price),
        mrp: prodForm.mrp ? Number(prodForm.mrp) : null,
        discount_percentage: Number(prodForm.discount_percentage || 0),
        gst_rate: prodForm.gst_rate !== '' ? Number(prodForm.gst_rate) : null,
        stock_quantity: Math.max(0, parseInt(prodForm.stock_quantity, 10) || 0),
        return_policy_days: Number(prodForm.return_policy_days ?? 7),
        target_crops: String(prodForm.target_crops || '').split(',').map((s) => s.trim()).filter(Boolean),
        target_diseases: String(prodForm.target_diseases || '').split(',').map((s) => s.trim()).filter(Boolean),
      };
      if (editingProd) {
        await api.put(`/seller/products/${editingProd.id}`, payload);
        toast.success('Product updated and sent for moderation review');
      } else {
        await api.post('/seller/products', payload);
        toast.success('Product submitted for admin approval');
      }
      setShowProdModal(false);
      await loadSellerState();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save product');
    } finally {
      setSavingProd(false);
    }
  };

  const handleStockQuickSave = async (prodId, nextStock) => {
    try {
      await api.patch(`/seller/products/${prodId}/stock`, { stock_quantity: Math.max(0, Number(nextStock)) });
      setProducts((prev) => prev.map((p) => (p.id === prodId ? { ...p, stock_quantity: Math.max(0, Number(nextStock)) } : p)));
      toast.success('Stock updated');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Stock update failed');
    }
  };

  const handleDeleteProduct = async (prodId) => {
    try {
      await api.delete(`/seller/products/${prodId}`);
      setProducts((prev) => prev.filter((p) => p.id !== prodId));
      toast.success('Product removed');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Delete failed');
    }
  };

  const handleOrderPackAction = async (orderRef, targetStatus) => {
    try {
      await api.patch(`/seller/orders/${orderRef}/pack`, { target_status: targetStatus });
      toast.success(`Order ${orderRef} updated to ${targetStatus}`);
      await loadSellerState();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update order stage');
    }
  };

  const handleReturnQC = async (returnId, qcStatus) => {
    try {
      await api.patch(`/seller/returns/${returnId}/qc`, { qc_status: qcStatus });
      toast.success(`Return marked QC ${qcStatus}`);
      await loadSellerState();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to submit QC verdict');
    }
  };

  const handleReviewReply = async (reviewId) => {
    const replyText = String(replyDrafts[reviewId] || '').trim();
    if (!replyText) return;
    try {
      await api.post(`/seller/reviews/${reviewId}/reply`, { reply: replyText });
      toast.success('Reply posted');
      setReplyDrafts((prev) => ({ ...prev, [reviewId]: '' }));
      await loadSellerState();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to post reply');
    }
  };

  if (loading) {
    return <LoadingState label="Loading Seller Portal..." cards={4} />;
  }

  const verStatus = profileState?.verification_status || 'not_applied';
  const showOnboardingOnly = verStatus !== 'approved';

  if (showOnboardingOnly) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-[#047857] flex items-center justify-center shrink-0">
              <Store size={24} />
            </div>
            <div>
              <h1 className="agri-page-title text-[#0F172A] dark:text-white">Sell on Dr Agri AI</h1>
              <p className="text-sm text-[#64748B] dark:text-slate-400 mt-1">
                Verified agricultural input suppliers, seed growers, and nurseries can list products after KYC and licence review.
              </p>
              {verStatus === 'pending' && (
                <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-semibold">
                  <AlertTriangle size={14} /> Your application for "{profileState.profile?.business_name}" is currently under Admin Review.
                </div>
              )}
              {verStatus === 'rejected' && (
                <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold">
                  <XCircle size={14} /> Application Rejected: {profileState.profile?.rejection_reason || 'Please update details and resubmit.'}
                </div>
              )}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmitKyc} className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0F172A] dark:text-white">Seller KYC & Agricultural Licence Form</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Business / Nursery Name *</label>
              <input required type="text" value={kycForm.business_name} onChange={(e) => setKycForm({ ...kycForm, business_name: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" placeholder="e.g. Kaveri Agri Inputs Pvt Ltd" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">GSTIN</label>
              <input type="text" value={kycForm.gstin} onChange={(e) => setKycForm({ ...kycForm, gstin: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm uppercase" placeholder="29ABCDE1234F1Z5" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Seed / Pesticide / Fertilizer Licence No.</label>
              <input type="text" value={kycForm.licence_number} onChange={(e) => setKycForm({ ...kycForm, licence_number: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" placeholder="KA-AGRI-2026-042" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">PAN Number</label>
              <input type="text" value={kycForm.pan} onChange={(e) => setKycForm({ ...kycForm, pan: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm uppercase" placeholder="ABCDE1234F" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Warehouse / Dispatch Address *</label>
            <input required type="text" value={kycForm.pickup_address} onChange={(e) => setKycForm({ ...kycForm, pickup_address: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" placeholder="Plot 12, APMC Yard Road" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">District</label>
              <input type="text" value={kycForm.district} onChange={(e) => setKycForm({ ...kycForm, district: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" placeholder="Mandya" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">State *</label>
              <input required type="text" value={kycForm.state} onChange={(e) => setKycForm({ ...kycForm, state: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">6-Digit PIN Code *</label>
              <input required maxLength={6} type="text" value={kycForm.pincode} onChange={(e) => setKycForm({ ...kycForm, pincode: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" placeholder="571401" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Account Holder</label>
              <input type="text" value={kycForm.bank_account_holder} onChange={(e) => setKycForm({ ...kycForm, bank_account_holder: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Bank Account Number</label>
              <input type="password" value={kycForm.bank_account_number} onChange={(e) => setKycForm({ ...kycForm, bank_account_number: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" placeholder="Stored masked on server" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">IFSC Code</label>
              <input type="text" value={kycForm.ifsc} onChange={(e) => setKycForm({ ...kycForm, ifsc: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm uppercase" placeholder="SBIN0001234" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Store Description</label>
            <textarea rows={2} value={kycForm.bio} onChange={(e) => setKycForm({ ...kycForm, bio: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" placeholder="Brief summary of seeds, inputs, or nursery plants you supply..." />
          </div>

          <div className="flex items-center justify-between pt-2">
            <Link to="/marketplace" className="text-sm font-medium text-[#64748B] hover:text-[#047857]">Back to Marketplace</Link>
            <button type="submit" disabled={submittingKyc} className="px-5 py-2.5 bg-[#047857] hover:bg-emerald-800 text-white font-semibold rounded-xl text-sm disabled:opacity-60 cursor-pointer">
              {submittingKyc ? 'Submitting...' : verStatus === 'pending' ? 'Update KYC Application' : 'Submit Seller Application'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const summary = analytics || payoutData || {
    gross_sales: 0,
    platform_commission: 0,
    gst_on_commission: 0,
    net_earnings: 0,
    settled_amount: 0,
    pending_settlement: 0,
    total_orders: 0,
    total_products: products.length,
    pending_approval_products: products.filter((p) => p.moderation_status === 'pending').length,
    commission_rate_pct: profileState?.profile?.commission_rate_pct ?? 8,
  };
  const lowStockList = products.filter((p) => Number(p.stock_quantity || 0) <= 5);
  const payoutsList = payoutData?.payouts || [];
  const filteredProds = products.filter((p) => {
    const q = prodSearch.trim().toLowerCase();
    return !q || String(p.name || '').toLowerCase().includes(q) || String(p.sku || '').toLowerCase().includes(q) || String(p.category || '').toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="agri-page-title text-[#0F172A] dark:text-white flex items-center gap-2">
            <span>{profileState?.profile?.business_name || user?.name || 'Verified Seller Store'}</span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-[#047857] dark:text-emerald-300">
              <ShieldCheck size={13} /> Verified Seller
            </span>
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400 mt-0.5">
            {profileState?.profile?.licence_number ? `Licence: ${profileState.profile.licence_number} • ` : ''}
            Commission Rate: {summary.commission_rate_pct ?? profileState?.profile?.commission_rate_pct ?? 8}%
          </p>
        </div>
        <button type="button" onClick={loadSellerState} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium hover:border-[#047857] cursor-pointer">
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {/* Overview Tab */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-[#E2E8F0] dark:border-slate-800">
              <p className="text-xs font-semibold text-[#64748B] uppercase">Gross Sales</p>
              <p className="text-2xl font-bold text-[#0F172A] dark:text-white mt-1">{formatInr(summary.gross_sales)}</p>
              <p className="text-xs text-[#64748B] mt-1">{summary.total_orders || 0} active orders</p>
            </div>
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-[#E2E8F0] dark:border-slate-800">
              <p className="text-xs font-semibold text-[#64748B] uppercase">Net Payable (Post-Commission)</p>
              <p className="text-2xl font-bold text-[#047857] dark:text-emerald-400 mt-1">{formatInr(summary.net_earnings)}</p>
              <p className="text-xs text-[#64748B] mt-1">Fee: {formatInr(summary.platform_commission)} + GST {formatInr(summary.gst_on_commission)}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-[#E2E8F0] dark:border-slate-800">
              <p className="text-xs font-semibold text-[#64748B] uppercase">Pending Payout</p>
              <p className="text-2xl font-bold text-amber-600 mt-1">{formatInr(summary.pending_settlement)}</p>
              <p className="text-xs text-[#64748B] mt-1">Settled: {formatInr(summary.settled_amount)}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-[#E2E8F0] dark:border-slate-800">
              <p className="text-xs font-semibold text-[#64748B] uppercase">Catalog Status</p>
              <p className="text-2xl font-bold text-[#0F172A] dark:text-white mt-1">{products.length} Products</p>
              <p className="text-xs text-[#64748B] mt-1">{products.filter((p) => p.moderation_status === 'pending').length} pending approval</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-bold">Orders Requiring Packing</h2>
                <button type="button" onClick={() => navigate('/seller/orders')} className="text-xs font-semibold text-[#047857] hover:underline cursor-pointer">View All</button>
              </div>
              {orders.length === 0 ? (
                <p className="text-sm text-[#64748B] py-6 text-center">No incoming orders yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {orders.slice(0, 5).map((o) => (
                    <div key={o.order_ref} className="flex items-center justify-between p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70">
                      <div>
                        <p className="text-sm font-semibold">{o.order_ref} • {o.recipient_name || o.destination_summary || 'Buyer'}</p>
                        <p className="text-xs text-[#64748B]">{o.items?.length || 0} item(s) • {o.delivery_status}</p>
                      </div>
                      <span className="text-sm font-bold text-[#047857]">{formatInr(o.seller_subtotal)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-bold">Low Stock Inventory Alerts</h2>
                <button type="button" onClick={() => navigate('/seller/products')} className="text-xs font-semibold text-[#047857] hover:underline cursor-pointer">Manage Stock</button>
              </div>
              {lowStockList.length === 0 ? (
                <p className="text-sm text-[#64748B] py-6 text-center">All listed products have healthy stock levels.</p>
              ) : (
                <div className="space-y-2.5">
                  {lowStockList.map((p) => (
                    <div key={p.id} className="flex items-center justify-between p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                      <span className="text-sm font-semibold">{p.name}</span>
                      <span className="text-xs font-bold text-amber-700 dark:text-amber-300">{p.stock_quantity} left</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Products & Stock Tab */}
      {activeTab === 'products' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
              <input
                type="text"
                value={prodSearch}
                onChange={(e) => setProdSearch(e.target.value)}
                placeholder="Search my products or SKU..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingProd(null);
                setProdForm(EMPTY_PRODUCT);
                setShowProdModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
            >
              <Plus size={16} /> Add Product
            </button>
          </div>

          {filteredProds.length === 0 ? (
            <div className="p-10 text-center">
              <Package size={36} className="mx-auto text-[#64748B] mb-2" />
              <p className="text-sm font-semibold">No products listed yet</p>
              <p className="text-xs text-[#64748B] mt-1">New products undergo Admin approval before appearing to farmers.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {filteredProds.map((p) => (
                <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-[240px] flex-1">
                    <SafeProductImage product={p} alt={p.name} className="w-14 h-14 rounded-xl object-cover border border-[#E2E8F0] dark:border-slate-700 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#0F172A] dark:text-white">{p.name}</p>
                      <p className="text-xs text-[#64748B]">{p.category}{p.sku ? ` • SKU: ${p.sku}` : ''}{p.pack_size ? ` • ${p.pack_size}` : ''}</p>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <span className="text-xs font-bold text-[#047857]">{formatInr(p.price)}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          p.moderation_status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : p.moderation_status === 'rejected'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}>
                          {p.moderation_status || 'pending'}
                        </span>
                        {p.moderation_status === 'rejected' && p.rejection_reason && (
                          <span className="text-[11px] text-rose-600">{p.rejection_reason}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-[#64748B]">Stock:</label>
                    <input
                      type="number"
                      min="0"
                      defaultValue={p.stock_quantity ?? 0}
                      onBlur={(e) => {
                        const val = Number(e.target.value);
                        if (val !== Number(p.stock_quantity)) handleStockQuickSave(p.id, val);
                      }}
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-xs font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProd(p);
                        setProdForm({
                          name: p.name || '',
                          category: p.category || 'Seeds',
                          brand: p.brand || '',
                          sku: p.sku || '',
                          pack_size: p.pack_size || '',
                          unit: p.unit || 'kg',
                          price: p.price ?? '',
                          mrp: p.mrp ?? '',
                          discount_percentage: p.discount_percentage ?? 0,
                          gst_rate: p.gst_rate ?? 5,
                          stock_quantity: p.stock_quantity ?? 0,
                          description: p.description || '',
                          dosage_per_acre: p.dosage_per_acre || '',
                          usage_instructions: p.usage_instructions || '',
                          safety_precautions: p.safety_precautions || '',
                          return_policy_days: p.return_policy_days ?? 7,
                          is_organic: Boolean(p.is_organic),
                          image_url: p.image_url || '',
                          images: p.images || (p.image_url ? [p.image_url] : []),
                          target_crops: Array.isArray(p.target_crops) ? p.target_crops.join(', ') : '',
                          target_diseases: Array.isArray(p.target_diseases) ? p.target_diseases.join(', ') : '',
                        });
                        setShowProdModal(true);
                      }}
                      className="p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 cursor-pointer"
                      aria-label={`Edit ${p.name}`}
                    >
                      <Edit3 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProduct(p.id)}
                      className="p-2 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      aria-label={`Delete ${p.name}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Orders Tab */}
      {activeTab === 'orders' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Incoming Fulfillment Orders ({orders.length})</h2>
          </div>
          {orders.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#64748B]">No customer orders contain your listed products yet.</div>
          ) : (
            <div className="space-y-3">
              {orders.map((o) => {
                const st = o.delivery_status || 'Order Placed';
                return (
                  <div key={o.order_ref} className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm">{o.order_ref}</span>
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">{st}</span>
                        <span className="text-xs text-[#64748B]">{o.payment_method?.toUpperCase()} ({o.payment_status})</span>
                      </div>
                      <p className="text-xs text-[#64748B] mt-1">
                        Customer: {o.recipient_name || 'Customer'} • {o.destination_summary || '—'} • Items: {o.items?.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm mr-2">{formatInr(o.seller_subtotal)}</span>
                      {['Order Placed', 'Confirmed'].includes(st) && (
                        <button type="button" onClick={() => handleOrderPackAction(o.order_ref, 'Processing')} className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold cursor-pointer">
                          Accept & Process
                        </button>
                      )}
                      {['Order Placed', 'Confirmed', 'Processing'].includes(st) && (
                        <button type="button" onClick={() => handleOrderPackAction(o.order_ref, 'Packed')} className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold cursor-pointer">
                          Mark Packed
                        </button>
                      )}
                      {['Processing', 'Packed'].includes(st) && (
                        <button type="button" onClick={() => handleOrderPackAction(o.order_ref, 'Ready for Pickup')} className="px-3 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">
                          Ready for Pickup
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Returns & QC Tab */}
      {activeTab === 'returns' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-4">
          <h2 className="text-base font-bold">Return & Replacement Quality Inspection ({returns.length})</h2>
          {returns.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#64748B]">No returns linked to your products.</div>
          ) : (
            <div className="space-y-3">
              {returns.map((r) => (
                <div key={r.id} className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-bold text-sm">Order {r.order_ref} • {r.request_type || 'refund'} ({r.status})</p>
                    <p className="text-xs text-[#64748B] mt-1">Reason: {r.reason || 'Not specified'} • QC Status: <strong>{r.qc_status || 'pending'}</strong></p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => handleReturnQC(r.id, 'passed')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">
                      <CheckCircle2 size={14} /> QC Passed
                    </button>
                    <button type="button" onClick={() => handleReturnQC(r.id, 'failed')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer">
                      <XCircle size={14} /> QC Failed
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Commission & Payouts Tab */}
      {activeTab === 'payouts' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">Commission & Settlement Ledger</h2>
              <p className="text-xs text-[#64748B]">Gross sales minus platform commission ({summary.commission_rate_pct ?? 8}%)</p>
            </div>
            <button
              type="button"
              onClick={() => exportRowsToCsv('seller-payouts', payoutsList)}
              disabled={payoutsList.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Download size={14} /> Export Payouts CSV
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70">
              <p className="text-xs text-[#64748B]">Gross Sales</p>
              <p className="text-lg font-bold">{formatInr(summary.gross_sales)}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70">
              <p className="text-xs text-[#64748B]">Commission + GST</p>
              <p className="text-lg font-bold">{formatInr((summary.platform_commission || 0) + (summary.gst_on_commission || 0))}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70">
              <p className="text-xs text-[#64748B]">Settled</p>
              <p className="text-lg font-bold text-[#047857]">{formatInr(summary.settled_amount)}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70">
              <p className="text-xs text-[#64748B]">Pending Settlement</p>
              <p className="text-lg font-bold text-amber-600">{formatInr(summary.pending_settlement)}</p>
            </div>
          </div>

          {payoutsList.length === 0 ? (
            <p className="text-sm text-[#64748B] text-center py-6">No payout settlements recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-slate-800 text-xs text-[#64748B] uppercase">
                    <th className="py-2.5 pr-4">Reference</th>
                    <th className="py-2.5 pr-4">Amount</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Notes</th>
                    <th className="py-2.5">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {payoutsList.map((py) => (
                    <tr key={py.id || py.payout_ref}>
                      <td className="py-3 pr-4 font-semibold">{py.payout_ref}</td>
                      <td className="py-3 pr-4 font-bold text-[#047857]">{formatInr(py.amount_inr ?? py.amount)}</td>
                      <td className="py-3 pr-4 capitalize">{py.status}</td>
                      <td className="py-3 pr-4 text-xs text-[#64748B]">{py.notes || '—'}</td>
                      <td className="py-3 text-xs text-[#64748B]">{py.created_at ? new Date(py.created_at).toLocaleDateString('en-IN') : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Customer Reviews Tab */}
      {activeTab === 'reviews' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-4">
          <h2 className="text-base font-bold">Customer Reviews ({reviews.length})</h2>
          {reviews.length === 0 ? (
            <p className="text-sm text-[#64748B] text-center py-8">No customer reviews for your products yet.</p>
          ) : (
            <div className="space-y-4">
              {reviews.map((rv) => {
                const rid = rv._id || rv.id;
                return (
                <div key={rid} className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm">{rv.product_name || 'Product'} • {rv.user_name || 'Farmer'}</p>
                      <p className="text-xs text-amber-600 font-semibold">{'★'.repeat(Math.round(rv.rating || 5))} ({rv.rating}/5){rv.verified_purchase ? ' • Verified Purchase' : ''}</p>
                    </div>
                  </div>
                  <p className="text-sm text-[#0F172A] dark:text-slate-200">{rv.comment}</p>
                  {rv.seller_reply ? (
                    <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-xs text-[#047857] dark:text-emerald-300">
                      <strong>Seller Response:</strong> {rv.seller_reply}
                    </div>
                  ) : (
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={replyDrafts[rid] || ''}
                        onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [rid]: e.target.value }))}
                        placeholder="Write official seller response..."
                        className="flex-1 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-xs"
                      />
                      <button type="button" onClick={() => handleReviewReply(rid)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">
                        <Send size={13} /> Reply
                      </button>
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Business Profile Tab */}
      {activeTab === 'profile' && (
        <form onSubmit={handleSubmitKyc} className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-6 space-y-4 max-w-3xl">
          <h2 className="text-base font-bold">Business Profile & Settlement Settings</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Business Name *</label>
              <input required type="text" value={kycForm.business_name} onChange={(e) => setKycForm({ ...kycForm, business_name: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">GSTIN</label>
              <input type="text" value={kycForm.gstin} onChange={(e) => setKycForm({ ...kycForm, gstin: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm uppercase" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Licence No.</label>
              <input type="text" value={kycForm.licence_number} onChange={(e) => setKycForm({ ...kycForm, licence_number: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">6-Digit PIN Code *</label>
              <input required maxLength={6} type="text" value={kycForm.pincode} onChange={(e) => setKycForm({ ...kycForm, pincode: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Pickup Address *</label>
            <input required type="text" value={kycForm.pickup_address} onChange={(e) => setKycForm({ ...kycForm, pickup_address: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
          </div>
          {profileState?.profile?.bank_account_last4 && (
            <p className="text-xs text-[#64748B]">Linked Bank Account ending in ****{profileState.profile.bank_account_last4}</p>
          )}
          <button type="submit" disabled={submittingKyc} className="px-5 py-2.5 rounded-xl bg-[#047857] text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-60 cursor-pointer">
            {submittingKyc ? 'Saving...' : 'Save Business Profile'}
          </button>
        </form>
      )}

      {/* Add / Edit Seller Product Drawer Modal */}
      {showProdModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold">{editingProd ? `Edit ${editingProd.name}` : 'Submit New Product Listing'}</h3>
              <button type="button" onClick={() => setShowProdModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"><X size={18} /></button>
            </div>
            <form onSubmit={handleSaveProduct} className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Product Name *</label>
                  <input required type="text" value={prodForm.name} onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Category *</label>
                  <select value={prodForm.category} onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm">
                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Brand</label>
                  <input type="text" value={prodForm.brand} onChange={(e) => setProdForm({ ...prodForm, brand: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold mb-1">SKU</label>
                    <input type="text" value={prodForm.sku} onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Pack Size</label>
                    <input type="text" value={prodForm.pack_size} onChange={(e) => setProdForm({ ...prodForm, pack_size: e.target.value })} placeholder="500 g / 1 L" className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Selling Price (₹) *</label>
                  <input required type="number" step="0.01" min="1" value={prodForm.price} onChange={(e) => setProdForm({ ...prodForm, price: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">MRP (₹)</label>
                  <input type="number" step="0.01" min="0" value={prodForm.mrp} onChange={(e) => setProdForm({ ...prodForm, mrp: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">GST %</label>
                  <input type="number" step="0.5" min="0" max="28" value={prodForm.gst_rate} onChange={(e) => setProdForm({ ...prodForm, gst_rate: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Stock Qty *</label>
                  <input required type="number" min="0" value={prodForm.stock_quantity} onChange={(e) => setProdForm({ ...prodForm, stock_quantity: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Product Image URL or Upload</label>
                <div className="flex gap-2">
                  <input type="url" value={prodForm.image_url} onChange={(e) => setProdForm({ ...prodForm, image_url: e.target.value })} placeholder="https://..." className="flex-1 px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-slate-800">
                    <Upload size={14} /> {uploadingImg ? 'Uploading...' : 'Upload'}
                    <input type="file" accept="image/*" className="hidden" onChange={handleUploadImage} />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Description & Usage Instructions</label>
                <textarea rows={2} value={prodForm.description} onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Dosage per Acre</label>
                  <input type="text" value={prodForm.dosage_per_acre} onChange={(e) => setProdForm({ ...prodForm, dosage_per_acre: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Target Crops (comma-separated)</label>
                  <input type="text" value={prodForm.target_crops} onChange={(e) => setProdForm({ ...prodForm, target_crops: e.target.value })} placeholder="Tomato, Paddy, Ragi" className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Safety Precautions & Protective Gear</label>
                <input type="text" value={prodForm.safety_precautions} onChange={(e) => setProdForm({ ...prodForm, safety_precautions: e.target.value })} placeholder="Wear gloves and avoid spraying against wind..." className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input type="checkbox" checked={prodForm.is_organic} onChange={(e) => setProdForm({ ...prodForm, is_organic: e.target.checked })} className="w-4 h-4 rounded text-[#047857]" />
                Organic / Bio-Input Product
              </label>

              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowProdModal(false)} className="flex-1 py-2.5 border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-sm font-medium cursor-pointer">Cancel</button>
                <button type="submit" disabled={savingProd} className="flex-1 py-2.5 bg-[#047857] text-white rounded-xl text-sm font-semibold hover:bg-emerald-800 disabled:opacity-60 cursor-pointer">
                  {savingProd ? 'Saving...' : 'Submit for Moderation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SellerPortal;
