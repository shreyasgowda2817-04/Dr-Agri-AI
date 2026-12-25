import { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LogoIcon } from '../common/AppLogo';
import {
  ADMIN_ROLES,
  filterNavItemsByRole,
  isPathActive,
  normalizeUserRole
} from '../../config/navigationConfig';
import {
  X,
  ShieldCheck
} from 'lucide-react';

const Sidebar = ({ isOpen, setIsOpen }) => {
  const { t } = useTranslation();
  const location = useLocation();
  const { user } = useSelector((state) => state.auth);

  // Close drawer on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, setIsOpen]);

  // Lock body scroll when mobile drawer is open
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      if (isOpen) {
        document.body.style.overflow = 'hidden';
      } else {
        document.body.style.overflow = '';
      }
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  const handleNavClick = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsOpen(false);
    }
  };

  const visibleNavItems = filterNavItemsByRole(user);

  return (
    <>
      {/* Mobile Backdrop */}
      <div 
        className={`fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-40 lg:hidden transition-opacity duration-300 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        onClick={() => setIsOpen(false)}
        aria-hidden="true"
      />

      <aside 
        className={`fixed inset-y-0 left-0 z-50 flex flex-col h-full bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 shadow-xl lg:shadow-sm transition-all duration-300 ease-in-out w-72 max-w-[85vw] ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0 ${isOpen ? 'lg:w-64' : 'lg:w-20'}`}
      >
        <div className={`px-4 py-1.5 min-h-[56px] sm:min-h-[64px] border-b border-gray-100 dark:border-gray-700 flex items-center justify-between shrink-0 ${!isOpen ? 'lg:justify-center' : ''}`}>
          <Link 
            to="/dashboard" 
            onClick={handleNavClick}
            className="flex items-center space-x-2.5 hover:opacity-90 transition cursor-pointer min-w-0 group min-h-[44px]"
          >
            <LogoIcon size={32} className="sm:w-10 sm:h-10" />
            <div className={`flex items-center gap-1.5 ${!isOpen ? 'lg:hidden' : 'flex'}`}>
              <span className="font-extrabold text-xl tracking-tight text-gray-900 dark:text-white truncate">{t("dr_agri_ai")}</span>
              {(user?.is_premium || user?.tier === 'pro') && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-sm flex-shrink-0">
                  PRO
                </span>
              )}
            </div>
          </Link>

          {/* Close button on mobile */}
          <button 
            type="button"
            onClick={() => setIsOpen(false)}
            className="p-2 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg lg:hidden transition"
            aria-label="Close menu"
          >
            <X size={20} />
          </button>
        </div>

        <nav aria-label="Sidebar Navigation" className={`flex-1 overflow-y-auto py-3 sm:py-4 ${isOpen ? 'px-3' : 'px-2'} space-y-1`}>
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const label = t(item.labelKey, item.defaultLabel);
            const isActive = isPathActive(location.pathname, item);

            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={handleNavClick}
                title={!isOpen ? label : ''}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center space-x-3 py-2.5 min-h-[44px] rounded-xl font-medium transition-all duration-150 ${
                  isOpen ? 'px-3 sm:px-3.5' : 'px-3 lg:justify-center lg:px-0'
                } ${
                  isActive
                    ? 'bg-emerald-50 dark:bg-emerald-900/30 text-[#047857] dark:text-[#D3F881] font-semibold'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700 hover:text-[#047857] dark:hover:text-[#D3F881]'
                }`}
              >
                <div className={`flex-shrink-0 ${isActive ? 'text-[#047857] dark:text-[#D3F881]' : 'text-gray-400 dark:text-gray-500'}`}>
                  <Icon size={20} />
                </div>
                <span className={`${!isOpen ? 'lg:hidden' : ''} truncate`}>{label}</span>
              </Link>
            );
          })}
        </nav>

        {user && ADMIN_ROLES.includes(normalizeUserRole(user.role)) && (
          <div className="p-3 sm:p-4 border-t border-gray-100 dark:border-gray-700">
            <Link
              to="/admin/overview"
              onClick={handleNavClick}
              title={!isOpen ? "Admin Panel" : ""}
              className={`flex items-center space-x-3 py-3 rounded-xl font-medium transition-all duration-200 ${
                isOpen ? 'px-3 sm:px-4' : 'px-3 sm:px-4 lg:justify-center lg:px-0'
              } ${
                location.pathname.startsWith('/admin')
                  ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-900 dark:text-purple-300'
                  : 'text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20 hover:text-purple-900 dark:hover:text-purple-300'
              }`}
            >
              <ShieldCheck size={20} className="text-purple-500 flex-shrink-0" />
              <span className={`${!isOpen ? 'lg:hidden' : ''} truncate`}>{t('admin_panel')}</span>
            </Link>
          </div>
        )}

      </aside>
    </>
  );
};

export default Sidebar;
