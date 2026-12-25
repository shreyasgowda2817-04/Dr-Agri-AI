import React from 'react';

/**
 * Shared accessible internal tab bar used across consolidated parent modules
 * (AI Scan, My Crops, Marketplace, Finance, Market Insights, Consultation).
 */
const PageTabBar = ({ tabs, activeTab, onChange, rightAction = null, className = '', ariaLabel = 'Section navigation' }) => {
  const mobileGridClass = tabs.length >= 4 ? 'grid grid-cols-2 sm:flex sm:flex-wrap' : 'flex flex-wrap';
  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-200 dark:border-[#1E3B2F] pb-3.5 mb-6 ${className}`}
    >
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={`${mobileGridClass} items-center gap-2 w-full sm:w-auto`}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.id)}
              className={`inline-flex items-center justify-center sm:justify-start gap-2 px-3 sm:px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#096B50] text-white shadow-sm'
                  : 'bg-white dark:bg-[#13261F] text-gray-700 dark:text-gray-200 border border-gray-200/80 dark:border-[#1E3B2F] hover:border-[#096B50]/50 hover:text-[#096B50] dark:hover:text-[#D3F881]'
              }`}
            >
              {Icon && <Icon size={15} className="shrink-0" />}
              <span className="truncate">{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-xs font-extrabold shrink-0 ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {rightAction && <div className="shrink-0 self-end sm:self-auto">{rightAction}</div>}
    </div>
  );
};

export default PageTabBar;
