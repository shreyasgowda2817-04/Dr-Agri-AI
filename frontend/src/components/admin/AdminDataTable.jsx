import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Inbox } from 'lucide-react';
import { AdminDataToolbar, AdminModuleError, AdminPagination, AdminSkeletonRows } from './AdminSharedUI';

/**
 * Reusable Linear/Stripe-style responsive data table with:
 * - Search, dropdown filters, date window filtering
 * - Client-side sorting & pagination
 * - Clean empty & error states (never showing fake "0 records" on failed fetch)
 * - Responsive mobile stacked cards on < md viewports
 */
const AdminDataTable = ({
  title,
  headerActions = null,
  columns = [],
  rows = [],
  rowKey = (r) => r.id || r._id,
  loading = false,
  errorInfo = null,
  onRetry,
  onRefresh,
  onExport,
  searchPlaceholder = 'Search records...',
  searchMatcher,
  filters = [],
  dateAccessor = (r) => r.created_at || r.timestamp || r.updated_at,
  initialSort = { key: null, direction: 'desc' },
  emptyTitle = 'No matching records',
  emptyDescription = 'Try adjusting your search or filter criteria.',
  renderMobileCard,
  pageSizeDefault = 10,
}) => {
  const [search, setSearch] = useState('');
  const [dateWindow, setDateWindow] = useState('all');
  const [sortState, setSortState] = useState(initialSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(pageSizeDefault);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    const daysNum = dateWindow !== 'all' ? Number(dateWindow) : null;
    const cutoffMs = daysNum ? nowMs - daysNum * 24 * 60 * 60 * 1000 : null;

    let result = Array.isArray(rows) ? [...rows] : [];

    if (q) {
      result = result.filter((row) => {
        if (typeof searchMatcher === 'function') return searchMatcher(row, q);
        return columns.some((col) => {
          const val = typeof col.sortValue === 'function' ? col.sortValue(row) : row[col.key];
          return String(val ?? '').toLowerCase().includes(q);
        });
      });
    }

    if (cutoffMs) {
      result = result.filter((row) => {
        const raw = dateAccessor(row);
        if (!raw) return false;
        const ts = new Date(raw).getTime();
        return !Number.isNaN(ts) && ts >= cutoffMs;
      });
    }

    if (sortState.key) {
      const col = columns.find((c) => c.key === sortState.key);
      if (col) {
        result.sort((a, b) => {
          const va = typeof col.sortValue === 'function' ? col.sortValue(a) : a[col.key];
          const vb = typeof col.sortValue === 'function' ? col.sortValue(b) : b[col.key];
          if (va === vb) return 0;
          if (va === null || va === undefined) return 1;
          if (vb === null || vb === undefined) return -1;
          const cmp =
            typeof va === 'number' && typeof vb === 'number'
              ? va - vb
              : String(va).localeCompare(String(vb), undefined, { numeric: true });
          return sortState.direction === 'asc' ? cmp : -cmp;
        });
      }
    }

    return result;
  }, [rows, search, searchMatcher, columns, dateWindow, dateAccessor, sortState]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredRows, safePage, pageSize]
  );

  const toggleSort = (col) => {
    if (!col.sortable) return;
    setSortState((prev) => ({
      key: col.key,
      direction: prev.key === col.key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  if (errorInfo) {
    return <AdminModuleError errorInfo={errorInfo} onRetry={onRetry} />;
  }

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xs overflow-hidden">
      {(title || headerActions) && (
        <div className="px-4 sm:px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white">
              {title} <span className="text-sm font-medium text-[#64748B] ml-1">({filteredRows.length})</span>
            </h2>
          </div>
          {headerActions && <div className="flex flex-wrap items-center gap-2 shrink-0">{headerActions}</div>}
        </div>
      )}

      <AdminDataToolbar
        searchValue={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder={searchPlaceholder}
        filters={filters.map((f) => ({
          ...f,
          onChange: (v) => {
            f.onChange(v);
            setPage(1);
          },
        }))}
        dateFilter={{
          value: dateWindow,
          onChange: (v) => {
            setDateWindow(v);
            setPage(1);
          },
        }}
        onRefresh={onRefresh}
        onExport={onExport ? () => onExport(filteredRows) : undefined}
        exportDisabled={filteredRows.length === 0}
      />

      {loading ? (
        <AdminSkeletonRows rows={6} />
      ) : filteredRows.length === 0 ? (
        <div className="py-12 px-4 text-center flex flex-col items-center justify-center">
          <div className="w-11 h-11 rounded-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 flex items-center justify-center text-[#64748B] mb-3">
            <Inbox size={20} />
          </div>
          <p className="agri-section-title text-[#0F172A] dark:text-white">{emptyTitle}</p>
          <p className="agri-body-text text-[#64748B] dark:text-slate-400 mt-1 max-w-sm">{emptyDescription}</p>
        </div>
      ) : (
        <>
          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] dark:bg-slate-800/50 border-b border-[#E2E8F0] dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                  {columns.map((col) => (
                    <th key={col.key} className={`px-4 py-3.5 ${col.align === 'right' ? 'text-right' : ''}`}>
                      {col.sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col)}
                          className="inline-flex items-center gap-1 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                        >
                          <span>{col.label}</span>
                          {sortState.key === col.key ? (
                            sortState.direction === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                          ) : (
                            <ArrowUpDown size={13} className="opacity-50" />
                          )}
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-sm leading-relaxed">
                {pagedRows.map((row) => (
                  <tr
                    key={rowKey(row)}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40 transition-colors duration-150"
                  >
                    {columns.map((col) => (
                      <td key={col.key} className={`px-4 py-3.5 align-middle ${col.align === 'right' ? 'text-right' : ''}`}>
                        {typeof col.render === 'function' ? col.render(row) : (row[col.key] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {pagedRows.map((row) =>
              typeof renderMobileCard === 'function' ? (
                <div key={rowKey(row)} className="p-4">
                  {renderMobileCard(row)}
                </div>
              ) : (
                <div key={rowKey(row)} className="p-4 space-y-2.5 text-sm">
                  {columns.map((col) => (
                    <div key={col.key} className="flex items-start justify-between gap-3">
                      <span className="font-medium text-xs text-[#64748B] shrink-0 pt-0.5">{col.label}</span>
                      <div className="text-right text-[#0F172A] dark:text-slate-100 break-words min-w-0">
                        {typeof col.render === 'function' ? col.render(row) : (row[col.key] ?? '—')}
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        </>
      )}

      {!loading && filteredRows.length > 0 && (
        <AdminPagination
          page={safePage}
          pageSize={pageSize}
          totalItems={filteredRows.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      )}
    </div>
  );
};

export default AdminDataTable;
