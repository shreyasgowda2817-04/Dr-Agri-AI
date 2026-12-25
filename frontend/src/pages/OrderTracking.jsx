import { useCallback, useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  Package, Truck, CheckCircle, Clock, MapPin, ArrowLeft, AlertTriangle,
  KeyRound, Phone, Star, RotateCcw, RefreshCw
} from 'lucide-react';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { toast } from 'react-toastify';
import api from '../services/api';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const DEFAULT_TILE_URL =
  import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

const OrderTracking = () => {
  const { orderId } = useParams();
  const { token } = useSelector((state) => state.auth);
  const [trackingData, setTrackingData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isPrivateView, setIsPrivateView] = useState(false);

  const [returnModal, setReturnModal] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [ratingValue, setRatingValue] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchTracking = useCallback(async () => {
    if (!orderId) return;
    try {
      setError('');
      if (token) {
        try {
          const authRes = await api.get(`/shipping/orders/${orderId}/tracking`);
          setTrackingData(authRes.data);
          setIsPrivateView(true);
          return;
        } catch (authErr) {
          if (authErr?.response?.status === 404) throw authErr;
        }
      }
      const pubRes = await api.get(`/shipping/track/public/${orderId}`);
      setTrackingData(pubRes.data);
      setIsPrivateView(false);
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not find tracking information for this order.');
    } finally {
      setLoading(false);
    }
  }, [orderId, token]);

  useEffect(() => {
    fetchTracking();
    const onLiveEvent = (ev) => {
      const ref = ev?.detail?.order_ref;
      if (!ref || ref === orderId || ev?.detail?.type === 'PARTNER_LOCATION_UPDATED') {
        fetchTracking();
      }
    };
    window.addEventListener('dragri:delivery-event', onLiveEvent);
    return () => window.removeEventListener('dragri:delivery-event', onLiveEvent);
  }, [fetchTracking, orderId]);

  const handleCancelOrder = async () => {
    setSubmitting(true);
    try {
      await api.post(`/payments/orders/${trackingData.order_ref}/cancel`);
      toast.success('Order cancelled');
      await fetchTracking();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Cancellation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestReturn = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post(`/payments/orders/${trackingData.order_ref}/return`, { reason: returnReason });
      toast.success('Return request submitted');
      setReturnModal(false);
      setReturnReason('');
      await fetchTracking();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Return request failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRateDelivery = async () => {
    setSubmitting(true);
    try {
      await api.post(`/payments/orders/${trackingData.order_ref}/rate-delivery`, { rating: ratingValue, comment: ratingComment });
      toast.success('Thank you for rating your delivery!');
      await fetchTracking();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not submit rating');
    } finally {
      setSubmitting(false);
    }
  };

  const getIcon = (iconStr) => {
    if (iconStr === 'Order') return <Package size={18} />;
    if (iconStr === 'Truck' || iconStr === 'Transit') return <Truck size={18} />;
    if (iconStr === 'CheckCircle' || iconStr === 'Delivered') return <CheckCircle size={18} />;
    return <Clock size={18} />;
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#047857] mb-3" />
        <p className="text-gray-500 font-semibold text-sm">Loading shipment status...</p>
      </div>
    );
  }

  if (error || !trackingData) {
    return (
      <div className="max-w-xl mx-auto mt-12 p-8 bg-white rounded-2xl shadow-sm border border-rose-100 text-center">
        <AlertTriangle size={32} className="mx-auto text-rose-500 mb-3" />
        <h2 className="text-xl font-bold text-gray-900 mb-2">Tracking Not Found</h2>
        <p className="text-sm text-gray-500 mb-6">{error}</p>
        <Link to="/marketplace/orders" className="inline-flex items-center gap-2 bg-[#047857] text-white px-5 py-2.5 rounded-xl text-sm font-semibold">
          <ArrowLeft size={16} /> Back to My Orders
        </Link>
      </div>
    );
  }

  const liveLoc = trackingData.live_location;
  const dest = trackingData.destination;
  const showMap = Boolean(
    isPrivateView &&
    trackingData.live_tracking_active &&
    ((liveLoc && typeof liveLoc.lat === 'number') || (dest?.has_coordinates && typeof dest?.lat === 'number'))
  );
  const mapCenter = liveLoc ? [liveLoc.lat, liveLoc.lng] : (dest?.has_coordinates ? [dest.lat, dest.lng] : null);

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Link to="/marketplace/orders" className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-100 dark:hover:bg-slate-800 rounded-xl text-gray-600 dark:text-slate-300 transition">
            <ArrowLeft size={20} />
          </Link>
          <div>
            <h1 className="text-[20px] sm:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Order Tracking</h1>
            <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider mt-0.5">Ref: {trackingData.order_ref}</p>
          </div>
        </div>
        <button type="button" onClick={fetchTracking} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-200 text-sm font-medium cursor-pointer">
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {/* Secure Owner-Only Delivery OTP Card */}
      {isPrivateView && trackingData.delivery_otp?.code && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <KeyRound size={24} className="text-[#047857] dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-[#0F172A] dark:text-white">Share this Delivery OTP upon arrival</p>
              <p className="text-xs text-gray-600 dark:text-slate-300 mt-0.5">
                Only give this code to the assigned delivery partner once you receive your order. Expires {trackingData.delivery_otp.expires_at ? new Date(trackingData.delivery_otp.expires_at).toLocaleTimeString() : 'soon'}.
              </p>
            </div>
          </div>
          <span className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border-2 border-[#047857] dark:border-emerald-500 text-2xl font-bold tracking-[0.25em] text-[#047857] dark:text-emerald-300">
            {trackingData.delivery_otp.code}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Live Tracking Map (strictly while Picked Up / Out for Delivery!) */}
          {showMap && mapCenter && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 overflow-hidden shadow-xs">
              <div className="px-4 py-3 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                  <Truck size={15} className="text-[#047857] dark:text-emerald-400" /> Live Delivery Map
                </span>
                <span className="text-gray-500 dark:text-slate-400">
                  {liveLoc
                    ? `${liveLoc.is_stale ? 'Last known' : 'Updated'} ${new Date(liveLoc.last_updated).toLocaleTimeString()}`
                    : 'Waiting for partner GPS signal'}
                </span>
              </div>
              <div className="h-72">
                <MapContainer center={mapCenter} zoom={13} style={{ height: '100%', width: '100%' }}>
                  <TileLayer url={DEFAULT_TILE_URL} attribution="&copy; OpenStreetMap" />
                  {liveLoc && (
                    <Marker position={[liveLoc.lat, liveLoc.lng]}>
                      <Popup><p className="font-semibold text-xs">Delivery Partner {liveLoc.is_stale ? '(stale)' : '(live)'}</p></Popup>
                    </Marker>
                  )}
                  {dest?.has_coordinates && (
                    <Marker position={[dest.lat, dest.lng]}>
                      <Popup><p className="font-semibold text-xs">Delivery Destination</p></Popup>
                    </Marker>
                  )}
                </MapContainer>
              </div>
            </div>
          )}

          {/* Timeline */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-gray-200 dark:border-slate-800 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
              <h2 className="text-base font-bold text-gray-900 dark:text-white">Order Timeline</h2>
              <div className="flex flex-wrap gap-2">
                <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-[#047857] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  {trackingData.delivery_status || trackingData.current_status}
                </span>
                {isPrivateView && trackingData.payment_status && (
                  <span className="px-3 py-1 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 uppercase">
                    Payment: {trackingData.payment_status}
                  </span>
                )}
              </div>
            </div>

            <div className="relative pl-5 border-l-2 border-gray-100 dark:border-slate-800 ml-3 space-y-6">
              {(trackingData.timeline || []).map((event, idx) => (
                <div key={idx} className={`relative ${event.completed ? 'opacity-100' : 'opacity-45'}`}>
                  <div className={`absolute -left-[33px] p-1.5 rounded-full border-2 border-white dark:border-slate-900 ${event.completed ? 'bg-[#047857] text-white' : 'bg-gray-200 dark:bg-slate-800 text-gray-400'}`}>
                    {getIcon(event.icon)}
                  </div>
                  <div className="pl-3">
                    <h3 className="font-bold text-gray-900 dark:text-white text-sm">{event.title}</h3>
                    <p className="text-gray-600 dark:text-slate-400 text-xs mt-0.5">{event.description}</p>
                    {event.timestamp && (
                      <p className="text-xs text-gray-400 dark:text-slate-500 mt-1">{new Date(event.timestamp).toLocaleString()}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Delivery Rating after completion */}
          {isPrivateView && (trackingData.delivery_status === 'Delivered') && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-gray-200 dark:border-slate-800 shadow-xs space-y-3">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">Rate Your Delivery Experience</h3>
              {trackingData.delivery_rating ? (
                <p className="text-sm text-[#047857] dark:text-emerald-300 font-semibold flex items-center gap-1.5">
                  <Star size={16} className="fill-amber-400 text-amber-400" /> Rated {trackingData.delivery_rating} / 5 stars. Thank you!
                </p>
              ) : (
                <>
                  <div className="flex gap-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" onClick={() => setRatingValue(n)} className="cursor-pointer">
                        <Star size={24} className={n <= ratingValue ? 'fill-amber-400 text-amber-400' : 'text-gray-300 dark:text-slate-600'} />
                      </button>
                    ))}
                  </div>
                  <input value={ratingComment} onChange={(e) => setRatingComment(e.target.value)} placeholder="Optional delivery feedback..." className="w-full px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-white" />
                  <button type="button" disabled={submitting} onClick={handleRateDelivery} className="px-4 py-2 rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer">
                    Submit Rating
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Order Details, Partner, Actions */}
        <div className="space-y-4">
          {trackingData.partner && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-gray-200 dark:border-slate-800 space-y-2">
              <h3 className="text-xs font-bold text-gray-400 dark:text-slate-500 uppercase tracking-wider">Assigned Delivery Partner</h3>
              <p className="text-sm font-bold text-gray-900 dark:text-white">{trackingData.partner.name}</p>
              <p className="text-xs text-gray-600 dark:text-slate-400">{trackingData.partner.vehicle_type} {trackingData.partner.vehicle_number ? `• ${trackingData.partner.vehicle_number}` : ''}</p>
              {trackingData.partner.phone && (
                <a href={`tel:${trackingData.partner.phone}`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#047857] dark:text-emerald-400 hover:underline">
                  <Phone size={13} /> {trackingData.partner.phone}
                </a>
              )}
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-gray-200 dark:border-slate-800 space-y-2">
            <h3 className="text-xs font-bold text-gray-400 dark:text-slate-500 uppercase tracking-wider">Delivery Summary</h3>
            <p className="text-sm font-bold text-gray-900 dark:text-white">
              {trackingData.estimated_delivery ? `Est. ${new Date(trackingData.estimated_delivery).toLocaleDateString()}` : 'Pending schedule'}
            </p>
            {isPrivateView && trackingData.shipping_address && (
              <p className="text-xs text-gray-600 dark:text-slate-400 flex items-start gap-1.5"><MapPin size={14} className="text-[#047857] dark:text-emerald-400 shrink-0 mt-0.5" /> {trackingData.shipping_address}</p>
            )}
            <p className="text-sm font-bold text-gray-900 dark:text-white pt-2 border-t border-gray-100 dark:border-slate-800">Total: ₹{Number(trackingData.total || 0).toFixed(2)}</p>
          </div>

          {isPrivateView && (trackingData.can_cancel || trackingData.can_return) && (
            <div className="space-y-2">
              {trackingData.can_cancel && (
                <button type="button" disabled={submitting} onClick={handleCancelOrder} className="w-full py-2.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-sm font-semibold cursor-pointer">
                  Cancel Order
                </button>
              )}
              {trackingData.can_return && (
                <button type="button" onClick={() => setReturnModal(true)} className="w-full py-2.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                  <RotateCcw size={15} /> Request Return
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {returnModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleRequestReturn} className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-base font-bold text-gray-900 dark:text-white">Request Return — {trackingData.order_ref}</h3>
            <textarea required rows={3} value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="Describe why you are returning this order..." className="w-full px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-white" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setReturnModal(false)} className="flex-1 py-2 rounded-lg border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-300 text-sm cursor-pointer">Cancel</button>
              <button type="submit" disabled={submitting} className="flex-1 py-2 rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer">Submit Return</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default OrderTracking;
