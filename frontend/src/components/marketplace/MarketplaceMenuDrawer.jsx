import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ClipboardList,
  Clock,
  Handshake,
  Heart,
  HelpCircle,
  LayoutDashboard,
  PackagePlus,
  Scale,
  Store,
  X,
} from 'lucide-react';
import { normalizeUserRole } from '../../config/navigationConfig';

const SELLER_STAFF_ROLES = new Set(['SELLER', 'NURSERY_MANAGER', 'ADMIN', 'SUPER_ADMIN']);

const MarketplaceMenuDrawer = ({
  isOpen,
  onClose,
  user,
  wishlistCount = 0,
  compareMode = false,
  compareCount = 0,
  recentlyViewedCount = 0,
  onOpenOrders,
  onOpenWishlist,
  onOpenWholesale,
  onToggleCompareMode,
  onOpenRecentlyViewed,
}) => {
  const { t } = useTranslation();
  if (!isOpen) return null;

  const role = normalizeUserRole(user?.role);
  const hasSellerAccess = SELLER_STAFF_ROLES.has(role);

  return (
    <div
      className="fixed inset-0 z-[95] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={t('mkt_menu_title', 'Marketplace Menu')}
    >
      <div className="absolute inset-0 bg-slate-950/50" onClick={onClose} />

      <div
        className="relative z-10 w-80 max-w-[90vw] bg-white dark:bg-[#0F2920] h-full border-l border-[#E5E7EB] dark:border-[#1E3B2F] shadow-2xl flex flex-col overflow-y-auto"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 1.25rem))' }}
      >
        <div className="px-5 py-4 border-b border-[#E5E7EB] dark:border-[#1E3B2F] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Store size={20} className="text-[#00875A]" />
            <h2 className="text-base font-bold text-[#111827] dark:text-white">
              {t('mkt_menu_title', 'Marketplace Menu')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close', 'Close')}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-[#133528] flex items-center justify-center text-[#64748B] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 space-y-6 flex-1">
          {/* Buyer Services */}
          <div className="space-y-1.5">
            <p className="px-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              {t('mkt_buyer_section', 'Shopping & Orders')}
            </p>

            <Link
              to="/marketplace/orders"
              onClick={onClose}
              className="flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-semibold text-[#111827] dark:text-slate-100 hover:bg-[#F8FAF8] dark:hover:bg-[#133528]"
            >
              <ClipboardList size={18} className="text-[#00875A]" />
              <span>{t('my_orders', 'My Orders')}</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                onOpenWishlist?.();
                onClose?.();
              }}
              className="w-full flex items-center justify-between gap-3 px-3 py-3 rounded-xl text-sm font-semibold text-[#111827] dark:text-slate-100 hover:bg-[#F8FAF8] dark:hover:bg-[#133528] cursor-pointer text-left"
            >
              <span className="flex items-center gap-3">
                <Heart size={18} className="text-rose-500" />
                <span>{t('wishlist', 'Wishlist')}</span>
              </span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#133528] text-[#64748B] dark:text-slate-300">
                {wishlistCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleCompareMode?.();
                onClose?.();
              }}
              className="w-full flex items-center justify-between gap-3 px-3 py-3 rounded-xl text-sm font-semibold text-[#111827] dark:text-slate-100 hover:bg-[#F8FAF8] dark:hover:bg-[#133528] cursor-pointer text-left"
            >
              <span className="flex items-center gap-3">
                <Scale size={18} className="text-[#00875A]" />
                <span>{t('mkt_compare_products', 'Compare Products')}</span>
              </span>
              <span
                className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                  compareMode ? 'bg-[#00875A] text-white' : 'bg-slate-100 dark:bg-[#133528] text-[#64748B] dark:text-slate-300'
                }`}
              >
                {compareMode ? (compareCount > 0 ? compareCount : 'ON') : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenRecentlyViewed?.();
                onClose?.();
              }}
              className="w-full flex items-center justify-between gap-3 px-3 py-3 rounded-xl text-sm font-semibold text-[#111827] dark:text-slate-100 hover:bg-[#F8FAF8] dark:hover:bg-[#133528] cursor-pointer text-left"
            >
              <span className="flex items-center gap-3">
                <Clock size={18} className="text-[#64748B]" />
                <span>{t('mkt_recently_viewed', 'Recently Viewed')}</span>
              </span>
              {recentlyViewedCount > 0 && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#133528] text-[#64748B] dark:text-slate-300">
                  {recentlyViewedCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenOrders?.();
                onClose?.();
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium text-[#64748B] hover:bg-[#F8FAF8] dark:hover:bg-[#133528] cursor-pointer text-left"
            >
              <ClipboardList size={15} />
              <span>{t('mkt_quick_order_history', 'Inline Order History View')}</span>
            </button>
          </div>

          {/* Seller & Wholesale Workspace (Role-Separated) */}
          <div className="space-y-1.5 pt-4 border-t border-[#E5E7EB] dark:border-[#1E3B2F]">
            <p className="px-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              {t('mkt_seller_section', 'Seller & Wholesale')}
            </p>

            <button
              type="button"
              onClick={() => {
                onOpenWholesale?.();
                onClose?.();
              }}
              className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-semibold text-[#111827] dark:text-slate-100 hover:bg-[#F8FAF8] dark:hover:bg-[#133528] cursor-pointer text-left"
            >
              <Handshake size={18} className="text-[#00875A]" />
              <span>{t('sell_wholesale', 'Sell Wholesale')}</span>
            </button>

            {hasSellerAccess ? (
              <>
                <Link
                  to="/seller"
                  onClick={onClose}
                  className="flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-semibold text-[#111827] dark:text-slate-100 hover:bg-[#F8FAF8] dark:hover:bg-[#133528]"
                >
                  <LayoutDashboard size={18} className="text-[#00875A]" />
                  <span>{t('mkt_seller_dashboard', 'Seller Dashboard')}</span>
                </Link>
                <Link
                  to="/seller/products"
                  onClick={onClose}
                  className="flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-semibold text-[#111827] dark:text-slate-100 hover:bg-[#F8FAF8] dark:hover:bg-[#133528]"
                >
                  <PackagePlus size={18} className="text-[#00875A]" />
                  <span>{t('mkt_sell_products', 'Sell Products')}</span>
                </Link>
              </>
            ) : (
              <Link
                to="/seller"
                onClick={onClose}
                className="flex items-center justify-between gap-2 px-3 py-3 rounded-xl text-sm font-semibold text-[#111827] dark:text-slate-100 hover:bg-[#F8FAF8] dark:hover:bg-[#133528]"
              >
                <span className="flex items-center gap-3">
                  <PackagePlus size={18} className="text-[#00875A]" />
                  <span>{t('mkt_sell_products', 'Sell Products')}</span>
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#E8F5E9] text-[#006B45]">
                  {t('mkt_kyc_badge', 'Partner')}
                </span>
              </Link>
            )}
          </div>

          {/* Support */}
          <div className="space-y-1.5 pt-4 border-t border-[#E5E7EB] dark:border-[#1E3B2F]">
            <Link
              to="/support"
              onClick={onClose}
              className="flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-semibold text-[#111827] dark:text-slate-100 hover:bg-[#F8FAF8] dark:hover:bg-[#133528]"
            >
              <HelpCircle size={18} className="text-[#64748B]" />
              <span>{t('mkt_help_support', 'Help and Support')}</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MarketplaceMenuDrawer;
