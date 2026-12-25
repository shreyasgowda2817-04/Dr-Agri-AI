import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-toastify';
import {
  ShieldCheck, CheckCircle2, XCircle, Plus, Trash2, RefreshCw, Tag,
  Star, IndianRupee, Store, Package, X
} from 'lucide-react';
import api from '../../services/api';
import { AdminModuleError, AdminSkeletonRows } from './AdminSharedUI';
import { parseAdminApiError, exportRowsToCsv } from '../../utils/adminHelpers';
import SafeProductImage from '../marketplace/SafeProductImage';

const formatInr = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const AdminMarketplaceGovModule = ({ mode }) => {
  const [loading, setLoading] = useState(true);
  const [errorInfo, setErrorInfo] = useState(null);

  const [sellers, setSellers] = useState([]);
  const [sellerFilter, setSellerFilter] = useState('all');

  const [modProducts, setModProducts] = useState([]);
  const [modFilter, setModFilter] = useState('pending');

  const [coupons, setCoupons] = useState([]);
  const [showCouponModal, setShowCouponModal] = useState(false);
  const [couponForm, setCouponForm] = useState({
    code: '',
    discount_type: 'percent',
    discount_value: 10,
    min_order_amount: 0,
    max_discount_amount: '',
    usage_limit: 0,
    expires_at: '',
    is_active: true,
    description: '',
  });

  const [reviews, setReviews] = useState([]);
  const [reviewFilter, setReviewFilter] = useState('all');

  const [payoutData, setPayoutData] = useState({ summaries: [], payouts: [] });
  const [settleTarget, setSettleTarget] = useState(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleRef, setSettleRef] = useState('');

  const [auditData, setAuditData] = useState(null);
  const [auditSeverity, setAuditSeverity] = useState('all');

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorInfo(null);
    try {
      if (mode === 'sellers') {
        const { data } = await api.get(`/admin/sellers?status=${sellerFilter}`);
        setSellers(Array.isArray(data) ? data : []);
      } else if (mode === 'moderation') {
        const { data } = await api.get(`/admin/products/moderation?moderation_status=${modFilter}`);
        setModProducts(Array.isArray(data) ? data : []);
      } else if (mode === 'data-quality') {
        const qs = auditSeverity !== 'all' ? `?severity=${encodeURIComponent(auditSeverity)}` : '';
        const { data } = await api.get(`/admin/products/data-quality-audit${qs}`);
        setAuditData(data || null);
      } else if (mode === 'coupons') {
        const { data } = await api.get('/admin/coupons');
        setCoupons(Array.isArray(data) ? data : []);
      } else if (mode === 'reviews') {
        const { data } = await api.get(`/admin/reviews/reports?filter_by=${reviewFilter}`);
        setReviews(Array.isArray(data) ? data : []);
      } else if (mode === 'settlements') {
        const { data } = await api.get('/admin/payouts');
        setPayoutData(data || { summaries: [], payouts: [] });
      }
    } catch (err) {
      setErrorInfo(parseAdminApiError(err, mode));
    } finally {
      setLoading(false);
    }
  }, [mode, sellerFilter, modFilter, reviewFilter, auditSeverity]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleVerifySeller = async (sellerId, verificationStatus, commissionRate = 8) => {
    try {
      await api.patch(`/admin/sellers/${sellerId}/verify`, {
        verification_status: verificationStatus,
        commission_rate_pct: Number(commissionRate),
        rejection_reason: verificationStatus === 'rejected' ? 'Incomplete verification details' : undefined,
      });
      toast.success(`Seller marked ${verificationStatus}`);
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update seller verification');
    }
  };

  const handleModerateProduct = async (productId, moderationStatus) => {
    try {
      await api.patch(`/admin/products/${productId}/moderate`, {
        moderation_status: moderationStatus,
        rejection_reason: moderationStatus === 'rejected' ? 'Does not meet marketplace catalog requirements' : undefined,
      });
      toast.success(`Product listing ${moderationStatus}`);
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Product moderation failed');
    }
  };

  const handleCreateCoupon = async (e) => {
    e.preventDefault();
    try {
      await api.post('/admin/coupons', {
        ...couponForm,
        discount_value: Number(couponForm.discount_value),
        min_order_amount: Number(couponForm.min_order_amount || 0),
        max_discount_amount: couponForm.max_discount_amount ? Number(couponForm.max_discount_amount) : null,
        usage_limit: Number(couponForm.usage_limit || 0),
        expires_at: couponForm.expires_at || null,
      });
      toast.success('Coupon created');
      setShowCouponModal(false);
      setCouponForm({ code: '', discount_type: 'percent', discount_value: 10, min_order_amount: 0, max_discount_amount: '', usage_limit: 0, expires_at: '', is_active: true, description: '' });
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create coupon');
    }
  };

  const handleToggleCoupon = async (c) => {
    try {
      await api.put(`/admin/coupons/${c.id}`, {
        code: c.code,
        discount_type: c.discount_type || 'percent',
        discount_value: Number(c.discount_value),
        min_order_amount: Number(c.min_order_amount || 0),
        max_discount_amount: c.max_discount_amount ?? null,
        usage_limit: Number(c.usage_limit || 0),
        expires_at: c.expires_at || null,
        is_active: !c.is_active,
        description: c.description || null,
      });
      toast.success(`Coupon ${!c.is_active ? 'activated' : 'paused'}`);
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update coupon');
    }
  };

  const handleDeleteCoupon = async (couponId) => {
    try {
      await api.delete(`/admin/coupons/${couponId}`);
      toast.success('Coupon deleted');
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Delete failed');
    }
  };

  const handleModerateReview = async (reviewId, statusVal) => {
    try {
      await api.patch(`/admin/reviews/${reviewId}/moderate`, { status: statusVal });
      toast.success(`Review marked ${statusVal}`);
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to moderate review');
    }
  };

  const handleSettlePayout = async (e) => {
    e.preventDefault();
    if (!settleTarget) return;
    try {
      await api.post(`/admin/payouts/${settleTarget.seller_id}/settle`, {
        amount_inr: Number(settleAmount),
        payout_ref: settleRef || undefined,
      });
      toast.success(`Settlement recorded for ${settleTarget.business_name}`);
      setSettleTarget(null);
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to settle payout');
    }
  };

  if (!loading && errorInfo) {
    return <AdminModuleError errorInfo={errorInfo} onRetry={loadData} />;
  }

  return (
    <div className="space-y-4">
      {loading && <AdminSkeletonRows count={4} />}

      {!loading && mode === 'sellers' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold flex items-center gap-2"><Store size={18} className="text-[#047857]" /> Seller Applications & KYC ({sellers.length})</h2>
            <div className="flex items-center gap-2">
              <select value={sellerFilter} onChange={(e) => setSellerFilter(e.target.value)} className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-xs font-semibold">
                <option value="all">All Statuses</option>
                <option value="pending">Pending KYC</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
              <button type="button" onClick={loadData} className="p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 cursor-pointer"><RefreshCw size={14} /></button>
            </div>
          </div>
          {sellers.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#64748B]">No seller applications matching filter.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {sellers.map((s) => (
                <div key={s.user_id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-bold text-sm">{s.business_name} <span className="text-xs font-normal text-[#64748B]">({s.owner_email})</span></p>
                    <p className="text-xs text-[#64748B] mt-1">
                      GSTIN: {s.gstin || '—'} • Licence: {s.licence_number || '—'} • PIN: {s.pincode || '—'} • Commission: {s.commission_rate_pct ?? 8}%
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                      s.verification_status === 'approved' ? 'bg-emerald-100 text-emerald-800' : s.verification_status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                    }`}>{s.verification_status}</span>
                    {s.verification_status !== 'approved' && (
                      <button type="button" onClick={() => handleVerifySeller(s.user_id, 'approved', s.commission_rate_pct ?? 8)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">
                        <CheckCircle2 size={14} /> Approve Seller
                      </button>
                    )}
                    {s.verification_status !== 'rejected' && (
                      <button type="button" onClick={() => handleVerifySeller(s.user_id, 'rejected', s.commission_rate_pct ?? 8)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer">
                        <XCircle size={14} /> Reject
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && mode === 'moderation' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold flex items-center gap-2"><Package size={18} className="text-[#047857]" /> Product Listing Moderation ({modProducts.length})</h2>
            <select value={modFilter} onChange={(e) => setModFilter(e.target.value)} className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-xs font-semibold">
              <option value="pending">Pending Moderation</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="all">All Listings</option>
            </select>
          </div>
          {modProducts.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#64748B]">No products in this moderation queue.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {modProducts.map((p) => (
                <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <SafeProductImage product={p} alt={p.name} className="w-12 h-12 rounded-lg object-cover border border-[#E2E8F0]" />
                    <div>
                      <p className="font-bold text-sm">{p.name} • {formatInr(p.price)}</p>
                      <p className="text-xs text-[#64748B]">{p.category} • Seller: {p.seller_name || p.seller_id || 'Platform'}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 capitalize">{p.moderation_status || 'pending'}</span>
                    {p.moderation_status !== 'approved' && (
                      <button type="button" onClick={() => handleModerateProduct(p.id, 'approved')} className="px-3 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">
                        Approve Listing
                      </button>
                    )}
                    {p.moderation_status !== 'rejected' && (
                      <button type="button" onClick={() => handleModerateProduct(p.id, 'rejected')} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer">
                        Reject
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && mode === 'coupons' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-base font-bold flex items-center gap-2"><Tag size={18} className="text-[#047857]" /> Discount Coupons ({coupons.length})</h2>
            <button type="button" onClick={() => setShowCouponModal(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#047857] text-white text-xs font-semibold cursor-pointer">
              <Plus size={14} /> New Coupon
            </button>
          </div>
          {coupons.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#64748B]">No active coupons configured.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {coupons.map((c) => (
                <div key={c.id || c.code} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-bold text-sm">{c.code} • {c.discount_type === 'flat' ? formatInr(c.discount_value) : `${c.discount_value}% OFF`}</p>
                    <p className="text-xs text-[#64748B]">Min Order: {formatInr(c.min_order_amount)} • Uses: {c.used_count || 0}{c.usage_limit > 0 ? ` / ${c.usage_limit}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => handleToggleCoupon(c)} className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${c.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>
                      {c.is_active ? 'Active' : 'Paused'}
                    </button>
                    <button type="button" onClick={() => handleDeleteCoupon(c.id || c.code)} className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer" aria-label={`Delete ${c.code}`}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && mode === 'reviews' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-base font-bold flex items-center gap-2"><Star size={18} className="text-amber-500" /> Customer Reviews & Abuse Reports ({reviews.length})</h2>
            <select value={reviewFilter} onChange={(e) => setReviewFilter(e.target.value)} className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-xs font-semibold">
              <option value="all">All Reviews</option>
              <option value="reported">Reported Only</option>
              <option value="hidden">Hidden</option>
            </select>
          </div>
          {reviews.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#64748B]">No reviews matching filter.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {reviews.map((r) => (
                <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="max-w-xl">
                    <p className="text-sm font-bold">{r.user_name || 'Customer'} • Rating {r.rating}/5 {r.report_count > 0 ? `• ${r.report_count} report(s)` : ''}</p>
                    <p className="text-xs text-[#64748B] mt-1">{r.comment}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 capitalize">{r.status || 'approved'}</span>
                    <button type="button" onClick={() => handleModerateReview(r.id, 'approved')} className="px-2.5 py-1 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">Approve</button>
                    <button type="button" onClick={() => handleModerateReview(r.id, 'hidden')} className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer">Hide</button>
                    <button type="button" onClick={() => handleModerateReview(r.id, 'removed')} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer">Remove</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && mode === 'data-quality' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <ShieldCheck size={18} className="text-[#047857]" /> Product Data Quality Audit (Read-Only)
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Flags missing images, generic brands, tax mismatches, and unsafe claims without modifying customer catalog records.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={auditSeverity}
                onChange={(e) => setAuditSeverity(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-xs font-semibold"
              >
                <option value="all">All Severities</option>
                <option value="critical">Critical Only</option>
                <option value="warning">Warnings Only</option>
                <option value="info">Info Only</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  exportRowsToCsv(
                    'product-data-quality-audit',
                    (auditData?.items || []).map((it) => ({
                      id: it.id,
                      name: it.name,
                      category: it.category,
                      price: it.price,
                      stock: it.stock_quantity,
                      issue_count: it.issue_count,
                      issues: (it.issues || []).map((i) => `${i.severity}:${i.label}`).join('; '),
                    }))
                  )
                }
                disabled={!auditData?.items?.length}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Export CSV
              </button>
              <button type="button" onClick={loadData} className="p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 cursor-pointer" aria-label="Refresh audit">
                <RefreshCw size={15} />
              </button>
            </div>
          </div>

          {auditData && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-3">
                <p className="text-xs text-[#64748B]">Total Products</p>
                <p className="text-lg font-bold">{auditData.total_products}</p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-3">
                <p className="text-xs text-[#64748B]">Products Flagged</p>
                <p className="text-lg font-bold text-amber-600">{auditData.products_with_issues}</p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-3">
                <p className="text-xs text-[#64748B]">Critical Findings</p>
                <p className="text-lg font-bold text-rose-600">{auditData.severity_counts?.critical || 0}</p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-3">
                <p className="text-xs text-[#64748B]">Warnings / Info</p>
                <p className="text-lg font-bold text-[#0F172A] dark:text-white">
                  {(auditData.severity_counts?.warning || 0)} / {(auditData.severity_counts?.info || 0)}
                </p>
              </div>
            </div>
          )}

          {!auditData?.items?.length ? (
            <p className="text-sm text-[#64748B] text-center py-6">No flagged product records match the selected filter.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {auditData.items.map((item) => (
                <div key={item.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <SafeProductImage src={item.image_url} alt={item.name} category={item.category} className="w-12 h-12 rounded-xl object-contain bg-[#F8FAFC] border border-[#E2E8F0]" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white">{item.name}</p>
                      <p className="text-xs text-[#64748B]">{item.category} • {formatInr(item.price)} • Stock: {item.stock_quantity}</p>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {(item.issues || []).map((iss, idx) => (
                          <span
                            key={`${item.id}-${idx}`}
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              iss.severity === 'critical'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300'
                                : iss.severity === 'warning'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {iss.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && mode === 'settlements' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold flex items-center gap-2"><IndianRupee size={18} className="text-[#047857]" /> Seller Commissions & Payout Settlements</h2>
            <button type="button" onClick={() => exportRowsToCsv('seller-settlements', payoutData.summaries || [])} disabled={(payoutData.summaries || []).length === 0} className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold cursor-pointer">Export CSV</button>
          </div>
          {(payoutData.summaries || []).length === 0 ? (
            <p className="text-sm text-[#64748B] text-center py-6">No seller revenue summaries yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-slate-800 text-xs text-[#64748B] uppercase">
                    <th className="py-2 pr-4">Seller</th>
                    <th className="py-2 pr-4">Gross</th>
                    <th className="py-2 pr-4">Commission</th>
                    <th className="py-2 pr-4">Settled</th>
                    <th className="py-2 pr-4">Pending</th>
                    <th className="py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {payoutData.summaries.map((row) => (
                    <tr key={row.seller_id}>
                      <td className="py-3 pr-4 font-semibold">{row.business_name}</td>
                      <td className="py-3 pr-4">{formatInr(row.gross_sales_inr)}</td>
                      <td className="py-3 pr-4">{formatInr(row.commission_inr)} ({row.commission_rate_pct}%)</td>
                      <td className="py-3 pr-4 text-[#047857] font-semibold">{formatInr(row.settled_inr)}</td>
                      <td className="py-3 pr-4 text-amber-600 font-bold">{formatInr(row.pending_payout_inr)}</td>
                      <td className="py-3">
                        <button
                          type="button"
                          onClick={() => {
                            setSettleTarget(row);
                            setSettleAmount(String(row.pending_payout_inr > 0 ? row.pending_payout_inr : ''));
                            setSettleRef('');
                          }}
                          className="px-3 py-1 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer"
                        >
                          Record Settlement
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* New Coupon Modal */}
      {showCouponModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2"><ShieldCheck size={17} className="text-[#047857]" /> Create Coupon</h3>
              <button type="button" onClick={() => setShowCouponModal(false)}><X size={18} /></button>
            </div>
            <form onSubmit={handleCreateCoupon} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Coupon Code *</label>
                <input required type="text" value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })} placeholder="KHARIF15" className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm uppercase" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Type</label>
                  <select value={couponForm.discount_type} onChange={(e) => setCouponForm({ ...couponForm, discount_type: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm">
                    <option value="percent">Percent (%)</option>
                    <option value="flat">Flat (INR)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Value *</label>
                  <input required type="number" min="1" step="0.5" value={couponForm.discount_value} onChange={(e) => setCouponForm({ ...couponForm, discount_value: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Min Order (INR)</label>
                  <input type="number" min="0" value={couponForm.min_order_amount} onChange={(e) => setCouponForm({ ...couponForm, min_order_amount: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Max Discount (INR)</label>
                  <input type="number" min="0" value={couponForm.max_discount_amount} onChange={(e) => setCouponForm({ ...couponForm, max_discount_amount: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowCouponModal(false)} className="flex-1 py-2 border border-[#E2E8F0] rounded-xl text-sm">Cancel</button>
                <button type="submit" className="flex-1 py-2 bg-[#047857] text-white rounded-xl text-sm font-semibold">Create Coupon</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Settle Payout Modal */}
      {settleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 w-full max-w-md p-5 space-y-4">
            <h3 className="text-base font-bold">Record Payout — {settleTarget.business_name}</h3>
            <form onSubmit={handleSettlePayout} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Settlement Amount (INR) *</label>
                <input required type="number" step="0.01" min="1" value={settleAmount} onChange={(e) => setSettleAmount(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Bank / UTR Reference</label>
                <input type="text" value={settleRef} onChange={(e) => setSettleRef(e.target.value)} placeholder="NEFT / UTR reference" className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm" />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setSettleTarget(null)} className="flex-1 py-2 border border-[#E2E8F0] rounded-xl text-sm">Cancel</button>
                <button type="submit" className="flex-1 py-2 bg-[#047857] text-white rounded-xl text-sm font-semibold">Confirm Settlement</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminMarketplaceGovModule;
