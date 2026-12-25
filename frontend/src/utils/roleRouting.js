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

/**
 * Returns the authorized primary home route for any authenticated user.
 * Forces Admin / Super Admin users needing MFA enrollment onto the security wizard.
 */
export function getRoleHomeRoute(userOrRole) {
  if (userOrRole && typeof userOrRole === 'object') {
    if (userOrRole.mfa_enrollment_required) {
      return '/settings/security?mfa_setup=1';
    }
    const role = normalizeUserRole(userOrRole.role);
    return ROLE_HOME_ROUTES[role] || '/dashboard';
  }
  const role = normalizeUserRole(userOrRole);
  return ROLE_HOME_ROUTES[role] || '/dashboard';
}
