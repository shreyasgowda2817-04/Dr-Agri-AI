import React from 'react';

/**
 * Shared accessible internal tab bar used across consolidated parent modules
 * (AI Scan, My Crops, Marketplace, Finance, Market Insights, Consultation).
 */
const PageTabBar = ({ tabs, activeTab, onChange, rightAction = null, className = '' }) => {
  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-200 dark:border-gray-800 pb-3 mb-6 ${className}`}
    >
      <div
        role="tablist"
        aria-label="Section navigation"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 no-scrollbar"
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
              className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-[#096B50] text-white shadow-sm'
                  : 'bg-white dark:bg-[#13261F] text-gray-600 dark:text-gray-300 border border-gray-200/80 dark:border-[#1E3B2F] hover:border-[#096B50]/50 hover:text-[#096B50] dark:hover:text-[#D3F881]'
              }`}
            >
              {Icon && <Icon size={15} className="shrink-0" />}
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-xs font-extrabold ${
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
