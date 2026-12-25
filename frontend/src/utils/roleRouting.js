import { normalizeUserRole } from '../config/navigationConfig';

export const ROLE_HOME_ROUTES = {
  FARMER: '/dashboard',
  DELIVERY_PARTNER: '/deliveries',
  WAREHOUSE_MANAGER: '/admin/delivery-dashboard',
  AGRONOMY_EXPERT: '/expert-dashboard',
  ADVERTISER: '/advertiser',
  SELLER: '/seller',
  NURSERY_MANAGER: '/seller',
  ADMIN: '/admin/overview',
  SUPER_ADMIN: '/admin/overview',
};

const AUTH_ROUTES = ['/login', '/register', '/forgot-password', '/reset-password'];

const WAREHOUSE_ADMIN_PATHS = [
  '/admin',
  '/admin/delivery-dashboard',
  '/admin/unassigned-orders',
  '/admin/delivery-assignments',
  '/admin/active-deliveries',
  '/admin/failed-deliveries',
  '/admin/delivery-returns',
];

/**
 * Ensures a redirect path is a safe internal app path (prevents open redirects and auth loops).
 */
export function isSafeInternalRoute(routePath) {
  if (!routePath || typeof routePath !== 'string') return false;
  const trimmed = routePath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return false;
  }
  const pathname = trimmed.split('?')[0].split('#')[0];
  if (AUTH_ROUTES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return false;
  }
  return true;
}

export function requiresAdminMfa(routePath) {
  if (!routePath || typeof routePath !== 'string') return false;
  const pathname = routePath.trim().split('?')[0];
  return (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/mlops' ||
    pathname.startsWith('/mlops/') ||
    pathname === '/cms' ||
    pathname.startsWith('/cms/') ||
    pathname === '/deliveries' ||
    pathname.startsWith('/deliveries/') ||
    pathname === '/inventory' ||
    pathname.startsWith('/inventory/') ||
    pathname === '/b2b' ||
    pathname.startsWith('/b2b/') ||
    pathname === '/expert-dashboard' ||
    pathname.startsWith('/expert-dashboard/') ||
    pathname === '/advertiser' ||
    pathname.startsWith('/advertiser/')
  );
}

/**
 * Checks if an authenticated user's role permits visiting a given internal route.
 */
export function isRouteAuthorizedForUser(routePath, user) {
  if (!isSafeInternalRoute(routePath) || !user) return false;
  const role = normalizeUserRole(user.role);
  if (role === 'SUPER_ADMIN') return true;

  const pathname = routePath.trim().split('?')[0].split('#')[0];

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (role === 'ADMIN') return true;
    if (role === 'WAREHOUSE_MANAGER') {
      return WAREHOUSE_ADMIN_PATHS.some((allowed) => pathname === allowed || pathname.startsWith(`${allowed}/`));
    }
    return false;
  }
  if (pathname === '/mlops' || pathname.startsWith('/mlops/') || pathname === '/cms' || pathname.startsWith('/cms/')) {
    return role === 'ADMIN';
  }
  if (pathname === '/deliveries' || pathname.startsWith('/deliveries/')) {
    return ['DELIVERY_PARTNER', 'ADMIN'].includes(role);
  }
  if (pathname === '/seller' || pathname.startsWith('/seller/')) {
    return ['FARMER', 'SELLER', 'NURSERY_MANAGER', 'ADMIN'].includes(role);
  }
  if (pathname === '/expert-dashboard' || pathname.startsWith('/expert-dashboard/')) {
    return ['AGRONOMY_EXPERT', 'ADMIN'].includes(role);
  }
  if (pathname === '/inventory' || pathname.startsWith('/inventory/')) {
    return ['WAREHOUSE_MANAGER', 'ADMIN'].includes(role);
  }
  if (pathname === '/b2b' || pathname.startsWith('/b2b/')) {
    return ['WAREHOUSE_MANAGER', 'ADMIN'].includes(role);
  }
  if (pathname === '/advertiser' || pathname.startsWith('/advertiser/')) {
    return ['ADVERTISER', 'ADMIN'].includes(role);
  }

  return true;
}

export function buildMfaSetupRedirect(intendedDestination) {
  if (
    intendedDestination &&
    isSafeInternalRoute(intendedDestination) &&
    !intendedDestination.startsWith('/settings/security')
  ) {
    return `/settings/security?mfa_setup=1&next=${encodeURIComponent(intendedDestination)}`;
  }
  return '/settings/security?mfa_setup=1';
}

export function getPortalIdForRoute(pathname = '') {
  const clean = String(pathname || '').trim();
  if (clean.startsWith('/admin') || clean.startsWith('/mlops') || clean.startsWith('/cms')) {
    return 'admin';
  }
  if (clean.startsWith('/deliveries')) return 'delivery';
  if (clean.startsWith('/seller')) return 'seller';
  if (clean.startsWith('/expert-dashboard')) return 'expert';
  if (clean.startsWith('/advertiser')) return 'advertiser';
  return 'farmer';
}

export function hasEffectiveMfaRequirement(user) {
  if (!user || typeof user !== 'object') return false;
  return Boolean(user.mfa_enrollment_required && !user.two_factor_enabled);
}

/**
 * Returns the authorized primary home route for any authenticated user.
 * Forces Admin / Super Admin users needing MFA enrollment onto the security wizard
 * while preserving /admin/overview as the return destination.
 */
export function getRoleHomeRoute(userOrRole) {
  if (userOrRole && typeof userOrRole === 'object') {
    const role = normalizeUserRole(userOrRole.role);
    const home = ROLE_HOME_ROUTES[role] || '/dashboard';
    if (hasEffectiveMfaRequirement(userOrRole)) {
      return buildMfaSetupRedirect(home);
    }
    return home;
  }
  const role = normalizeUserRole(userOrRole);
  return ROLE_HOME_ROUTES[role] || '/dashboard';
}

/**
 * Resolves the safest authorized destination given ordered candidate URLs (e.g. ?next=, router state, post_auth_redirect).
 */
export function resolveAuthorizedDestination(user, candidates = []) {
  const authorizedCandidate = (Array.isArray(candidates) ? candidates : [candidates]).find((cand) =>
    isRouteAuthorizedForUser(cand, user)
  );

  if (hasEffectiveMfaRequirement(user)) {
    const role = normalizeUserRole(user?.role);
    const fallbackAdminHome = ROLE_HOME_ROUTES[role] || '/admin/overview';
    const intended =
      authorizedCandidate && requiresAdminMfa(authorizedCandidate)
        ? authorizedCandidate
        : fallbackAdminHome;
    if (authorizedCandidate && !requiresAdminMfa(authorizedCandidate) && !authorizedCandidate.startsWith('/settings')) {
      return authorizedCandidate;
    }
    return buildMfaSetupRedirect(intended);
  }

  if (authorizedCandidate) return authorizedCandidate;
  return getRoleHomeRoute(user);
}
