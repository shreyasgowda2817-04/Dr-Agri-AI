import React from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Sprout } from 'lucide-react';

/**
 * Shared state feedback components (Section 01.07, 01.15)
 * Ensures consistent loading skeletons, empty, error, and success states across the app.
 */
export const LoadingState = ({ label = 'Loading...', cards = 3, compact = false }) => {
  if (compact) {
    return (
      <div className="flex items-center justify-center py-8 px-4">
        <div className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-white dark:bg-[#0F2920] border border-[#096B50]/15 shadow-xs">
          <div className="w-5 h-5 rounded-full border-2 border-[#096B50]/20 border-t-[#096B50] dark:border-t-[#D3F881] animate-spin" />
          <span className="text-sm font-semibold text-[#103D32] dark:text-[#F7F9F4]">{label}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 w-full" aria-busy="true" aria-label={label}>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {Array.from({ length: cards }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white dark:bg-[#0F2920] rounded-[20px] p-5 border border-[#096B50]/10 shadow-xs space-y-3"
          >
            <div className="h-4 w-24 rounded-lg shimmer-bg" />
            <div className="h-7 w-3/4 rounded-lg shimmer-bg" />
            <div className="h-3 w-full rounded-lg shimmer-bg" />
            <div className="h-3 w-2/3 rounded-lg shimmer-bg" />
          </div>
        ))}
      </div>
      <p className="text-xs font-semibold text-center text-[#096B50] dark:text-[#D3F881]">{label}</p>
    </div>
  );
};

export const EmptyState = ({
  icon: Icon = Sprout,
  title = 'Nothing here yet',
  description = 'Get started by adding your first item.',
  actionLabel,
  onAction,
}) => (
  <div className="bg-white dark:bg-[#0F2920] rounded-[20px] border border-[#096B50]/15 p-8 sm:p-10 text-center flex flex-col items-center justify-center shadow-xs transition-all duration-200">
    <div className="w-14 h-14 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32] text-[#096B50] dark:text-[#D3F881] flex items-center justify-center mb-4">
      <Icon size={28} />
    </div>
    <h3 className="text-lg font-bold text-[#103D32] dark:text-[#F7F9F4] mb-1.5">{title}</h3>
    <p className="text-sm text-gray-600 dark:text-gray-300 max-w-md mb-5">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#096B50] hover:bg-[#103D32] text-white font-bold text-sm transition-colors duration-200 shadow-sm cursor-pointer"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const ErrorState = ({
  title = 'Something went wrong',
  message = 'We could not load this information right now. Please try again.',
  onRetry,
  retryLabel = 'Try Again',
}) => (
  <div
    role="alert"
    className="bg-rose-50 dark:bg-rose-950/30 rounded-[20px] border border-rose-200 dark:border-rose-800/60 p-6 sm:p-8 text-center flex flex-col items-center justify-center transition-all duration-200"
  >
    <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 flex items-center justify-center mb-3">
      <AlertTriangle size={24} />
    </div>
    <h3 className="text-base sm:text-lg font-bold text-rose-950 dark:text-rose-100 mb-1">{title}</h3>
    <p className="text-xs sm:text-sm text-rose-800 dark:text-rose-200 max-w-md mb-4">{message}</p>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-sm transition-colors duration-200 cursor-pointer"
      >
        <RefreshCw size={16} />
        <span>{retryLabel}</span>
      </button>
    )}
  </div>
);

export const SuccessState = ({ title = 'Success', message, actionLabel, onAction }) => (
  <div className="bg-[#F7F9F4] dark:bg-[#103D32]/60 rounded-[20px] border border-[#096B50]/25 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all duration-200">
    <div className="flex items-start gap-3">
      <div className="w-10 h-10 rounded-xl bg-[#096B50] text-[#D3F881] flex items-center justify-center shrink-0">
        <CheckCircle2 size={20} />
      </div>
      <div>
        <h4 className="text-sm font-bold text-[#103D32] dark:text-[#F7F9F4]">{title}</h4>
        {message && <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">{message}</p>}
      </div>
    </div>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white text-xs font-bold transition-colors duration-200 shrink-0 cursor-pointer"
      >
        {actionLabel}
      </button>
    )}
  </div>
);
