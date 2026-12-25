import React from 'react';
import { PageHeader } from './ActionPrimitives';
import BottomNav from '../layout/BottomNav';

export { PageHeader };

/**
 * Shared sticky top header bar (~56px mobile, ~64px desktop) with flexible height,
 * safe-area top inset, and no backdrop-filter containing block traps so child dropdowns
 * position cleanly across all mobile and desktop viewports.
 */
export const AppHeader = ({ left, right, className = '', maxWidthClass = 'w-full' }) => (
  <header
    className={`sticky top-0 z-40 w-full bg-white dark:bg-slate-900 border-b border-gray-200/80 dark:border-slate-800 shadow-2xs transition-colors ${className}`}
    style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
  >
    <div
      className={`${maxWidthClass} min-h-[56px] sm:min-h-[64px] px-3 sm:px-6 lg:px-8 py-1.5 flex items-center justify-between gap-2 sm:gap-3`}
    >
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">{left}</div>
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">{right}</div>
    </div>
  </header>
);

/**
 * Standard content wrapper removing redundant nested container spacing across pages.
 */
export const PageContainer = ({ children, className = '', maxWidth = 'max-w-7xl' }) => (
  <div className={`w-full ${maxWidth} mx-auto space-y-4 sm:space-y-5 min-w-0 ${className}`}>
    {children}
  </div>
);

/**
 * Consistent compact section header for sub-sections within a page.
 */
export const SectionHeader = ({ title, subtitle = null, action = null, badge = null, className = '' }) => (
  <div className={`flex flex-wrap items-center justify-between gap-2.5 min-w-0 ${className}`}>
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white leading-snug">
          {title}
        </h2>
        {badge}
      </div>
      {subtitle && (
        <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-0.5 leading-snug">
          {subtitle}
        </p>
      )}
    </div>
    {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
  </div>
);

/**
 * Compact surface banner replacing oversized dark/gradient heroes on internal & tool pages.
 */
export const CompactBanner = ({
  icon: Icon = null,
  badge = null,
  title,
  description = null,
  action = null,
  thumbnail = null,
  tone = 'emerald',
  className = '',
  children = null,
}) => {
  const toneClasses =
    tone === 'warning'
      ? 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70 text-amber-950 dark:text-amber-100'
      : tone === 'danger'
        ? 'bg-rose-50/90 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/70 text-rose-950 dark:text-rose-100'
        : 'bg-white dark:bg-[#0F2920] border-emerald-200/80 dark:border-[#1E3B2F] text-gray-900 dark:text-white';

  return (
    <section
      className={`w-full rounded-2xl border px-4 py-3 sm:px-5 sm:py-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${toneClasses} ${className}`}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
        {thumbnail}
        {!thumbnail && Icon && (
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-center text-[#047857] dark:text-[#D3F881] shrink-0">
            <Icon size={20} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          {badge && <div className="mb-1">{badge}</div>}
          <h2 className="text-base sm:text-lg font-bold tracking-tight leading-snug">{title}</h2>
          {description && (
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-0.5 leading-snug">
              {description}
            </p>
          )}
          {children}
        </div>
      </div>
      {action && <div className="shrink-0 flex flex-wrap items-center gap-2">{action}</div>}
    </section>
  );
};

/**
 * Responsive filter / action toolbar that adapts cleanly on 320px–1920px screens.
 */
export const ResponsiveToolbar = ({ children, className = '' }) => (
  <div
    className={`w-full bg-white dark:bg-[#0F2920] border border-gray-200/80 dark:border-[#1E3B2F] rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 ${className}`}
  >
    {children}
  </div>
);

export const MobileBottomNavigation = BottomNav;
