import React from 'react';
import { Loader2 } from 'lucide-react';

const VARIANT_CLASSES = {
  primary:
    'bg-[#047857] hover:bg-[#065f46] text-white border border-transparent shadow-xs focus-visible:ring-[#047857]',
  secondary:
    'bg-white dark:bg-[#13261F] hover:bg-gray-50 dark:hover:bg-[#1A3329] text-gray-800 dark:text-gray-100 border border-gray-200 dark:border-[#1E3B2F] focus-visible:ring-[#047857]',
  danger:
    'bg-rose-600 hover:bg-rose-700 text-white border border-transparent shadow-xs focus-visible:ring-rose-600',
  ghost:
    'bg-transparent hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-200 border border-transparent focus-visible:ring-[#047857]',
};

const SIZE_CLASSES = {
  sm: 'px-3 py-1.5 text-xs rounded-xl min-h-[36px]',
  md: 'px-4 py-2.5 text-sm rounded-xl min-h-[44px]',
  lg: 'px-5 py-3 text-sm sm:text-base rounded-xl min-h-[48px]',
};

/**
 * Standardized accessible button primitive enforcing disabled-while-pending state,
 * clear keyboard focus rings, and touch-safe sizing across Farmer & Admin modules.
 */
export const ActionButton = ({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  type = 'button',
  className = '',
  ...rest
}) => {
  const isDisabled = Boolean(disabled || loading);
  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading ? 'true' : undefined}
      className={`inline-flex items-center justify-center gap-2 font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary
      } ${SIZE_CLASSES[size] || SIZE_CLASSES.md} ${className}`}
      {...rest}
    >
      {loading && <Loader2 size={15} className="animate-spin shrink-0" />}
      {children}
    </button>
  );
};

export const PageHeader = ({ title, subtitle, action = null, badge = null, className = '' }) => (
  <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 mb-4 sm:mb-5 min-w-0 ${className}`}>
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-[20px] sm:text-2xl font-bold text-gray-900 dark:text-white tracking-tight leading-tight">
          {title}
        </h1>
        {badge}
      </div>
      {subtitle && (
        <p className="text-sm sm:text-base text-gray-600 dark:text-gray-300 mt-0.5 leading-snug max-w-2xl">
          {subtitle}
        </p>
      )}
    </div>
    {action && <div className="shrink-0 flex flex-wrap items-center gap-2">{action}</div>}
  </div>
);
