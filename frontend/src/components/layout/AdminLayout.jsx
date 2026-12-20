import { useState, useEffect, Suspense } from 'react';
import { Outlet, Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard, Users, ShoppingBag, PackageCheck, Truck, Sprout,
  IndianRupee, LifeBuoy, Cpu, Settings, Menu, X, ChevronRight, ChevronDown,
  Sun, Moon, Globe, LogOut, ShieldCheck, Layers, ArrowRightLeft
} from 'lucide-react';
import { logoutUser, setUser } from '../../store/slices/authSlice';
import { clearCart } from '../../store/slices/cartSlice';
import api from '../../services/api';
import { ADMIN_MODULES, ADMIN_NAV_GROUPS } from '../../utils/adminHelpers';
import { LoadingState } from '../ui/StateFeedback';
import { normalizeUserRole } from '../../config/navigationConfig';
import NotificationDropdown from './NotificationDropdown';
import { setAppLanguage } from '../../utils/languageUtils';
import NotificationListener from '../NotificationListener';

const GROUP_ICONS = {
  users: Users,
  marketplace: ShoppingBag,
  orders: PackageCheck,
  delivery: Truck,
  agriculture: Sprout,
  revenue: IndianRupee,
  support: LifeBuoy,
  system: Cpu,
  settings: Settings,
};

/**
 * Modern Linear/Stripe-inspired Admin SaaS Layout:
 * - #F8FAFC canvas, #FFFFFF 240px sidebar, #047857 active accent, #E2E8F0 borders
 * - Secondary sidebar menus collapsed by default (expands active section smoothly)
 * - Workspace switcher in 64px top bar for authorized roles
 * - Excludes marketing footer, farmer sidebar, and floating chatbot cleanly
 */
const AdminLayout = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { i18n } = useTranslation();
  const { user } = useSelector((state) => state.auth);

  const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  // Secondary menus collapsed by default on mount per specification
  const [expandedGroups, setExpandedGroups] = useState(() => new Set());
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

  const activeModuleId = (() => {
    if (location.pathname.startsWith('/cms')) return 'cms';
    if (location.pathname.startsWith('/mlops')) return 'analytics';
    const match = location.pathname.match(/^\/admin\/([^/]+)/);
    return match ? match[1] : 'overview';
  })();

  const activeModule = ADMIN_MODULES.find((m) => m.id === activeModuleId) || ADMIN_MODULES[0];

  const toggleGroup = (groupId) => {
    if (!isSidebarOpen) {
      setIsSidebarOpen(true);
      setExpandedGroups((prev) => new Set([...prev, groupId]));
      return;
    }
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const handleToggleTheme = async () => {
    const nextDark = !isDark;
    const nextTheme = nextDark ? 'dark' : 'light';
    setIsDark(nextDark);
    document.documentElement.classList.toggle('dark', nextDark);
    try {
      localStorage.setItem('theme', nextTheme);
    } catch {}
    if (user) {
      dispatch(setUser({ ...user, appearance: nextTheme }));
      try {
        await api.put('/auth/profile', { appearance: nextTheme });
      } catch {}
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
  const isWarehouseManager = normalizedRole === 'WAREHOUSE_MANAGER';
  const WAREHOUSE_ALLOWED_IDS = new Set([
    'delivery-dashboard',
    'unassigned-orders',
    'delivery-assignments',
    'active-deliveries',
    'failed-deliveries',
    'delivery-returns',
  ]);
  const homeRoute = isWarehouseManager ? '/admin/delivery-dashboard' : '/admin/overview';
  const visibleNavGroups = isWarehouseManager
    ? ADMIN_NAV_GROUPS
        .filter((g) => g.id === 'delivery-group')
        .map((g) => ({ ...g, items: g.items.filter((i) => WAREHOUSE_ALLOWED_IDS.has(i.id)) }))
    : ADMIN_NAV_GROUPS;
  const workspaces = [
    {
      label: isWarehouseManager ? 'Warehouse Portal' : 'Admin Portal',
      to: homeRoute,
      desc: isWarehouseManager ? 'Order packing & dispatch queue' : 'Platform controls & governance',
    },
    ...(['ADMIN', 'SUPER_ADMIN', 'DELIVERY_PARTNER'].includes(normalizedRole)
      ? [{ label: 'Delivery Portal', to: '/deliveries', desc: 'Route map & shipment fulfillment' }]
      : []),
    { label: 'Farmer Platform', to: '/dashboard', desc: 'Crop scans, marketplace & plots' },
  ];

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 font-sans overflow-x-hidden w-full max-w-full">
      <NotificationListener />
      {/* Mobile Drawer Overlay */}
      <div
        onClick={() => setIsSidebarOpen(false)}
        aria-hidden="true"
        className={`fixed inset-0 bg-slate-950/50 backdrop-blur-[1px] z-40 lg:hidden transition-opacity duration-200 ${
          isSidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Dedicated 240px Light/Dark Collapsible Admin Sidebar */}
      <aside
        aria-label="Admin navigation"
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-white dark:bg-slate-900 border-r border-[#E2E8F0] dark:border-slate-800 transition-all duration-200 w-60 max-w-[85vw] ${
          isSidebarOpen ? 'translate-x-0 lg:w-60' : '-translate-x-full lg:translate-x-0 lg:w-[72px]'
        }`}
      >
        <div className={`h-16 px-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between shrink-0 ${!isSidebarOpen ? 'lg:justify-center' : ''}`}>
          <Link to={homeRoute} className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#047857] flex items-center justify-center text-white shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div className={`${!isSidebarOpen ? 'lg:hidden' : 'block'} min-w-0`}>
              <p className="agri-sidebar-brand text-[#0F172A] dark:text-white leading-none">
                {isWarehouseManager ? 'Dr Agri Warehouse' : 'Dr Agri Admin'}
              </p>
              <p className="text-xs font-medium text-[#64748B] dark:text-slate-400 mt-1">
                {user?.role || 'ADMIN'}
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setIsSidebarOpen(false)}
            className="p-1.5 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white rounded-lg lg:hidden"
            aria-label="Close Admin Sidebar"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5 scrollbar-thin">
          {/* Primary Dashboard Link */}
          {!isWarehouseManager && (
            <>
              <NavLink
                to="/admin/overview"
                title="Dashboard"
                className={({ isActive }) => {
                  const active = isActive || location.pathname === '/admin';
                  return `agri-sidebar-nav flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-colors duration-150 ${
                    !isSidebarOpen ? 'lg:justify-center lg:px-2' : ''
                  } ${
                    active
                      ? 'bg-[#047857]/10 text-[#047857] dark:bg-emerald-500/15 dark:text-emerald-300 font-semibold'
                      : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70'
                  }`;
                }}
              >
                <LayoutDashboard size={18} className="shrink-0" />
                <span className={`${!isSidebarOpen ? 'lg:hidden' : 'block'}`}>Dashboard</span>
              </NavLink>

              <div className="my-2 border-t border-[#E2E8F0] dark:border-slate-800" />
            </>
          )}

          {/* Secondary Collapsible Groups (Collapsed by Default) */}
          {visibleNavGroups.map((group) => {
            const GroupIcon = GROUP_ICONS[group.iconKey] || Layers;
            const hasActiveChild = group.items.some((item) => item.id === activeModuleId);
            const isExpanded = isWarehouseManager ? true : expandedGroups.has(group.id);

            return (
              <div key={group.id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isExpanded}
                  title={group.label}
                  className={`agri-sidebar-nav w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg transition-colors duration-150 cursor-pointer ${
                    !isSidebarOpen ? 'lg:justify-center lg:px-2' : ''
                  } ${
                    hasActiveChild
                      ? 'text-[#047857] dark:text-emerald-300 bg-[#047857]/5 dark:bg-emerald-500/10 font-semibold'
                      : 'text-[#0F172A] dark:text-slate-200 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <GroupIcon size={18} className="shrink-0 text-[#64748B] dark:text-slate-400" />
                    <span className={`${!isSidebarOpen ? 'lg:hidden' : 'block'} text-left`}>{group.label}</span>
                  </span>
                  {isSidebarOpen && (
                    <ChevronDown
                      size={16}
                      className={`shrink-0 text-[#64748B] transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                    />
                  )}
                </button>

                {isSidebarOpen && isExpanded && (
                  <div className="pl-7 pr-1 py-0.5 space-y-0.5 border-l border-[#E2E8F0] dark:border-slate-800 ml-5">
                    {group.items.map((item) => (
                      <NavLink
                        key={item.id}
                        to={item.route}
                        className={({ isActive }) =>
                          `block px-3 py-2 rounded-lg text-sm transition-colors duration-150 leading-snug ${
                            isActive || activeModuleId === item.id
                              ? 'bg-[#047857] text-white font-semibold shadow-2xs'
                              : 'text-[#64748B] dark:text-slate-400 font-medium hover:text-[#0F172A] dark:hover:text-white hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70'
                          }`
                        }
                      >
                        {item.label}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-1 shrink-0">
          <button
            type="button"
            onClick={handleLogout}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer ${
              !isSidebarOpen ? 'lg:justify-center lg:px-2' : ''
            }`}
            title="Sign out"
          >
            <LogOut size={18} className="shrink-0" />
            <span className={`${!isSidebarOpen ? 'lg:hidden' : 'block'}`}>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div
        className={`flex-1 flex flex-col min-w-0 w-full transition-all duration-200 ${
          isSidebarOpen ? 'lg:pl-60' : 'lg:pl-[72px]'
        }`}
      >
        {/* Minimal 64px SaaS Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-[#E2E8F0] dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen((v) => !v)}
              aria-label="Toggle Admin Sidebar"
              className="p-2 rounded-lg text-[#64748B] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 transition shrink-0 cursor-pointer"
            >
              <Menu size={18} />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0">
              <Link to={homeRoute} className="font-medium text-[#64748B] dark:text-slate-400 hover:text-[#047857]">
                {isWarehouseManager ? 'Warehouse' : 'Admin'}
              </Link>
              <ChevronRight size={15} className="text-[#64748B] shrink-0" />
              <span className="font-bold text-[#0F172A] dark:text-white">{activeModule.label}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <NotificationDropdown />
            {/* Workspace Switcher for Authorized Roles */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsWorkspaceOpen((v) => !v)}
                aria-label="Switch workspace"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:border-[#047857] transition cursor-pointer"
              >
                <ArrowRightLeft size={15} className="text-[#047857]" />
                <span className="hidden sm:inline">Workspace</span>
                <ChevronDown size={14} className="text-[#64748B]" />
              </button>
              {isWorkspaceOpen && (
                <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-[#E2E8F0] dark:border-slate-700 py-1.5 z-50">
                  <div className="px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Switch Workspace
                  </div>
                  {workspaces.map((ws) => (
                    <Link
                      key={ws.to}
                      to={ws.to}
                      onClick={() => setIsWorkspaceOpen(false)}
                      className="block px-3.5 py-2.5 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 transition"
                    >
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white">{ws.label}</p>
                      <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">{ws.desc}</p>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer"
            >
              {isDark ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setIsLangOpen((v) => !v)}
                aria-label="Switch language"
                className="p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <Globe size={16} />
              </button>
              {isLangOpen && (
                <div className="absolute right-0 mt-2 w-40 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-[#E2E8F0] dark:border-slate-700 py-1.5 z-50">
                  {[
                    { code: 'en', label: 'English' },
                    { code: 'kn', label: 'ಕನ್ನಡ' },
                    { code: 'hi', label: 'हिंदी' },
                  ].map((l) => (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => handleLanguageChange(l.code)}
                      className={`w-full text-left px-3.5 py-2 text-sm font-medium hover:bg-[#F8FAFC] dark:hover:bg-slate-800 ${
                        i18n.language === l.code ? 'text-[#047857] dark:text-emerald-300 font-semibold' : 'text-[#0F172A] dark:text-slate-200'
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="hidden md:flex items-center gap-2.5 pl-2.5 border-l border-[#E2E8F0] dark:border-slate-800">
              <div className="w-8 h-8 rounded-full bg-[#047857] text-white text-xs font-bold flex items-center justify-center">
                {user?.name ? user.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase() : 'AD'}
              </div>
              <div className="leading-tight">
                <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                  {user?.name || 'Administrator'}
                </p>
                <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
                  {user?.role || 'ADMIN'}
                </p>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 min-w-0">
          <Suspense fallback={<LoadingState label="Loading admin module..." cards={3} />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;
