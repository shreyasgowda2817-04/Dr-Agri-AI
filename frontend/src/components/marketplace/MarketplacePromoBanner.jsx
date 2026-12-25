import { Truck, Tag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

const MarketplacePromoBanner = ({
  deliveryOffer = null,
  coupons = [],
}) => {
  const { t } = useTranslation();
  const hasFreeDelivery = Boolean(
    deliveryOffer?.free_delivery_configured && Number(deliveryOffer?.free_delivery_above || 0) > 0
  );
  const freeAboveAmount = Number(deliveryOffer?.free_delivery_above || 0);
  const primaryCoupon = Array.isArray(coupons) && coupons.length > 0 ? coupons[0] : null;

  const rawDiscountVal =
    primaryCoupon?.discount_type === 'flat'
      ? Number(primaryCoupon?.discount_value || 0)
      : Number(primaryCoupon?.discount_percentage || 0);
  const showCouponLine = Boolean(primaryCoupon && rawDiscountVal > 0);

  return (
    <section
      aria-label={t('mkt_promo_banner_label', 'Marketplace delivery and offers')}
      className="relative overflow-hidden rounded-2xl bg-[#E8F5E9] dark:bg-[#102E22] border border-[#00875A]/15 dark:border-[#1E3B2F] px-3 sm:px-5 py-2.5 min-h-[64px] flex items-center justify-between gap-2.5"
    >
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 z-10">
        <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-white/90 dark:bg-[#0B1F17] border border-[#00875A]/20 flex items-center justify-center text-[#00875A] dark:text-[#D3F881] shrink-0">
          <Truck size={19} />
        </div>

        <div className="min-w-0 flex-1">
          {hasFreeDelivery ? (
            <p className="text-[13px] sm:text-[15px] font-bold text-[#111827] dark:text-white leading-snug break-words">
              {t('mkt_free_delivery_banner', {
                amount: freeAboveAmount.toLocaleString('en-IN'),
                defaultValue: `Free delivery above ₹${freeAboveAmount.toLocaleString('en-IN')}`,
              })}
            </p>
          ) : (
            <p className="text-[13px] sm:text-[15px] font-bold text-[#111827] dark:text-white leading-snug break-words">
              {t('mkt_verified_hub_banner', 'Certified agricultural inputs from verified suppliers')}
            </p>
          )}

          {showCouponLine ? (
            <p className="text-xs sm:text-[13px] font-medium text-[#006B45] dark:text-[#D3F881] flex items-start gap-1 mt-0.5 leading-snug break-words">
              <Tag size={12} className="shrink-0 text-[#EA580C] mt-0.5" />
              <span className="break-words whitespace-normal">
                {primaryCoupon.discount_type === 'flat'
                  ? `₹${rawDiscountVal.toLocaleString('en-IN')} ${t('mkt_off_short', 'OFF')}`
                  : `${rawDiscountVal}% ${t('mkt_off_short', 'OFF')}`}{' '}
                {t('mkt_at_cart_with_code', 'at cart with code')}{' '}
                <strong className="font-bold">{primaryCoupon.code}</strong>
              </span>
            </p>
          ) : (
            <p className="text-xs text-[#64748B] dark:text-slate-300 leading-snug mt-0.5 break-words whitespace-normal">
              {t('mkt_direct_hub_sub', 'Direct dispatch from verified regional hubs')}
            </p>
          )}
        </div>
      </div>

      {/* Agricultural landscape vector artwork + optional cart shortcut */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0 z-10">
        {showCouponLine && (
          <Link
            to="/marketplace/cart"
            className="hidden sm:inline-flex items-center px-3 py-1.5 rounded-xl bg-white dark:bg-[#0B1F17] border border-[#00875A]/25 text-xs font-semibold text-[#006B45] dark:text-[#D3F881] hover:bg-[#00875A] hover:text-white transition-colors"
          >
            {t('mkt_apply_in_cart', 'Use in Cart')}
          </Link>
        )}

        <svg
          aria-hidden="true"
          viewBox="0 0 140 68"
          className="hidden min-[380px]:block w-16 sm:w-28 h-11 sm:h-14 shrink-0 select-none"
          fill="none"
        >
          <circle cx="114" cy="18" r="10" fill="#FDE68A" />
          <path d="M0 52 C28 34, 62 36, 94 50 L140 42 L140 68 L0 68 Z" fill="#A7F3D0" fillOpacity="0.65" />
          <path d="M32 58 C64 40, 102 42, 140 54 L140 68 L32 68 Z" fill="#00875A" fillOpacity="0.22" />
          <path d="M0 60 Q45 48 92 60 T140 58 L140 68 L0 68 Z" fill="#00875A" fillOpacity="0.35" />
          {/* Sprouts */}
          <path d="M28 55 V46 M28 49 C24 46, 22 47, 23 50 C25 51, 27 50, 28 49 Z M28 48 C32 45, 34 46, 33 49 C31 50, 29 49, 28 48 Z" stroke="#006B45" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M56 51 V42 M56 45 C52 42, 50 43, 51 46 C53 47, 55 46, 56 45 Z M56 44 C60 41, 62 42, 61 45 C59 46, 57 45, 56 44 Z" stroke="#006B45" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M84 53 V44 M84 47 C80 44, 78 45, 79 48 C81 49, 83 48, 84 47 Z" stroke="#006B45" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </div>
    </section>
  );
};

export default MarketplacePromoBanner;
