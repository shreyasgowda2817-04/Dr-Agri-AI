import { useState, useEffect, Suspense } from 'react';
import { Outlet, Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard, Package, ClipboardList, RotateCcw, IndianRupee, Star,
  User, Menu, X, Sun, Moon, Globe, LogOut, ArrowRightLeft, ChevronDown, ChevronRight, Store
} from 'lucide-react';
import { logoutUser, setUser } from '../../store/slices/authSlice';
import { clearCart } from '../../store/slices/cartSlice';
import api from '../../services/api';
import { LoadingState } from '../ui/StateFeedback';
import { normalizeUserRole } from '../../config/navigationConfig';
import NotificationDropdown from './NotificationDropdown';
import { setAppLanguage } from '../../utils/languageUtils';
import NotificationListener from '../NotificationListener';

const SELLER_NAV_ITEMS = [
  { id: 'overview', label: 'Overview', route: '/seller', icon: LayoutDashboard },
  { id: 'products', label: 'Products & Stock', route: '/seller/products', icon: Package },
  { id: 'orders', label: 'Incoming Orders', route: '/seller/orders', icon: ClipboardList },
  { id: 'returns', label: 'Returns & QC', route: '/seller/returns', icon: RotateCcw },
  { id: 'payouts', label: 'Commission & Payouts', route: '/seller/payouts', icon: IndianRupee },
  { id: 'reviews', label: 'Customer Reviews', route: '/seller/reviews', icon: Star },
  { id: 'profile', label: 'Business Profile & KYC', route: '/seller/profile', icon: User },
];

const MOBILE_BOTTOM_ITEMS = [
  { id: 'overview', label: 'Overview', route: '/seller', icon: LayoutDashboard },
  { id: 'products', label: 'Products', route: '/seller/products', icon: Package },
  { id: 'orders', label: 'Orders', route: '/seller/orders', icon: ClipboardList },
  { id: 'payouts', label: 'Payouts', route: '/seller/payouts', icon: IndianRupee },
  { id: 'profile', label: 'KYC', route: '/seller/profile', icon: User },
];

const SellerLayout = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { i18n } = useTranslation();
  const { user } = useSelector((state) => state.auth);

  const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [isLangOpen, setIsLangOpen] = useState(false);
  const [isWorkspaceOpen, setIsWorkspaceOpen] = useState(false);
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsSidebarOpen(false);
    }
    setIsWorkspaceOpen(false);
    setIsLangOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let wasDesktop = typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
    const onResize = () => {
      const nowDesktop = window.innerWidth >= 1024;
      if (wasDesktop && !nowDesktop) setIsSidebarOpen(false);
      else if (!wasDesktop && nowDesktop) setIsSidebarOpen(true);
      wasDesktop = nowDesktop;
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const activeNav =
    SELLER_NAV_ITEMS.find((item) => {
      if (item.id === 'overview') return location.pathname === '/seller' || location.pathname === '/seller/overview';
      return location.pathname.startsWith(item.route);
    }) || SELLER_NAV_ITEMS[0];

  const handleToggleTheme = async () => {
    const nextDark = !isDark;
    const nextTheme = nextDark ? 'dark' : 'light';
    setIsDark(nextDark);
    document.documentElement.classList.toggle('dark', nextDark);
    try { localStorage.setItem('theme', nextTheme); } catch {}
    if (user) {
      dispatch(setUser({ ...user, appearance: nextTheme }));
      try { await api.put('/auth/profile', { appearance: nextTheme }); } catch {}
    }
  };

  const handleLanguageChange = async (newLang) => {
    setIsLangOpen(false);
    await setAppLanguage(i18n, newLang, { syncProfile: Boolean(user), api });
  };

  const handleLogout = async () => {
    await dispatch(logoutUser());
    dispatch(clearCart());
    navigate('/login', { replace: true });
  };

  const normalizedRole = normalizeUserRole(user?.role);
  const canSwitchAdmin = normalizedRole === 'ADMIN' || normalizedRole === 'SUPER_ADMIN';

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 font-sans overflow-x-hidden w-full max-w-full">
      <NotificationListener />
      <div
        onClick={() => setIsSidebarOpen(false)}
        aria-hidden="true"
        className={`fixed inset-0 bg-slate-950/50 backdrop-blur-[1px] z-40 lg:hidden transition-opacity duration-200 ${
          isSidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      <aside
        aria-label="Seller navigation"
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-white dark:bg-slate-900 border-r border-[#E2E8F0] dark:border-slate-800 transition-all duration-200 w-60 max-w-[85vw] ${
          isSidebarOpen ? 'translate-x-0 lg:w-60' : '-translate-x-full lg:translate-x-0 lg:w-[72px]'
        }`}
      >
        <div className={`h-16 px-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between shrink-0 ${!isSidebarOpen ? 'lg:justify-center' : ''}`}>
          <Link to="/seller" className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#047857] flex items-center justify-center text-white shrink-0">
              <Store size={17} />
            </div>
            <div className={`${!isSidebarOpen ? 'lg:hidden' : 'block'} min-w-0`}>
              <p className="agri-sidebar-brand text-[#0F172A] dark:text-white truncate leading-none">
                Dr Agri Seller
              </p>
              <p className="text-xs font-medium text-[#64748B] dark:text-slate-400 mt-1">
                Vendor Central
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setIsSidebarOpen(false)}
            className="p-1.5 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white rounded-lg lg:hidden"
            aria-label="Close Seller Sidebar"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {SELLER_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.id}
                to={item.route}
                end={item.id === 'overview'}
                title={item.label}
                className={({ isActive }) => {
                  const active = isActive || (item.id === 'overview' && location.pathname === '/seller/overview');
                  return `agri-sidebar-nav flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-colors duration-150 ${
                    !isSidebarOpen ? 'lg:justify-center lg:px-2' : ''
                  } ${
                    active
                      ? 'bg-[#047857] text-white font-semibold shadow-2xs'
                      : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70'
                  }`;
                }}
              >
                <Icon size={17} className="shrink-0" />
                <span className={`${!isSidebarOpen ? 'lg:hidden' : 'block'}`}>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-1 shrink-0">
          <Link
            to="/marketplace"
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-[#047857] dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition ${
              !isSidebarOpen ? 'lg:justify-center lg:px-2' : ''
            }`}
          >
            <ArrowRightLeft size={16} className="shrink-0" />
            <span className={`${!isSidebarOpen ? 'lg:hidden' : 'block'}`}>Marketplace</span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer ${
              !isSidebarOpen ? 'lg:justify-center lg:px-2' : ''
            }`}
            title="Sign out"
          >
            <LogOut size={16} className="shrink-0" />
            <span className={`${!isSidebarOpen ? 'lg:hidden' : 'block'}`}>Sign Out</span>
          </button>
        </div>
      </aside>

      <div
        className={`flex-1 flex flex-col min-w-0 w-full transition-all duration-200 ${
          isSidebarOpen ? 'lg:pl-60' : 'lg:pl-[72px]'
        }`}
      >
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-[#E2E8F0] dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen((v) => !v)}
              aria-label="Toggle Seller Sidebar"
              className="p-2 rounded-lg text-[#64748B] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 transition shrink-0 cursor-pointer"
            >
              <Menu size={18} />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0">
              <Link to="/seller" className="font-medium text-[#64748B] dark:text-slate-400 hover:text-[#047857]">
                Seller Portal
              </Link>
              <ChevronRight size={14} className="text-[#64748B] shrink-0" />
              <span className="font-semibold text-[#0F172A] dark:text-white truncate">{activeNav.label}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <NotificationDropdown />
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsWorkspaceOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm font-medium text-[#0F172A] dark:text-slate-200 hover:border-[#047857] transition cursor-pointer"
              >
                <ArrowRightLeft size={14} className="text-[#047857]" />
                <span className="hidden sm:inline">Switch App</span>
                <ChevronDown size={13} className="text-[#64748B]" />
              </button>
              {isWorkspaceOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-[#E2E8F0] dark:border-slate-700 py-1.5 z-50">
                  <Link to="/marketplace" onClick={() => setIsWorkspaceOpen(false)} className="block px-3 py-2 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-sm font-semibold text-[#0F172A] dark:text-white">
                    Marketplace Catalog
                  </Link>
                  <Link to="/dashboard" onClick={() => setIsWorkspaceOpen(false)} className="block px-3 py-2 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-sm font-semibold text-[#0F172A] dark:text-white">
                    Farmer Platform
                  </Link>
                  {canSwitchAdmin && (
                    <Link to="/admin/sellers" onClick={() => setIsWorkspaceOpen(false)} className="block px-3 py-2 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-sm font-semibold text-[#047857] dark:text-emerald-300">
                      Admin Governance
                    </Link>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-slate-200 cursor-pointer"
            >
              {isDark ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setIsLangOpen((v) => !v)}
                aria-label="Switch language"
                className="p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-slate-200 cursor-pointer"
              >
                <Globe size={16} />
              </button>
              {isLangOpen && (
                <div className="absolute right-0 mt-2 w-40 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-[#E2E8F0] dark:border-slate-700 py-1.5 z-50">
                  {[{ code: 'en', label: 'English' }, { code: 'kn', label: 'ಕನ್ನಡ' }, { code: 'hi', label: 'हिंदी' }].map((l) => (
                    <button key={l.code} type="button" onClick={() => handleLanguageChange(l.code)} className={`w-full text-left px-3.5 py-2 text-sm font-medium hover:bg-[#F8FAFC] dark:hover:bg-slate-800 ${i18n.language === l.code ? 'text-[#047857] dark:text-emerald-300 font-semibold' : 'text-[#0F172A] dark:text-slate-200'}`}>
                      {l.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-8 min-w-0">
          <Suspense fallback={<LoadingState label="Loading seller portal..." cards={3} />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <nav
        aria-label="Seller mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-[#E2E8F0] dark:border-slate-800 px-2 flex items-center justify-around"
      >
        {MOBILE_BOTTOM_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.id}
              to={item.route}
              end={item.id === 'overview'}
              className={({ isActive }) => {
                const active = isActive || (item.id === 'overview' && location.pathname === '/seller/overview');
                return `flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-lg text-xs font-medium min-w-[56px] min-h-[44px] transition ${
                  active ? 'text-[#047857] dark:text-emerald-300 font-semibold' : 'text-[#64748B] dark:text-slate-400'
                }`;
              }}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
};

export default SellerLayout;
