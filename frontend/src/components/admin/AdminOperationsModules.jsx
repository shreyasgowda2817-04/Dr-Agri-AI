import { useMemo, useState } from 'react';
import { Eye, MessageSquare, Package, Sprout, Star, ThumbsDown, ThumbsUp, Truck, UserCheck } from 'lucide-react';
import AdminDataTable from './AdminDataTable';
import AdminDetailDrawer from './AdminDetailDrawer';
import { exportRowsToCsv } from '../../utils/adminHelpers';

/**
 * Operational Admin Modules built on unified AdminDataTable & Slide-Over Drawer:
 * - categories: Marketplace Categories summary derived from real products
 * - delivery-assignments | active-deliveries | completed-deliveries: Fleet dispatch & inspection
 * - disease-scans: Agriculture AI diagnostic reports table + scan drawer
 * - feedback: Support AI & Consultation ratings table
 */
const AdminOperationsModules = ({
  mode,
  loading,
  errorInfo,
  onRefresh,
  products = [],
  deliveriesData = { deliveries: [], drivers: [] },
  diseaseScans = [],
  feedbackItems = [],
  onAssignDriver,
  onNavigateTab,
}) => {
  const [drawerRecord, setDrawerRecord] = useState(null);
  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [feedbackSourceFilter, setFeedbackSourceFilter] = useState('all');
  const [assigning, setAssigning] = useState(false);

  // 1. Marketplace -> Categories derived directly from real DB products
  const categoryRows = useMemo(() => {
    const groups = new Map();
    for (const p of products) {
      const cat = String(p.category || 'Uncategorized').trim();
      if (!groups.has(cat)) {
        groups.set(cat, { id: cat, name: cat, count: 0, totalStock: 0, organicCount: 0, priceSum: 0 });
      }
      const entry = groups.get(cat);
      entry.count += 1;
      entry.totalStock += Number(p.stock_quantity || 0);
      if (p.is_organic) entry.organicCount += 1;
      entry.priceSum += Number(p.price || 0);
    }
    return Array.from(groups.values()).map((g) => ({
      ...g,
      avgPrice: g.count > 0 ? Math.round((g.priceSum / g.count) * 100) / 100 : 0,
    }));
  }, [products]);

  // 2. Deliveries scoped by mode
  const scopedDeliveries = useMemo(() => {
    const all = Array.isArray(deliveriesData?.deliveries) ? deliveriesData.deliveries : [];
    const byMode = all.filter((d) => {
      const st = String(d.status || 'Pending').toLowerCase();
      if (mode === 'active-deliveries') {
        return st === 'out for delivery' || st === 'in transit' || st === 'in_transit';
      }
      if (mode === 'completed-deliveries') {
        return st === 'delivered' || st === 'completed' || st === 'failed' || st === 'issue';
      }
      return true;
    });
    if (deliveryStatusFilter === 'unassigned') return byMode.filter((d) => !d.driver_id);
    if (deliveryStatusFilter !== 'all') {
      return byMode.filter((d) => String(d.status || '').toLowerCase() === deliveryStatusFilter);
    }
    return byMode;
  }, [deliveriesData, mode, deliveryStatusFilter]);

  // 3. Disease scans filtered by severity
  const scopedScans = useMemo(() => {
    if (severityFilter === 'all') return diseaseScans;
    return diseaseScans.filter((s) => String(s.severity || '').toLowerCase() === severityFilter);
  }, [diseaseScans, severityFilter]);

  // 4. Feedback filtered by source
  const scopedFeedback = useMemo(() => {
    if (feedbackSourceFilter === 'all') return feedbackItems;
    return feedbackItems.filter((f) => f.source === feedbackSourceFilter);
  }, [feedbackItems, feedbackSourceFilter]);

  const handleConfirmAssign = async () => {
    if (!drawerRecord || !selectedDriverId || !onAssignDriver) return;
    setAssigning(true);
    try {
      const ok = await onAssignDriver(drawerRecord.order_id, selectedDriverId);
      if (ok) setDrawerRecord(null);
    } finally {
      setAssigning(false);
    }
  };

  if (mode === 'categories') {
    return (
      <AdminDataTable
        title="Product Categories"
        rows={categoryRows}
        rowKey={(r) => r.id}
        loading={loading}
        errorInfo={errorInfo}
        onRetry={onRefresh}
        onRefresh={onRefresh}
        onExport={(rows) => exportRowsToCsv('marketplace-categories', rows)}
        searchPlaceholder="Search category name..."
        emptyTitle="No product categories available"
        emptyDescription="Add products in Marketplace -> Products to populate category metrics."
        columns={[
          {
            key: 'name',
            label: 'Category',
            sortable: true,
            render: (r) => (
              <div className="flex items-center gap-2 font-semibold text-[#0F172A] dark:text-white">
                <Package size={15} className="text-[#047857]" />
                <span>{r.name}</span>
              </div>
            ),
          },
          { key: 'count', label: 'SKUs', sortable: true },
          { key: 'organicCount', label: 'Organic Items', sortable: true },
          { key: 'totalStock', label: 'Total Units in Stock', sortable: true },
          {
            key: 'avgPrice',
            label: 'Avg. Unit Price',
            sortable: true,
            render: (r) => `₹${Number(r.avgPrice || 0).toFixed(2)}`,
          },
          {
            key: 'actions',
            label: 'Action',
            align: 'right',
            render: () => (
              <button
                type="button"
                onClick={() => onNavigateTab?.('products')}
                className="text-sm font-semibold text-[#047857] hover:underline cursor-pointer"
              >
                Manage Products
              </button>
            ),
          },
        ]}
      />
    );
  }

  if (
    mode === 'delivery-assignments' ||
    mode === 'active-deliveries' ||
    mode === 'completed-deliveries'
  ) {
    const title =
      mode === 'active-deliveries'
        ? 'Active Deliveries'
        : mode === 'completed-deliveries'
          ? 'Completed & Failed Deliveries'
          : 'Delivery Assignments';
    const drivers = deliveriesData?.drivers || [];

    return (
      <>
        <AdminDataTable
          title={title}
          rows={scopedDeliveries}
          rowKey={(r) => r.id || r.order_id}
          loading={loading}
          errorInfo={errorInfo}
          onRetry={onRefresh}
          onRefresh={onRefresh}
          onExport={(rows) => exportRowsToCsv(`admin-${mode}`, rows)}
          searchPlaceholder="Search order ID, customer, address, or driver..."
          searchMatcher={(r, q) =>
            String(r.order_ref || '').toLowerCase().includes(q) ||
            String(r.customer_name || '').toLowerCase().includes(q) ||
            String(r.driver_name || '').toLowerCase().includes(q) ||
            String(r.shipping_address || '').toLowerCase().includes(q)
          }
          filters={[
            {
              key: 'status',
              label: 'Filter status',
              value: deliveryStatusFilter,
              onChange: setDeliveryStatusFilter,
              options: [
                { value: 'all', label: 'All Statuses' },
                { value: 'unassigned', label: 'Unassigned Only' },
                { value: 'pending', label: 'Pending' },
                { value: 'out for delivery', label: 'Out for Delivery' },
                { value: 'delivered', label: 'Delivered' },
                { value: 'failed', label: 'Failed / Issue' },
              ],
            },
          ]}
          emptyTitle="No delivery shipments found"
          emptyDescription="Marketplace shipments appear here as orders are placed and assigned."
          columns={[
            {
              key: 'order_ref',
              label: 'Order',
              sortable: true,
              render: (r) => (
                <div>
                  <p className="font-semibold text-[#0F172A] dark:text-white tabular-nums">{r.order_ref}</p>
                  <p className="text-xs text-[#64748B] mt-0.5">{r.created_at ? new Date(r.created_at).toLocaleDateString() : '—'}</p>
                </div>
              ),
            },
            {
              key: 'customer_name',
              label: 'Customer',
              sortable: true,
              render: (r) => (
                <div>
                  <p className="font-semibold text-[#0F172A] dark:text-white">{r.customer_name}</p>
                  <p className="text-xs text-[#64748B] max-w-xs break-words mt-0.5">
                    {String(r.shipping_address || '').split('|')[0] || 'No address recorded'}
                  </p>
                </div>
              ),
            },
            {
              key: 'driver_name',
              label: 'Delivery Partner',
              sortable: true,
              render: (r) =>
                r.driver_name ? (
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F172A] dark:text-slate-200">
                    <UserCheck size={15} className="text-[#047857]" /> {r.driver_name}
                  </span>
                ) : (
                  <span className="text-sm font-medium text-amber-700 dark:text-amber-400">Unassigned</span>
                ),
            },
            {
              key: 'status',
              label: 'Status',
              sortable: true,
              render: (r) => (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-slate-200">
                  <Truck size={13} className="text-[#047857]" /> {r.status || 'Pending'}
                </span>
              ),
            },
            {
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerRecord(r);
                    setSelectedDriverId(r.driver_id || '');
                  }}
                  className="px-3.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#047857] text-sm font-semibold text-[#0F172A] dark:text-slate-200 transition cursor-pointer"
                >
                  {r.driver_id ? 'Inspect / Reassign' : 'Assign Partner'}
                </button>
              ),
            },
          ]}
        />

        <AdminDetailDrawer
          open={Boolean(drawerRecord)}
          onClose={() => setDrawerRecord(null)}
          title={drawerRecord ? `Shipment ${drawerRecord.order_ref}` : ''}
          subtitle={drawerRecord ? `${drawerRecord.customer_name} • ${drawerRecord.status}` : ''}
          footer={
            <>
              <button
                type="button"
                onClick={() => setDrawerRecord(null)}
                className="px-3.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-medium text-[#0F172A] dark:text-slate-200 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={!selectedDriverId || assigning}
                onClick={handleConfirmAssign}
                className="px-4 py-2 rounded-lg bg-[#047857] hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
              >
                {assigning ? 'Saving...' : 'Save Assignment'}
              </button>
            </>
          }
        >
          {drawerRecord && (
            <div className="space-y-4 text-sm">
              <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700 space-y-1.5">
                <p className="text-xs text-[#64748B] font-semibold">Delivery Address</p>
                <p className="text-sm font-medium text-[#0F172A] dark:text-white break-words leading-relaxed">
                  {String(drawerRecord.shipping_address || '').split('|')[0] || 'Not provided'}
                </p>
                {drawerRecord.customer_phone && (
                  <p className="text-sm text-[#64748B]">Phone: {drawerRecord.customer_phone}</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#0F172A] dark:text-white mb-1.5">
                  Assign Verified Delivery Partner
                </label>
                {drivers.length === 0 ? (
                  <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-800">
                    No active Delivery Partner accounts registered yet. Create one under Users &rarr; Delivery Partners.
                  </div>
                ) : (
                  <select
                    value={selectedDriverId}
                    onChange={(e) => setSelectedDriverId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-[#0F172A] dark:text-white focus:ring-2 focus:ring-[#047857]/30 outline-none"
                  >
                    <option value="">Select delivery partner...</option>
                    {drivers.map((drv) => (
                      <option key={drv.id} value={drv.id}>
                        {drv.name} ({drv.email})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {drawerRecord.issue_reason && (
                <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-1">
                  <p className="font-semibold text-rose-800 dark:text-rose-200">
                    Reported Issue: {drawerRecord.issue_reason}
                  </p>
                  {drawerRecord.issue_notes && (
                    <p className="text-rose-700 dark:text-rose-300">{drawerRecord.issue_notes}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </AdminDetailDrawer>
      </>
    );
  }

  if (mode === 'disease-scans') {
    return (
      <>
        <AdminDataTable
          title="Crop Disease Scans"
          rows={scopedScans}
          rowKey={(r) => r.id}
          loading={loading}
          errorInfo={errorInfo}
          onRetry={onRefresh}
          onRefresh={onRefresh}
          onExport={(rows) => exportRowsToCsv('disease-scans-report', rows)}
          searchPlaceholder="Search farmer, crop, or disease..."
          searchMatcher={(r, q) =>
            String(r.disease_name || r.disease || '').toLowerCase().includes(q) ||
            String(r.crop_name || r.crop || '').toLowerCase().includes(q) ||
            String(r.farmer_name || '').toLowerCase().includes(q) ||
            String(r.farmer_email || '').toLowerCase().includes(q)
          }
          filters={[
            {
              key: 'severity',
              label: 'Filter severity',
              value: severityFilter,
              onChange: setSeverityFilter,
              options: [
                { value: 'all', label: 'All Severities' },
                { value: 'high', label: 'High' },
                { value: 'moderate', label: 'Moderate' },
                { value: 'low', label: 'Low' },
              ],
            },
          ]}
          emptyTitle="No crop disease scans recorded"
          emptyDescription="Diagnostic scans uploaded by farmers will appear here."
          columns={[
            {
              key: 'disease_name',
              label: 'Diagnosis',
              sortable: true,
              render: (r) => (
                <div className="flex items-center gap-2">
                  <Sprout size={16} className="text-[#047857] shrink-0" />
                  <div>
                    <p className="font-semibold text-[#0F172A] dark:text-white">
                      {String(r.disease_name || r.disease || 'Unspecified').replace(/___/g, ' ')}
                    </p>
                    <p className="text-xs text-[#64748B] mt-0.5">{r.crop_name || r.crop || 'General Crop'}</p>
                  </div>
                </div>
              ),
            },
            {
              key: 'farmer_name',
              label: 'Farmer',
              sortable: true,
              render: (r) => (
                <div>
                  <p className="font-medium text-[#0F172A] dark:text-white">{r.farmer_name}</p>
                  <p className="text-xs text-[#64748B] mt-0.5">{r.farmer_email}</p>
                </div>
              ),
            },
            {
              key: 'severity',
              label: 'Severity',
              sortable: true,
              render: (r) => (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-slate-200">
                  {r.severity || 'Unknown'}
                </span>
              ),
            },
            {
              key: 'confidence',
              label: 'Model Score',
              sortable: true,
              render: (r) =>
                r.confidence !== undefined && r.confidence !== null
                  ? `${Math.round(Number(r.confidence) <= 1 ? Number(r.confidence) * 100 : Number(r.confidence))}%`
                  : '—',
            },
            {
              key: 'created_at',
              label: 'Scanned On',
              sortable: true,
              render: (r) => (r.created_at ? new Date(r.created_at).toLocaleString() : '—'),
            },
            {
              key: 'actions',
              label: 'Inspect',
              align: 'right',
              render: (r) => (
                <button
                  type="button"
                  onClick={() => setDrawerRecord(r)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 hover:border-[#047857] text-sm font-medium cursor-pointer"
                >
                  <Eye size={14} /> View
                </button>
              ),
            },
          ]}
        />

        <AdminDetailDrawer
          open={Boolean(drawerRecord)}
          onClose={() => setDrawerRecord(null)}
          title={drawerRecord ? String(drawerRecord.disease_name || drawerRecord.disease || 'Scan Report').replace(/___/g, ' ') : ''}
          subtitle={drawerRecord ? `Farmer: ${drawerRecord.farmer_name} • Severity: ${drawerRecord.severity || 'N/A'}` : ''}
        >
          {drawerRecord && (
            <div className="space-y-4 text-sm">
              {drawerRecord.image_url && (
                <img
                  src={drawerRecord.image_url}
                  alt={drawerRecord.disease_name || 'Scanned crop leaf'}
                  className="w-full h-48 object-cover rounded-xl border border-[#E2E8F0] dark:border-slate-700"
                />
              )}
              <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700 space-y-2">
                <p><strong className="text-[#0F172A] dark:text-white">Crop:</strong> {drawerRecord.crop_name || drawerRecord.crop || 'Unspecified'}</p>
                <p><strong className="text-[#0F172A] dark:text-white">Uncertain Flag:</strong> {drawerRecord.is_uncertain ? 'Yes (Expert review advised)' : 'No'}</p>
                <p><strong className="text-[#0F172A] dark:text-white">AI Provider:</strong> {drawerRecord.model_used || drawerRecord.source || 'Primary Pipeline'}</p>
              </div>
              {drawerRecord.treatment && (
                <div className="p-4 rounded-lg border border-[#E2E8F0] dark:border-slate-700 space-y-1">
                  <p className="font-semibold text-[#0F172A] dark:text-white">Recorded Guidance</p>
                  <p className="text-[#64748B] dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {typeof drawerRecord.treatment === 'string' ? drawerRecord.treatment : JSON.stringify(drawerRecord.treatment, null, 2)}
                  </p>
                </div>
              )}
            </div>
          )}
        </AdminDetailDrawer>
      </>
    );
  }

  // Default: Support -> Feedback
  return (
    <AdminDataTable
      title="Farmer Feedback & Ratings"
      rows={scopedFeedback}
      rowKey={(r) => `${r.source}-${r.id}`}
      loading={loading}
      errorInfo={errorInfo}
      onRetry={onRefresh}
      onRefresh={onRefresh}
      onExport={(rows) => exportRowsToCsv('platform-feedback', rows)}
      searchPlaceholder="Search farmer name, comment, or topic..."
      filters={[
        {
          key: 'source',
          label: 'Filter source',
          value: feedbackSourceFilter,
          onChange: setFeedbackSourceFilter,
          options: [
            { value: 'all', label: 'All Sources' },
            { value: 'ai_scan', label: 'AI Scan Feedback' },
            { value: 'consultation', label: 'Consultation Reviews' },
          ],
        },
      ]}
      emptyTitle="No farmer feedback recorded yet"
      emptyDescription="Ratings and helpfulness votes from AI scans and expert consultations appear here."
      columns={[
        {
          key: 'user_name',
          label: 'User',
          sortable: true,
          render: (r) => (
            <div>
              <p className="font-medium text-[#0F172A] dark:text-white">{r.user_name}</p>
              <p className="text-xs text-[#64748B] mt-0.5">{r.user_email}</p>
            </div>
          ),
        },
        {
          key: 'source',
          label: 'Source',
          sortable: true,
          render: (r) => (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-[#E2E8F0] dark:border-slate-700 text-xs font-medium">
              <MessageSquare size={12} className="text-[#047857]" />
              {r.source === 'consultation' ? 'Consultation' : 'AI Scan'}
            </span>
          ),
        },
        {
          key: 'rating',
          label: 'Rating',
          sortable: true,
          render: (r) => (
            <div className="flex items-center gap-1.5">
              {r.rating ? (
                <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                  <Star size={14} fill="currentColor" /> {r.rating}/5
                </span>
              ) : null}
              {r.helpful === true && <ThumbsUp size={14} className="text-[#047857]" />}
              {r.helpful === false && <ThumbsDown size={14} className="text-rose-600" />}
            </div>
          ),
        },
        {
          key: 'comment',
          label: 'Comment & Context',
          render: (r) => (
            <div className="max-w-md">
              <p className="font-medium text-[#0F172A] dark:text-white break-words leading-relaxed">{r.comment || 'No written comment'}</p>
              <p className="text-xs text-[#64748B] mt-0.5">{r.context}</p>
            </div>
          ),
        },
        {
          key: 'created_at',
          label: 'Submitted',
          sortable: true,
          render: (r) => (r.created_at ? new Date(r.created_at).toLocaleDateString() : '—'),
        },
      ]}
    />
  );
};

export default AdminOperationsModules;
