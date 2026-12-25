import {
  LayoutDashboard,
  Scan,
  Sprout,
  FlaskConical,
  Video,
  Store,
  BarChart3,
  PieChart,
  LayoutGrid,
  Truck,
  Package,
  Building2,
  Megaphone,
  Home,
  ShieldCheck
} from 'lucide-react';

export const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export const ADMIN_PORTALS = [
  {
    id: 'admin',
    label: 'Admin Portal',
    shortLabel: 'Admin',
    to: '/admin/overview',
    desc: 'Platform controls & governance',
    icon: ShieldCheck,
  },
  {
    id: 'farmer',
    label: 'Farmer Platform',
    shortLabel: 'Farmer',
    to: '/dashboard',
    desc: 'Crop scans, marketplace & plots',
    icon: Sprout,
  },
  {
    id: 'delivery',
    label: 'Delivery Portal',
    shortLabel: 'Delivery',
    to: '/deliveries',
    desc: 'Route map & shipment fulfillment',
    icon: Truck,
  },
  {
    id: 'seller',
    label: 'Seller Portal',
    shortLabel: 'Seller',
    to: '/seller',
    desc: 'Vendor store, catalog & packing',
    icon: Store,
  },
];

/**
 * Single source of truth for sidebar navigation in its original clean order
 * without duplicate standalone sub-pages (Scan History, Farm Plots, Crop Calendar,
 * Drone Recovery, Govt Schemes remain inside parent tabs or Tools Hub).
 */
export const NAV_ITEMS = [
  {
    id: 'dashboard',
    labelKey: 'dashboard',
    defaultLabel: 'Dashboard',
    path: '/dashboard',
    icon: LayoutDashboard,
    activePrefixes: ['/dashboard'],
    roles: ['FARMER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'scan',
    labelKey: 'ai_scan',
    defaultLabel: 'AI Scan',
    path: '/scan',
    icon: Scan,
    activePrefixes: ['/scan', '/history', '/report'],
    roles: ['FARMER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'finance',
    labelKey: 'farm_income_expenses',
    defaultLabel: 'Farm Income & Expenses',
    path: '/finance',
    icon: PieChart,
    activePrefixes: ['/finance'],
    roles: ['FARMER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'crops',
    labelKey: 'my_crops',
    defaultLabel: 'My Crops',
    path: '/crops',
    icon: Sprout,
    activePrefixes: ['/crops', '/farm', '/calendar'],
    roles: ['FARMER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'prices',
    labelKey: 'market_insights',
    defaultLabel: 'Market Insights',
    path: '/prices',
    icon: BarChart3,
    activePrefixes: ['/prices'],
    roles: ['FARMER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'agronomy',
    labelKey: 'ai_assistant',
    defaultLabel: 'AI Assistant',
    path: '/agronomy',
    icon: FlaskConical,
    activePrefixes: ['/agronomy'],
    roles: ['FARMER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'marketplace',
    labelKey: 'marketplace',
    defaultLabel: 'Marketplace',
    path: '/marketplace',
    icon: Store,
    activePrefixes: ['/marketplace', '/tracking', '/order-success'],
    roles: ['FARMER', 'SELLER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'expert-portal',
    labelKey: 'expert_portal',
    defaultLabel: 'Expert Portal',
    path: '/expert-dashboard',
    icon: FlaskConical,
    activePrefixes: ['/expert-dashboard'],
    roles: ['AGRONOMY_EXPERT', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'consult',
    labelKey: 'consult',
    defaultLabel: 'Consultation',
    path: '/consult',
    icon: Video,
    activePrefixes: ['/consult'],
    roles: ['FARMER', 'AGRONOMY_EXPERT', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'deliveries',
    labelKey: 'deliveries_portal',
    defaultLabel: 'Delivery Portal',
    path: '/deliveries',
    icon: Truck,
    activePrefixes: ['/deliveries'],
    roles: ['DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'inventory',
    labelKey: 'inventory_portal',
    defaultLabel: 'Inventory',
    path: '/inventory',
    icon: Package,
    activePrefixes: ['/inventory'],
    roles: ['WAREHOUSE_MANAGER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'b2b',
    labelKey: 'bulk_crop_selling',
    defaultLabel: 'Bulk Crop Selling',
    path: '/b2b',
    icon: Building2,
    activePrefixes: ['/b2b'],
    roles: ['WAREHOUSE_MANAGER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'advertiser',
    labelKey: 'advertiser_portal',
    defaultLabel: 'Advertiser Portal',
    path: '/advertiser',
    icon: Megaphone,
    activePrefixes: ['/advertiser'],
    roles: ['ADVERTISER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'seller-portal',
    labelKey: 'nav_seller_portal',
    defaultLabel: 'Seller Portal',
    path: '/seller',
    icon: Store,
    activePrefixes: ['/seller'],
    roles: ['SELLER', 'NURSERY_MANAGER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'more',
    labelKey: 'nav_tools_hub',
    defaultLabel: 'More Tools',
    path: '/more',
    icon: LayoutGrid,
    activePrefixes: ['/more', '/drones', '/soil-lab', '/community', '/schemes', '/notifications', '/support'],
    roles: ['FARMER', 'SELLER', 'NURSERY_MANAGER', 'AGRONOMY_EXPERT', 'DELIVERY_PARTNER', 'WAREHOUSE_MANAGER', 'ADVERTISER', 'ADMIN', 'SUPER_ADMIN'],
  },
];

export const MOBILE_BOTTOM_TABS = [
  {
    id: 'home',
    labelKey: 'nav_home',
    defaultLabel: 'Home',
    path: '/dashboard',
    icon: Home,
    ariaLabel: 'Home',
    matchExact: ['/'],
    activePrefixes: ['/dashboard'],
  },
  {
    id: 'crops',
    labelKey: 'nav_crops',
    defaultLabel: 'Crops',
    path: '/crops',
    icon: Sprout,
    ariaLabel: 'Crops',
    activePrefixes: ['/crops', '/farm', '/calendar'],
  },
  {
    id: 'scan',
    labelKey: 'nav_scan',
    defaultLabel: 'Scan',
    path: '/scan',
    icon: Scan,
    ariaLabel: 'Scan',
    isHero: true,
    activePrefixes: ['/scan', '/history', '/report'],
  },
  {
    id: 'market',
    labelKey: 'nav_market',
    defaultLabel: 'Market',
    path: '/marketplace',
    icon: Store,
    ariaLabel: 'Market',
    activePrefixes: ['/marketplace', '/prices', '/finance', '/tracking', '/order-success'],
  },
  {
    id: 'more',
    labelKey: 'nav_more',
    defaultLabel: 'More',
    path: '/more',
    icon: LayoutGrid,
    ariaLabel: 'More',
    activePrefixes: [
      '/more',
      '/agronomy',
      '/consult',
      '/drones',
      '/soil-lab',
      '/community',
      '/schemes',
      '/notifications',
      '/support',
      '/settings',
      '/expert-dashboard',
      '/deliveries',
      '/inventory',
      '/b2b',
      '/advertiser',
      '/seller',
    ],
  },
];

export function normalizeUserRole(role) {
  const cleaned = String(role || '')
    .trim()
    .toUpperCase()
    .replace(/^USERROLE\./, '');
  return cleaned || 'FARMER';
}

export function filterNavItemsByRole(user) {
  if (!user || !user.role) {
    // Least-privilege default while user profile is missing or hydrating
    return NAV_ITEMS.filter((item) => item.roles.includes('FARMER'));
  }
  const userRole = normalizeUserRole(user.role);
  return NAV_ITEMS.filter((item) => {
    if (userRole === 'SUPER_ADMIN') return true;
    return item.roles.includes(userRole);
  });
}

export function isPathActive(pathname, item) {
  if (!pathname || !item) return false;
  if (item.matchExact?.includes(pathname)) return true;
  if (pathname === item.path) return true;
  const prefixes = item.activePrefixes || [item.path];
  return prefixes.some((prefix) => prefix && prefix !== '/' && pathname.startsWith(prefix));
}
