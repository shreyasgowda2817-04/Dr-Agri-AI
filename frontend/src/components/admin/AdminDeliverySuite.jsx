import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock, RefreshCw, Save, ShieldCheck, Sparkles, UserPlus, X, Eye
} from 'lucide-react';
import { toast } from 'react-toastify';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import api from '../../services/api';
import { exportRowsToCsv, parseAdminApiError } from '../../utils/adminHelpers';
import { AdminModuleError, AdminSkeletonRows } from './AdminSharedUI';
import AdminDetailDrawer from './AdminDetailDrawer';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const DEFAULT_TILE_URL =
  import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const DEFAULT_MAP_CENTER = [12.9716, 77.5946];

const FitFleetBounds = ({ points }) => {
  const map = useMap();
  useEffect(() => {
    try {
      if (points.length > 1) {
        map.fitBounds(points, { padding: [40, 40], maxZoom: 13 });
      } else if (points.length === 1) {
        map.setView(points[0], 13);
      }
    } catch {}
  }, [map, points]);
  return null;
};

const statusBadgeClass = (st) => {
  const s = String(st || '').toLowerCase();
  if (s === 'delivered' || s === 'returned' || s === 'settled' || s === 'refunded')
    return 'bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
  if (s === 'delivery failed' || s === 'cancelled' || s === 'rejected')
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
  if (s === 'out for delivery' || s === 'picked up' || s === 'in_transit' || s === 'return in transit')
    return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
  if (s === 'assigned' || s === 'accepted' || s === 'rescheduled')
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
  return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
};

/**
 * Unified Admin Delivery Management Suite backed exclusively by /api/v1/admin/delivery/*.
 * Preserves Farmer Dashboard typography (DM Sans via .agri-* classes) and green/white SaaS palette.
 */
const AdminDeliverySuite = ({ mode, onNavigateTab }) => {
  const [loading, setLoading] = useState(true);
  const [errorInfo, setErrorInfo] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Module datasets
  const [metrics, setMetrics] = useState(null);
  const [orders, setOrders] = useState([]);
  const [partners, setPartners] = useState([]);
  const [vehicleTypes, setVehicleTypes] = useState(['Bike', 'Scooter', 'Three-Wheeler', 'Mini Truck', 'Pickup Van', 'Tempo']);
  const [tracking, setTracking] = useState({ hub: null, partners: [], active_stops: [] });
  const [failedOrders, setFailedOrders] = useState([]);
  const [returnsList, setReturnsList] = useState([]);
  const [earningsData, setEarningsData] = useState({ earnings: [], summary: {} });
  const [reports, setReports] = useState(null);
  const [settingsForm, setSettingsForm] = useState(null);

  // Drawers / Modals
  const [assignOrder, setAssignOrder] = useState(null);
  const [eligiblePartners, setEligiblePartners] = useState([]);
  const [eligibleBlocker, setEligibleBlocker] = useState(null);
  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [expectedDateInput, setExpectedDateInput] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [busy, setBusy] = useState(false);

  const [historyOrder, setHistoryOrder] = useState(null);
  const [historyPayload, setHistoryPayload] = useState({ history: [], attempts: [], assignments: [] });

  const [rescheduleOrder, setRescheduleOrder] = useState(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');

  const [showAddPartner, setShowAddPartner] = useState(false);
  const [newPartner, setNewPartner] = useState({
    name: '', email: '', password: '', phone: '', vehicle_type: 'Bike', vehicle_number: '', service_areas: '', max_capacity: 8, is_verified: false,
  });
  const [editPartner, setEditPartner] = useState(null);
  const [returnAssignTarget, setReturnAssignTarget] = useState(null);
  const [returnDriverId, setReturnDriverId] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorInfo(null);
    try {
      if (mode === 'delivery-dashboard') {
        const [mRes, oRes] = await Promise.all([
          api.get('/admin/delivery/metrics'),
          api.get('/admin/delivery/orders?unassigned=true'),
        ]);
        setMetrics(mRes.data);
        setOrders(oRes.data?.orders || []);
      } else if (mode === 'unassigned-orders') {
        const res = await api.get('/admin/delivery/orders?unassigned=true');
        setOrders(res.data?.orders || []);
      } else if (mode === 'delivery-assignments' || mode === 'active-deliveries' || mode === 'completed-deliveries') {
        const qs = mode === 'active-deliveries' ? '?status=active' : mode === 'completed-deliveries' ? '?status=completed' : '';
        const res = await api.get(`/admin/delivery/orders${qs}`);
        setOrders(res.data?.orders || []);
      } else if (mode === 'delivery-partners') {
        const res = await api.get('/admin/delivery/partners');
        setPartners(res.data?.partners || []);
        if (Array.isArray(res.data?.vehicle_types)) setVehicleTypes(res.data.vehicle_types);
      } else if (mode === 'live-tracking') {
        const res = await api.get('/admin/delivery/live-tracking');
        setTracking(res.data || { hub: null, partners: [], active_stops: [] });
      } else if (mode === 'failed-deliveries') {
        const res = await api.get('/admin/delivery/failed');
        setFailedOrders(res.data?.orders || []);
      } else if (mode === 'delivery-returns') {
        const [rRes, pRes] = await Promise.all([
          api.get('/admin/delivery/returns'),
          api.get('/admin/delivery/partners').catch(() => ({ data: { partners: [] } })),
        ]);
        setReturnsList(rRes.data?.returns || []);
        setPartners(pRes.data?.partners || []);
      } else if (mode === 'partner-earnings') {
        const res = await api.get('/admin/delivery/earnings');
        setEarningsData(res.data || { earnings: [], summary: {} });
      } else if (mode === 'delivery-reports') {
        const res = await api.get('/admin/delivery/reports');
        setReports(res.data || null);
      } else if (mode === 'delivery-settings') {
        const res = await api.get('/admin/delivery/settings');
        setSettingsForm(res.data || null);
      }
    } catch (err) {
      setErrorInfo(parseAdminApiError(err, mode.replace(/-/g, ' ')));
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    loadData();
    const onLiveEvent = () => {
      loadData();
    };
    window.addEventListener('dragri:delivery-event', onLiveEvent);
    return () => window.removeEventListener('dragri:delivery-event', onLiveEvent);
  }, [loadData]);

  const openAssignDrawer = async (order) => {
    setAssignOrder(order);
    setSelectedDriverId(order.driver_id || '');
    setExpectedDateInput(order.expected_delivery ? order.expected_delivery.slice(0, 10) : '');
    setAssignReason('');
    setEligiblePartners([]);
    setEligibleBlocker(null);
    try {
      const res = await api.get(`/admin/delivery/eligible-partners/${order.order_id}`);
      setEligiblePartners(res.data?.partners || []);
      setEligibleBlocker(res.data?.dispatch_blocker_message || null);
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to load eligible delivery partners');
    }
  };

  const confirmManualAssign = async () => {
    if (!assignOrder || !selectedDriverId) return;
    setBusy(true);
    try {
      await api.post(`/admin/delivery/orders/${assignOrder.order_id}/assign`, {
        driver_id: selectedDriverId,
        expected_delivery: expectedDateInput ? new Date(expectedDateInput).toISOString() : undefined,
        reason: assignReason || undefined,
      });
      toast.success(`Assigned ${assignOrder.order_ref} successfully`);
      setAssignOrder(null);
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Assignment failed');
    } finally {
      setBusy(false);
    }
  };

  const handleAutoAssign = async (order) => {
    setBusy(true);
    try {
      const res = await api.post(`/admin/delivery/orders/${order.order_id}/auto-assign`);
      if (res.data?.assigned) {
        toast.success(`Auto-offered ${order.order_ref} to ${res.data.partner?.name}`);
      } else {
        toast.warning(res.data?.reason || 'No eligible online partner available; kept in unassigned queue.');
      }
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Auto-assignment failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExpireOffers = async () => {
    setBusy(true);
    try {
      const res = await api.post('/admin/delivery/expire-offers');
      toast.success(`Checked timed-out offers: ${res.data?.expired ?? 0} expired`);
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to check expired offers');
    } finally {
      setBusy(false);
    }
  };

  const handleTransition = async (order, nextStatus) => {
    setBusy(true);
    try {
      await api.patch(`/admin/delivery/orders/${order.order_id}/transition`, {
        status: nextStatus,
        reason: `Updated via Admin Delivery Management to ${nextStatus}`,
      });
      toast.success(`${order.order_ref} → ${nextStatus}`);
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Status transition not allowed');
    } finally {
      setBusy(false);
    }
  };

  const openHistoryDrawer = async (order) => {
    setHistoryOrder(order);
    setHistoryPayload({ history: [], attempts: [], assignments: [] });
    try {
      const res = await api.get(`/admin/delivery/orders/${order.order_id}/history`);
      setHistoryPayload(res.data || { history: [], attempts: [], assignments: [] });
    } catch {
      toast.error('Failed to load order history');
    }
  };

  const handleRescheduleSubmit = async (e) => {
    e.preventDefault();
    if (!rescheduleOrder || !rescheduleDate) return;
    setBusy(true);
    try {
      await api.post(`/admin/delivery/orders/${rescheduleOrder.order_id}/reschedule`, {
        expected_delivery: new Date(rescheduleDate).toISOString(),
        reason: rescheduleReason || 'Rescheduled by administrator',
      });
      toast.success(`Rescheduled ${rescheduleOrder.order_ref}`);
      setRescheduleOrder(null);
      setRescheduleReason('');
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Reschedule failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePartner = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/admin/delivery/partners', {
        ...newPartner,
        service_areas: newPartner.service_areas.split(',').map((s) => s.trim()).filter(Boolean),
        max_capacity: Number(newPartner.max_capacity) || 8,
      });
      toast.success('Delivery partner account created');
      setShowAddPartner(false);
      setNewPartner({ name: '', email: '', password: '', phone: '', vehicle_type: 'Bike', vehicle_number: '', service_areas: '', max_capacity: 8, is_verified: false });
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to create partner');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePartnerEdit = async (e) => {
    e.preventDefault();
    if (!editPartner) return;
    setBusy(true);
    try {
      await api.patch(`/admin/delivery/partners/${editPartner.user_id}`, {
        name: editPartner.name,
        phone: editPartner.phone,
        vehicle_type: editPartner.vehicle_type,
        vehicle_number: editPartner.vehicle_number,
        max_capacity: Number(editPartner.max_capacity) || 8,
        service_areas: Array.isArray(editPartner.service_areas)
          ? editPartner.service_areas
          : String(editPartner.service_areas || '').split(',').map((s) => s.trim()).filter(Boolean),
      });
      toast.success('Partner profile updated');
      setEditPartner(null);
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyPartner = async (p, nextVerified) => {
    try {
      await api.patch(`/admin/delivery/partners/${p.user_id}/verify`, { is_verified: nextVerified });
      toast.success(`${p.name} ${nextVerified ? 'verified' : 'unverified'}`);
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Verification update failed');
    }
  };

  const handleSuspendPartner = async (p, suspend) => {
    try {
      await api.patch(`/admin/delivery/partners/${p.user_id}/status`, { is_suspended: suspend, reason: suspend ? 'Suspended by admin' : 'Reactivated by admin' });
      toast.success(`${p.name} ${suspend ? 'suspended' : 'activated'}`);
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Status update failed');
    }
  };

  const handleReturnAction = async (ret, action, driverId = null) => {
    setBusy(true);
    try {
      await api.post(`/admin/delivery/returns/${ret.id}/action`, { action, driver_id: driverId || undefined });
      toast.success(`Return updated (${action})`);
      setReturnAssignTarget(null);
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Return action failed');
    } finally {
      setBusy(false);
    }
  };

  const handleReconcileCod = async (earningId) => {
    try {
      await api.patch(`/admin/delivery/earnings/${earningId}/reconcile`);
      toast.success('COD cash reconciled and settled');
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Reconciliation failed');
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!settingsForm) return;
    setBusy(true);
    try {
      const payload = {
        ...settingsForm,
        pickup_lat: settingsForm.pickup_lat === '' || settingsForm.pickup_lat === null ? undefined : Number(settingsForm.pickup_lat),
        pickup_lng: settingsForm.pickup_lng === '' || settingsForm.pickup_lng === null ? undefined : Number(settingsForm.pickup_lng),
        offer_timeout_seconds: Number(settingsForm.offer_timeout_seconds),
        otp_ttl_minutes: Number(settingsForm.otp_ttl_minutes),
        otp_max_attempts: Number(settingsForm.otp_max_attempts),
        base_delivery_fee: Number(settingsForm.base_delivery_fee),
        per_km_fee: Number(settingsForm.per_km_fee),
        free_delivery_threshold: Number(settingsForm.free_delivery_threshold),
        partner_commission_base: Number(settingsForm.partner_commission_base),
        partner_per_km_bonus: Number(settingsForm.partner_per_km_bonus),
        default_partner_capacity: Number(settingsForm.default_partner_capacity),
        return_window_days: Number(settingsForm.return_window_days),
        stale_location_seconds: Number(settingsForm.stale_location_seconds),
      };
      const res = await api.put('/admin/delivery/settings', payload);
      setSettingsForm(res.data);
      toast.success('Delivery settings saved');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to save settings');
    } finally {
      setBusy(false);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && String(o.delivery_status).toLowerCase() !== statusFilter.toLowerCase()) return false;
      if (!q) return true;
      return (
        String(o.order_ref || '').toLowerCase().includes(q) ||
        String(o.customer_name || '').toLowerCase().includes(q) ||
        String(o.shipping_address || '').toLowerCase().includes(q) ||
        String(o.driver_name || '').toLowerCase().includes(q)
      );
    });
  }, [orders, search, statusFilter]);

  const fleetPoints = useMemo(() => {
    const pts = [];
    if (tracking?.hub?.has_location) pts.push([tracking.hub.lat, tracking.hub.lng]);
    (tracking?.partners || []).forEach((p) => { if (p.has_location) pts.push([p.lat, p.lng]); });
    (tracking?.active_stops || []).forEach((s) => { if (s.has_coordinates) pts.push([s.lat, s.lng]); });
    return pts;
  }, [tracking]);

  if (!loading && errorInfo) {
    return <AdminModuleError errorInfo={errorInfo} onRetry={loadData} />;
  }

  // Shared modals rendered at bottom
  const renderOverlays = () => (
    <>
      {/* Manual Assignment Selection Drawer */}
      <AdminDetailDrawer
        open={Boolean(assignOrder)}
        onClose={() => setAssignOrder(null)}
        title={`Assign Delivery — ${assignOrder?.order_ref || ''}`}
        subtitle={assignOrder ? `${assignOrder.customer_name} • ${assignOrder.shipping_address}` : ''}
      >
        {assignOrder && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700 text-sm space-y-1">
              <p className="font-semibold text-[#0F172A] dark:text-white">
                {assignOrder.items_count} item(s) • ₹{Number(assignOrder.total_amount || 0).toFixed(2)} ({assignOrder.payment_method.toUpperCase()})
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                {assignOrder.has_coordinates ? `Verified GPS: ${assignOrder.lat}, ${assignOrder.lng}` : 'Location unavailable — no GPS pin stored on order'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#64748B] mb-1">Expected Delivery Date</label>
                <input
                  type="date"
                  value={expectedDateInput}
                  onChange={(e) => setExpectedDateInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white dark:[color-scheme:dark]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#64748B] mb-1">Assignment Note</label>
                <input
                  type="text"
                  value={assignReason}
                  onChange={(e) => setAssignReason(e.target.value)}
                  placeholder="Priority / route note..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white dark:[color-scheme:dark]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="agri-section-title text-[#0F172A] dark:text-white">Eligible Delivery Partners</h3>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAutoAssign(assignOrder).then(() => setAssignOrder(null))}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#047857] hover:underline cursor-pointer"
                >
                  <Sparkles size={13} /> Auto-Assign Best
                </button>
              </div>
              {eligibleBlocker && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-800 dark:text-amber-300">
                  Auto-dispatch blocker: {eligibleBlocker}
                </div>
              )}
              {eligiblePartners.length === 0 ? (
                <p className="text-sm text-[#64748B] py-4">No delivery partners found. Create one in Delivery Partners.</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {eligiblePartners.map((p) => (
                    <button
                      key={p.user_id}
                      type="button"
                      onClick={() => setSelectedDriverId(p.user_id)}
                      className={`w-full text-left p-3.5 rounded-xl border transition cursor-pointer ${
                        selectedDriverId === p.user_id
                          ? 'border-[#047857] bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#047857]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-[#0F172A] dark:text-white">{p.name}</span>
                        <div className="flex items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${p.is_online ? 'bg-emerald-50 text-[#047857] border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                            {p.is_online ? 'Online' : 'Offline'}
                          </span>
                          {p.is_verified && <ShieldCheck size={15} className="text-[#047857]" title="Verified" />}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-[#64748B] dark:text-slate-400 mt-2">
                        <span>Vehicle: <strong className="text-[#0F172A] dark:text-slate-200">{p.vehicle_type}</strong></span>
                        <span>Distance: <strong className="text-[#0F172A] dark:text-slate-200">{p.distance_km !== null ? `${p.distance_km} km` : 'Unavailable'}</strong></span>
                        <span>Workload: <strong className="text-[#0F172A] dark:text-slate-200">{p.current_workload}/{p.max_capacity}</strong> ({p.remaining_capacity} left)</span>
                        <span>Area: <strong className="text-[#0F172A] dark:text-slate-200">{p.service_areas?.length ? p.service_areas.join(', ') : 'All'}</strong></span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!selectedDriverId || busy}
              onClick={confirmManualAssign}
              className="w-full py-2.5 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Assigning...' : 'Confirm Assignment'}
            </button>
          </div>
        )}
      </AdminDetailDrawer>

      {/* Order History & Attempts Drawer */}
      <AdminDetailDrawer
        open={Boolean(historyOrder)}
        onClose={() => setHistoryOrder(null)}
        title={`Timeline & Attempts — ${historyOrder?.order_ref || ''}`}
        subtitle={historyOrder?.delivery_status || ''}
      >
        <div className="space-y-5 text-sm">
          <div>
            <h3 className="agri-section-title text-[#0F172A] dark:text-white mb-2">Status Timeline</h3>
            {historyPayload.history.length === 0 ? (
              <p className="text-[#64748B]">No status transitions recorded yet.</p>
            ) : (
              <div className="space-y-2.5 border-l-2 border-[#047857]/30 pl-3">
                {historyPayload.history.map((h) => (
                  <div key={h.id}>
                    <p className="font-semibold text-[#0F172A] dark:text-white">
                      {h.from_status ? `${h.from_status} → ` : ''}{h.to_status}
                    </p>
                    <p className="text-xs text-[#64748B]">{h.actor_role} • {h.timestamp ? new Date(h.timestamp).toLocaleString() : ''}</p>
                    {h.reason && <p className="text-xs text-[#475569] dark:text-slate-300">{h.reason}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div>
            <h3 className="agri-section-title text-[#0F172A] dark:text-white mb-2">Delivery Attempts</h3>
            {historyPayload.attempts.length === 0 ? (
              <p className="text-[#64748B]">No delivery attempts recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {historyPayload.attempts.map((a) => (
                  <div key={a.id} className="p-3 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs space-y-0.5">
                    <p className="font-semibold text-[#0F172A] dark:text-white">Attempt #{a.attempt_number} — {a.outcome}</p>
                    {a.failure_reason && <p className="text-rose-600">{a.failure_reason}</p>}
                    {a.notes && <p className="text-[#64748B]">{a.notes}</p>}
                    <p className="text-[#64748B]">{a.timestamp ? new Date(a.timestamp).toLocaleString() : ''}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </AdminDetailDrawer>

      {/* Reschedule Modal */}
      {rescheduleOrder && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleRescheduleSubmit} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="agri-section-title text-[#0F172A] dark:text-white">Reschedule {rescheduleOrder.order_ref}</h3>
            <div>
              <label className="block text-xs font-semibold text-[#64748B] mb-1">New Expected Delivery Date</label>
              <input
                type="date"
                required
                value={rescheduleDate}
                onChange={(e) => setRescheduleDate(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#64748B] mb-1">Reason / Notes</label>
              <input
                type="text"
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.target.value)}
                placeholder="Customer requested next morning..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white"
              />
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setRescheduleOrder(null)} className="flex-1 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-sm font-medium cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="flex-1 py-2 rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer">Confirm Reschedule</button>
            </div>
          </form>
        </div>
      )}

      {/* Add Partner Modal */}
      {showAddPartner && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreatePartner} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 space-y-3.5 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h3 className="agri-section-title text-[#0F172A] dark:text-white">Add Delivery Partner</h3>
              <button type="button" onClick={() => setShowAddPartner(false)} className="p-1 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <input required placeholder="Full name" value={newPartner.name} onChange={(e) => setNewPartner({ ...newPartner, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
              <input required type="email" placeholder="Email" value={newPartner.email} onChange={(e) => setNewPartner({ ...newPartner, email: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
              <input required type="password" minLength={6} placeholder="Initial password" value={newPartner.password} onChange={(e) => setNewPartner({ ...newPartner, password: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
              <input placeholder="Phone" value={newPartner.phone} onChange={(e) => setNewPartner({ ...newPartner, phone: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
              <select value={newPartner.vehicle_type} onChange={(e) => setNewPartner({ ...newPartner, vehicle_type: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white">
                {vehicleTypes.map((vt) => <option key={vt} value={vt}>{vt}</option>)}
              </select>
              <input placeholder="Vehicle Number" value={newPartner.vehicle_number} onChange={(e) => setNewPartner({ ...newPartner, vehicle_number: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
              <input placeholder="Service areas (comma separated)" value={newPartner.service_areas} onChange={(e) => setNewPartner({ ...newPartner, service_areas: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white sm:col-span-2" />
              <input type="number" min={1} max={50} placeholder="Max capacity" value={newPartner.max_capacity} onChange={(e) => setNewPartner({ ...newPartner, max_capacity: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
              <label className="flex items-center gap-2 text-sm text-[#0F172A] dark:text-slate-200">
                <input type="checkbox" checked={newPartner.is_verified} onChange={(e) => setNewPartner({ ...newPartner, is_verified: e.target.checked })} />
                Mark Verified immediately
              </label>
            </div>
            <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-[#047857] text-white text-sm font-semibold cursor-pointer">
              {busy ? 'Creating...' : 'Create Partner Account'}
            </button>
          </form>
        </div>
      )}

      {/* Edit Partner Modal */}
      {editPartner && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSavePartnerEdit} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-3 text-sm">
            <h3 className="agri-section-title text-[#0F172A] dark:text-white">Edit Partner — {editPartner.name}</h3>
            <input value={editPartner.name || ''} onChange={(e) => setEditPartner({ ...editPartner, name: e.target.value })} placeholder="Name" className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
            <input value={editPartner.phone || ''} onChange={(e) => setEditPartner({ ...editPartner, phone: e.target.value })} placeholder="Phone" className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
            <select value={editPartner.vehicle_type || 'Bike'} onChange={(e) => setEditPartner({ ...editPartner, vehicle_type: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white">
              {vehicleTypes.map((vt) => <option key={vt} value={vt}>{vt}</option>)}
            </select>
            <input value={editPartner.vehicle_number || ''} onChange={(e) => setEditPartner({ ...editPartner, vehicle_number: e.target.value })} placeholder="Vehicle number" className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
            <input value={Array.isArray(editPartner.service_areas) ? editPartner.service_areas.join(', ') : editPartner.service_areas || ''} onChange={(e) => setEditPartner({ ...editPartner, service_areas: e.target.value })} placeholder="Service areas (comma separated)" className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
            <input type="number" min={1} max={50} value={editPartner.max_capacity || 8} onChange={(e) => setEditPartner({ ...editPartner, max_capacity: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditPartner(null)} className="flex-1 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 font-medium cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="flex-1 py-2 rounded-lg bg-[#047857] text-white font-semibold cursor-pointer">Save Changes</button>
            </div>
          </form>
        </div>
      )}

      {/* Return Pickup Partner Modal */}
      {returnAssignTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="agri-section-title text-[#0F172A] dark:text-white">Assign Return Pickup — {returnAssignTarget.order_ref}</h3>
            <select value={returnDriverId} onChange={(e) => setReturnDriverId(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white">
              <option value="">Select delivery partner...</option>
              {partners.map((p) => (
                <option key={p.user_id} value={p.user_id}>{p.name} ({p.is_online ? 'Online' : 'Offline'})</option>
              ))}
            </select>
            <div className="flex gap-2">
              <button type="button" onClick={() => setReturnAssignTarget(null)} className="flex-1 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-sm cursor-pointer">Cancel</button>
              <button type="button" disabled={!returnDriverId || busy} onClick={() => handleReturnAction(returnAssignTarget, 'assign_pickup', returnDriverId)} className="flex-1 py-2 rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer">Confirm Pickup</button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  // ── 1. DELIVERY DASHBOARD (9 REAL MONGODB KPIS) ──
  if (mode === 'delivery-dashboard') {
    const kpis = [
      { label: 'Total Orders', value: metrics?.total_orders ?? 0, target: 'delivery-assignments' },
      { label: 'Unassigned Orders', value: metrics?.unassigned_orders ?? 0, target: 'unassigned-orders' },
      { label: 'Assigned Orders', value: metrics?.assigned_orders ?? 0, target: 'delivery-assignments' },
      { label: 'Ready for Pickup', value: metrics?.ready_for_pickup ?? 0, target: 'delivery-assignments' },
      { label: 'Out for Delivery', value: metrics?.out_for_delivery ?? 0, target: 'active-deliveries' },
      { label: 'Delivered Today', value: metrics?.delivered_today ?? 0, target: 'delivery-reports' },
      { label: 'Failed Deliveries', value: metrics?.failed_deliveries ?? 0, target: 'failed-deliveries' },
      { label: 'Online Partners', value: metrics?.online_delivery_partners ?? 0, target: 'delivery-partners' },
      { label: 'Pending Returns', value: metrics?.pending_returns ?? 0, target: 'delivery-returns' },
    ];
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#64748B] dark:text-slate-400">
            {metrics?.scope_note || 'Physical marketplace delivery orders'}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={handleExpireOffers} disabled={busy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium cursor-pointer">
              <Clock size={15} /> Check Expired Offers
            </button>
            <button type="button" onClick={loadData} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer">
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>

        {(metrics?.unassigned_orders ?? 0) > 0 && (metrics?.online_delivery_partners ?? 0) === 0 && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-900 dark:text-amber-200">
            {metrics.unassigned_orders} order(s) are waiting in the unassigned queue because 0 delivery partners are currently Online. Ask partners to toggle Online Duty or manually assign an offline verified partner.
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
          {kpis.map((k) => (
            <button
              key={k.label}
              type="button"
              onClick={() => onNavigateTab?.(k.target)}
              className="text-left bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-4 hover:border-[#047857] transition cursor-pointer"
            >
              <p className="agri-kpi-label text-[#64748B] dark:text-slate-400">{k.label}</p>
              <p className="agri-kpi-value text-[#0F172A] dark:text-white mt-1">{loading ? '—' : k.value}</p>
            </button>
          ))}
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white">Unassigned Queue ({orders.length})</h2>
            <button type="button" onClick={() => onNavigateTab?.('unassigned-orders')} className="text-sm font-semibold text-[#047857] hover:underline cursor-pointer">View all</button>
          </div>
          {loading ? <AdminSkeletonRows rows={3} /> : orders.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#64748B]">All orders are currently assigned or fulfilled.</div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {orders.slice(0, 6).map((o) => (
                <div key={o.order_id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-bold text-[#0F172A] dark:text-white">{o.order_ref} • {o.customer_name}</p>
                    <p className="text-xs text-[#64748B]">{o.shipping_address}</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => handleAutoAssign(o)} className="px-3 py-1.5 rounded-lg border border-[#047857] text-[#047857] text-xs font-semibold cursor-pointer">Auto-Assign</button>
                    <button type="button" onClick={() => openAssignDrawer(o)} className="px-3 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">Assign Delivery</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        {renderOverlays()}
      </div>
    );
  }

  // ── 2. DELIVERY PARTNERS MANAGEMENT ──
  if (mode === 'delivery-partners') {
    const q = search.trim().toLowerCase();
    const visible = partners.filter((p) => !q || String(p.name || '').toLowerCase().includes(q) || String(p.email || '').toLowerCase().includes(q));
    return (
      <div className="space-y-4">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap justify-between items-center gap-3">
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search partners by name or email..." className="flex-1 min-w-[200px] px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white" />
            <div className="flex gap-2">
              <button type="button" onClick={loadData} className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-sm font-medium cursor-pointer"><RefreshCw size={15} /></button>
              <button type="button" onClick={() => setShowAddPartner(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer"><UserPlus size={15} /> Add Partner</button>
            </div>
          </div>
          {loading ? <AdminSkeletonRows rows={4} /> : visible.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#64748B]">No delivery partners registered yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F8FAFC] dark:bg-slate-800/60 border-b border-[#E2E8F0] dark:border-slate-800 text-xs uppercase text-[#64748B] font-bold">
                  <tr>
                    <th className="px-4 py-3">Partner</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Vehicle & Area</th>
                    <th className="px-4 py-3">Workload</th>
                    <th className="px-4 py-3">Performance</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {visible.map((p) => (
                    <tr key={p.user_id}>
                      <td className="px-4 py-3">
                        <p className="font-bold text-[#0F172A] dark:text-white">{p.name}</p>
                        <p className="text-xs text-[#64748B]">{p.email} {p.phone ? `• ${p.phone}` : ''}</p>
                      </td>
                      <td className="px-4 py-3 space-y-1">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold border ${p.is_suspended ? statusBadgeClass('cancelled') : p.is_online ? statusBadgeClass('delivered') : statusBadgeClass('')}`}>
                          {p.is_suspended ? 'Suspended' : p.is_online ? 'Online' : 'Offline'}
                        </span>
                        <span className={`block text-xs font-medium ${p.is_verified ? 'text-[#047857]' : 'text-amber-600'}`}>
                          {p.is_verified ? '✓ Verified' : 'Unverified'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#475569] dark:text-slate-300">
                        <p className="font-semibold text-[#0F172A] dark:text-white">{p.vehicle_type} {p.vehicle_number ? `(${p.vehicle_number})` : ''}</p>
                        <p>{p.service_areas?.length ? p.service_areas.join(', ') : 'All areas'}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="font-bold text-[#0F172A] dark:text-white">{p.current_workload} / {p.max_capacity}</p>
                        <p className="text-[#64748B]">{p.remaining_capacity} remaining</p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="font-semibold text-[#0F172A] dark:text-white">{p.completed_deliveries} done ({p.success_rate_pct}%)</p>
                        <p className="text-[#64748B]">Rating: {p.rating > 0 ? `${p.rating}/5` : 'No ratings'}</p>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-1.5 flex-wrap justify-end">
                          <button type="button" onClick={() => handleVerifyPartner(p, !p.is_verified)} className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold cursor-pointer">
                            {p.is_verified ? 'Unverify' : 'Verify'}
                          </button>
                          <button type="button" onClick={() => setEditPartner(p)} className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold cursor-pointer">Edit</button>
                          <button type="button" onClick={() => handleSuspendPartner(p, !p.is_suspended)} className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${p.is_suspended ? 'bg-emerald-50 text-[#047857]' : 'bg-rose-50 text-rose-700'}`}>
                            {p.is_suspended ? 'Activate' : 'Suspend'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {renderOverlays()}
      </div>
    );
  }

  // ── 3. LIVE FLEET TRACKING MAP ──
  if (mode === 'live-tracking') {
    const center = fleetPoints.length > 0 ? fleetPoints[0] : DEFAULT_MAP_CENTER;
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white">Active Fleet ({tracking.partners.length})</h2>
            <button type="button" onClick={loadData} className="p-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 cursor-pointer"><RefreshCw size={14} /></button>
          </div>
          {tracking.partners.length === 0 ? (
            <p className="text-sm text-[#64748B]">No delivery partners online or sharing active location right now.</p>
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto">
              {tracking.partners.map((p) => (
                <div key={p.user_id} className="p-3 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-sm space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-[#0F172A] dark:text-white">{p.name}</span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${!p.has_location ? statusBadgeClass('') : p.is_stale ? statusBadgeClass('assigned') : statusBadgeClass('delivered')}`}>
                      {!p.has_location ? 'Location unavailable' : p.is_stale ? 'Stale' : 'Live'}
                    </span>
                  </div>
                  <p className="text-xs text-[#64748B]">{p.vehicle_type} • {p.active_deliveries} active stops</p>
                  {p.last_location_at && <p className="text-xs text-[#64748B]">Updated: {new Date(p.last_location_at).toLocaleTimeString()}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden h-[560px]">
          <MapContainer center={center} zoom={11} style={{ height: '100%', width: '100%' }}>
            <TileLayer url={DEFAULT_TILE_URL} attribution="&copy; OpenStreetMap" />
            <FitFleetBounds points={fleetPoints} />
            {tracking.hub?.has_location && (
              <Marker position={[tracking.hub.lat, tracking.hub.lng]}>
                <Popup><p className="font-bold text-sm">{tracking.hub.name || 'Fulfillment Hub'}</p><p className="text-xs">{tracking.hub.address}</p></Popup>
              </Marker>
            )}
            {tracking.partners.filter((p) => p.has_location).map((p) => (
              <Marker key={p.user_id} position={[p.lat, p.lng]}>
                <Popup><p className="font-bold text-sm">🚚 {p.name}</p><p className="text-xs">{p.is_stale ? 'Stale GPS' : 'Live GPS'} • {p.active_deliveries} active</p></Popup>
              </Marker>
            ))}
            {tracking.active_stops.map((s) => (
              <Marker key={s.order_id} position={[s.lat, s.lng]}>
                <Popup><p className="font-bold text-sm">{s.order_ref} • {s.customer_name}</p><p className="text-xs">{s.delivery_status}</p></Popup>
              </Marker>
            ))}
          </MapContainer>
        </div>
      </div>
    );
  }

  // ── 4. FAILED DELIVERIES ──
  if (mode === 'failed-deliveries') {
    return (
      <div className="space-y-4">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex justify-between items-center">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white">Failed Deliveries ({failedOrders.length})</h2>
            <button type="button" onClick={loadData} className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-sm cursor-pointer"><RefreshCw size={14} /></button>
          </div>
          {loading ? <AdminSkeletonRows rows={3} /> : failedOrders.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#64748B]">No failed deliveries reported.</div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {failedOrders.map((o) => (
                <div key={o.order_id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-sm">
                  <div className="space-y-1">
                    <p className="font-bold text-[#0F172A] dark:text-white">{o.order_ref} • {o.customer_name}</p>
                    <p className="text-xs text-rose-600 font-semibold">Reason: {o.issue_reason || 'Delivery failed'} {o.issue_notes ? `— ${o.issue_notes}` : ''}</p>
                    <p className="text-xs text-[#64748B]">{o.shipping_address} • Attempts: {o.attempts_count || 0}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => openHistoryDrawer(o)} className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold cursor-pointer">History</button>
                    <button type="button" onClick={() => { setRescheduleOrder(o); setRescheduleDate(''); }} className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-800 dark:text-amber-300 text-xs font-semibold cursor-pointer">Reschedule</button>
                    <button type="button" onClick={() => openAssignDrawer(o)} className="px-3 py-1.5 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">Reassign</button>
                    <button type="button" onClick={() => handleTransition(o, 'Return Requested')} className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold cursor-pointer">Initiate Return</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        {renderOverlays()}
      </div>
    );
  }

  // ── 5. RETURNS MANAGEMENT ──
  if (mode === 'delivery-returns') {
    return (
      <div className="space-y-4">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex justify-between items-center">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white">Returns & Reverse Logistics ({returnsList.length})</h2>
            <button type="button" onClick={loadData} className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-sm cursor-pointer"><RefreshCw size={14} /></button>
          </div>
          {loading ? <AdminSkeletonRows rows={3} /> : returnsList.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#64748B]">No return requests submitted yet.</div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {returnsList.map((r) => (
                <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-bold text-[#0F172A] dark:text-white">{r.order_ref} • {r.customer_name}</p>
                    <p className="text-xs text-[#64748B]">Reason: {r.reason} {r.pickup_driver_name ? `• Pickup: ${r.pickup_driver_name}` : ''}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusBadgeClass(r.status)}`}>{r.status}</span>
                    {r.status === 'requested' && (
                      <>
                        <button type="button" onClick={() => handleReturnAction(r, 'approve')} className="px-2.5 py-1 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">Approve</button>
                        <button type="button" onClick={() => handleReturnAction(r, 'reject')} className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold cursor-pointer">Reject</button>
                      </>
                    )}
                    {r.status === 'approved' && (
                      <button type="button" onClick={() => { setReturnAssignTarget(r); setReturnDriverId(''); }} className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer">Assign Pickup</button>
                    )}
                    {r.status === 'in_transit' && (
                      <button type="button" onClick={() => handleReturnAction(r, 'mark_received')} className="px-2.5 py-1 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">Mark Received</button>
                    )}
                    {r.status === 'received' && (
                      <button type="button" onClick={() => handleReturnAction(r, 'refund')} className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer">Initiate Refund</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        {renderOverlays()}
      </div>
    );
  }

  // ── 6. PARTNER EARNINGS & COD RECONCILIATION ──
  if (mode === 'partner-earnings') {
    const sum = earningsData.summary || {};
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { label: 'Total Partner Payouts', val: `₹${Number(sum.total_payout_inr || 0).toFixed(2)}` },
            { label: 'COD Cash Collected', val: `₹${Number(sum.total_cod_collected_inr || 0).toFixed(2)}` },
            { label: 'Pending Reconciliation', val: `₹${Number(sum.unreconciled_cod_inr || 0).toFixed(2)}` },
          ].map((k) => (
            <div key={k.label} className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-4">
              <p className="agri-kpi-label text-[#64748B] dark:text-slate-400">{k.label}</p>
              <p className="agri-kpi-value text-[#0F172A] dark:text-white mt-1">{k.val}</p>
            </div>
          ))}
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F8FAFC] dark:bg-slate-800/60 border-b border-[#E2E8F0] dark:border-slate-800 text-xs uppercase text-[#64748B] font-bold">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Partner</th>
                <th className="px-4 py-3">Base + Bonus</th>
                <th className="px-4 py-3">COD Cash</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {earningsData.earnings.length === 0 ? (
                <tr><td colSpan={6} className="p-8 text-center text-[#64748B]">No delivery earnings recorded yet.</td></tr>
              ) : earningsData.earnings.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 font-semibold text-[#0F172A] dark:text-white">{e.order_ref}</td>
                  <td className="px-4 py-3">{e.driver_name}</td>
                  <td className="px-4 py-3">₹{Number(e.base_fee || 0).toFixed(2)} + ₹{Number(e.distance_bonus || 0).toFixed(2)}</td>
                  <td className="px-4 py-3 font-semibold">₹{Number(e.cod_collected_amount || 0).toFixed(2)}</td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${statusBadgeClass(e.payout_status)}`}>{e.payout_status}</span></td>
                  <td className="px-4 py-3 text-right">
                    {!e.cod_reconciled && Number(e.cod_collected_amount || 0) > 0 && (
                      <button type="button" onClick={() => handleReconcileCod(e.id)} className="px-3 py-1 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">Reconcile Cash</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ── 7. DELIVERY REPORTS ──
  if (mode === 'delivery-reports') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Total Orders', val: reports?.total_orders ?? 0 },
            { label: 'Delivered', val: reports?.delivered_count ?? 0 },
            { label: 'Success Rate', val: `${reports?.success_rate_pct ?? 0}%` },
            { label: 'Avg Fulfillment', val: reports?.avg_fulfillment_hours !== null && reports?.avg_fulfillment_hours !== undefined ? `${reports.avg_fulfillment_hours} hrs` : '—' },
          ].map((k) => (
            <div key={k.label} className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-4">
              <p className="agri-kpi-label text-[#64748B] dark:text-slate-400">{k.label}</p>
              <p className="agri-kpi-value text-[#0F172A] dark:text-white mt-1">{k.val}</p>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-2">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white">Orders by Status</h2>
            {(reports?.status_breakdown || []).map((row) => (
              <div key={row.status} className="flex justify-between text-sm py-1 border-b border-[#E2E8F0] dark:border-slate-800 last:border-0">
                <span>{row.status}</span><strong className="text-[#0F172A] dark:text-white">{row.count}</strong>
              </div>
            ))}
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 space-y-2">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white">Failure Reasons Breakdown</h2>
            {(reports?.failure_breakdown || []).length === 0 ? (
              <p className="text-sm text-[#64748B]">No delivery failures recorded yet.</p>
            ) : reports.failure_breakdown.map((row) => (
              <div key={row.reason} className="flex justify-between text-sm py-1 border-b border-[#E2E8F0] dark:border-slate-800 last:border-0">
                <span>{row.reason}</span><strong className="text-rose-600">{row.count}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ── 8. DELIVERY SETTINGS ──
  if (mode === 'delivery-settings') {
    if (!settingsForm) return <AdminSkeletonRows rows={4} />;
    const setF = (k, v) => setSettingsForm((prev) => ({ ...prev, [k]: v }));
    return (
      <form onSubmit={handleSaveSettings} className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-6 max-w-3xl space-y-5 text-sm">
        <div className="flex justify-between items-center border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
          <h2 className="agri-section-title text-[#0F172A] dark:text-white">Delivery Operations & Hub Configuration</h2>
          <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#047857] text-white font-semibold cursor-pointer"><Save size={15} /> {busy ? 'Saving...' : 'Save Settings'}</button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Pickup Hub Name</span><input value={settingsForm.pickup_name || ''} onChange={(e) => setF('pickup_name', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Pickup Hub Address</span><input value={settingsForm.pickup_address || ''} onChange={(e) => setF('pickup_address', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Hub Latitude (non-zero)</span><input type="number" step="any" value={settingsForm.pickup_lat ?? ''} onChange={(e) => setF('pickup_lat', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Hub Longitude (non-zero)</span><input type="number" step="any" value={settingsForm.pickup_lng ?? ''} onChange={(e) => setF('pickup_lng', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Offer Timeout (seconds)</span><input type="number" min={30} value={settingsForm.offer_timeout_seconds} onChange={(e) => setF('offer_timeout_seconds', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">OTP TTL (minutes)</span><input type="number" min={5} value={settingsForm.otp_ttl_minutes} onChange={(e) => setF('otp_ttl_minutes', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Base Delivery Fee (₹)</span><input type="number" step="0.5" min={0} value={settingsForm.base_delivery_fee} onChange={(e) => setF('base_delivery_fee', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Per-km Delivery Fee (₹)</span><input type="number" step="0.5" min={0} value={settingsForm.per_km_fee} onChange={(e) => setF('per_km_fee', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Free Delivery Over (₹)</span><input type="number" min={0} value={settingsForm.free_delivery_threshold} onChange={(e) => setF('free_delivery_threshold', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Partner Base Commission (₹)</span><input type="number" step="0.5" min={0} value={settingsForm.partner_commission_base} onChange={(e) => setF('partner_commission_base', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Partner Per-km Bonus (₹)</span><input type="number" step="0.5" min={0} value={settingsForm.partner_per_km_bonus} onChange={(e) => setF('partner_per_km_bonus', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
          <label className="block"><span className="text-xs font-semibold text-[#64748B]">Return Window (days)</span><input type="number" min={1} max={60} value={settingsForm.return_window_days} onChange={(e) => setF('return_window_days', e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white" /></label>
        </div>
        <label className="flex items-center gap-2 text-sm text-[#0F172A] dark:text-slate-200">
          <input type="checkbox" checked={Boolean(settingsForm.auto_assign_enabled)} onChange={(e) => setF('auto_assign_enabled', e.target.checked)} />
          Enable automatic assignment when orders reach Ready for Pickup
        </label>
      </form>
    );
  }

  // ── 9. UNASSIGNED / ASSIGNMENTS / ACTIVE DELIVERIES TABLE ──
  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
        <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center gap-2.5">
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search order ID, customer, address, partner..." className="flex-1 min-w-[200px] px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white" />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white">
            <option value="all">All Statuses</option>
            {['Order Placed', 'Confirmed', 'Processing', 'Packed', 'Ready for Pickup', 'Assigned', 'Accepted', 'Picked Up', 'Out for Delivery', 'Delivered', 'Delivery Failed', 'Rescheduled', 'Cancelled'].map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
          <button type="button" onClick={() => exportRowsToCsv(`delivery-${mode}`, filteredOrders)} className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-sm font-medium cursor-pointer">Export CSV</button>
          <button type="button" onClick={loadData} className="px-3 py-2 rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer"><RefreshCw size={15} /></button>
        </div>

        {loading ? <AdminSkeletonRows rows={4} /> : filteredOrders.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">No delivery orders match the current view.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] dark:bg-slate-800/60 border-b border-[#E2E8F0] dark:border-slate-800 text-xs uppercase text-[#64748B] font-bold">
                <tr>
                  <th className="px-4 py-3">Order & Customer</th>
                  <th className="px-4 py-3">Address</th>
                  <th className="px-4 py-3">Amount & Payment</th>
                  <th className="px-4 py-3">Delivery Status</th>
                  <th className="px-4 py-3">Partner</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {filteredOrders.map((o) => (
                  <tr key={o.order_id} className="hover:bg-[#F8FAFC]/60 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#0F172A] dark:text-white">{o.order_ref}</p>
                      <p className="text-xs text-[#64748B]">{o.customer_name} • {o.items_count} item(s)</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#475569] dark:text-slate-300 max-w-[220px]">
                      <p>{o.shipping_address}</p>
                      <p className="text-[#64748B]">{o.has_coordinates ? `${o.lat}, ${o.lng}` : 'Location unavailable'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#0F172A] dark:text-white">₹{Number(o.total_amount || 0).toFixed(2)}</p>
                      <p className="text-xs text-[#64748B] uppercase">{o.payment_method} • {o.payment_status}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusBadgeClass(o.delivery_status)}`}>{o.delivery_status}</span>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {o.driver_name ? (
                        <span className="font-semibold text-[#0F172A] dark:text-white">{o.driver_name}</span>
                      ) : (
                        <span className="text-[#64748B]">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {o.allowed_transitions?.includes('Confirmed') && (
                          <button type="button" onClick={() => handleTransition(o, 'Confirmed')} className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">Confirm</button>
                        )}
                        {o.allowed_transitions?.includes('Packed') && (
                          <button type="button" onClick={() => handleTransition(o, 'Packed')} className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">Pack</button>
                        )}
                        {o.allowed_transitions?.includes('Ready for Pickup') && (
                          <button type="button" onClick={() => handleTransition(o, 'Ready for Pickup')} className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">Ready</button>
                        )}
                        {['Order Placed', 'Confirmed', 'Processing', 'Packed', 'Ready for Pickup', 'Assigned', 'Accepted', 'Rescheduled', 'Delivery Failed'].includes(o.delivery_status) && (
                          <>
                            <button type="button" onClick={() => openAssignDrawer(o)} className="px-2.5 py-1 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer">Assign Delivery</button>
                            <button type="button" onClick={() => handleAutoAssign(o)} className="px-2.5 py-1 rounded-lg border border-[#047857] text-[#047857] text-xs font-semibold cursor-pointer">Auto</button>
                          </>
                        )}
                        <button type="button" onClick={() => openHistoryDrawer(o)} className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold cursor-pointer"><Eye size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {renderOverlays()}
    </div>
  );
};

export default AdminDeliverySuite;
