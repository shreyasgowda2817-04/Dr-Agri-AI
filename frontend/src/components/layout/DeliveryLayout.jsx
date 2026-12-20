import { useState, useEffect, Suspense } from 'react';
import { Outlet, Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  Home, BellRing, PackageCheck, Truck, MapPin, IndianRupee, History,
  User, Menu, X, Sun, Moon, Globe, LogOut, ArrowRightLeft, ChevronDown, ChevronRight
} from 'lucide-react';
import { logoutUser, setUser } from '../../store/slices/authSlice';
import { clearCart } from '../../store/slices/cartSlice';
import api from '../../services/api';
import { LoadingState } from '../ui/StateFeedback';
import { normalizeUserRole } from '../../config/navigationConfig';
import NotificationDropdown from './NotificationDropdown';
import { setAppLanguage } from '../../utils/languageUtils';
import NotificationListener from '../NotificationListener';

const DELIVERY_NAV_ITEMS = [
  { id: 'overview', label: 'Home', route: '/deliveries', icon: Home },
  { id: 'requests', label: 'Requests', route: '/deliveries/requests', icon: BellRing },
  { id: 'pickups', label: 'Pickups', route: '/deliveries/pickups', icon: PackageCheck },
  { id: 'active', label: 'Active Deliveries', route: '/deliveries/active', icon: Truck },
  { id: 'map', label: 'Route Map', route: '/deliveries/map', icon: MapPin },
  { id: 'earnings', label: 'Earnings', route: '/deliveries/earnings', icon: IndianRupee },
  { id: 'history', label: 'History', route: '/deliveries/history', icon: History },
  { id: 'profile', label: 'Profile', route: '/deliveries/profile', icon: User },
];

const MOBILE_BOTTOM_ITEMS = [
  { id: 'overview', label: 'Home', route: '/deliveries', icon: Home },
  { id: 'requests', label: 'Requests', route: '/deliveries/requests', icon: BellRing },
  { id: 'active', label: 'Active', route: '/deliveries/active', icon: Truck },
  { id: 'map', label: 'Map', route: '/deliveries/map', icon: MapPin },
  { id: 'earnings', label: 'Earnings', route: '/deliveries/earnings', icon: IndianRupee },
];

/**
 * Isolated Mobile-First Delivery Partner Workspace.
 * Completed Deliveries is cleanly merged into History as a status filter (no duplicate pages).
 * Preserves Farmer Dashboard DM Sans typography (.agri-sidebar-brand / .agri-sidebar-nav).
 */
const DeliveryLayout = () => {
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
    DELIVERY_NAV_ITEMS.find((item) => {
      if (item.id === 'overview') return location.pathname === '/deliveries' || location.pathname === '/deliveries/overview';
      if (item.id === 'history' && location.pathname.startsWith('/deliveries/completed')) return true;
      return location.pathname.startsWith(item.route);
    }) || DELIVERY_NAV_ITEMS[0];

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
        aria-label="Delivery navigation"
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-white dark:bg-slate-900 border-r border-[#E2E8F0] dark:border-slate-800 transition-all duration-200 w-60 max-w-[85vw] ${
          isSidebarOpen ? 'translate-x-0 lg:w-60' : '-translate-x-full lg:translate-x-0 lg:w-[72px]'
        }`}
      >
        <div className={`h-16 px-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between shrink-0 ${!isSidebarOpen ? 'lg:justify-center' : ''}`}>
          <Link to="/deliveries" className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#047857] flex items-center justify-center text-white shrink-0">
              <Truck size={17} />
            </div>
            <div className={`${!isSidebarOpen ? 'lg:hidden' : 'block'} min-w-0`}>
              <p className="agri-sidebar-brand text-[#0F172A] dark:text-white truncate leading-none">
                Dr Agri Delivery
              </p>
              <p className="text-xs font-medium text-[#64748B] dark:text-slate-400 mt-1">
                Logistics Portal
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setIsSidebarOpen(false)}
            className="p-1.5 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white rounded-lg lg:hidden"
            aria-label="Close Delivery Sidebar"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {DELIVERY_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.id}
                to={item.route}
                end={item.id === 'overview'}
                title={item.label}
                className={({ isActive }) => {
                  const active =
                    isActive ||
                    (item.id === 'overview' && location.pathname === '/deliveries/overview') ||
                    (item.id === 'history' && location.pathname.startsWith('/deliveries/completed'));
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
              aria-label="Toggle Delivery Sidebar"
              className="p-2 rounded-lg text-[#64748B] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 transition shrink-0 cursor-pointer"
            >
              <Menu size={18} />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0">
              <Link to="/deliveries" className="font-medium text-[#64748B] dark:text-slate-400 hover:text-[#047857]">
                Deliveries
              </Link>
              <ChevronRight size={14} className="text-[#64748B] shrink-0" />
              <span className="font-semibold text-[#0F172A] dark:text-white">{activeNav.label}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <NotificationDropdown />
            {canSwitchAdmin && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsWorkspaceOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm font-medium text-[#0F172A] dark:text-slate-200 hover:border-[#047857] transition cursor-pointer"
                >
                  <ArrowRightLeft size={14} className="text-[#047857]" />
                  <span className="hidden sm:inline">Workspace</span>
                  <ChevronDown size={13} className="text-[#64748B]" />
                </button>
                {isWorkspaceOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-[#E2E8F0] dark:border-slate-700 py-1.5 z-50">
                    <Link to="/admin/delivery-dashboard" onClick={() => setIsWorkspaceOpen(false)} className="block px-3 py-2 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-sm font-semibold text-[#0F172A] dark:text-white">
                      Admin Delivery Console
                    </Link>
                    <Link to="/dashboard" onClick={() => setIsWorkspaceOpen(false)} className="block px-3 py-2 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-sm font-semibold text-[#0F172A] dark:text-white">
                      Farmer Platform
                    </Link>
                  </div>
                )}
              </div>
            )}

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

            <div className="hidden md:flex items-center gap-2 pl-2 border-l border-[#E2E8F0] dark:border-slate-800">
              <div className="w-8 h-8 rounded-full bg-[#047857] text-white text-xs font-semibold flex items-center justify-center">
                {user?.name ? user.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase() : 'DP'}
              </div>
              <div className="leading-tight">
                <p className="text-sm font-semibold text-[#0F172A] dark:text-white">{user?.name || 'Delivery Partner'}</p>
                <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">{user?.role || 'DELIVERY_PARTNER'}</p>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-8 min-w-0">
          <Suspense fallback={<LoadingState label="Loading deliveries..." cards={3} />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <nav
        aria-label="Delivery mobile navigation"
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
                const active = isActive || (item.id === 'overview' && location.pathname === '/deliveries/overview');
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

export default DeliveryLayout;
