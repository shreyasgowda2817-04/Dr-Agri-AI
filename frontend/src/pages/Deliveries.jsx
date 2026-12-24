import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import {
  MapPin, Navigation, Phone, Play, CheckCircle2, AlertTriangle,
  WifiOff, RefreshCw, List, Map as MapIcon, Eraser, Check, User,
  ShieldCheck, Clock, Package, Compass, KeyRound, X, IndianRupee,
  Power
} from 'lucide-react';
import { toast } from 'react-toastify';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import api from '../services/api';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const DEFAULT_TILE_URL =
  import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSRM_BASE_URL =
  import.meta.env.VITE_OSRM_BASE_URL || 'https://router.project-osrm.org';
const INDIA_FALLBACK_CENTER = [12.9716, 77.5946];

const CANONICAL_ISSUE_REASONS = [
  'Customer unavailable',
  'Incorrect address',
  'Customer refused delivery',
  'Unable to contact customer',
  'Vehicle problem',
  'Damaged package',
  'Weather conditions',
  'Other',
];

function isValidCoordPair(lat, lng) {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) return false;
  return true;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  if (!isValidCoordPair(lat1, lon1) || !isValidCoordPair(lat2, lon2)) return null;
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

const MapRecenter = ({ bounds, center }) => {
  const map = useMap();
  useEffect(() => {
    try {
      if (Array.isArray(bounds) && bounds.length > 1) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
      } else if (Array.isArray(center) && center.length === 2) {
        map.setView(center, 13);
      }
    } catch {}
  }, [map, bounds, center]);
  return null;
};

const Deliveries = () => {
  const { section } = useParams();
  const activeSection = section || 'overview';
  const { t } = useTranslation();
  const { user } = useSelector((state) => state.auth);

  const [orders, setOrders] = useState([]);
  const [counts, setCounts] = useState({ requests: 0, pickups: 0, assigned: 0, active: 0, completed: 0, failed: 0, total: 0 });
  const [profileData, setProfileData] = useState(null);
  const [earningsData, setEarningsData] = useState({ earnings: [], summary: {} });
  const [failureReasons, setFailureReasons] = useState(CANONICAL_ISSUE_REASONS);
  const [isOnlineDuty, setIsOnlineDuty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isNetworkOnline, setIsNetworkOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Geolocation + OSRM Route (strictly non-zero verified coords only)
  const [currentLocation, setCurrentLocation] = useState(null);
  const [locationStatus, setLocationStatus] = useState('idle');
  const [routeMetrics, setRouteMetrics] = useState({ geometry: [], distanceKm: null, etaMinutes: null, source: null });
  const [tileFailed, setTileFailed] = useState(false);
  const tileErrCountRef = useRef(0);
  const lastPingRef = useRef(0);

  const [mobilePanel, setMobilePanel] = useState(() => (activeSection === 'map' ? 'map' : 'orders'));
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusTab, setStatusTab] = useState('all');

  // Action Modals: Reject, OTP Verify + POD + COD, Issue
  const [rejectOrder, setRejectOrder] = useState(null);
  const [rejectReason, setRejectReason] = useState('Too far from current route');

  const [selectedPodOrder, setSelectedPodOrder] = useState(null);
  const [otpInput, setOtpInput] = useState('');
  const [codChecked, setCodChecked] = useState(false);
  const [podNotes, setPodNotes] = useState('');
  const [podSaving, setPodSaving] = useState(false);
  const canvasRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasSignature, setHasSignature] = useState(false);

  const [issueOrder, setIssueOrder] = useState(null);
  const [issueReason, setIssueReason] = useState(CANONICAL_ISSUE_REASONS[0]);
  const [issueNotes, setIssueNotes] = useState('');
  const [issueSaving, setIssueSaving] = useState(false);

  const fetchDeliveries = useCallback(async () => {
    setLoadError(null);
    setIsSyncing(true);
    try {
      const [ordRes, profRes, earnRes] = await Promise.all([
        api.get('/delivery/orders'),
        api.get('/delivery/profile').catch(() => null),
        api.get('/delivery/earnings').catch(() => null),
      ]);
      const payload = ordRes.data || {};
      const nextOrders = Array.isArray(payload.orders) ? payload.orders : [];
      setOrders(nextOrders);
      if (Array.isArray(payload.failure_reasons) && payload.failure_reasons.length) {
        setFailureReasons(payload.failure_reasons);
      }
      setCounts(
        payload.counts || {
          requests: nextOrders.filter((o) => o.delivery_status === 'Assigned').length,
          pickups: nextOrders.filter((o) => o.delivery_status === 'Accepted').length,
          assigned: nextOrders.filter((o) => ['Assigned', 'Accepted'].includes(o.delivery_status)).length,
          active: nextOrders.filter((o) => ['Picked Up', 'Out for Delivery'].includes(o.delivery_status)).length,
          completed: nextOrders.filter((o) => ['Delivered', 'Returned'].includes(o.delivery_status)).length,
          failed: nextOrders.filter((o) => ['Delivery Failed', 'Cancelled'].includes(o.delivery_status)).length,
          total: nextOrders.length,
        }
      );
      if (profRes?.data) {
        setProfileData(profRes.data);
        setIsOnlineDuty(Boolean(profRes.data?.partner?.is_online));
      }
      if (earnRes?.data) setEarningsData(earnRes.data);
    } catch (err) {
      const status = err?.response?.status;
      setLoadError(
        err?.response?.data?.detail ||
          (status === 403
            ? 'Access denied: this account does not have delivery partner permissions.'
            : 'Unable to load assigned deliveries. Please check your connection and retry.')
      );
    } finally {
      setLoading(false);
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    fetchDeliveries();
    const onLiveEvent = () => { fetchDeliveries(); };
    window.addEventListener('dragri:delivery-event', onLiveEvent);
    return () => window.removeEventListener('dragri:delivery-event', onLiveEvent);
  }, [fetchDeliveries]);

  useEffect(() => {
    setMobilePanel(activeSection === 'map' ? 'map' : 'orders');
    if (activeSection === 'requests') setStatusTab('requests');
    else if (activeSection === 'pickups') setStatusTab('pickups');
    else if (activeSection === 'assigned') setStatusTab('assigned');
    else if (activeSection === 'active') setStatusTab('active');
    else if (activeSection === 'completed') setStatusTab('completed');
    else if (activeSection === 'history') setStatusTab('history');
    else setStatusTab('all');
  }, [activeSection]);

  useEffect(() => {
    const onOnline = () => { setIsNetworkOnline(true); fetchDeliveries(); };
    const onOffline = () => setIsNetworkOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchDeliveries]);

  // Real GPS ping strictly while online or actively delivering (stops automatically when offline!)
  const hasActiveTransit = useMemo(
    () => orders.some((o) => ['Picked Up', 'Out for Delivery'].includes(o.delivery_status || o.status)),
    [orders]
  );

  const requestCurrentLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationStatus('unsupported');
      return;
    }
    setLocationStatus('requesting');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        if (isValidCoordPair(lat, lng)) {
          setCurrentLocation({ lat, lng });
          setLocationStatus('granted');
        } else {
          setLocationStatus('denied');
        }
      },
      () => setLocationStatus('denied'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, []);

  useEffect(() => {
    if ((!isOnlineDuty && !hasActiveTransit) || typeof navigator === 'undefined' || !navigator.geolocation?.watchPosition) {
      return undefined;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        if (!isValidCoordPair(lat, lng)) return;
        setCurrentLocation({ lat, lng });
        setLocationStatus('granted');
        const nowMs = Date.now();
        if (nowMs - lastPingRef.current >= 15000 && navigator.onLine) {
          lastPingRef.current = nowMs;
          api.post('/delivery/location', {
            lat,
            lng,
            accuracy_m: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : undefined,
          }).catch(() => {});
        }
      },
      () => setLocationStatus('denied'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [isOnlineDuty, hasActiveTransit]);

  useEffect(() => {
    requestCurrentLocation();
  }, [requestCurrentLocation]);

  const handleToggleDuty = async () => {
    const next = !isOnlineDuty;
    try {
      await api.patch('/delivery/availability', { is_online: next });
      setIsOnlineDuty(next);
      toast.success(next ? 'You are now Online and eligible for deliveries' : 'You are now Offline');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to update availability');
    }
  };

  // Filter visible orders cleanly
  const visibleOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const st = o.delivery_status || o.status;
      if (statusTab === 'requests' && st !== 'Assigned') return false;
      if (statusTab === 'pickups' && !['Accepted', 'Picked Up'].includes(st)) return false;
      if (statusTab === 'assigned' && !['Assigned', 'Accepted'].includes(st)) return false;
      if (statusTab === 'active' && !['Picked Up', 'Out for Delivery'].includes(st)) return false;
      if (statusTab === 'completed' && !['Delivered', 'Returned'].includes(st)) return false;
      if (statusTab === 'failed' && !['Delivery Failed', 'Cancelled'].includes(st)) return false;
      if (statusTab === 'history' && !['completed', 'failed'].includes(o.bucket)) return false;
      if (!q) return true;
      return (
        String(o.order_ref || '').toLowerCase().includes(q) ||
        String(o.customer_name || '').toLowerCase().includes(q) ||
        String(o.address || '').toLowerCase().includes(q) ||
        String(st || '').toLowerCase().includes(q)
      );
    });
  }, [orders, statusTab, searchQuery]);

  // Route map strictly uses ACTIVE / ASSIGNED stops with valid non-zero coords (never completed!)
  const mappedActiveStops = useMemo(
    () =>
      visibleOrders.filter(
        (o) =>
          ['Assigned', 'Accepted', 'Picked Up', 'Out for Delivery'].includes(o.delivery_status || o.status) &&
          o.has_coordinates &&
          isValidCoordPair(o.lat, o.lng)
      ),
    [visibleOrders]
  );

  // Real OSRM road route across active stops only
  useEffect(() => {
    const orderedStops = selectedOrderId
      ? [
          ...mappedActiveStops.filter((s) => s.order_id === selectedOrderId),
          ...mappedActiveStops.filter((s) => s.order_id !== selectedOrderId),
        ]
      : mappedActiveStops;

    const waypoints = [];
    if (currentLocation && isValidCoordPair(currentLocation.lat, currentLocation.lng)) {
      waypoints.push([currentLocation.lat, currentLocation.lng]);
    }
    orderedStops.forEach((s) => waypoints.push([s.lat, s.lng]));

    if (waypoints.length < 2) {
      setRouteMetrics({ geometry: [], distanceKm: null, etaMinutes: null, source: null });
      return undefined;
    }

    const computeFallback = () => {
      let totalKm = 0;
      for (let i = 0; i < waypoints.length - 1; i++) {
        const d = haversineKm(waypoints[i][0], waypoints[i][1], waypoints[i + 1][0], waypoints[i + 1][1]);
        if (d !== null) totalKm += d;
      }
      totalKm = Math.round(totalKm * 10) / 10;
      setRouteMetrics({
        geometry: waypoints,
        distanceKm: totalKm,
        etaMinutes: Math.max(1, Math.round((totalKm / 30) * 60)),
        source: 'straight_line_fallback',
      });
    };

    if (!isNetworkOnline) {
      computeFallback();
      return undefined;
    }

    const controller = new AbortController();
    const coordStr = waypoints.map(([lat, lng]) => `${lng},${lat}`).join(';');
    fetch(`${OSRM_BASE_URL}/route/v1/driving/${coordStr}?overview=full&geometries=geojson`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('OSRM failed'))))
      .then((data) => {
        const route = data?.routes?.[0];
        if (!route?.geometry?.coordinates?.length) throw new Error('No geometry');
        setRouteMetrics({
          geometry: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
          distanceKm: Math.round((Number(route.distance || 0) / 1000) * 10) / 10,
          etaMinutes: Math.max(1, Math.round(Number(route.duration || 0) / 60)),
          source: 'osrm',
        });
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        computeFallback();
      });

    return () => controller.abort();
  }, [mappedActiveStops, currentLocation, isNetworkOnline, selectedOrderId]);

  const mapBounds = useMemo(() => {
    const pts = [];
    if (currentLocation && isValidCoordPair(currentLocation.lat, currentLocation.lng)) pts.push([currentLocation.lat, currentLocation.lng]);
    mappedActiveStops.forEach((s) => pts.push([s.lat, s.lng]));
    return pts;
  }, [currentLocation, mappedActiveStops]);

  const mapCenter = useMemo(() => {
    if (selectedOrderId) {
      const sel = mappedActiveStops.find((s) => s.order_id === selectedOrderId);
      if (sel) return [sel.lat, sel.lng];
    }
    if (currentLocation && isValidCoordPair(currentLocation.lat, currentLocation.lng)) return [currentLocation.lat, currentLocation.lng];
    if (mappedActiveStops.length > 0) return [mappedActiveStops[0].lat, mappedActiveStops[0].lng];
    return INDIA_FALLBACK_CENTER;
  }, [selectedOrderId, currentLocation, mappedActiveStops]);

  const handleOpenExternalNavigation = (order) => {
    const fallbackAddr = [order.address, order.village, order.taluk, order.district, order.pincode]
      .filter((part) => part && String(part).trim())
      .join(', ');
    const url = order.has_coordinates && isValidCoordPair(order.lat, order.lng)
      ? `https://www.google.com/maps/dir/?api=1&destination=${order.lat},${order.lng}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackAddr)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  // Lifecycle Action Handlers
  const runAction = async (fn, successMsg) => {
    setIsSyncing(true);
    try {
      await fn();
      toast.success(successMsg);
      await fetchDeliveries();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Action failed');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectOrder) return;
    await runAction(
      () => api.post(`/delivery/orders/${rejectOrder.order_id}/reject`, { reason: rejectReason }),
      `Rejected ${rejectOrder.order_ref} and returned to dispatch`
    );
    setRejectOrder(null);
  };

  // Signature Canvas Helpers
  const getCanvasPoint = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
  };
  const startDrawing = (e) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasPoint(e);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
    setHasSignature(true);
  };
  const draw = (e) => {
    if (!isDrawing) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const clearSignature = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasSignature(false);
  };

  const handleVerifyAndDeliver = async (e) => {
    e.preventDefault();
    if (!selectedPodOrder) return;
    setPodSaving(true);
    try {
      const signatureHash = hasSignature && canvasRef.current ? canvasRef.current.toDataURL('image/png') : undefined;
      await api.post(`/delivery/orders/${selectedPodOrder.order_id}/verify-otp`, {
        otp: otpInput.trim(),
        cod_collected: selectedPodOrder.cod_amount_due > 0 ? codChecked : false,
        notes: podNotes.trim() || undefined,
        signature_hash: signatureHash,
      });
      toast.success(`Order ${selectedPodOrder.order_ref} verified & delivered!`);
      setSelectedPodOrder(null);
      setOtpInput('');
      setCodChecked(false);
      setPodNotes('');
      await fetchDeliveries();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'OTP verification failed');
    } finally {
      setPodSaving(false);
    }
  };

  const handleReportIssue = async (e) => {
    e.preventDefault();
    if (!issueOrder) return;
    setIssueSaving(true);
    try {
      await api.patch(`/delivery/orders/${issueOrder.order_id}/issue`, {
        reason: issueReason,
        notes: issueNotes.trim() || undefined,
      });
      toast.success(`Reported delivery issue for ${issueOrder.order_ref}`);
      setIssueOrder(null);
      setIssueNotes('');
      await fetchDeliveries();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to report delivery issue');
    } finally {
      setIssueSaving(false);
    }
  };

  // ── EARNINGS VIEW ──
  if (activeSection === 'earnings') {
    const sum = earningsData.summary || {};
    return (
      <div className="space-y-5">
        <div>
          <h1 className="agri-page-title text-[#0F172A] dark:text-white">Earnings & COD Ledger</h1>
          <p className="agri-page-subtitle text-[#64748B] dark:text-slate-400 mt-0.5">
            Real payout fees and cash-on-delivery reconciliation calculated from completed orders
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { label: "Today's Earnings", value: `₹${Number(sum.today_earnings_inr || 0).toFixed(2)}` },
            { label: 'Total Earnings', value: `₹${Number(sum.total_earnings_inr || 0).toFixed(2)}` },
            { label: 'COD Pending Deposit', value: `₹${Number(sum.cod_pending_reconciliation_inr || 0).toFixed(2)}` },
          ].map((k) => (
            <div key={k.label} className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-4">
              <p className="agri-kpi-label text-[#64748B] dark:text-slate-400">{k.label}</p>
              <p className="agri-kpi-value text-[#0F172A] dark:text-white mt-1">{k.value}</p>
            </div>
          ))}
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F8FAFC] dark:bg-slate-800/60 border-b border-[#E2E8F0] dark:border-slate-800 text-xs uppercase text-[#64748B] font-bold">
              <tr>
                <th className="px-4 py-3">Order Ref</th>
                <th className="px-4 py-3">Delivery Fee</th>
                <th className="px-4 py-3">COD Collected</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {!earningsData.earnings?.length ? (
                <tr><td colSpan={5} className="p-8 text-center text-[#64748B]">No completed delivery earnings yet.</td></tr>
              ) : earningsData.earnings.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 font-bold text-[#0F172A] dark:text-white">{e.order_ref}</td>
                  <td className="px-4 py-3">₹{Number(e.total_earning || 0).toFixed(2)}</td>
                  <td className="px-4 py-3">₹{Number(e.cod_collected_amount || 0).toFixed(2)}</td>
                  <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full text-xs font-semibold border border-[#E2E8F0] dark:border-slate-700">{e.cod_reconciled ? 'Settled' : 'Pending Cash Deposit'}</span></td>
                  <td className="px-4 py-3 text-xs text-[#64748B]">{e.earned_at ? new Date(e.earned_at).toLocaleDateString() : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ── PROFILE VIEW ──
  if (activeSection === 'profile') {
    const pUser = profileData?.user || user || {};
    const partner = profileData?.partner || {};
    const stats = profileData?.stats || counts;
    return (
      <div className="space-y-6 max-w-4xl">
        <div>
          <h1 className="agri-page-title text-[#0F172A] dark:text-white">Partner Profile</h1>
          <p className="agri-page-subtitle text-[#64748B] dark:text-slate-400 mt-0.5">
            Account details, vehicle info, and cumulative performance from MongoDB
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-xl bg-[#047857] text-white flex items-center justify-center"><User size={24} /></div>
            <div>
              <h2 className="agri-section-title text-[#0F172A] dark:text-white">{pUser.name || 'Delivery Partner'}</h2>
              <p className="text-sm text-[#64748B]">{pUser.email}</p>
              <p className="text-xs text-[#64748B] mt-0.5">{partner.vehicle_type || 'Bike'} {partner.vehicle_number ? `• ${partner.vehicle_number}` : ''} • Capacity: {partner.max_capacity || 8}</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-[#047857] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold">
            <ShieldCheck size={14} /> {partner.is_verified ? 'Verified Partner' : 'Pending Verification'}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Assigned Orders', value: stats.assigned ?? 0 },
            { label: 'Active Deliveries', value: stats.active ?? 0 },
            { label: 'Completed', value: stats.completed ?? 0 },
            { label: 'Completion Rate', value: `${stats.completion_rate_pct ?? 0}%` },
          ].map((k) => (
            <div key={k.label} className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-4">
              <p className="agri-kpi-label text-[#64748B] dark:text-slate-400">{k.label}</p>
              <p className="agri-kpi-value text-[#0F172A] dark:text-white mt-1">{k.value}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ── MAIN OPERATIONS WORKSPACE (Home / Requests / Pickups / Active / Map / History) ──
  const pageTitle =
    activeSection === 'requests' ? 'Delivery Requests'
      : activeSection === 'pickups' ? 'Pending Pickups'
        : activeSection === 'active' ? 'Active Deliveries'
          : activeSection === 'history' || activeSection === 'completed' ? 'Delivery History'
            : activeSection === 'map' ? 'Route Map'
              : t('my_deliveries') || 'My Deliveries';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="agri-page-title text-[#0F172A] dark:text-white">{pageTitle}</h1>
          <p className="agri-page-subtitle text-[#64748B] dark:text-slate-400 mt-0.5">
            Assigned farm deliveries, real-time route map, OTP handoff, and COD fulfillment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleDuty}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold border transition cursor-pointer ${
              isOnlineDuty
                ? 'bg-[#047857] text-white border-[#047857]'
                : 'bg-white dark:bg-slate-900 text-[#64748B] border-[#E2E8F0] dark:border-slate-700'
            }`}
          >
            <Power size={14} /> {isOnlineDuty ? 'Online' : 'Offline'}
          </button>

          <span className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border ${!isNetworkOnline ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'}`}>
            {!isNetworkOnline ? <WifiOff size={13} /> : <CheckCircle2 size={13} />}
            <span>{!isNetworkOnline ? 'Offline' : isSyncing ? 'Syncing...' : 'Synced'}</span>
          </span>

          <button
            type="button"
            onClick={fetchDeliveries}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-[#0F172A] dark:text-slate-200 cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin text-[#047857]' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { key: 'requests', label: 'New Requests', count: counts.requests ?? 0 },
          { key: 'pickups', label: 'Pending Pickups', count: counts.pickups ?? 0 },
          { key: 'active', label: 'Out for Delivery', count: counts.active ?? 0 },
          { key: 'completed', label: 'Delivered', count: counts.completed ?? 0 },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => setStatusTab((prev) => (prev === card.key ? 'all' : card.key))}
            className={`text-left bg-white dark:bg-slate-900 rounded-xl border p-4 transition cursor-pointer ${
              statusTab === card.key ? 'border-[#047857] ring-1 ring-[#047857]/30' : 'border-[#E2E8F0] dark:border-slate-800 hover:border-[#047857]/60'
            }`}
          >
            <p className="agri-kpi-label text-[#64748B] dark:text-slate-400">{card.label}</p>
            <p className="agri-kpi-value text-[#0F172A] dark:text-white mt-1">{card.count}</p>
          </button>
        ))}
      </div>

      {/* Mobile Orders / Map Switcher */}
      <div className="lg:hidden flex rounded-xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 p-1">
        <button type="button" onClick={() => setMobilePanel('orders')} className={`flex-1 py-2.5 rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${mobilePanel === 'orders' ? 'bg-[#047857] text-white' : 'text-[#64748B]'}`}>
          <List size={15} /> Orders ({visibleOrders.length})
        </button>
        <button type="button" onClick={() => setMobilePanel('map')} className={`flex-1 py-2.5 rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${mobilePanel === 'map' ? 'bg-[#047857] text-white' : 'text-[#64748B]'}`}>
          <MapIcon size={15} /> Route Map ({mappedActiveStops.length})
        </button>
      </div>

      {loadError ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-800 p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle size={18} className="text-rose-600 shrink-0" />
            <p className="text-sm font-medium text-rose-800 dark:text-rose-200">{loadError}</p>
          </div>
          <button type="button" onClick={fetchDeliveries} className="px-3.5 py-2 rounded-lg bg-rose-700 text-white text-sm font-semibold cursor-pointer">Retry</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Scrollable Delivery Cards */}
          <div className={`lg:col-span-5 space-y-3 ${mobilePanel === 'map' ? 'hidden lg:block' : 'block'}`}>
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-3 flex flex-col sm:flex-row gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search orders or address..."
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white outline-none focus:border-[#047857]"
              />
              <select
                aria-label="Filter delivery status"
                value={statusTab}
                onChange={(e) => setStatusTab(e.target.value)}
                className="px-3 py-2 text-sm font-medium rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white cursor-pointer"
              >
                <option value="all">All ({counts.total})</option>
                <option value="requests">Requests ({counts.requests ?? 0})</option>
                <option value="pickups">Pickups ({counts.pickups ?? 0})</option>
                <option value="active">Out for Delivery ({counts.active})</option>
                <option value="completed">Delivered ({counts.completed})</option>
                <option value="failed">Failed ({counts.failed})</option>
              </select>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] p-4 space-y-3 animate-pulse">
                    <div className="h-4 w-32 bg-slate-200 dark:bg-slate-700 rounded" />
                    <div className="h-3 w-full bg-slate-200 dark:bg-slate-700 rounded" />
                  </div>
                ))}
              </div>
            ) : visibleOrders.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 p-8 text-center">
                <Package size={24} className="mx-auto text-[#64748B] mb-2" />
                <p className="text-sm font-semibold text-[#0F172A] dark:text-white">No deliveries match this view right now.</p>
                <p className="text-xs text-[#64748B] mt-1">Only orders assigned to your partner account appear here.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {visibleOrders.map((order) => {
                  const st = order.delivery_status || order.status;
                  const actions = order.allowed_actions || [];
                  const distKm = currentLocation && order.has_coordinates
                    ? haversineKm(currentLocation.lat, currentLocation.lng, order.lat, order.lng)
                    : null;
                  return (
                    <div
                      key={order.order_id}
                      onClick={() => setSelectedOrderId(order.order_id)}
                      className={`bg-white dark:bg-slate-900 rounded-xl border p-4 transition cursor-pointer space-y-3 ${
                        selectedOrderId === order.order_id ? 'border-[#047857] ring-1 ring-[#047857]/30' : 'border-[#E2E8F0] dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-[#0F172A] dark:text-white">
                              {order.order_ref}
                            </span>
                            {distKm !== null ? (
                              <span className="text-xs font-medium text-[#047857] dark:text-emerald-300">{distKm} km away</span>
                            ) : (
                              <span className="text-xs text-amber-700 dark:text-amber-300">GPS pin missing — address route ready</span>
                            )}
                          </div>
                          <h3 className="agri-section-title text-[#0F172A] dark:text-white mt-1.5">{order.customer_name}</h3>
                        </div>
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border shrink-0 ${
                          order.bucket === 'completed' ? 'bg-emerald-50 text-[#047857] border-emerald-200'
                            : order.bucket === 'failed' ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : order.bucket === 'active' ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}>
                          {st}
                        </span>
                      </div>

                      <p className="text-sm text-[#64748B] dark:text-slate-300 flex items-start gap-1.5 leading-relaxed">
                        <MapPin size={15} className="text-[#047857] shrink-0 mt-0.5" />
                        <span>{order.address}{order.landmark ? ` (Landmark: ${order.landmark})` : ''}</span>
                      </p>

                      {order.cod_amount_due > 0 && (
                        <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1.5">
                          <IndianRupee size={13} /> Collect COD: ₹{order.cod_amount_due.toFixed(2)}
                        </p>
                      )}

                      {order.issue_reason && (
                        <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-1.5 rounded-lg">
                          Issue: {order.issue_reason}
                        </p>
                      )}

                      {/* Status-Gated Actions ONLY */}
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800" onClick={(e) => e.stopPropagation()}>
                        <button type="button" onClick={() => handleOpenExternalNavigation(order)} className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm font-medium text-[#0F172A] dark:text-slate-200 cursor-pointer">
                          <Navigation size={14} /> Navigate
                        </button>
                        {order.customer_phone && (
                          <a href={`tel:${order.customer_phone}`} className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm font-medium text-[#0F172A] dark:text-slate-200">
                            <Phone size={14} /> Call
                          </a>
                        )}
                        {actions.includes('accept') && (
                          <button type="button" onClick={() => runAction(() => api.post(`/delivery/orders/${order.order_id}/accept`), `Accepted ${order.order_ref}`)} className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer">
                            <Check size={14} /> Accept
                          </button>
                        )}
                        {actions.includes('reject') && (
                          <button type="button" onClick={() => { setRejectOrder(order); setRejectReason('Too far from current route'); }} className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-rose-200 text-rose-700 text-sm font-medium cursor-pointer">
                            <X size={14} /> Reject
                          </button>
                        )}
                        {actions.includes('pickup') && (
                          <button type="button" onClick={() => runAction(() => api.post(`/delivery/orders/${order.order_id}/pickup`), `Picked up ${order.order_ref}`)} className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg bg-blue-600 text-white text-sm font-semibold cursor-pointer">
                            <Package size={14} /> Confirm Pickup
                          </button>
                        )}
                        {actions.includes('start_delivery') && (
                          <button type="button" onClick={() => runAction(() => api.patch(`/delivery/orders/${order.order_id}/start`), `Started delivery for ${order.order_ref}`)} className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer">
                            <Play size={14} /> Start Delivery
                          </button>
                        )}
                        {actions.includes('verify_otp_deliver') && (
                          <button type="button" onClick={() => { setSelectedPodOrder(order); setOtpInput(''); setCodChecked(false); setPodNotes(''); setHasSignature(false); }} className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer">
                            <KeyRound size={14} /> Verify OTP & Deliver
                          </button>
                        )}
                        {actions.includes('report_issue') && (
                          <button type="button" onClick={() => { setIssueOrder(order); setIssueReason(failureReasons[0] || CANONICAL_ISSUE_REASONS[0]); setIssueNotes(''); }} className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-rose-200 text-rose-700 text-sm font-medium cursor-pointer">
                            <AlertTriangle size={14} /> Report Issue
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Sticky Map Showing Active Stops Only */}
          <div className={`lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden lg:sticky lg:top-20 ${mobilePanel === 'orders' ? 'hidden lg:block' : 'block'}`}>
            <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                  <MapPin size={15} className="text-[#047857]" /> {mappedActiveStops.length} active stops
                </span>
                {routeMetrics.distanceKm !== null && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-[#047857] dark:text-emerald-300 border border-emerald-200 text-xs font-medium">
                    <Clock size={12} /> {routeMetrics.distanceKm} km • ~{routeMetrics.etaMinutes} min {routeMetrics.source === 'straight_line_fallback' ? '(estimated)' : ''}
                  </span>
                )}
              </div>
              {locationStatus !== 'granted' && (
                <button type="button" onClick={requestCurrentLocation} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold cursor-pointer">
                  <Compass size={12} className="text-[#047857]" /> {locationStatus === 'denied' ? 'GPS Denied — Retry' : 'Enable GPS'}
                </button>
              )}
            </div>

            {tileFailed ? (
              <div className="h-[420px] lg:h-[560px] p-6 flex flex-col items-center justify-center text-center">
                <MapIcon size={28} className="text-[#64748B] mb-2" />
                <p className="text-sm font-semibold text-[#0F172A] dark:text-white">Map tiles temporarily unreachable</p>
                <p className="text-xs text-[#64748B] mt-1">Use Navigate on each order card for turn-by-turn directions.</p>
                <button type="button" onClick={() => { tileErrCountRef.current = 0; setTileFailed(false); }} className="mt-4 px-4 py-2 rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer">Retry Map Tiles</button>
              </div>
            ) : (
              <div className="h-[420px] lg:h-[560px] w-full relative z-0">
                <MapContainer center={mapCenter} zoom={12} style={{ height: '100%', width: '100%' }}>
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                    url={DEFAULT_TILE_URL}
                    eventHandlers={{
                      tileerror: () => {
                        tileErrCountRef.current += 1;
                        if (tileErrCountRef.current >= 4) setTileFailed(true);
                      },
                    }}
                  />
                  <MapRecenter bounds={mapBounds} center={mapCenter} />
                  {currentLocation && isValidCoordPair(currentLocation.lat, currentLocation.lng) && (
                    <Marker position={[currentLocation.lat, currentLocation.lng]}>
                      <Popup><div className="text-xs font-sans"><p className="font-semibold text-[#047857]">Your Live Location</p><p>{currentLocation.lat}, {currentLocation.lng}</p></div></Popup>
                    </Marker>
                  )}
                  {mappedActiveStops.map((stop) => (
                    <Marker key={stop.order_id} position={[stop.lat, stop.lng]} eventHandlers={{ click: () => setSelectedOrderId(stop.order_id) }}>
                      <Popup>
                        <div className="text-xs font-sans space-y-1 max-w-[200px]">
                          <p className="font-semibold text-[#0F172A]">{stop.order_ref} • {stop.customer_name}</p>
                          <p className="text-slate-600">{stop.address}</p>
                          <button type="button" onClick={() => handleOpenExternalNavigation(stop)} className="text-[#047857] font-semibold underline cursor-pointer">Open in Google Maps</button>
                        </div>
                      </Popup>
                    </Marker>
                  ))}
                  {routeMetrics.geometry.length >= 2 && (
                    <Polyline
                      positions={routeMetrics.geometry}
                      pathOptions={{ color: '#047857', weight: 4, dashArray: routeMetrics.source === 'straight_line_fallback' ? '6 8' : undefined }}
                    />
                  )}
                </MapContainer>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reject Assignment Modal */}
      {rejectOrder && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleConfirmReject} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white">Reject {rejectOrder.order_ref}</h2>
            <p className="text-sm text-[#64748B]">This returns the order immediately to dispatch so another eligible partner can accept it.</p>
            <input required value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Reason for rejection" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setRejectOrder(null)} className="flex-1 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-sm cursor-pointer">Cancel</button>
              <button type="submit" className="flex-1 py-2 rounded-lg bg-rose-600 text-white text-sm font-semibold cursor-pointer">Confirm Reject</button>
            </div>
          </form>
        </div>
      )}

      {/* Verify Delivery OTP + COD + POD Modal */}
      {selectedPodOrder && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl max-w-md w-full p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white">Verify OTP & Deliver — {selectedPodOrder.order_ref}</h2>
            <p className="text-sm text-[#64748B] mt-0.5">Ask {selectedPodOrder.customer_name} for their 6-digit Delivery OTP.</p>

            <form onSubmit={handleVerifyAndDeliver} className="space-y-4 mt-4">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-sm font-semibold text-[#0F172A] dark:text-slate-200">6-Digit Delivery OTP</label>
                  <button
                    type="button"
                    onClick={() => api.post(`/delivery/orders/${selectedPodOrder.order_id}/generate-otp`).then((res) => toast.success(res.data?.message || 'Fresh OTP generated for customer')).catch(() => toast.error('Could not resend OTP'))}
                    className="text-xs font-semibold text-[#047857] hover:underline cursor-pointer"
                  >
                    Resend OTP
                  </button>
                </div>
                <input
                  required
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit OTP"
                  className="w-full px-3 py-2.5 text-base tracking-[0.3em] text-center font-bold rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
                />
              </div>

              {selectedPodOrder.cod_amount_due > 0 && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-200 cursor-pointer">
                  <input type="checkbox" required checked={codChecked} onChange={(e) => setCodChecked(e.target.checked)} className="mt-1" />
                  <span>I confirm I collected <strong>₹{selectedPodOrder.cod_amount_due.toFixed(2)}</strong> Cash on Delivery from the customer.</span>
                </label>
              )}

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-sm font-semibold text-[#0F172A] dark:text-slate-200">Recipient Signature (Optional)</label>
                  <button type="button" onClick={clearSignature} className="text-xs text-[#64748B] hover:text-rose-600 inline-flex items-center gap-1 cursor-pointer"><Eraser size={12} /> Clear</button>
                </div>
                <canvas
                  ref={canvasRef}
                  width={380}
                  height={130}
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={() => setIsDrawing(false)}
                  onMouseLeave={() => setIsDrawing(false)}
                  onTouchStart={startDrawing}
                  onTouchMove={draw}
                  onTouchEnd={() => setIsDrawing(false)}
                  className="w-full h-32 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl cursor-crosshair touch-none"
                />
              </div>

              <textarea
                rows={2}
                value={podNotes}
                onChange={(e) => setPodNotes(e.target.value)}
                placeholder="Delivery notes (optional)..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white"
              />

              <div className="flex gap-2.5">
                <button type="button" onClick={() => setSelectedPodOrder(null)} className="flex-1 py-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-sm font-medium cursor-pointer">Cancel</button>
                <button type="submit" disabled={podSaving || otpInput.length !== 6} className="flex-1 py-2.5 rounded-lg bg-[#047857] hover:bg-emerald-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer">
                  {podSaving ? 'Verifying...' : 'Confirm Delivered'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Report Issue Modal */}
      {issueOrder && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl max-w-md w-full p-5 shadow-2xl">
            <h2 className="agri-section-title text-[#0F172A] dark:text-white">Report Issue — {issueOrder.order_ref}</h2>
            <p className="text-sm text-[#64748B] mt-0.5">Logs failed attempt and notifies admin & customer.</p>
            <form onSubmit={handleReportIssue} className="space-y-4 mt-4">
              <select value={issueReason} onChange={(e) => setIssueReason(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white">
                {failureReasons.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <textarea rows={3} value={issueNotes} onChange={(e) => setIssueNotes(e.target.value)} placeholder="Describe what prevented delivery..." className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[#0F172A] dark:text-white" />
              <div className="flex gap-2.5">
                <button type="button" onClick={() => setIssueOrder(null)} className="flex-1 py-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-sm cursor-pointer">Cancel</button>
                <button type="submit" disabled={issueSaving} className="flex-1 py-2.5 rounded-lg bg-rose-600 text-white text-sm font-semibold cursor-pointer">
                  {issueSaving ? 'Submitting...' : 'Submit Issue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Deliveries;
