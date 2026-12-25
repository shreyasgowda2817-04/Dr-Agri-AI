/**
 * Shared utilities and canonical navigation configuration for Dr Agri AI Admin Panel:
 * - Grouped collapsible sidebar architecture (Dashboard + 9 expandable modules)
 * - Legacy route alias compatibility (/admin/users -> Users management)
 * - Structured HTTP/network error classification (401, 403, 404, 405, 500, network)
 * - Client-side CSV export
 */

export const ADMIN_NAV_GROUPS = [
  {
    id: 'users-group',
    label: 'Users',
    iconKey: 'users',
    items: [
      { id: 'farmers', label: 'Farmers', route: '/admin/farmers', description: 'Registered farmer accounts, plot activity, and account controls' },
      { id: 'experts', label: 'Experts', route: '/admin/experts', description: 'Verify agronomy experts, manage qualifications, and review activity' },
      { id: 'sellers', label: 'Sellers', route: '/admin/sellers', description: 'Verify seller KYC, GSTIN/licences, commission rates, and vendor accounts' },
      { id: 'organizations', label: 'FPOs', route: '/admin/organizations', description: 'Farmer Producer Organizations and wholesale institutional partners' },
    ],
  },
  {
    id: 'marketplace-group',
    label: 'Marketplace',
    iconKey: 'marketplace',
    items: [
      { id: 'products', label: 'Products', route: '/admin/products', description: 'Manage agricultural catalog, pricing, discounts, and bulk uploads' },
      { id: 'categories', label: 'Categories', route: '/admin/categories', description: 'Catalog distribution and stock coverage across product categories' },
      { id: 'inventory', label: 'Inventory', route: '/admin/inventory', description: 'Track stock thresholds, warehouse movements, and low-stock alerts' },
      { id: 'moderation', label: 'Product Moderation', route: '/admin/moderation', description: 'Review and approve or reject seller-submitted product listings' },
      { id: 'coupons', label: 'Coupons & Promos', route: '/admin/coupons', description: 'Create, manage, and toggle discount coupon codes for checkout' },
      { id: 'data-quality', label: 'Data Quality Audit', route: '/admin/data-quality', description: 'Read-only catalog inspection across 12 product completeness and safety checks' },
    ],
  },
  {
    id: 'orders-group',
    label: 'Orders',
    iconKey: 'orders',
    items: [
      { id: 'orders', label: 'All Orders', route: '/admin/orders', description: 'Track marketplace orders, shipping statuses, and fulfillment timelines' },
      { id: 'payments', label: 'Payments', route: '/admin/payments', description: 'Inspect Razorpay and COD payment records across orders' },
      { id: 'refunds', label: 'Refunds', route: '/admin/refunds', description: 'Process verified refunds and review cancelled/refunded transactions' },
    ],
  },
  {
    id: 'delivery-group',
    label: 'Delivery',
    iconKey: 'delivery',
    items: [
      { id: 'delivery-dashboard', label: 'Dashboard', route: '/admin/delivery-dashboard', description: 'Live delivery KPIs, unassigned queue, and fleet dispatch overview' },
      { id: 'unassigned-orders', label: 'Unassigned Orders', route: '/admin/unassigned-orders', description: 'Orders awaiting manual or automatic delivery partner assignment' },
      { id: 'delivery-assignments', label: 'Assign Deliveries', route: '/admin/delivery-assignments', description: 'Assign, pack, mark ready, and manage delivery dispatch workflow' },
      { id: 'delivery-partners', label: 'Delivery Partners', route: '/admin/delivery-partners', description: 'Manage verified partners, vehicles, service areas, capacity, and performance' },
      { id: 'active-deliveries', label: 'Active Deliveries', route: '/admin/active-deliveries', description: 'Monitor picked-up and out-for-delivery shipments in real time' },
      { id: 'live-tracking', label: 'Live Tracking', route: '/admin/live-tracking', description: 'Real-time GPS fleet map showing active delivery partners and stops' },
      { id: 'failed-deliveries', label: 'Failed Deliveries', route: '/admin/failed-deliveries', description: 'Review attempt history, reschedule, reassign, or initiate returns' },
      { id: 'delivery-returns', label: 'Returns', route: '/admin/delivery-returns', description: 'Approve returns, assign reverse pickup, receive stock, and issue refunds' },
      { id: 'partner-earnings', label: 'Partner Earnings', route: '/admin/partner-earnings', description: 'Track delivery fees, COD cash collections, and reconciliation' },
      { id: 'delivery-reports', label: 'Delivery Reports', route: '/admin/delivery-reports', description: 'Success rates, turnaround metrics, and failure breakdown analytics' },
      { id: 'delivery-settings', label: 'Delivery Settings', route: '/admin/delivery-settings', description: 'Pickup hub coordinates, auto-assign timeout, OTP TTL, and fees' },
    ],
  },
  {
    id: 'agriculture-group',
    label: 'Agriculture',
    iconKey: 'agriculture',
    items: [
      { id: 'disease-scans', label: 'Disease Scans', route: '/admin/disease-scans', description: 'Inspect AI crop diagnostic reports, severity, and model confidence' },
      { id: 'consultations', label: 'Consultations', route: '/admin/consultations', description: 'Manage farmer-expert consultations, statuses, and prescriptions' },
      { id: 'schemes', label: 'Government Schemes', route: '/admin/schemes', description: 'Publish and update subsidized agricultural government programs' },
    ],
  },
  {
    id: 'revenue-group',
    label: 'Revenue',
    iconKey: 'revenue',
    items: [
      { id: 'subscriptions', label: 'Subscriptions', route: '/admin/subscriptions', description: 'Manage Pro memberships, renewals, and subscription status updates' },
      { id: 'settlements', label: 'Seller Payouts', route: '/admin/settlements', description: 'Track marketplace commissions, gross sales, and settle seller payouts' },
      { id: 'ads', label: 'Advertisements', route: '/admin/ads', description: 'Moderate sponsored partner campaigns, budgets, and placement metrics' },
    ],
  },
  {
    id: 'support-group',
    label: 'Support',
    iconKey: 'support',
    items: [
      { id: 'assistant', label: 'AI Assistant Management', route: '/admin/assistant', description: 'Review usage, service quality and support knowledge' },
      { id: 'tickets', label: 'Support Tickets', route: '/admin/tickets', description: 'Resolve farmer, expert, and delivery partner support requests' },
      { id: 'reviews', label: 'Reviews & Reports', route: '/admin/reviews', description: 'Moderate reported customer reviews and maintain verified rating integrity' },
      { id: 'feedback', label: 'Feedback', route: '/admin/feedback', description: 'Review real farmer AI scan helpfulness and consultation ratings' },
    ],
  },
  {
    id: 'system-group',
    label: 'System',
    iconKey: 'system',
    items: [
      { id: 'audit', label: 'Audit Logs', route: '/admin/audit', description: 'Immutable trail of administrative actions, targets, and timestamps' },
      { id: 'analytics', label: 'API Monitoring', route: '/admin/analytics', description: 'AI model diagnostics, quota health, cooldown reset, and request usage' },
      { id: 'error-logs', label: 'Error Logs', route: '/admin/error-logs', description: 'Inspect and resolve backend HTTP/service incident logs' },
    ],
  },
  {
    id: 'settings-group',
    label: 'Settings',
    iconKey: 'settings',
    items: [
      { id: 'settings', label: 'General Settings', route: '/admin/settings', description: 'Configure persisted platform controls and third-party integration status' },
      { id: 'permissions', label: 'Permissions', route: '/admin/permissions', description: 'Manage user roles, administrative privileges, and access controls' },
      { id: 'cms', label: 'Content Management', route: '/admin/cms', description: 'Publish, edit, and moderate knowledge base articles and bulletins' },
    ],
  },
];

export const ADMIN_MODULES = [
  { id: 'overview', label: 'Dashboard', group: 'Dashboard', description: 'Platform overview, key performance indicators, analytics, and operational health' },
  { id: 'users', label: 'All Users', group: 'Users', description: 'Directory of all registered accounts across farmers, experts, delivery partners, and admins' },
  { id: 'completed-deliveries', label: 'Delivery Reports', group: 'Delivery', description: 'Legacy alias routed to completed deliveries & analytics' },
  ...ADMIN_NAV_GROUPS.flatMap((g) =>
    g.items.map((item) => ({
      ...item,
      group: g.label,
      groupId: g.id,
    }))
  ),
];

export const VALID_ADMIN_MODULE_IDS = new Set(ADMIN_MODULES.map((m) => m.id));

/**
 * Maps Axios errors to structured, honest diagnostic messages.
 * Never masks 404/500/network errors as a permissions error.
 */
export function parseAdminApiError(err, resourceLabel = 'admin data') {
  const status = err?.response?.status ?? null;
  const serverDetail =
    typeof err?.response?.data?.detail === 'string'
      ? err.response.data.detail
      : Array.isArray(err?.response?.data?.detail)
        ? err.response.data.detail.map((d) => d.msg || JSON.stringify(d)).join('; ')
        : '';

  if (status === 401) {
    return {
      status: 401,
      code: 'UNAUTHORIZED',
      title: 'Authentication Required (401)',
      message: serverDetail || 'Your admin session is missing or expired. Please sign in again.',
      requiresLogin: true,
    };
  }
  if (status === 403) {
    return {
      status: 403,
      code: 'FORBIDDEN',
      title: 'Insufficient Permissions (403)',
      message: serverDetail || `Your current role does not have administrator access to ${resourceLabel}.`,
      requiresLogin: false,
    };
  }
  if (status === 404 || status === 405) {
    return {
      status,
      code: status === 405 ? 'METHOD_NOT_ALLOWED' : 'NOT_FOUND',
      title:
        status === 405
          ? 'Endpoint Method Not Allowed (405)'
          : 'Resource or Endpoint Unavailable (404)',
      message:
        serverDetail &&
        serverDetail.toLowerCase() !== 'not found' &&
        serverDetail.toLowerCase() !== 'method not allowed'
          ? serverDetail
          : `The targeted backend server does not support this ${resourceLabel} endpoint yet (${status}). Ensure the latest backend is deployed (or set VITE_API_URL to your local backend).`,
      requiresLogin: false,
    };
  }
  if (status && status >= 500) {
    return {
      status,
      code: 'SERVER_ERROR',
      title: `Internal Server Error (${status})`,
      message: serverDetail || `The server failed while loading ${resourceLabel}. Retry in a moment.`,
      requiresLogin: false,
    };
  }
  if (!err?.response) {
    return {
      status: null,
      code: 'NETWORK_ERROR',
      title: 'Connection Problem',
      message: `Unable to reach the backend service for ${resourceLabel}. Check connectivity and retry.`,
      requiresLogin: false,
    };
  }
  return {
    status,
    code: 'REQUEST_ERROR',
    title: `Request Failed (${status})`,
    message: serverDetail || `Failed to load ${resourceLabel}.`,
    requiresLogin: false,
  };
}

/**
 * Exports tabular array of objects to a sanitized CSV download.
 */
export function exportRowsToCsv(filename, rows, columns) {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  const cols = columns || Object.keys(rows[0]).map((key) => ({ key, label: key }));
  const escapeCell = (val) => {
    const str = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
    return `"${str.replace(/"/g, '""')}"`;
  };
  const header = cols.map((c) => escapeCell(c.label)).join(',');
  const lines = rows.map((row) => cols.map((c) => escapeCell(typeof c.format === 'function' ? c.format(row) : row[c.key])).join(','));
  const csvContent = [header, ...lines].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return true;
}
