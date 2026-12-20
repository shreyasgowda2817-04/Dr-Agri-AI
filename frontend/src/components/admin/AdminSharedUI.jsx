import { AlertTriangle, ChevronLeft, ChevronRight, Download, RefreshCw, Search, ShieldAlert, WifiOff } from 'lucide-react';
import { Link } from 'react-router-dom';

/**
 * Structured HTTP/network error card for any individual Admin module.
 * Never displays "No records" when an error occurred.
 */
export const AdminModuleError = ({ errorInfo, onRetry }) => {
  if (!errorInfo) return null;
  const isNetwork = errorInfo.code === 'NETWORK_ERROR';
  const isAuth = errorInfo.status === 401 || errorInfo.status === 403;

  return (
    <div
      role="alert"
      className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/90 dark:bg-rose-950/30 p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
          {isNetwork ? <WifiOff size={18} /> : isAuth ? <ShieldAlert size={18} /> : <AlertTriangle size={18} />}
        </div>
        <div className="min-w-0">
          <h4 className="text-sm sm:text-base font-bold text-rose-950 dark:text-rose-100 break-words">
            {errorInfo.title || 'Request Failed'}
          </h4>
          <p className="text-sm text-rose-800 dark:text-rose-200 mt-0.5 break-words leading-relaxed">
            {errorInfo.message}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        {errorInfo.requiresLogin && (
          <Link
            to="/login"
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 transition"
          >
            Sign In
          </Link>
        )}
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold transition cursor-pointer"
          >
            <RefreshCw size={15} />
            <span>Retry</span>
          </button>
        )}
      </div>
    </div>
  );
};

/**
 * Reusable Skeleton table/card loader keeping Admin layout stable during fetches.
 */
export const AdminSkeletonRows = ({ rows = 5 }) => (
  <div className="p-4 sm:p-5 space-y-2.5" aria-busy="true" aria-label="Loading module records">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-800">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 animate-pulse shrink-0" />
          <div className="space-y-2 flex-1 max-w-md">
            <div className="h-3 w-2/3 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
            <div className="h-2.5 w-1/2 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
          </div>
        </div>
        <div className="h-5 w-20 rounded-full bg-slate-200 dark:bg-slate-700 animate-pulse shrink-0" />
      </div>
    ))}
  </div>
);

/**
 * Reusable Search + Filters + Date filter + Refresh + Export bar for Admin data modules.
 */
export const AdminDataToolbar = ({
  searchValue = '',
  onSearchChange,
  searchPlaceholder = 'Search records...',
  filters = [],
  dateFilter = null,
  onRefresh,
  onExport,
  exportDisabled = false,
  actions = null,
}) => (
  <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC]/80 dark:bg-slate-900/50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
    <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-0">
      {typeof onSearchChange === 'function' && (
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
          <input
            type="search"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 focus:ring-2 focus:ring-[#047857]/30 focus:border-[#047857] outline-none transition"
          />
        </div>
      )}

      {filters.map((f) => (
        <select
          key={f.key}
          aria-label={f.label}
          value={f.value}
          onChange={(e) => f.onChange(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 font-medium focus:ring-2 focus:ring-[#047857]/30 focus:border-[#047857] outline-none cursor-pointer transition"
        >
          {f.options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      ))}

      {dateFilter && (
        <select
          aria-label={dateFilter.label || 'Date range'}
          value={dateFilter.value}
          onChange={(e) => dateFilter.onChange(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 font-medium focus:ring-2 focus:ring-[#047857]/30 focus:border-[#047857] outline-none cursor-pointer transition"
        >
          {(dateFilter.options || [
            { value: 'all', label: 'All Dates' },
            { value: '7', label: 'Last 7 days' },
            { value: '30', label: 'Last 30 days' },
            { value: '90', label: 'Last 90 days' },
          ]).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      )}
    </div>

    <div className="flex flex-wrap items-center gap-2 shrink-0">
      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          title="Refresh data"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-sm font-medium transition cursor-pointer"
        >
          <RefreshCw size={15} />
          <span>Refresh</span>
        </button>
      )}
      {onExport && (
        <button
          type="button"
          onClick={onExport}
          disabled={exportDisabled}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-sm font-medium transition disabled:opacity-40 cursor-pointer"
        >
          <Download size={15} />
          <span>Export CSV</span>
        </button>
      )}
      {actions}
    </div>
  </div>
);

/**
 * Standard pagination bar for Admin tables & lists.
 */
export const AdminPagination = ({ page, pageSize, totalItems, onPageChange, onPageSizeChange }) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(totalItems, safePage * pageSize);

  return (
    <div className="px-4 sm:px-5 py-3.5 border-t border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC]/60 dark:bg-slate-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-[#64748B] dark:text-slate-400">
      <div className="flex items-center gap-2">
        <span>
          Showing <strong className="text-[#0F172A] dark:text-slate-200">{startIdx}-{endIdx}</strong> of{' '}
          <strong className="text-[#0F172A] dark:text-slate-200">{totalItems}</strong>
        </span>
        {onPageSizeChange && (
          <select
            aria-label="Rows per page"
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
            className="ml-2 px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm text-[#0F172A] dark:text-slate-200 font-medium"
          >
            {[10, 20, 50].map((n) => (
              <option key={n} value={n}>
                {n} / page
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex items-center gap-1.5 self-end sm:self-center">
        <button
          type="button"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Previous page"
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 text-xs sm:text-sm font-medium disabled:opacity-40 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 cursor-pointer transition"
        >
          <ChevronLeft size={15} />
          <span>Prev</span>
        </button>
        <span className="px-2.5 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200">
          Page {safePage} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          aria-label="Next page"
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 text-xs sm:text-sm font-medium disabled:opacity-40 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 cursor-pointer transition"
        >
          <span>Next</span>
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
};
