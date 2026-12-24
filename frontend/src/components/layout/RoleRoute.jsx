import { useSelector } from 'react-redux';
import { Navigate } from 'react-router-dom';
import { normalizeUserRole } from '../../config/navigationConfig';

const ROLE_HOME_ROUTES = {
  DELIVERY_PARTNER: '/deliveries',
  WAREHOUSE_MANAGER: '/admin/delivery-dashboard',
  AGRONOMY_EXPERT: '/expert-dashboard',
  ADVERTISER: '/advertiser',
  SELLER: '/seller',
  NURSERY_MANAGER: '/seller',
  ADMIN: '/admin/overview',
  SUPER_ADMIN: '/admin/overview',
};

const RoleRoute = ({ allowedRoles, children }) => {
  const { user, isRestoring, isInitializing, authLoading, hasResolvedInitialAuth } = useSelector((state) => state.auth);

  // Attempt fallback to cached user if state hasn't populated yet
  let effectiveUser = user;
  if (!effectiveUser) {
    try {
      const stored = localStorage.getItem('user');
      if (stored) effectiveUser = JSON.parse(stored);
    } catch {}
  }

  if (!effectiveUser && !hasResolvedInitialAuth && (isRestoring || isInitializing || authLoading)) {
    return (
      <div className="flex h-[80vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-emerald-500"></div>
          <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Verifying permissions...</p>
        </div>
      </div>
    );
  }

  if (!effectiveUser) {
    return <Navigate to="/login" replace />;
  }

  const userRole = normalizeUserRole(effectiveUser.role);

  // SUPER_ADMIN has access to everything
  if (userRole === 'SUPER_ADMIN') {
    return children;
  }

  // Check if user's role is in the allowedRoles array
  if (allowedRoles && !allowedRoles.includes(userRole)) {
    return <Navigate to={ROLE_HOME_ROUTES[userRole] || '/dashboard'} replace />;
  }

  return children;
};

export default RoleRoute;
