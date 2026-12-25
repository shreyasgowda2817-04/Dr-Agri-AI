import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MOBILE_BOTTOM_TABS, isPathActive } from '../../config/navigationConfig';

const BottomNav = ({ inFlow = false }) => {
  const location = useLocation();
  const { t } = useTranslation();

  const navItems = MOBILE_BOTTOM_TABS.map((tab) => ({
    ...tab,
    label: t(tab.labelKey, tab.defaultLabel),
    isActive: isPathActive(location.pathname, tab),
  }));

  return (
    <nav
      role="navigation"
      aria-label="Mobile Bottom Navigation"
      className={(inFlow ? 'shrink-0 [@media(max-height:480px)]:hidden ' : 'fixed bottom-0 left-0 right-0 ') + "z-40 md:hidden bg-white/95 dark:bg-[#0D1A15]/95 backdrop-blur-md border-t border-gray-200/90 dark:border-[#1E3B2F] rounded-t-2xl sm:rounded-t-3xl shadow-[0_-4px_20px_rgba(0,0,0,0.06)] dark:shadow-[0_-4px_30px_rgba(0,0,0,0.8)] transition-colors duration-200"}
      style={{ paddingBottom: 'max(0.35rem, env(safe-area-inset-bottom, 0.35rem))' }}
    >
      <div className="grid grid-cols-5 items-end justify-items-center w-full max-w-lg mx-auto px-1 pt-1.5 pb-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = item.isActive;

          return (
            <Link
              key={item.id}
              to={item.path}
              aria-label={item.ariaLabel}
              aria-current={active ? 'page' : undefined}
              className={`group flex flex-col items-center justify-center w-full min-h-[44px] py-0.5 px-0.5 rounded-xl transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#096B50] active:scale-95 text-center ${
                active
                  ? 'text-[#096B50] dark:text-[#D3F881] font-bold'
                  : 'text-gray-600 dark:text-gray-200 font-medium hover:text-[#103D32] dark:hover:text-[#D3F881]'
              }`}
            >
              {item.isHero ? (
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center mb-0.5 transition-all duration-200 shadow-sm ${
                    active
                      ? 'bg-[#096B50] text-white shadow-[#096B50]/40 ring-2 ring-[#D3F881]/60 scale-105'
                      : 'bg-[#096B50]/10 dark:bg-[#103D32] text-[#096B50] dark:text-[#D3F881] border border-[#096B50]/30'
                  }`}
                >
                  <Icon size={22} className="shrink-0" />
                </div>
              ) : (
                <div className="w-8 h-8 flex items-center justify-center mb-0.5 transition-transform group-hover:scale-105">
                  <Icon
                    size={22}
                    className={`shrink-0 transition-colors ${
                      active ? 'text-[#096B50] dark:text-[#D3F881]' : 'text-gray-600 dark:text-gray-200'
                    }`}
                  />
                </div>
              )}
              <span className="text-[11px] min-[360px]:text-[12px] leading-tight tracking-tight truncate w-full text-center">
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default BottomNav;
