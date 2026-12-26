import { useSelector } from 'react-redux';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import SEO from '../../seo/SEO.jsx';
import { LogoIcon } from '../common/AppLogo';
import { isOnboardingPostponed } from '../../utils/onboardingSync';

const ProtectedRoute = () => {
  const { user, isAuthenticated, isInitializing, authLoading, hasResolvedInitialAuth } = useSelector((state) => state.auth);
  const location = useLocation();

  // Only show initial splash screen once before session resolution completes (no artificial delay)
  if (!hasResolvedInitialAuth && (isInitializing || authLoading)) {
    return (
      <>
        <SEO title="Dr Agri AI" pathname={location.pathname} noindex nofollow trackView={false} />
        <div
          className="flex h-screen flex-col items-center justify-center bg-white text-[#111827] select-none px-4"
          role="status"
          aria-live="polite"
          data-testid="pwa-splash-screen"
        >
          <div className="flex flex-col items-center gap-3.5">
            <LogoIcon size={72} />
            <h1 className="text-xl font-extrabold tracking-tight text-[#111827]">
              Dr Agri AI
            </h1>
            <div className="w-28 h-1 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full w-1/2 rounded-full bg-[#00875A] animate-pulse" />
            </div>
            <p className="text-xs font-medium text-slate-500">Verifying session...</p>
          </div>
        </div>
      </>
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

  if (user && !user.is_onboarded && !isOnboardingPostponed(user) && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" state={{ from: location }} replace />;
  }

  return (
    <>
      <SEO pathname={location.pathname} noindex nofollow trackView={false} />
      <Outlet />
    </>
  );
};

export default ProtectedRoute;
