import { SlidersHorizontal, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const FilterContent = ({
  facets,
  category,
  onChangeCategory,
  brandFilter,
  onChangeBrand,
  cropFilter,
  onChangeCrop,
  minPrice,
  onChangeMinPrice,
  maxPrice,
  onChangeMaxPrice,
  minRating,
  onChangeMinRating,
  inStockOnly,
  onChangeInStock,
  organicOnly,
  onChangeOrganic,
  verifiedOnly,
  onChangeVerified,
  discountedOnly,
  onChangeDiscounted,
  onReset,
  onApply,
  showApplyButton = false,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-5">
      {/* Category */}
      {facets.categories.length > 0 && (
        <div>
          <label htmlFor="filter-cat" className="block text-xs font-bold uppercase tracking-wider text-[#64748B] mb-2">
            {t('mkt_category_label', 'Category')}
          </label>
          <select
            id="filter-cat"
            value={category}
            onChange={(e) => onChangeCategory(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-sm font-medium text-[#111827] dark:text-white outline-none focus:ring-2 focus:ring-[#00875A]"
          >
            <option value="all">{t('mkt_all_categories', 'All Categories')}</option>
            {facets.categories.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>
      )}

      {/* Price Range */}
      <div>
        <span className="block text-xs font-bold uppercase tracking-wider text-[#64748B] mb-2">
          {t('mkt_price_range', 'Price Range (₹)')}
        </span>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="filter-min-price" className="sr-only">Min Price</label>
            <input
              id="filter-min-price"
              type="number"
              min={0}
              value={minPrice}
              onChange={(e) => onChangeMinPrice(e.target.value)}
              placeholder={facets.priceMin ? `${facets.priceMin}` : 'Min ₹'}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-sm text-[#111827] dark:text-white outline-none focus:ring-2 focus:ring-[#00875A]"
            />
          </div>
          <div>
            <label htmlFor="filter-max-price" className="sr-only">Max Price</label>
            <input
              id="filter-max-price"
              type="number"
              min={0}
              value={maxPrice}
              onChange={(e) => onChangeMaxPrice(e.target.value)}
              placeholder={facets.priceMax ? `${facets.priceMax}` : 'Max ₹'}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-sm text-[#111827] dark:text-white outline-none focus:ring-2 focus:ring-[#00875A]"
            />
          </div>
        </div>
      </div>

      {/* Brand */}
      {facets.brands.length > 0 && (
        <div>
          <label htmlFor="filter-brand" className="block text-xs font-bold uppercase tracking-wider text-[#64748B] mb-2">
            {t('mkt_brand_label', 'Brand')}
          </label>
          <select
            id="filter-brand"
            value={brandFilter}
            onChange={(e) => onChangeBrand(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-sm font-medium text-[#111827] dark:text-white outline-none focus:ring-2 focus:ring-[#00875A]"
          >
            <option value="all">{t('mkt_all_brands', 'All Brands')}</option>
            {facets.brands.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </div>
      )}

      {/* Crop Type */}
      {facets.crops.length > 0 && (
        <div>
          <label htmlFor="filter-crop-sheet" className="block text-xs font-bold uppercase tracking-wider text-[#64748B] mb-2">
            {t('mkt_crop_type', 'Crop Type')}
          </label>
          <select
            id="filter-crop-sheet"
            value={cropFilter}
            onChange={(e) => onChangeCrop(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-sm font-medium text-[#111827] dark:text-white outline-none focus:ring-2 focus:ring-[#00875A]"
          >
            <option value="all">{t('mkt_all_crops', 'All Crops')}</option>
            {facets.crops.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      )}

      {/* Ratings (only if any rated product exists) */}
      {facets.hasRated && (
        <div>
          <label htmlFor="filter-rating" className="block text-xs font-bold uppercase tracking-wider text-[#64748B] mb-2">
            {t('mkt_min_rating', 'Minimum Rating')}
          </label>
          <select
            id="filter-rating"
            value={minRating}
            onChange={(e) => onChangeMinRating(Number(e.target.value))}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-sm font-medium text-[#111827] dark:text-white outline-none focus:ring-2 focus:ring-[#00875A]"
          >
            <option value={0}>{t('mkt_any_rating', 'Any Rating')}</option>
            <option value={4}>4★ &amp; Up</option>
            <option value={3}>3★ &amp; Up</option>
          </select>
        </div>
      )}

      {/* Attribute Checkboxes (strictly based on available data) */}
      <div className="space-y-3 pt-1">
        <span className="block text-xs font-bold uppercase tracking-wider text-[#64748B]">
          {t('mkt_availability_and_type', 'Availability & Attributes')}
        </span>

        <label className="flex items-center gap-3 text-sm font-medium text-[#111827] dark:text-slate-200 cursor-pointer min-h-[36px]">
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={(e) => onChangeInStock(e.target.checked)}
            className="w-4 h-4 rounded accent-[#00875A]"
          />
          <span>{t('mkt_in_stock_only', 'In Stock Only')}</span>
        </label>

        {facets.hasOrganic && (
          <label className="flex items-center gap-3 text-sm font-medium text-[#111827] dark:text-slate-200 cursor-pointer min-h-[36px]">
            <input
              type="checkbox"
              checked={organicOnly}
              onChange={(e) => onChangeOrganic(e.target.checked)}
              aria-label="Organic Inputs Only"
              className="w-4 h-4 rounded accent-[#00875A]"
            />
            <span>{t('mkt_organic_only', 'Organic Products')}</span>
          </label>
        )}

        {facets.hasVerified && (
          <label className="flex items-center gap-3 text-sm font-medium text-[#111827] dark:text-slate-200 cursor-pointer min-h-[36px]">
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(e) => onChangeVerified(e.target.checked)}
              className="w-4 h-4 rounded accent-[#00875A]"
            />
            <span>{t('mkt_verified_suppliers_only', 'Verified Suppliers Only')}</span>
          </label>
        )}

        {facets.hasDiscounts && (
          <label className="flex items-center gap-3 text-sm font-medium text-[#111827] dark:text-slate-200 cursor-pointer min-h-[36px]">
            <input
              type="checkbox"
              checked={discountedOnly}
              onChange={(e) => onChangeDiscounted(e.target.checked)}
              className="w-4 h-4 rounded accent-[#00875A]"
            />
            <span>{t('mkt_discounts_only', 'Discounted Offers')}</span>
          </label>
        )}
      </div>

      {/* Actions */}
      <div className={`flex gap-3 pt-3 border-t border-[#E5E7EB] dark:border-[#1E3B2F] ${showApplyButton ? 'sticky bottom-0 bg-white dark:bg-[#0F2920] pb-1' : ''}`}>
        <button
          type="button"
          aria-label="Reset Filters"
          onClick={onReset}
          className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] text-sm font-semibold text-[#111827] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#133528] cursor-pointer"
        >
          {t('mkt_clear_all', 'Clear All')}
        </button>
        {showApplyButton && (
          <button
            type="button"
            onClick={onApply}
            className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#00875A] hover:bg-[#006B45] text-white text-sm font-semibold cursor-pointer"
          >
            {t('mkt_apply_filters', 'Apply Filters')}
          </button>
        )}
      </div>
    </div>
  );
};

export const DesktopFilterSidebar = (props) => {
  const { t } = useTranslation();
  if (!props.isOpen) return null;

  return (
    <aside
      aria-label={t('mkt_filters_sidebar', 'Product Filters')}
      className="hidden lg:block w-64 shrink-0 bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] p-4 self-start sticky top-24"
    >
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#E5E7EB] dark:border-[#1E3B2F]">
        <div className="flex items-center gap-2 text-sm font-bold text-[#111827] dark:text-white">
          <SlidersHorizontal size={16} className="text-[#00875A]" />
          <span>{t('mkt_filters', 'Filters')}</span>
        </div>
        <button
          type="button"
          onClick={props.onClose}
          aria-label="Collapse filters"
          className="p-1.5 rounded-lg text-[#64748B] hover:bg-slate-100 dark:hover:bg-[#133528] cursor-pointer"
        >
          <X size={16} />
        </button>
      </div>
      <FilterContent {...props} showApplyButton={false} />
    </aside>
  );
};

export const MobileFilterBottomSheet = (props) => {
  const { t } = useTranslation();
  if (!props.isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[95] lg:hidden flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={t('mkt_filters', 'Filters')}
    >
      <div className="absolute inset-0 bg-slate-950/60" onClick={props.onClose} />
      <div
        className="relative z-10 w-full max-w-lg bg-white dark:bg-[#0F2920] rounded-t-3xl border-t border-[#E5E7EB] dark:border-[#1E3B2F] p-5 max-h-[85vh] overflow-y-auto shadow-2xl"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 1.25rem))' }}
      >
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#E5E7EB] dark:border-[#1E3B2F]">
          <div className="flex items-center gap-2 text-base font-bold text-[#111827] dark:text-white">
            <SlidersHorizontal size={18} className="text-[#00875A]" />
            <span>{t('mkt_filters', 'Filters')}</span>
          </div>
          <button
            type="button"
            onClick={props.onClose}
            aria-label={t('close', 'Close')}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-[#133528] flex items-center justify-center text-[#64748B] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <FilterContent {...props} showApplyButton onApply={props.onClose} />
      </div>
    </div>
  );
};
