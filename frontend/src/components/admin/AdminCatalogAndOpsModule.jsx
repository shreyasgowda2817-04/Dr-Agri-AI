import { useState, useEffect, useMemo } from 'react';
import {
  Package, Plus, Edit3, Trash2, Image as ImageIcon, ShoppingBag,
  ClipboardList, Building, UserPlus, ShieldCheck, ExternalLink, RefreshCw
} from 'lucide-react';
import { AdminDataToolbar, AdminModuleError, AdminPagination, AdminSkeletonRows } from './AdminSharedUI';
import { exportRowsToCsv } from '../../utils/adminHelpers';

/**
 * Operations & Commerce Admin Modules:
 * - Products Management ('products')
 * - Orders & Payments ('orders')
 * - Global Inventory & Logs ('inventory')
 * - FPO & B2B Inquiries ('organizations')
 * - Government Schemes ('schemes')
 */
const AdminCatalogAndOpsModule = ({
  mode,
  loading,
  errorInfo,
  onRefresh,
  // Products
  products = [],
  selectedProducts = [],
  onToggleSelectProduct,
  onToggleSelectAllProducts,
  onOpenAddProductModal,
  onOpenEditProductModal,
  onRequestDeleteProduct,
  onRequestBulkDeleteProducts,
  onApplyBulkDiscount,
  // Orders
  orders = [],
  onUpdateOrderStatus,
  onOpenRefundModal,
  // Inventory
  inventoryItems = [],
  inventoryLogs = [],
  // Organizations & B2B
  organizations = [],
  b2bInquiries = [],
  onOpenCreateOrgModal,
  onOpenEditOrgModal,
  onRequestDeleteOrg,
  onOpenOrgMembersModal,
  onUpdateB2bInquiryStatus,
  // Schemes
  schemes = [],
  repairingSchemes = false,
  onRepairVerifiedSchemes,
  onOpenCreateSchemeModal,
  onOpenEditSchemeModal,
  onRequestDeleteScheme,
}) => {
  const [search, setSearch] = useState('');
  const [filterA, setFilterA] = useState(() => (mode === 'refunds' ? 'refunded' : 'all'));
  const [orderScope, setOrderScope] = useState('all'); // 'all' | 'physical' | 'subscription'
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [bulkDiscountInput, setBulkDiscountInput] = useState('15');
  const [inventorySubTab, setInventorySubTab] = useState('logs'); // 'logs' | 'stock'

  useEffect(() => {
    setPage(1);
    setSearch('');
    setOrderScope('all');
    if (mode === 'refunds') setFilterA('refunded');
    else setFilterA('all');
  }, [mode]);

  // 1. Products filtering
  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (filterA !== 'all' && String(p.category || '').toLowerCase() !== filterA.toLowerCase()) return false;
      if (!q) return true;
      return String(p.name || '').toLowerCase().includes(q) || String(p.category || '').toLowerCase().includes(q);
    });
  }, [products, search, filterA]);
  const pagedProducts = useMemo(() => filteredProducts.slice((page - 1) * pageSize, page * pageSize), [filteredProducts, page, pageSize]);

  const isSubscriptionOrder = (o) =>
    String(o?.order_type || '').toLowerCase() === 'subscription' ||
    (Array.isArray(o?.items) && o.items.length > 0 && o.items.every((it) => String(it?.id || '').startsWith('sub_')));

  // 2. Orders filtering
  const physicalOrdersCount = useMemo(() => orders.filter((o) => !isSubscriptionOrder(o)).length, [orders]);
  const subscriptionOrdersCount = useMemo(() => orders.filter((o) => isSubscriptionOrder(o)).length, [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const isSub = isSubscriptionOrder(o);
      if (orderScope === 'physical' && isSub) return false;
      if (orderScope === 'subscription' && !isSub) return false;
      if (filterA !== 'all' && String(o.status || '').toLowerCase() !== filterA.toLowerCase()) return false;
      if (!q) return true;
      return (
        String(o.order_ref || '').toLowerCase().includes(q) ||
        String(o.user_name || '').toLowerCase().includes(q) ||
        String(o.user_email || '').toLowerCase().includes(q) ||
        String(o.razorpay_payment_id || '').toLowerCase().includes(q)
      );
    });
  }, [orders, orderScope, search, filterA]);
  const pagedOrders = useMemo(() => filteredOrders.slice((page - 1) * pageSize, page * pageSize), [filteredOrders, page, pageSize]);

  // 3. Inventory filtering
  const filteredInvLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventoryLogs.filter((l) => {
      if (filterA !== 'all' && String(l.action || '').toUpperCase() !== filterA.toUpperCase()) return false;
      if (!q) return true;
      return String(l.item_name || '').toLowerCase().includes(q) || String(l.action || '').toLowerCase().includes(q);
    });
  }, [inventoryLogs, search, filterA]);
  const filteredInvItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventoryItems.filter((i) => {
      if (filterA === 'low' && i.status !== 'Low Stock') return false;
      if (!q) return true;
      return (
        String(i.name || '').toLowerCase().includes(q) ||
        String(i.category || '').toLowerCase().includes(q) ||
        String(i.zone || '').toLowerCase().includes(q)
      );
    });
  }, [inventoryItems, search, filterA]);

  // 4. FPOs filtering
  const filteredOrgs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return organizations.filter((o) => {
      if (filterA !== 'all' && String(o.org_type || '').toLowerCase() !== filterA.toLowerCase()) return false;
      if (!q) return true;
      return String(o.name || '').toLowerCase().includes(q) || String(o.org_type || '').toLowerCase().includes(q);
    });
  }, [organizations, search, filterA]);
  const pagedOrgs = useMemo(() => filteredOrgs.slice((page - 1) * pageSize, page * pageSize), [filteredOrgs, page, pageSize]);

  // 5. Schemes filtering
  const filteredSchemes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return schemes.filter((s) => {
      if (!q) return true;
      return (
        String(s.title || '').toLowerCase().includes(q) ||
        String(s.eligibility || '').toLowerCase().includes(q) ||
        String(s.state || '').toLowerCase().includes(q)
      );
    });
  }, [schemes, search]);
  const pagedSchemes = useMemo(() => filteredSchemes.slice((page - 1) * pageSize, page * pageSize), [filteredSchemes, page, pageSize]);

  if (!loading && errorInfo) {
    return <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />;
  }

  // ───────────────────────────────────────────────────────────────────────────
  if (mode === 'products') {
    const categories = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    return (
      <div className="space-y-4">
        {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

        <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-slate-50/50 dark:bg-slate-900/50">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Package size={20} className="text-indigo-600" /> Product Inventory ({filteredProducts.length})
            </h2>
            <button
              type="button"
              onClick={onOpenAddProductModal}
              className="bg-indigo-600 text-white px-4 py-2 rounded-xl font-bold text-xs sm:text-sm hover:bg-indigo-700 transition flex items-center gap-2 shadow-xs cursor-pointer"
            >
              <Plus size={16} /> New Product
            </button>
          </div>

          <AdminDataToolbar
            searchValue={search}
            onSearchChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            searchPlaceholder="Search products by name or category..."
            filters={[
              {
                key: 'cat',
                label: 'Filter product category',
                value: filterA,
                onChange: (val) => {
                  setFilterA(val);
                  setPage(1);
                },
                options: [{ value: 'all', label: 'All Categories' }, ...categories.map((c) => ({ value: c, label: c }))],
              },
            ]}
            onRefresh={onRefresh}
            onExport={() => exportRowsToCsv('admin-products', filteredProducts)}
            exportDisabled={filteredProducts.length === 0}
          />

          {selectedProducts.length > 0 && (
            <div className="bg-indigo-50 dark:bg-indigo-950/50 border-b border-indigo-100 dark:border-indigo-900 px-4 sm:px-6 py-3 flex flex-wrap justify-between items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="bg-indigo-200 dark:bg-indigo-900 text-indigo-800 dark:text-indigo-200 text-xs font-bold px-2 py-1 rounded-md">
                  {selectedProducts.length}
                </span>
                <span className="text-xs sm:text-sm font-semibold text-indigo-900 dark:text-indigo-200">products selected</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  aria-label="Bulk discount percentage"
                  value={bulkDiscountInput}
                  onChange={(e) => setBulkDiscountInput(e.target.value)}
                  className="w-20 px-2.5 py-1.5 text-xs font-bold rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => onApplyBulkDiscount(bulkDiscountInput)}
                  className="text-xs font-bold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-300 px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-700 hover:bg-indigo-100 transition cursor-pointer"
                >
                  Apply Discount %
                </button>
                <button
                  type="button"
                  onClick={onRequestBulkDeleteProducts}
                  className="text-xs font-bold bg-rose-600 text-white px-3 py-1.5 rounded-lg hover:bg-rose-700 transition cursor-pointer"
                >
                  Delete Selected
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-xs uppercase tracking-wider text-slate-500 font-bold">
                  <th className="px-4 py-4 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all products"
                      checked={products.length > 0 && selectedProducts.length === products.length}
                      onChange={onToggleSelectAllProducts}
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 cursor-pointer"
                    />
                  </th>
                  <th className="px-4 py-4">Product</th>
                  <th className="px-4 py-4">Category</th>
                  <th className="px-4 py-4">Price</th>
                  <th className="px-4 py-4">Stock</th>
                  <th className="px-4 py-4">Organic</th>
                  <th className="px-4 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan="7" className="p-0">
                      <AdminSkeletonRows rows={4} />
                    </td>
                  </tr>
                ) : errorInfo ? null : pagedProducts.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                      No products in inventory match your search.
                    </td>
                  </tr>
                ) : (
                  pagedProducts.map((p) => (
                    <tr
                      key={p.id}
                      className={`transition ${
                        selectedProducts.includes(p.id)
                          ? 'bg-indigo-50/50 dark:bg-indigo-950/30'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-4 py-4">
                        <input
                          type="checkbox"
                          checked={selectedProducts.includes(p.id)}
                          onChange={() => onToggleSelectProduct(p.id)}
                          className="w-4 h-4 rounded border-slate-300 text-indigo-600 cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          {p.image_url ? (
                            <img src={p.image_url} alt={p.name} className="w-10 h-10 rounded-lg object-cover bg-slate-100" />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                              <ImageIcon size={16} />
                            </div>
                          )}
                          <p className="font-bold text-slate-900 dark:text-white">{p.name}</p>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2.5 py-1 rounded-md text-xs font-semibold">
                          {p.category}
                        </span>
                      </td>
                      <td className="px-4 py-4 font-bold text-slate-900 dark:text-white">
                        ₹{Number(p.price || 0).toFixed(2)}
                        {Number(p.discount_percentage || 0) > 0 && (
                          <span className="ml-2 text-xs text-rose-600 bg-rose-50 dark:bg-rose-950 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-800">
                            -{p.discount_percentage}%
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`px-2 py-1 rounded-md text-xs font-bold ${
                            Number(p.stock_quantity || 0) > 10 ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {p.stock_quantity ?? 0}
                        </span>
                      </td>
                      <td className="px-4 py-4">{p.is_organic ? 'Yes' : 'No'}</td>
                      <td className="px-4 py-4 text-right">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenEditProductModal(p)}
                            className="p-2 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded-lg transition cursor-pointer"
                            title="Edit Product"
                          >
                            <Edit3 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDeleteProduct(p.id)}
                            className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg transition cursor-pointer"
                            title="Delete Product"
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
          <AdminPagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredProducts.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  if (mode === 'orders' || mode === 'payments' || mode === 'refunds') {
    const ordersHeading =
      mode === 'payments'
        ? 'Payments Ledger'
        : mode === 'refunds'
          ? 'Refunds & Cancellations'
          : 'Orders & Payments';
    return (
      <div className="space-y-4">
        {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

        <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xs border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-[#F8FAFC] dark:bg-slate-900/50">
            <div>
              <h2 className="agri-section-title text-[#0F172A] dark:text-white flex items-center gap-2">
                <ShoppingBag size={18} className="text-[#047857]" /> {ordersHeading} ({filteredOrders.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Scope: {physicalOrdersCount} physical marketplace orders · {subscriptionOrdersCount} digital subscription invoices (excluded from Delivery Dispatch queue)
              </p>
            </div>
          </div>

          <AdminDataToolbar
            searchValue={search}
            onSearchChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            searchPlaceholder="Search by Order Ref, buyer, email, or Razorpay ID..."
            filters={[
              {
                key: 'scope',
                label: 'Order scope',
                value: orderScope,
                onChange: (val) => {
                  setOrderScope(val);
                  setPage(1);
                },
                options: [
                  { value: 'all', label: `All Orders (${orders.length})` },
                  { value: 'physical', label: `Physical Dispatch (${physicalOrdersCount})` },
                  { value: 'subscription', label: `Subscriptions (${subscriptionOrdersCount})` },
                ],
              },
              {
                key: 'status',
                label: 'Order status',
                value: filterA,
                onChange: (val) => {
                  setFilterA(val);
                  setPage(1);
                },
                options: [
                  { value: 'all', label: 'All Order Statuses' },
                  { value: 'pending', label: 'Pending' },
                  { value: 'processing', label: 'Processing' },
                  { value: 'shipped', label: 'Shipped' },
                  { value: 'delivered', label: 'Delivered' },
                  { value: 'completed', label: 'Completed' },
                  { value: 'cancelled', label: 'Cancelled' },
                  { value: 'refunded', label: 'Refunded' },
                ],
              },
            ]}
            onRefresh={onRefresh}
            onExport={() =>
              exportRowsToCsv('admin-orders', filteredOrders, [
                { key: 'order_ref', label: 'Order Ref' },
                { key: 'user_name', label: 'Customer' },
                { key: 'user_email', label: 'Email' },
                { key: 'payment_method', label: 'Payment Method' },
                { key: 'razorpay_payment_id', label: 'Gateway Payment ID' },
                { key: 'total_amount', label: 'Total (INR)' },
                { key: 'status', label: 'Status' },
                { key: 'created_at', label: 'Date' },
              ])
            }
            exportDisabled={filteredOrders.length === 0}
          />

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-xs uppercase tracking-wider text-slate-500 font-bold">
                  <th className="px-5 py-3.5">Order Ref</th>
                  <th className="px-5 py-3.5">Buyer</th>
                  <th className="px-5 py-3.5">Payment</th>
                  <th className="px-5 py-3.5">Amount</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Moderation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan="6" className="p-0">
                      <AdminSkeletonRows rows={4} />
                    </td>
                  </tr>
                ) : errorInfo ? null : pagedOrders.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                      No orders match your current filter.
                    </td>
                  </tr>
                ) : (
                  pagedOrders.map((ord) => (
                    <tr key={ord.id || ord.order_ref} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900 dark:text-white text-sm">{ord.order_ref}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {ord.created_at ? new Date(ord.created_at).toLocaleDateString() : ''}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900 dark:text-white text-sm">{ord.user_name || 'Customer'}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{ord.user_email}</p>
                      </td>
                      <td className="px-5 py-4 text-sm">
                        <span className="uppercase font-semibold text-slate-700 dark:text-slate-300 text-xs">
                          {ord.payment_method || 'card'}
                        </span>
                        {ord.razorpay_payment_id && (
                          <p className="text-xs text-slate-500 truncate max-w-[160px] mt-0.5">
                            {ord.razorpay_payment_id}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-4 font-bold text-slate-900 dark:text-white">
                        ₹{Number(ord.total_amount || 0).toFixed(2)}
                      </td>
                      <td className="px-5 py-4">
                        <select
                          aria-label={`Order status for ${ord.order_ref}`}
                          value={String(ord.status || 'pending').toLowerCase()}
                          onChange={(e) => onUpdateOrderStatus(ord.order_ref, e.target.value)}
                          disabled={ord.status === 'refunded'}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold uppercase"
                        >
                          {['pending', 'processing', 'shipped', 'delivered', 'completed', 'cancelled', 'refunded', 'refunded_manual_pending', 'cancelled_cod'].map(
                            (st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            )
                          )}
                        </select>
                      </td>
                      <td className="px-5 py-4 text-right">
                        {ord.status !== 'refunded' && ord.status !== 'refunded_manual_pending' && (
                          <button
                            type="button"
                            onClick={() => onOpenRefundModal(ord)}
                            className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold hover:bg-rose-100 transition cursor-pointer"
                          >
                            Issue Refund
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <AdminPagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredOrders.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  if (mode === 'inventory') {
    const activeRows = inventorySubTab === 'logs' ? filteredInvLogs : filteredInvItems;
    const pagedRows = activeRows.slice((page - 1) * pageSize, page * pageSize);

    return (
      <div className="space-y-4">
        {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

        <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-slate-50/50 dark:bg-slate-900/50">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardList size={20} className="text-indigo-600" /> Global Inventory & Stock Audit
            </h2>
            <div className="flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setInventorySubTab('logs');
                  setFilterA('all');
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                  inventorySubTab === 'logs'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Activity Logs ({inventoryLogs.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setInventorySubTab('stock');
                  setFilterA('all');
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                  inventorySubTab === 'stock'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Warehouse Items ({inventoryItems.length})
              </button>
            </div>
          </div>

          <AdminDataToolbar
            searchValue={search}
            onSearchChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            searchPlaceholder={inventorySubTab === 'logs' ? 'Search item name or movement action...' : 'Search item, category, or zone...'}
            filters={
              inventorySubTab === 'logs'
                ? [
                    {
                      key: 'action',
                      label: 'Filter log action',
                      value: filterA,
                      onChange: (val) => {
                        setFilterA(val);
                        setPage(1);
                      },
                      options: [
                        { value: 'all', label: 'All Actions' },
                        { value: 'SALE_DEDUCTION', label: 'Sale Deduction' },
                        { value: 'ADD_STOCK', label: 'Add Stock' },
                        { value: 'REMOVE_STOCK', label: 'Remove Stock' },
                        { value: 'CREATE_ITEM', label: 'Create Item' },
                        { value: 'DELETE_ITEM', label: 'Delete Item' },
                      ],
                    },
                  ]
                : [
                    {
                      key: 'stockStatus',
                      label: 'Stock health',
                      value: filterA,
                      onChange: (val) => {
                        setFilterA(val);
                        setPage(1);
                      },
                      options: [
                        { value: 'all', label: 'All Stock' },
                        { value: 'low', label: 'Low Stock Only' },
                      ],
                    },
                  ]
            }
            onRefresh={onRefresh}
            onExport={() =>
              exportRowsToCsv(
                inventorySubTab === 'logs' ? 'admin-inventory-logs' : 'admin-warehouse-stock',
                activeRows
              )
            }
            exportDisabled={activeRows.length === 0}
          />

          {loading ? (
            <AdminSkeletonRows rows={4} />
          ) : errorInfo ? null : pagedRows.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No {inventorySubTab === 'logs' ? 'inventory activity logs' : 'warehouse items'} recorded yet.
            </div>
          ) : inventorySubTab === 'logs' ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {pagedRows.map((log, i) => (
                <div key={log._id || log.id || i} className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">
                      {log.item_name} <span className="text-xs font-semibold text-indigo-600 ml-1.5">{log.action}</span>
                    </p>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                      Previous: {log.previous_stock ?? '-'} → New: {log.new_stock ?? '-'} (Delta: {log.quantity_change})
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {log.timestamp ? new Date(log.timestamp).toLocaleString() : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-xs uppercase text-slate-500 font-bold">
                    <th className="px-6 py-3.5">Item</th>
                    <th className="px-6 py-3.5">Category</th>
                    <th className="px-6 py-3.5">Zone</th>
                    <th className="px-6 py-3.5">Stock / Threshold</th>
                    <th className="px-6 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedRows.map((it) => (
                    <tr key={it.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-6 py-4 font-bold text-slate-900 dark:text-white">{it.name}</td>
                      <td className="px-6 py-4 text-sm text-slate-700 dark:text-slate-300">{it.category}</td>
                      <td className="px-6 py-4 text-sm text-slate-700 dark:text-slate-300">{it.zone}</td>
                      <td className="px-6 py-4 font-bold">
                        {it.stock} <span className="text-slate-400 font-normal">/ min {it.threshold}</span>
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                            it.status === 'Low Stock' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {it.status}
                        </span>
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
            totalItems={activeRows.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  if (mode === 'organizations') {
    return (
      <div className="space-y-6">
        {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

        <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-slate-50/50 dark:bg-slate-900/50">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building size={20} className="text-indigo-600" /> Farmer Producer Organizations ({filteredOrgs.length})
            </h2>
            <button
              type="button"
              onClick={onOpenCreateOrgModal}
              className="bg-indigo-600 text-white px-4 py-2 rounded-xl font-bold text-xs sm:text-sm hover:bg-indigo-700 transition flex items-center gap-2 shadow-xs cursor-pointer"
            >
              <Plus size={16} /> New FPO
            </button>
          </div>

          <AdminDataToolbar
            searchValue={search}
            onSearchChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            searchPlaceholder="Search organization name or type..."
            filters={[
              {
                key: 'type',
                label: 'Organization type',
                value: filterA,
                onChange: (val) => {
                  setFilterA(val);
                  setPage(1);
                },
                options: [
                  { value: 'all', label: 'All Types' },
                  { value: 'Co-op', label: 'Co-operative' },
                  { value: 'Farm', label: 'Corporate Farm' },
                  { value: 'Govt', label: 'Government Body' },
                  { value: 'Nursery', label: 'Nursery Group' },
                  { value: 'NGO', label: 'Non-Profit / NGO' },
                ],
              },
            ]}
            onRefresh={onRefresh}
            onExport={() => exportRowsToCsv('admin-fpo-organizations', filteredOrgs)}
            exportDisabled={filteredOrgs.length === 0}
          />

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-xs uppercase tracking-wider text-slate-500 font-bold">
                  <th className="px-6 py-4">Organization Name</th>
                  <th className="px-6 py-4">Type</th>
                  <th className="px-6 py-4">Members</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan="4" className="p-0">
                      <AdminSkeletonRows rows={3} />
                    </td>
                  </tr>
                ) : errorInfo ? null : pagedOrgs.length === 0 ? (
                  <tr>
                    <td colSpan="4" className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                      No Farmer Producer Organizations found.
                    </td>
                  </tr>
                ) : (
                  pagedOrgs.map((org) => (
                    <tr key={org.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-950 flex items-center justify-center text-blue-700 dark:text-blue-300">
                            <Building size={18} />
                          </div>
                          <p className="font-bold text-slate-900 dark:text-white">{org.name}</p>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2.5 py-1 rounded-md text-xs font-semibold">
                          {org.org_type}
                        </span>
                      </td>
                      <td className="px-6 py-4 font-bold text-slate-900 dark:text-white">{org.member_count ?? 0} users</td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex justify-end gap-2 items-center">
                          <button
                            type="button"
                            onClick={() => onOpenOrgMembersModal(org)}
                            className="text-xs font-bold text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950 px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 hover:bg-indigo-100 transition cursor-pointer"
                          >
                            <UserPlus size={14} /> Members
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenEditOrgModal(org)}
                            className="p-2 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded-lg transition cursor-pointer"
                            title="Edit FPO"
                          >
                            <Edit3 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDeleteOrg(org.id)}
                            className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg transition cursor-pointer"
                            title="Delete FPO"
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
          <AdminPagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredOrgs.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>

        {/* Institutional B2B Inquiries Review */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
          <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              FPO & Institutional B2B Partner Inquiries ({b2bInquiries.length})
            </h3>
            <button
              type="button"
              onClick={onRefresh}
              className="text-xs font-bold text-indigo-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw size={12} /> Refresh
            </button>
          </div>
          {b2bInquiries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No institutional B2B inquiries submitted yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {b2bInquiries.map((inq) => (
                <div key={inq.id || inq._id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">
                      {inq.organization_name || inq.crop || 'FPO Inquiry'} — {inq.quantity_tons ? `${inq.quantity_tons} tons` : ''}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {inq.contact_email || inq.farmer_id || ''} {inq.notes ? `• ${inq.notes}` : ''}
                    </p>
                  </div>
                  <select
                    value={String(inq.status || 'pending').toLowerCase()}
                    onChange={(e) => onUpdateB2bInquiryStatus(inq.id || inq._id, e.target.value)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold uppercase"
                  >
                    <option value="pending">PENDING</option>
                    <option value="reviewed">REVIEWED</option>
                    <option value="approved">APPROVED</option>
                    <option value="rejected">REJECTED</option>
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // mode === 'schemes'
  return (
    <div className="space-y-4">
      {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={onRefresh} />}

      <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-slate-50/50 dark:bg-slate-900/50">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck size={20} className="text-blue-600" /> Manage Government Schemes ({filteredSchemes.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {onRepairVerifiedSchemes && (
              <button
                type="button"
                disabled={repairingSchemes}
                onClick={onRepairVerifiedSchemes}
                className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw size={15} className={repairingSchemes ? 'animate-spin' : ''} />
                {repairingSchemes ? 'Syncing...' : 'Sync Verified Baseline'}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenCreateSchemeModal}
              className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus size={16} /> Add Scheme
            </button>
          </div>
        </div>

        <AdminDataToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search schemes by title, eligibility, or state..."
          onRefresh={onRefresh}
          onExport={() => exportRowsToCsv('admin-government-schemes', filteredSchemes)}
          exportDisabled={filteredSchemes.length === 0}
        />

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-xs uppercase text-slate-500 font-bold">
                <th className="px-6 py-3.5">Title &amp; Category</th>
                <th className="px-6 py-3.5">Eligibility &amp; Verification</th>
                <th className="px-6 py-3.5">Portal</th>
                <th className="px-6 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan="4" className="p-0">
                    <AdminSkeletonRows rows={3} />
                  </td>
                </tr>
              ) : errorInfo ? null : pagedSchemes.length === 0 ? (
                <tr>
                  <td colSpan="4" className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                    No government schemes published yet.
                  </td>
                </tr>
              ) : (
                pagedSchemes.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                    <td className="px-6 py-4">
                      <p className="font-bold text-slate-900 dark:text-white">{s.title}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        {s.category && <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">{s.category}</span>}
                        {s.state && <span className="text-xs text-slate-500">{s.state}</span>}
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded ${s.is_approved !== false && s.is_active !== false ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'}`}>
                          {s.is_approved !== false && s.is_active !== false ? 'Active' : 'Draft/Hidden'}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-slate-600 dark:text-slate-300 max-w-xs">
                      <p className="truncate">{s.eligibility}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {s.last_verified_at ? `Verified ${s.last_verified_at}` : 'Unverified date'}
                        {s.official_source ? ` • ${s.official_source}` : ''}
                      </p>
                    </td>
                    <td className="px-6 py-4">
                      {s.apply_link && (
                        <a
                          href={s.apply_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline"
                        >
                          Apply Link <ExternalLink size={12} />
                        </a>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenEditSchemeModal(s)}
                          className="p-1.5 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded-lg transition cursor-pointer"
                          title="Edit Scheme"
                        >
                          <Edit3 size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestDeleteScheme(s.id)}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg transition cursor-pointer"
                          title="Delete Scheme"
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
        <AdminPagination
          page={page}
          pageSize={pageSize}
          totalItems={filteredSchemes.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>
    </div>
  );
};

export default AdminCatalogAndOpsModule;
