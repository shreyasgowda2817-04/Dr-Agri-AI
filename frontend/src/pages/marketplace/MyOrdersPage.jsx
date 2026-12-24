import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle,
  ClipboardList,
  FileText,
  LifeBuoy,
  Navigation,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  Star,
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { addItem, openCart } from '../../store/slices/cartSlice';
import SafeProductImage from '../../components/marketplace/SafeProductImage';

const STATUS_TABS = [
  { id: 'all', label: 'All Orders' },
  { id: 'active', label: 'Active' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'returns', label: 'Returns & Refunds' },
];

const MyOrdersPage = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [orders, setOrders] = useState([]);
  const [catalogMap, setCatalogMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 8;

  const [cancellingRef, setCancellingRef] = useState(null);
  const [downloadingRef, setDownloadingRef] = useState(null);

  // Return / Replacement Modal
  const [returnOrder, setReturnOrder] = useState(null);
  const [returnType, setReturnType] = useState('refund');
  const [returnReason, setReturnReason] = useState('');
  const [returnSubmitting, setReturnSubmitting] = useState(false);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ordRes, supRes] = await Promise.all([
        api.get('/payments/orders'),
        api.get('/marketplace/supplies').catch(() => ({ data: [] })),
      ]);
      setOrders(Array.isArray(ordRes.data) ? ordRes.data : []);
      const list = Array.isArray(supRes.data) ? supRes.data : supRes.data?.items || [];
      const map = {};
      list.forEach((p) => {
        if (p?.id) map[p.id] = p;
      });
      setCatalogMap(map);
    } catch (err) {
      setError(err?.response?.data?.detail || 'Could not load your orders right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const st = String(o.delivery_status || o.status || '').toLowerCase();
      if (statusFilter === 'active' && ['delivered', 'cancelled', 'returned'].includes(st)) return false;
      if (statusFilter === 'delivered' && st !== 'delivered') return false;
      if (statusFilter === 'cancelled' && st !== 'cancelled') return false;
      if (statusFilter === 'returns' && !st.includes('return') && !String(o.payment_status || '').includes('refund')) return false;
      if (!q) return true;
      if (String(o.order_ref || '').toLowerCase().includes(q)) return true;
      return (o.items || []).some((it) => String(it.name || '').toLowerCase().includes(q));
    });
  }, [orders, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const pagedOrders = useMemo(
    () => filteredOrders.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredOrders, page]
  );

  const handleDownloadInvoice = async (orderRef) => {
    setDownloadingRef(orderRef);
    try {
      const res = await api.get(`/invoices/${orderRef}/pdf`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Invoice_${orderRef}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
    } catch {
      toast.error('Failed to download PDF invoice.');
    } finally {
      setDownloadingRef(null);
    }
  };

  const handleBuyAgain = (item) => {
    const liveProd = catalogMap[item.id || item.product_id];
    if (liveProd && Number(liveProd.stock_quantity || 0) <= 0) {
      toast.error(`${liveProd.name} is currently out of stock.`);
      return;
    }
    dispatch(addItem({ ...(liveProd || item), quantity: 1 }));
    dispatch(openCart());
    toast.success(`${item.name} added to cart`);
  };

  const handleCancelOrder = async (orderRef) => {
    setCancellingRef(orderRef);
    try {
      await api.post(`/payments/orders/${orderRef}/cancel`);
      toast.success(`Order ${orderRef} cancelled & stock restored.`);
      await loadOrders();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Order cannot be cancelled.');
    } finally {
      setCancellingRef(null);
    }
  };

  const handleSubmitReturn = async (e) => {
    e.preventDefault();
    if (!returnOrder) return;
    setReturnSubmitting(true);
    try {
      await api.post(`/payments/orders/${returnOrder.order_ref}/return`, {
        request_type: returnType,
        reason: returnReason,
        items: returnOrder.items || [],
      });
      toast.success(`${returnType === 'replacement' ? 'Replacement' : 'Return'} request submitted.`);
      setReturnOrder(null);
      setReturnReason('');
      await loadOrders();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not submit return request.');
    } finally {
      setReturnSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <ClipboardList className="text-[#047857] dark:text-[#D3F881]" size={28} />
            <span>{t('my_orders', 'My Orders')}</span>
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Track deliveries, download GST invoices, review products, or request returns.
          </p>
        </div>

        <Link
          to="/marketplace"
          className="px-4 py-2 rounded-xl bg-[#047857] text-white text-xs sm:text-sm font-bold"
        >
          Shop Supplies
        </Link>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row gap-3 justify-between items-stretch sm:items-center">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => {
                setStatusFilter(tb.id);
                setPage(1);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                statusFilter === tb.id
                  ? 'bg-[#047857] text-white border-[#047857]'
                  : 'bg-white dark:bg-[#11261E] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#1E3B2F]'
              }`}
            >
              {tb.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-72">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by Order ID or product..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-white dark:bg-[#11261E] text-xs sm:text-sm"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-36 rounded-3xl bg-white dark:bg-[#11261E] border border-slate-200 dark:border-[#1E3B2F] animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div className="p-8 rounded-3xl bg-white dark:bg-[#11261E] border border-rose-200 text-center space-y-3">
          <p className="text-sm font-bold text-rose-600">{error}</p>
          <button
            type="button"
            onClick={loadOrders}
            className="px-4 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="p-12 rounded-3xl bg-white dark:bg-[#11261E] border border-dashed border-slate-200 dark:border-[#1E3B2F] text-center space-y-3">
          <Package size={40} className="mx-auto text-slate-300" />
          <h2 className="text-lg font-bold text-slate-700 dark:text-slate-200">No matching orders found</h2>
          <p className="text-xs text-slate-400">Try clearing your status filter or place a new marketplace order.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {pagedOrders.map((order) => {
            const dStatus = order.delivery_status || order.status;
            const isDelivered = String(dStatus || '').toLowerCase() === 'delivered';
            return (
              <div
                key={order.id || order.order_ref}
                className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-5 sm:p-6 space-y-4"
              >
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-[#1E3B2F] pb-3">
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <div>
                      <span className="text-slate-400 uppercase font-bold block">Order Ref</span>
                      <span className="font-extrabold text-sm text-slate-900 dark:text-white">{order.order_ref}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 uppercase font-bold block">Placed On</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {order.created_at ? new Date(order.created_at).toLocaleDateString() : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 uppercase font-bold block">Payment</span>
                      <span className="font-semibold uppercase text-slate-700 dark:text-slate-200">
                        {order.payment_method} • {order.payment_status}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881] text-xs font-bold">
                      <CheckCircle size={13} /> {dStatus}
                    </span>
                    <span className="font-extrabold text-base text-slate-900 dark:text-white">
                      ₹{Number(order.total_amount || 0).toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* OTP Notice when out for delivery */}
                {order.delivery_otp?.code && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 flex items-center justify-between text-xs">
                    <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                      Delivery Verification OTP (share only upon arrival):
                    </span>
                    <span className="font-extrabold tracking-[0.2em] text-base text-[#047857] dark:text-[#D3F881]">
                      {order.delivery_otp.code}
                    </span>
                  </div>
                )}

                {/* Items */}
                <div className="divide-y divide-slate-100 dark:divide-[#1E3B2F]">
                  {(order.items || []).map((item, idx) => {
                    const pid = item.id || item.product_id;
                    const liveProd = catalogMap[pid] || item;
                    return (
                      <div key={`${pid}-${idx}`} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Link to={`/marketplace/product/${pid}`} className="w-14 h-14 rounded-xl bg-[#F8FAFC] overflow-hidden border border-slate-200 shrink-0">
                            <SafeProductImage src={liveProd.image_url} alt={item.name} category={liveProd.category} className="w-full h-full object-cover" />
                          </Link>
                          <div className="min-w-0">
                            <Link to={`/marketplace/product/${pid}`} className="font-bold text-sm text-slate-900 dark:text-white hover:text-[#047857] truncate block">
                              {item.name}
                            </Link>
                            <p className="text-xs text-slate-500">
                              Qty: {item.quantity} × ₹{Number(item.price || 0).toFixed(2)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleBuyAgain(item)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E3B2F] text-xs font-bold hover:border-[#047857] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ShoppingCart size={13} /> Buy Again
                          </button>
                          {isDelivered && (
                            <button
                              type="button"
                              onClick={() => navigate(`/marketplace/product/${pid}#reviews-section`)}
                              className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Star size={12} /> Review Product
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-[#1E3B2F]">
                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/tracking/${order.order_ref}`}
                      className="px-3.5 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Navigation size={13} /> Track Order
                    </Link>
                    <button
                      type="button"
                      disabled={downloadingRef === order.order_ref}
                      onClick={() => handleDownloadInvoice(order.order_ref)}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText size={13} /> {downloadingRef === order.order_ref ? 'Downloading...' : 'Download Invoice'}
                    </button>
                    <Link
                      to={`/support?subject=${encodeURIComponent(`Order Support: ${order.order_ref}`)}`}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <LifeBuoy size={13} /> Support
                    </Link>
                  </div>

                  <div className="flex gap-2">
                    {order.can_cancel && (
                      <button
                        type="button"
                        disabled={cancellingRef === order.order_ref}
                        onClick={() => handleCancelOrder(order.order_ref)}
                        className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {cancellingRef === order.order_ref ? 'Cancelling...' : 'Cancel Order'}
                      </button>
                    )}
                    {order.can_return && (
                      <button
                        type="button"
                        onClick={() => {
                          setReturnOrder(order);
                          setReturnType('refund');
                          setReturnReason('');
                        }}
                        className="px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw size={13} /> Request Return / Replacement
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-4 py-2 rounded-xl border text-xs font-bold disabled:opacity-40 cursor-pointer">
                Previous
              </button>
              <span className="text-xs font-bold text-slate-600">Page {page} of {totalPages}</span>
              <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-4 py-2 rounded-xl border text-xs font-bold disabled:opacity-40 cursor-pointer">
                Next
              </button>
            </div>
          )}
        </div>
      )}

      {/* Return / Replacement Modal */}
      {returnOrder && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitReturn} className="bg-white dark:bg-[#11261E] border border-slate-200 dark:border-[#1E3B2F] rounded-3xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Return / Replacement — {returnOrder.order_ref}</h3>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'refund', label: 'Return & Refund' },
                { id: 'replacement', label: 'Replace Item' },
              ].map((rt) => (
                <button
                  key={rt.id}
                  type="button"
                  onClick={() => setReturnType(rt.id)}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                    returnType === rt.id ? 'border-[#047857] bg-emerald-50 text-[#047857]' : 'border-slate-200'
                  }`}
                >
                  {rt.label}
                </button>
              ))}
            </div>
            <textarea
              required
              rows={3}
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Explain damaged packaging, expired lot, or wrong item..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0B1B15] text-sm"
            />
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setReturnOrder(null)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={returnSubmitting} className="px-5 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold cursor-pointer disabled:opacity-60">
                {returnSubmitting ? 'Submitting...' : 'Submit Request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default MyOrdersPage;
