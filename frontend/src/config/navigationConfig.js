import {
  LayoutDashboard,
  Scan,
  Sprout,
  FlaskConical,
  Video,
  Store,
  BarChart3,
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
 * Single source of truth for consolidated Farmer & Staff navigation:
 * - Farmer sidebar items:
 *   Home (/dashboard), Scan Crop (/scan), My Farm (/crops), Market Prices (/prices),
 *   AI Assistant (/agronomy), Shop (/marketplace), Help (/consult), More (/more).
 * - Farm Finance lives inside My Farm (/crops?tab=finance) and /finance stays live as deep-link.
 */
export const NAV_ITEMS = [
  {
    id: 'dashboard',
    labelKey: 'nav_home',
    defaultLabel: 'Home',
    path: '/dashboard',
    icon: LayoutDashboard,
    activePrefixes: ['/dashboard'],
    roles: ['FARMER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'scan',
    labelKey: 'nav_scan_crop',
    defaultLabel: 'Scan Crop',
    path: '/scan',
    icon: Scan,
    activePrefixes: ['/scan', '/history', '/report'],
    roles: ['FARMER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'crops',
    labelKey: 'nav_my_farm',
    defaultLabel: 'My Farm',
    path: '/crops',
    icon: Sprout,
    activePrefixes: ['/crops', '/farm', '/calendar', '/finance'],
    roles: ['FARMER', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    id: 'prices',
    labelKey: 'nav_market_prices',
    defaultLabel: 'Market Prices',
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
    labelKey: 'nav_shop',
    defaultLabel: 'Shop',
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
    labelKey: 'nav_help',
    defaultLabel: 'Help',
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
    labelKey: 'nav_more',
    defaultLabel: 'More',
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
    id: 'farm',
    labelKey: 'nav_farm',
    defaultLabel: 'Farm',
    path: '/crops',
    icon: Sprout,
    ariaLabel: 'Farm',
    activePrefixes: ['/crops', '/farm', '/calendar', '/finance'],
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
    id: 'shop',
    labelKey: 'nav_shop',
    defaultLabel: 'Shop',
    path: '/marketplace',
    icon: Store,
    ariaLabel: 'Shop',
    activePrefixes: ['/marketplace', '/prices', '/tracking', '/order-success'],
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

const ROLE_ALIASES = {
  ADMINISTRATOR: 'ADMIN',
  SUPERADMIN: 'SUPER_ADMIN',
  'SUPER ADMIN': 'SUPER_ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
  VENDOR: 'SELLER',
  SUPPLIER: 'SELLER',
  MERCHANT: 'SELLER',
  DELIVERY: 'DELIVERY_PARTNER',
  DRIVER: 'DELIVERY_PARTNER',
  EXPERT: 'AGRONOMY_EXPERT',
  AGRONOMIST: 'AGRONOMY_EXPERT',
  SPECIALIST: 'AGRONOMY_EXPERT',
  WAREHOUSE: 'WAREHOUSE_MANAGER',
  USER: 'FARMER',
};

export function normalizeUserRole(role) {
  const cleaned = String(role || '')
    .trim()
    .toUpperCase()
    .replace(/^USERROLE\./, '');
  if (!cleaned) return 'FARMER';
  return ROLE_ALIASES[cleaned] || cleaned;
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
