import { useTranslation } from 'react-i18next';
import { Outlet, Link, Navigate, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { LogoIcon } from '../common/AppLogo';
import { resolveAuthorizedDestination } from '../../utils/roleRouting';

const AuthLayout = () => {
  const { t } = useTranslation();
  const { user, isAuthenticated, isInitializing, authLoading, hasResolvedInitialAuth } = useSelector(
    (state) => state.auth
  );
  const location = useLocation();

  if (isAuthenticated && user) {
    const queryNext = new URLSearchParams(location.search || '').get('next');
    const stateFrom = location.state?.from?.pathname
      ? `${location.state.from.pathname}${location.state.from.search || ''}`
      : null;
    let storedFrom = null;
    try {
      storedFrom = sessionStorage.getItem('post_auth_redirect');
    } catch {}
    const target = resolveAuthorizedDestination(user, [queryNext, stateFrom, storedFrom]);
    return <Navigate to={target} replace />;
  }

  // While session is restoring from token without cached user object yet, wait so Login shows spinner once
  if (isAuthenticated && !user && !hasResolvedInitialAuth && (isInitializing || authLoading)) {
    return <Outlet />;
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F8FAFC] dark:bg-[#071A14] text-[#0F172A] dark:text-white font-sans overflow-x-hidden transition-colors duration-200">
      {/* Desktop Left Section: Clean brand + compressed agri imagery + high-contrast dark green overlay */}
      <aside className="hidden lg:flex lg:w-[46%] xl:w-1/2 bg-[#072B1F] relative items-center justify-center overflow-hidden select-none">
        <img
          src="/dashboard-banner.webp"
          alt=" Lush green agricultural field"
          loading="eager"
          decoding="async"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div
          className="absolute inset-0 bg-gradient-to-br from-[#072B1F]/92 via-[#094431]/88 to-[#0B5A40]/82"
          aria-hidden="true"
        />

        <div className="relative z-10 p-10 xl:p-16 max-w-xl text-white">
          <Link
            to="/"
            className="inline-flex items-center gap-3 mb-12 hover:opacity-95 transition min-h-[44px]"
          >
            <LogoIcon size={48} />
            <div className="flex items-center gap-2">
              <span className="text-3xl font-extrabold tracking-tight text-white">
                {t('dr_agri', 'Dr Agri AI')}
              </span>
            </div>
          </Link>

          <h2 className="text-4xl xl:text-5xl font-bold mb-5 leading-tight text-white tracking-tight">
            {t('auth_hero_title', 'Your Farm. Smarter Decisions.')}
          </h2>
          <p className="text-emerald-50 text-lg leading-relaxed max-w-md font-normal">
            {t(
              'auth_hero_desc',
              'Manage crops, detect diseases early with AI, check real market prices, and boost farm productivity in one trusted place.'
            )}
          </p>
        </div>
      </aside>

      {/* Right / Mobile Container */}
      <main className="w-full lg:w-[54%] xl:w-1/2 flex-1 flex flex-col justify-between px-4 py-4 sm:px-8 sm:py-8 lg:px-14 xl:px-20 bg-[#F8FAFC] dark:bg-[#071A14] min-w-0 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {/* Mobile Brand Header (hidden on desktop where left panel is shown) */}
        <header className="lg:hidden flex items-center justify-between mb-4">
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 text-[#103D32] dark:text-white font-extrabold text-lg tracking-tight min-h-[44px]"
          >
            <LogoIcon size={34} />
            <span>{t('dr_agri', 'Dr Agri AI')}</span>
          </Link>
        </header>

        {/* Centered Form Card */}
        <div className="flex-1 flex items-center justify-center w-full py-2 sm:py-4">
          <div className="w-full max-w-md bg-white dark:bg-[#0F2920] border border-slate-200/90 dark:border-emerald-900/60 rounded-2xl sm:rounded-3xl p-5 sm:p-8 shadow-xs">
            <Outlet />
          </div>
        </div>

        {/* Minimal Footer Legal Links */}
        <footer className="mt-4 pt-2 text-center text-xs text-slate-600 dark:text-emerald-100/75 flex items-center justify-center gap-4">
          <Link
            to="/privacy"
            className="min-h-[44px] inline-flex items-center hover:text-[#096B50] dark:hover:text-[#D3F881] underline-offset-4 hover:underline font-medium"
          >
            {t('reg_privacy_policy', 'Privacy Policy')}
          </Link>
          <span aria-hidden="true">•</span>
          <Link
            to="/terms"
            className="min-h-[44px] inline-flex items-center hover:text-[#096B50] dark:hover:text-[#D3F881] underline-offset-4 hover:underline font-medium"
          >
            {t('reg_terms_service', 'Terms of Service')}
          </Link>
        </footer>
      </main>
    </div>
  );
};

export default AuthLayout;
