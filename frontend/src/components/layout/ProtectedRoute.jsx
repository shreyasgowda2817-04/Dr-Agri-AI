import { useSelector } from 'react-redux';
import { Navigate, Outlet, useLocation } from 'react-router-dom';

const ProtectedRoute = () => {
  const { user, isAuthenticated, isInitializing, authLoading, hasResolvedInitialAuth } = useSelector((state) => state.auth);
  const location = useLocation();

  // Only show full-screen initial auth loader once before initial session check finishes
  if (!hasResolvedInitialAuth && (isInitializing || authLoading)) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#103D32] text-white select-none">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-full border-2 border-emerald-500/20 border-t-[#D3F881] animate-spin"></div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-200/70">Verifying session...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    try {
      const target = `${location.pathname}${location.search || ''}`;
      if (target && target !== '/login' && target !== '/register') {
        sessionStorage.setItem('post_auth_redirect', target);
      }
    } catch {}
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (user && !user.is_onboarded && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" state={{ from: location }} replace />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
