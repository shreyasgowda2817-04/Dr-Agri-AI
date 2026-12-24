import { Eye, Heart, Scale, ShieldCheck, ShoppingCart, Star, Truck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SafeProductImage from './SafeProductImage';
import { computeProductPricing } from '../../utils/productUtils';

const ProductCard = ({
  item,
  inWishlist = false,
  isCompared = false,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onQuickView,
  pinEstimate = null,
}) => {
  const { t } = useTranslation();
  const pricing = computeProductPricing(item, 1, 'onetime');
  const discount = pricing.discountPct;
  const originalPrice =
    pricing.originalPrice > pricing.sellingPrice ? pricing.originalPrice.toFixed(2) : null;
  const stars = Number(item.average_rating || 0);
  const reviewsCount = Number(item.review_count || 0);
  const stockQty = Number(item.stock_quantity ?? 0);
  const packLabel = item.pack_size || item.unit || item.variants?.[0]?.label || null;
  const brandLabel = item.brand || item.seller_name || 'Dr Agri Catalog Partner';
  const detailUrl = `/marketplace/product/${item.id}`;

  return (
    <div className="bg-white dark:bg-[#11261E] rounded-2xl border border-slate-200/80 dark:border-[#1E3B2F] shadow-xs hover:shadow-md overflow-hidden flex flex-col group transition-all">
      {/* Image Container */}
      <div className="relative bg-[#F8FAFC] dark:bg-[#0B1B15] h-44 sm:h-48 flex items-center justify-center overflow-hidden">
        <Link to={detailUrl} className="w-full h-full flex items-center justify-center">
          <SafeProductImage
            src={item.image_url}
            alt={item.name}
            category={item.category}
            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
          />
        </Link>

        {/* Discount & Organic badges (strictly factual) */}
        <div className="absolute top-2.5 left-2.5 flex flex-col gap-1">
          {discount > 0 && (
            <span className="bg-rose-600 text-white text-[11px] font-bold px-2 py-0.5 rounded-lg shadow-xs">
              -{discount}%
            </span>
          )}
          {item.is_organic && (
            <span className="bg-emerald-700 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg shadow-xs">
              {t('mkt_organic_badge', 'Organic')}
            </span>
          )}
        </div>

        {/* Wishlist + Quick View actions */}
        <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5">
          <button
            type="button"
            aria-label={inWishlist ? `Remove ${item.name} from wishlist` : `Save ${item.name} to wishlist`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleWishlist?.(item.id);
            }}
            className={`p-2 rounded-full shadow-xs border transition cursor-pointer ${
              inWishlist
                ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 text-rose-600'
                : 'bg-white/90 dark:bg-[#13261F]/90 border-slate-200 dark:border-[#1E3B2F] text-slate-400 hover:text-rose-500'
            }`}
          >
            <Heart size={14} fill={inWishlist ? 'currentColor' : 'none'} />
          </button>
          {onQuickView && (
            <button
              type="button"
              aria-label={`Quick view ${item.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onQuickView(item);
              }}
              className="p-2 rounded-full shadow-xs border bg-white/90 dark:bg-[#13261F]/90 border-slate-200 dark:border-[#1E3B2F] text-slate-500 dark:text-slate-300 hover:text-[#047857] transition cursor-pointer"
            >
              <Eye size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Card Body */}
      <div className="p-4 flex flex-col flex-1 gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-[#047857] dark:text-[#D3F881] uppercase tracking-wide truncate">
            {item.category}
          </span>
          {packLabel && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#1E3B2F] text-slate-600 dark:text-slate-300 shrink-0">
              {packLabel}
            </span>
          )}
        </div>

        <Link
          to={detailUrl}
          className="font-bold text-slate-900 dark:text-white text-sm sm:text-base leading-snug line-clamp-2 hover:text-[#047857] dark:hover:text-[#D3F881] transition"
        >
          {item.name}
        </Link>

        {/* Brand & Seller */}
        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate">
          {item.seller_verified && <ShieldCheck size={12} className="text-[#047857] dark:text-[#D3F881] shrink-0" />}
          <span className="truncate">{brandLabel}</span>
        </div>

        {/* Genuine Rating */}
        <div className="flex items-center gap-1.5 text-xs">
          {reviewsCount > 0 ? (
            <>
              <div className="flex items-center">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    size={12}
                    className={
                      s <= Math.round(stars)
                        ? 'text-amber-400 fill-amber-400'
                        : 'text-slate-200 dark:text-slate-700 fill-slate-200 dark:fill-slate-700'
                    }
                  />
                ))}
              </div>
              <span className="font-bold text-slate-700 dark:text-slate-200">{stars.toFixed(1)}</span>
              <span className="text-slate-400">({reviewsCount})</span>
            </>
          ) : (
            <span className="text-slate-400 font-medium">{t('mkt_unrated', 'Unrated')}</span>
          )}
        </div>

        {/* Delivery Serviceability Estimate when PIN checked */}
        {pinEstimate && (
          <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
            <Truck size={12} className="shrink-0" />
            <span className="truncate">{pinEstimate}</span>
          </div>
        )}

        <div className="mt-auto pt-2 space-y-2.5">
          {/* Price & MRP */}
          <div className="flex items-baseline gap-2">
            <span className="font-extrabold text-lg text-slate-900 dark:text-white">
              ₹{pricing.sellingPrice.toFixed(2)}
            </span>
            {originalPrice && (
              <span className="text-xs text-slate-400 line-through">₹{originalPrice}</span>
            )}
          </div>

          {/* Stock & Compare */}
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                stockQty > 0
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
              }`}
            >
              {stockQty > 0 ? `${stockQty} ${t('mkt_in_stock_short', 'in stock')}` : t('out_of_stock', 'Out of stock')}
            </span>

            {onToggleCompare && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCompare(item.id);
                }}
                className={`text-[11px] font-semibold px-2 py-1 rounded-lg border transition inline-flex items-center gap-1 cursor-pointer ${
                  isCompared
                    ? 'bg-[#047857] text-white border-[#047857]'
                    : 'bg-slate-50 dark:bg-[#0B1B15] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#1E3B2F] hover:border-[#047857]'
                }`}
              >
                <Scale size={11} />
                {isCompared ? 'Compared' : 'Compare'}
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={stockQty <= 0}
            onClick={(e) => {
              e.stopPropagation();
              onAddToCart?.(item, 1);
            }}
            className={`w-full py-2.5 px-3 rounded-xl text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
              stockQty > 0
                ? 'bg-[#047857] hover:bg-[#065f46] text-white shadow-xs'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            <ShoppingCart size={15} />
            <span>{stockQty > 0 ? t('add_to_cart', 'Add to Cart') : t('out_of_stock', 'Out of Stock')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ProductCard;
