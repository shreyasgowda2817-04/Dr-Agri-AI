import { useSelector } from 'react-redux';
import { Navigate, useLocation } from 'react-router-dom';
import { normalizeUserRole } from '../../config/navigationConfig';
import {
  buildMfaSetupRedirect,
  getRoleHomeRoute,
  hasEffectiveMfaRequirement,
} from '../../utils/roleRouting';
import { readAuthStorage } from '../../utils/authStorage';

const RoleRoute = ({ allowedRoles, children }) => {
  const location = useLocation();
  const { user, isAuthenticated, isRestoring, isInitializing, authLoading, hasResolvedInitialAuth } =
    useSelector((state) => state.auth);

  // Only fall back to cached user while initial session resolution has not completed AND a token exists
  let effectiveUser = user;
  if (!effectiveUser) {
    const hasToken = Boolean(readAuthStorage('token') || readAuthStorage('refreshToken'));
    if (hasToken || isAuthenticated) {
      try {
        const stored = readAuthStorage('user');
        if (stored) effectiveUser = JSON.parse(stored);
      } catch {}
    }
  }

  if (!effectiveUser && !hasResolvedInitialAuth && (isRestoring || isInitializing || authLoading)) {
    return (
      <div className="flex h-[80vh] items-center justify-center" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-emerald-500"></div>
          <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Verifying permissions...</p>
        </div>
      </div>
    );
  }

  if (!effectiveUser) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const userRole = normalizeUserRole(effectiveUser.role);
  const intendedTarget = `${location.pathname}${location.search || ''}`;

  if (hasEffectiveMfaRequirement(effectiveUser)) {
    try {
      if (intendedTarget && !intendedTarget.startsWith('/settings/security')) {
        sessionStorage.setItem('post_auth_redirect', intendedTarget);
      }
    } catch {}
    return (
      <Navigate
        to={buildMfaSetupRedirect(intendedTarget)}
        state={{ from: location, mfaRequired: true }}
        replace
      />
    );
  }

  // SUPER_ADMIN has access to everything once MFA rules are satisfied
  if (userRole === 'SUPER_ADMIN') {
    return children;
  }

  // Check if user's role is in the allowedRoles array
  if (allowedRoles && !allowedRoles.includes(userRole)) {
    return <Navigate to={getRoleHomeRoute(effectiveUser)} replace />;
  }

  return children;
};

export default RoleRoute;
