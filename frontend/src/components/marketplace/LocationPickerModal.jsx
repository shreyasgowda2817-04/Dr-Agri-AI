import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, MapPin, Navigation, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';

const PIN_RE = /^[1-9]\d{5}$/;

const LocationPickerModal = ({
  isOpen,
  onClose,
  savedAddresses = [],
  currentLocation = '',
  currentPincode = '',
  onApplyLocation,
}) => {
  const { t } = useTranslation();
  const [pincode, setPincode] = useState(currentPincode || '');
  const [village, setVillage] = useState(currentLocation || '');
  const [checking, setChecking] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [serviceInfo, setServiceInfo] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setPincode(currentPincode || '');
    setVillage(currentLocation || '');
    setStatusError('');
  }, [isOpen, currentPincode, currentLocation]);

  if (!isOpen) return null;

  const verifyAndApply = async (pinToVerify, labelToUse) => {
    const cleanPin = String(pinToVerify || '').replace(/\D/g, '').slice(0, 6);
    if (cleanPin && !PIN_RE.test(cleanPin)) {
      setStatusError(t('mkt_invalid_pin', 'Please enter a valid 6-digit Indian PIN code.'));
      return;
    }
    setStatusError('');
    if (!cleanPin && !String(labelToUse || '').trim()) {
      setStatusError(t('mkt_enter_loc_or_pin', 'Enter a village/city name or 6-digit PIN code.'));
      return;
    }

    if (cleanPin) {
      setChecking(true);
      try {
        const res = await api.get('/shipping/serviceability', {
          params: { pincode: cleanPin, subtotal: 0 },
        });
        setServiceInfo(res.data);
        const cleanLabel = String(labelToUse || '').trim() || `PIN ${cleanPin}`;
        onApplyLocation?.({
          label: cleanLabel,
          pincode: cleanPin,
          serviceability: res.data,
        });
        onClose?.();
      } catch (err) {
        setStatusError(
          err?.response?.data?.detail || t('mkt_pin_check_failed', 'Unable to verify PIN code right now.')
        );
      } finally {
        setChecking(false);
      }
    } else {
      onApplyLocation?.({
        label: String(labelToUse).trim(),
        pincode: '',
        serviceability: null,
      });
      onClose?.();
    }
  };

  const handleUseCurrentGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatusError(t('mkt_gps_unsupported', 'Geolocation is not supported on this browser.'));
      return;
    }
    setGeoLoading(true);
    setStatusError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const res = await api
            .get('/weather/current', { params: { lat: latitude, lon: longitude } })
            .catch(() => null);
          const resolvedName =
            res?.data?.location ||
            res?.data?.city ||
            `${latitude.toFixed(3)}, ${longitude.toFixed(3)}`;
          setVillage(resolvedName);
          onApplyLocation?.({
            label: resolvedName,
            pincode: currentPincode || '',
            coords: { lat: latitude, lng: longitude },
            serviceability: null,
          });
          onClose?.();
        } finally {
          setGeoLoading(false);
        }
      },
      () => {
        setGeoLoading(false);
        setStatusError(
          t('mkt_gps_denied', 'Location permission was declined. Enter your village or PIN code below.')
        );
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('mkt_change_delivery_loc', 'Select delivery location')}
    >
      <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-[1px]" onClick={onClose} />

      <div className="relative z-10 w-full sm:max-w-md bg-white dark:bg-[#0F2920] rounded-t-3xl sm:rounded-2xl border border-[#E5E7EB] dark:border-[#1E3B2F] shadow-xl p-5 space-y-4 max-h-[88vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] dark:border-[#1E3B2F] pb-3">
          <div className="flex items-center gap-2">
            <MapPin size={18} className="text-[#00875A]" />
            <h2 className="text-base sm:text-lg font-bold text-[#111827] dark:text-white">
              {t('mkt_select_delivery_loc', 'Select Delivery Location')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close', 'Close')}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-[#16382B] flex items-center justify-center text-[#64748B] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Use Current GPS */}
        <button
          type="button"
          onClick={handleUseCurrentGps}
          disabled={geoLoading}
          className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#E8F5E9] dark:bg-[#133528] text-[#006B45] dark:text-[#D3F881] font-semibold text-sm flex items-center justify-center gap-2 hover:brightness-95 transition cursor-pointer disabled:opacity-60"
        >
          {geoLoading ? <Loader2 size={16} className="animate-spin" /> : <Navigation size={16} />}
          <span>{t('mkt_use_current_gps', 'Use my current GPS location')}</span>
        </button>

        {/* Saved Addresses */}
        {Array.isArray(savedAddresses) && savedAddresses.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
              {t('mkt_saved_addresses', 'Saved Addresses')}
            </p>
            <div className="space-y-2 max-h-40 overflow-y-auto">
              {savedAddresses.map((addr) => {
                const display = [addr.village || addr.district, addr.pincode].filter(Boolean).join(' · ') || addr.street_address;
                return (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => verifyAndApply(addr.pincode, addr.village || addr.district || addr.label)}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] hover:border-[#00875A] bg-[#F8FAF8] dark:bg-[#0B1F17] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#111827] dark:text-white truncate">
                        {addr.label} {addr.is_default ? `(${t('default', 'Default')})` : ''}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">{display}</p>
                    </div>
                    <CheckCircle2 size={16} className="text-[#00875A] shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Manual PIN & Village form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            verifyAndApply(pincode, village);
          }}
          className="space-y-3 pt-1 border-t border-[#E5E7EB] dark:border-[#1E3B2F]"
        >
          <div>
            <label htmlFor="mkt-loc-village" className="block text-xs font-semibold text-[#64748B] mb-1">
              {t('mkt_village_or_city', 'Village / Town / City')}
            </label>
            <input
              id="mkt-loc-village"
              type="text"
              value={village}
              onChange={(e) => setVillage(e.target.value)}
              placeholder={t('mkt_village_placeholder', 'e.g. Mandya, Mysuru, Devanahalli')}
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-sm text-[#111827] dark:text-white outline-none focus:ring-2 focus:ring-[#00875A]"
            />
          </div>

          <div>
            <label htmlFor="mkt-loc-pin" className="block text-xs font-semibold text-[#64748B] mb-1">
              {t('mkt_pincode_optional', '6-Digit PIN Code (checks delivery fee & ETA)')}
            </label>
            <input
              id="mkt-loc-pin"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={t('mkt_enter_pincode', 'Enter 6-digit PIN (e.g. 560001)')}
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#1E3B2F] bg-[#F8FAF8] dark:bg-[#0B1F17] text-sm text-[#111827] dark:text-white outline-none focus:ring-2 focus:ring-[#00875A]"
            />
          </div>

          {statusError && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{statusError}</p>
          )}

          {serviceInfo && (
            <div className="p-2.5 rounded-xl bg-[#E8F5E9] dark:bg-[#133528] text-xs font-medium text-[#006B45] dark:text-[#D3F881]">
              {serviceInfo.serviceable
                ? `Serviceable (${serviceInfo.pincode}) · Delivery fee ₹${serviceInfo.delivery_fee}`
                : t('mkt_pin_not_serviceable', 'Not currently serviceable for this PIN code.')}
            </div>
          )}

          <button
            type="submit"
            disabled={checking}
            className="w-full min-h-[48px] py-3 rounded-xl bg-[#00875A] hover:bg-[#006B45] text-white font-semibold text-base transition cursor-pointer disabled:opacity-60"
          >
            {checking ? t('mkt_verifying_pin', 'Checking...') : t('mkt_apply_location', 'Save Location')}
          </button>
        </form>
      </div>
    </div>
  );
};

export default LocationPickerModal;
