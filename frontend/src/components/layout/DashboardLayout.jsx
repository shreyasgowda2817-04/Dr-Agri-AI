import { useState, useEffect, useRef, Suspense } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import { LoadingState } from '../ui/StateFeedback';
import NotificationListener from '../NotificationListener';
import { useSelector, useDispatch } from 'react-redux';
import { ShoppingCart, Menu, Globe, Crown, ChevronDown, Settings, SlidersHorizontal, LogOut, User } from 'lucide-react';
import { openCart } from '../../store/slices/cartSlice';
import { logoutUser } from '../../store/slices/authSlice';
import CartSidebar from '../cart/CartSidebar';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { setAppLanguage } from '../../utils/languageUtils';
import GlobalSearch from './GlobalSearch';
import NotificationDropdown from './NotificationDropdown';
import BottomNav from './BottomNav';
import WorkspaceSwitcher from './WorkspaceSwitcher';

const DashboardLayout = () => {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const isAiAssistant = location.pathname.startsWith('/agronomy');
  const isMarketplaceHome = location.pathname === '/marketplace';
  const isProductDetailsPage = location.pathname.startsWith('/marketplace/product/');
  const isFullBleedMarketplace = isMarketplaceHome || isProductDetailsPage;

  // Desktop defaults to open, mobile/tablet defaults to closed
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth >= 1024;
    }
    return false;
  });

  const { items } = useSelector((state) => state.cart);
  const { user } = useSelector((state) => state.auth);
  const dispatch = useDispatch();
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const accountMenuRef = useRef(null);

  // Auto-close drawer & account menu on route change
  useEffect(() => {
    setIsAccountOpen(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsSidebarOpen(false);
    }
  }, [location.pathname]);

  useEffect(() => {
    if (!isAccountOpen) return undefined;
    const handleOutside = (e) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target)) {
        setIsAccountOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setIsAccountOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isAccountOpen]);

  const handleLanguageChange = async (newLang) => {
    await setAppLanguage(i18n, newLang, { syncProfile: Boolean(user), api });
  };

  const handleSignOut = async () => {
    setIsAccountOpen(false);
    await dispatch(logoutUser());
    navigate('/login');
  };

  const totalItems = items.reduce((acc, item) => acc + item.quantity, 0);

  return (
    <div className="min-h-screen flex bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 font-sans relative transition-colors duration-200 overflow-x-hidden w-full max-w-full">
      <Sidebar isOpen={isSidebarOpen} setIsOpen={setIsSidebarOpen} />
      <NotificationListener />
      <CartSidebar />

      <div 
        className={`flex-1 flex flex-col min-w-0 w-full max-w-full transition-all duration-300 ${
          isSidebarOpen ? 'lg:pl-64' : 'lg:pl-20'
        }`}
      >
        {/* Top Navbar */}
        <header className={`${isFullBleedMarketplace ? 'hidden' : 'flex'} bg-white dark:bg-gray-800 border-b border-gray-100 dark:border-gray-700 h-16 sm:h-20 items-center justify-between px-3 sm:px-6 lg:px-8 sticky top-0 z-30 shadow-sm transition-colors w-full`}>
          <div className="flex-1 flex items-center gap-2 sm:gap-4 min-w-0 mr-2 sm:mr-4">
            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="p-2 text-gray-500 dark:text-gray-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition shrink-0"
              aria-label="Toggle Sidebar"
            >
              <Menu size={22} className="sm:w-6 sm:h-6" />
            </button>
            <GlobalSearch />
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3 lg:gap-4 shrink-0">
            <WorkspaceSwitcher currentPortal="farmer" />
            <NotificationDropdown />

            {/* Cart Trigger */}
            <button
              type="button"
              aria-label="Open Shopping Cart"
              onClick={() => dispatch(openCart())}
              className="relative bg-gray-50 dark:bg-gray-700 p-2.5 rounded-xl border border-gray-100 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-gray-600 transition cursor-pointer"
            >
              <ShoppingCart size={20} />
              <AnimatePresence>
                {totalItems > 0 && (
                  <motion.div
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    className="absolute -top-2 -right-2 bg-emerald-600 text-white text-[10px] font-black w-5 h-5 flex items-center justify-center rounded-full shadow-sm"
                  >
                    {totalItems}
                  </motion.div>
                )}
              </AnimatePresence>
            </button>

            {/* Unified Header Account Menu (Profile, Language, Settings, Billing, Legal & Sign Out) */}
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={isAccountOpen}
                onClick={() => setIsAccountOpen((o) => !o)}
                className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-gray-50 dark:bg-gray-700 border border-gray-200/80 dark:border-gray-600 hover:border-emerald-500 transition cursor-pointer"
              >
                <span className="w-8 h-8 rounded-full bg-gradient-to-tr from-emerald-600 to-green-400 flex items-center justify-center text-white font-black text-xs overflow-hidden shrink-0">
                  {user?.avatar_url ? (
                    <img src={user.avatar_url} alt={user?.name || 'Profile'} className="w-full h-full object-cover" />
                  ) : (
                    user?.name ? user.name.split(' ').map((n) => n[0]).join('').substring(0, 2).toUpperCase() : 'FA'
                  )}
                </span>
                <span className="hidden md:block text-xs font-bold text-gray-800 dark:text-gray-100 max-w-[100px] truncate">
                  {user?.name?.split(' ')[0] || 'Account'}
                </span>
                {(user?.is_premium || user?.tier === 'pro') && (
                  <Crown size={13} className="text-amber-500 shrink-0 hidden sm:block" />
                )}
                <ChevronDown size={14} className="text-gray-500 shrink-0" />
              </button>

              <AnimatePresence>
                {isAccountOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    role="menu"
                    className="absolute right-0 mt-2 w-64 bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-200/80 dark:border-gray-700 overflow-hidden z-50"
                  >
                    <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40">
                      <p className="text-sm font-bold text-gray-900 dark:text-white truncate">{user?.name || 'Farmer Account'}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{user?.email || user?.phone || ''}</p>
                    </div>

                    <div className="p-1.5 space-y-0.5 text-sm">
                      <Link
                        to="/settings"
                        onClick={() => setIsAccountOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 font-medium"
                      >
                        <User size={15} className="text-emerald-600" />
                        <span>Profile &amp; Account</span>
                      </Link>
                      <Link
                        to="/settings/preferences"
                        onClick={() => setIsAccountOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 font-medium"
                      >
                        <SlidersHorizontal size={15} className="text-emerald-600" />
                        <span>Widget &amp; Theme Preferences</span>
                      </Link>
                      <Link
                        to="/settings/billing"
                        onClick={() => setIsAccountOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 font-medium"
                      >
                        <Crown size={15} className="text-amber-500" />
                        <span>Subscription &amp; Billing</span>
                      </Link>
                      <Link
                        to="/settings/support"
                        onClick={() => setIsAccountOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 font-medium"
                      >
                        <Settings size={15} className="text-gray-500" />
                        <span>Help &amp; Settings</span>
                      </Link>
                    </div>

                    <div className="px-3.5 py-2.5 border-t border-gray-100 dark:border-gray-700">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-gray-400 mb-1.5">
                        <Globe size={12} /> Language
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {[
                          { code: 'en', label: 'EN' },
                          { code: 'kn', label: 'ಕನ್ನಡ' },
                          { code: 'hi', label: 'हिंदी' },
                        ].map((lng) => (
                          <button
                            key={lng.code}
                            type="button"
                            onClick={() => handleLanguageChange(lng.code)}
                            className={`py-1 rounded-lg text-xs font-bold border transition cursor-pointer ${
                              i18n.language?.startsWith(lng.code)
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-gray-50 dark:bg-gray-700 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-600'
                            }`}
                          >
                            {lng.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="px-3.5 py-2 border-t border-gray-100 dark:border-gray-700 flex items-center justify-between text-xs text-gray-400">
                      <Link to="/privacy" onClick={() => setIsAccountOpen(false)} className="hover:text-gray-700 dark:hover:text-gray-200">
                        Privacy
                      </Link>
                      <Link to="/terms" onClick={() => setIsAccountOpen(false)} className="hover:text-gray-700 dark:hover:text-gray-200">
                        Terms
                      </Link>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="inline-flex items-center gap-1 font-bold text-rose-600 hover:text-rose-700 cursor-pointer"
                      >
                        <LogOut size={13} /> {t('logout', 'Sign Out')}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main className={`flex-grow flex flex-col min-w-0 w-full max-w-full ${isAiAssistant ? 'p-0 overflow-hidden pb-20 md:pb-0' : isProductDetailsPage ? 'p-0 pb-0' : isMarketplaceHome ? 'p-0 pb-20 md:pb-0' : 'pt-2 sm:pt-4 pb-20 md:pb-0'}`}>
          <div className={`w-full flex-grow min-w-0 ${isAiAssistant ? 'p-0 max-w-full h-full' : isFullBleedMarketplace ? 'p-0 max-w-full' : 'max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-8'}`}>
            <Suspense fallback={<LoadingState label="Loading page..." cards={3} />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>
      {!isProductDetailsPage && <BottomNav />}
    </div>
  );
};

export default DashboardLayout;
