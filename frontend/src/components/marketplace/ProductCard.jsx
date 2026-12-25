import { Eye, Heart, Minus, Plus, Scale, ShieldCheck, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SafeProductImage from './SafeProductImage';
import { computeProductPricing } from '../../utils/productUtils';

const ProductCard = ({
  item,
  inWishlist = false,
  isCompared = false,
  cartQuantity = 0,
  isBusy = false,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onUpdateCartQuantity,
  onQuickView,
}) => {
  const { t } = useTranslation();
  const pricing = computeProductPricing(item, 1, 'onetime');
  const verifiedMrpFlag = item.mrp_verified !== false;
  const originalPrice =
    verifiedMrpFlag && pricing.originalPrice > pricing.sellingPrice
      ? Math.round(pricing.originalPrice)
      : null;
  const discount = originalPrice !== null ? Math.round(pricing.discountPct || 0) : 0;
  const sellingPriceFormatted = Number(pricing.sellingPrice || 0).toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(Number(pricing.sellingPrice || 0)) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  const originalPriceFormatted =
    originalPrice !== null ? Number(originalPrice).toLocaleString('en-IN') : null;

  const stars = Number(item.average_rating || 0);
  const reviewsCount = Number(item.review_count || 0);
  const stockQty = Number(item.stock_quantity ?? 0);
  const outOfStock = stockQty <= 0;
  const packLabel = item.pack_size || item.unit || item.variants?.[0]?.label || null;
  const brandLabel = item.brand || item.seller_name || null;
  const detailUrl = `/marketplace/product/${item.id}`;

  return (
    <article
      className="bg-white dark:bg-[#0F2920] rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] hover:border-[#00875A]/40 transition-colors overflow-hidden flex flex-col h-full group"
      data-testid={`product-card-${item.id}`}
    >
      {/* Image Frame */}
      <div className="relative bg-[#F8FAF8] dark:bg-[#081611] aspect-[4/3] w-full flex items-center justify-center overflow-hidden">
        <Link
          to={detailUrl}
          onClick={() => {
            try {
              sessionStorage.setItem('dr_agri_mkt_scroll_y', String(window.scrollY || 0));
            } catch {}
          }}
          className="w-full h-full flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00875A]"
        >
          <SafeProductImage
            src={item.image_url}
            alt={item.name}
            category={item.category}
            loading="lazy"
            className={`w-full h-full object-cover transition-transform duration-300 motion-reduce:transition-none ${
              outOfStock ? 'opacity-60 grayscale-[35%]' : 'group-hover:scale-[1.03]'
            }`}
          />
        </Link>

        {/* Top-left discount & organic pills */}
        <div className="absolute top-2 left-2 flex flex-col gap-1 pointer-events-none">
          {discount > 0 && (
            <span className="bg-[#EA580C] text-white text-[11px] font-bold px-2 py-0.5 rounded-lg leading-tight">
              {discount}% {t('mkt_off_short', 'OFF')}
            </span>
          )}
          {item.is_organic && (
            <span className="bg-[#00875A] text-white text-[10px] font-semibold px-2 py-0.5 rounded-lg leading-tight">
              {t('mkt_organic_badge', 'Organic')}
            </span>
          )}
        </div>

        {/* Out of stock badge */}
        {outOfStock && (
          <div className="absolute bottom-2 left-2 bg-slate-900/80 text-white text-[11px] font-semibold px-2.5 py-1 rounded-lg">
            {t('out_of_stock', 'Out of Stock')}
          </div>
        )}

        {/* Top-right wishlist & quick view */}
        <div className="absolute top-2 right-2 flex flex-col gap-1.5">
          <button
            type="button"
            aria-label={inWishlist ? `Remove ${item.name} from wishlist` : `Save ${item.name} to wishlist`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleWishlist?.(item.id);
            }}
            className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
              inWishlist
                ? 'bg-rose-50 dark:bg-rose-950/70 border-rose-200 dark:border-rose-800 text-rose-600'
                : 'bg-white/95 dark:bg-[#13261F]/95 border-[#E5E7EB] dark:border-[#1E3B2F] text-[#64748B] hover:text-rose-500'
            }`}
          >
            <Heart size={16} fill={inWishlist ? 'currentColor' : 'none'} />
          </button>

          {onQuickView && (
            <button
              type="button"
              aria-label={`Quick view ${item.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onQuickView(item);
              }}
              className="hidden md:flex w-9 h-9 rounded-full border bg-white/95 dark:bg-[#13261F]/95 border-[#E5E7EB] dark:border-[#1E3B2F] text-[#64748B] dark:text-slate-300 hover:text-[#00875A] items-center justify-center transition-colors cursor-pointer"
            >
              <Eye size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Card Body */}
      <div className="p-3 sm:p-3.5 flex flex-col flex-1 gap-1.5">
        {/* Pack weight & Verified Seller row */}
        <div className="flex items-center justify-between gap-1.5 min-h-[20px]">
          {packLabel ? (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F8FAF8] dark:bg-[#132E24] border border-[#E5E7EB] dark:border-[#1E3B2F] text-[#64748B] dark:text-slate-300 truncate max-w-[65%]">
              {packLabel}
            </span>
          ) : (
            <span className="text-[11px] font-medium text-[#64748B] dark:text-slate-400 truncate">
              {item.category}
            </span>
          )}

          {item.seller_verified && (
            <span
              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#00875A] dark:text-[#D3F881] shrink-0"
              title={t('mkt_verified_seller', 'Verified Seller')}
            >
              <ShieldCheck size={13} className="shrink-0" />
              <span className="hidden sm:inline">{t('mkt_verified_short', 'Verified')}</span>
            </span>
          )}
        </div>

        {/* Product Name (15–16px bold, never truncated horizontally across scripts) */}
        <Link
          to={detailUrl}
          onClick={() => {
            try {
              sessionStorage.setItem('dr_agri_mkt_scroll_y', String(window.scrollY || 0));
            } catch {}
          }}
          className="font-bold text-[#111827] dark:text-white text-[15px] sm:text-base leading-snug line-clamp-2 hover:text-[#00875A] dark:hover:text-[#D3F881] transition-colors break-words"
        >
          {item.name}
        </Link>

        {/* Brand Name */}
        {brandLabel && (
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400 truncate">
            {brandLabel}
          </p>
        )}

        {/* Actual Customer Ratings */}
        <div className="flex items-center gap-1 text-xs min-h-[18px]">
          {reviewsCount > 0 ? (
            <>
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#E8F5E9] dark:bg-[#133528] text-[#006B45] dark:text-[#D3F881] font-bold text-[11px]">
                <Star size={11} className="fill-current" />
                {stars.toFixed(1)}
              </span>
              <span className="text-[11px] text-[#64748B] dark:text-slate-400">
                ({reviewsCount})
              </span>
            </>
          ) : (
            <span className="text-[11px] text-[#64748B] dark:text-slate-400">
              {t('mkt_unrated', 'Unrated')}
            </span>
          )}
        </div>

        {/* Compare toggle only when Compare Mode is enabled */}
        {onToggleCompare && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCompare(item.id);
            }}
            className={`mt-0.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition inline-flex items-center justify-center gap-1 cursor-pointer ${
              isCompared
                ? 'bg-[#00875A] text-white border-[#00875A]'
                : 'bg-[#F8FAF8] dark:bg-[#0B1B15] text-[#111827] dark:text-slate-200 border-[#E5E7EB] dark:border-[#1E3B2F] hover:border-[#00875A]'
            }`}
          >
            <Scale size={12} />
            <span>{isCompared ? t('mkt_compared', 'Compared') : t('mkt_compare', 'Compare')}</span>
          </button>
        )}

        {/* Bottom Price + Add / Quantity Stepper */}
        <div className="mt-auto pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB]/70 dark:border-[#1E3B2F]">
          <div className="min-w-0 flex flex-col">
            <span className="text-base sm:text-[17px] font-extrabold text-[#111827] dark:text-white leading-tight tabular-nums">
              ₹{sellingPriceFormatted}
            </span>
            {originalPriceFormatted && (
              <span className="text-xs text-[#64748B] dark:text-slate-400 line-through leading-tight tabular-nums">
                ₹{originalPriceFormatted}
              </span>
            )}
          </div>

          {outOfStock ? (
            <button
              type="button"
              disabled
              className="min-h-[42px] px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold cursor-not-allowed shrink-0"
            >
              {t('out_of_stock', 'Out of Stock')}
            </button>
          ) : cartQuantity > 0 && onUpdateCartQuantity ? (
            <div
              className="min-h-[42px] inline-flex items-center rounded-xl bg-[#00875A] text-white overflow-hidden shrink-0"
              role="group"
              aria-label={`Quantity controls for ${item.name}`}
            >
              <button
                type="button"
                aria-label={`Decrease quantity for ${item.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateCartQuantity(item, cartQuantity - 1);
                }}
                className="w-8 h-[42px] flex items-center justify-center hover:bg-[#006B45] transition-colors cursor-pointer"
              >
                <Minus size={14} strokeWidth={2.5} />
              </button>
              <span
                className="min-w-[20px] text-center text-sm font-bold tabular-nums px-0.5"
                data-testid={`card-qty-${item.id}`}
              >
                {cartQuantity}
              </span>
              <button
                type="button"
                disabled={cartQuantity >= stockQty}
                aria-label={`Increase quantity for ${item.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateCartQuantity(item, cartQuantity + 1);
                }}
                className="w-8 h-[42px] flex items-center justify-center hover:bg-[#006B45] transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Plus size={14} strokeWidth={2.5} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label={`Add ${item.name} to cart`}
              onClick={(e) => {
                e.stopPropagation();
                onAddToCart?.(item, 1);
              }}
              className="min-h-[42px] px-3 rounded-xl bg-[#E8F5E9] hover:bg-[#00875A] text-[#006B45] hover:text-white dark:bg-[#00875A] dark:hover:bg-[#006B45] dark:text-white border border-[#00875A]/30 text-sm font-semibold inline-flex items-center justify-center gap-1 transition-colors shrink-0 cursor-pointer"
            >
              <Plus size={16} strokeWidth={2.5} />
              <span>{t('mkt_add_short', 'Add')}</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
};

export default ProductCard;
