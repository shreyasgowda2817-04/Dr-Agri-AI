import { useState, useEffect, Suspense } from 'react';
import { Outlet, Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  Home, BellRing, PackageCheck, Truck, MapPin, IndianRupee, History,
  User, Menu, X, Sun, Moon, Globe, LogOut, ChevronRight
} from 'lucide-react';
import { logoutUser, setUser } from '../../store/slices/authSlice';
import { clearCart } from '../../store/slices/cartSlice';
import api from '../../services/api';
import { LoadingState } from '../ui/StateFeedback';
import NotificationDropdown from './NotificationDropdown';
import { setAppLanguage } from '../../utils/languageUtils';
import NotificationListener from '../NotificationListener';
import WorkspaceSwitcher, { getWorkspaceOptionsForUser } from './WorkspaceSwitcher';
import { LogoIcon } from '../common/AppLogo';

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
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsSidebarOpen(false);
    }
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
            <LogoIcon size={32} />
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
          {getWorkspaceOptionsForUser(user, 'delivery').length > 0 && (
            <div className="space-y-1 pb-1.5 border-b border-[#E2E8F0] dark:border-slate-800">
              {getWorkspaceOptionsForUser(user, 'delivery')
                .filter((ws) => ws.id !== 'delivery')
                .map((ws) => {
                  const WsIcon = ws.icon;
                  return (
                    <Link
                      key={ws.id}
                      to={ws.to}
                      title={ws.label}
                      className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-[#047857]/10 hover:text-[#047857] dark:hover:text-emerald-300 transition ${
                        !isSidebarOpen ? 'lg:justify-center lg:px-2' : ''
                      }`}
                    >
                      <WsIcon size={15} className="shrink-0 text-[#047857]" />
                      <span className={`${!isSidebarOpen ? 'lg:hidden' : 'block'} truncate`}>{ws.label}</span>
                    </Link>
                  );
                })}
            </div>
          )}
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
        <header
          className="sticky top-0 z-40 min-h-[56px] sm:min-h-[64px] bg-white dark:bg-slate-900 border-b border-[#E2E8F0] dark:border-slate-800 px-3 sm:px-6 py-1.5 flex items-center justify-between gap-2 sm:gap-3"
          style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
        >
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen((v) => !v)}
              aria-label="Toggle Delivery Sidebar"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#64748B] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 transition shrink-0 cursor-pointer"
            >
              <Menu size={20} />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0 truncate">
              <Link to="/deliveries" className="font-medium text-[#64748B] dark:text-slate-400 hover:text-[#047857] shrink-0">
                Deliveries
              </Link>
              <ChevronRight size={14} className="text-[#64748B] shrink-0" />
              <span className="font-semibold text-[#0F172A] dark:text-white truncate">{activeNav.label}</span>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <NotificationDropdown />
            <WorkspaceSwitcher currentPortal="delivery" />

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-slate-200 cursor-pointer"
            >
              {isDark ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setIsLangOpen((v) => !v)}
                aria-label="Switch language"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-slate-200 cursor-pointer"
              >
                <Globe size={18} />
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

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-5 pb-24 lg:pb-6 min-w-0">
          <Suspense fallback={<LoadingState label="Loading deliveries..." cards={3} />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <nav
        aria-label="Delivery mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 min-h-[60px] bg-white dark:bg-slate-900 border-t border-[#E2E8F0] dark:border-slate-800 px-2 pt-1 flex items-center justify-around"
        style={{ paddingBottom: 'max(0.35rem, env(safe-area-inset-bottom, 0.35rem))' }}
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
