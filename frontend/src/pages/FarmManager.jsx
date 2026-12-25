import { useTranslation } from "react-i18next";
import React, { useState, useEffect, useMemo, useRef } from 'react';
import ConfirmModal from '../components/ui/ConfirmModal';
import { motion, AnimatePresence } from 'framer-motion';
import {MapPin, Plus, Trash2, Edit3, Navigation, X, ChevronRight, Tractor, Target, List, Map as MapIcon, Globe, Layers} from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup, Polygon, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import api from '../services/api';
import { toast } from 'react-toastify';
import { Link } from 'react-router-dom';

// Fix Leaflet Default Icon Issue
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const SOIL_TYPES = ['Clay', 'Loamy', 'Sandy', 'Silty', 'Peaty', 'Chalky', 'Black Cotton', 'Red Laterite'];
const WATER_SOURCES = ['Borewell', 'Canal', 'River', 'Rainwater', 'Tank / Pond', 'Municipal Supply'];
const IRRIGATION_TYPES = ['Drip Irrigation', 'Sprinkler', 'Flood / Furrow', 'Manual Watering', 'Centre Pivot', 'Subsurface'];

const EMPTY_FORM = {
  name: '', area_acres: '', crop: '', status: 'Active',
  location_name: '', latitude: '', longitude: '', soil_type: '', water_source: '', irrigation_type: '', description: '', boundary_points: null
};

// Spherical shoelace formula in acres (~4046.86 sqm per acre)
const computePolygonAcres = (points) => {
  if (!Array.isArray(points) || points.length < 3) return null;
  const R = 6378137;
  const rad = Math.PI / 180;
  let areaSqm = 0;
  for (let i = 0; i < points.length; i++) {
    const [lat1, lon1] = points[i];
    const [lat2, lon2] = points[(i + 1) % points.length];
    areaSqm += (lon2 - lon1) * rad * (2 + Math.sin(lat1 * rad) + Math.sin(lat2 * rad));
  }
  areaSqm = Math.abs((areaSqm * R * R) / 2);
  return Number((areaSqm / 4046.8564224).toFixed(2));
};

const BoundaryClickHandler = ({ enabled, onAddPoint }) => {
  useMapEvents({
    click(e) {
      if (enabled && e?.latlng) {
        onAddPoint([Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6))]);
      }
    },
  });
  return null;
};

// Programmatically fly to location & keep Leaflet container size synced across tab/responsive changes
const MapController = ({ center, triggerKey }) => {
  const map = useMap();
  const hasInitializedRef = useRef(false);

  const isContainerVisible = () => {
    const container = typeof map.getContainer === 'function' ? map.getContainer() : null;
    if (container && (container.clientWidth <= 0 || container.clientHeight <= 0)) return false;
    const size = typeof map.getSize === 'function' ? map.getSize() : null;
    if (size && (size.x <= 0 || size.y <= 0)) return false;
    return true;
  };

  useEffect(() => {
    if (!Array.isArray(center) || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) return;
    if (!hasInitializedRef.current) {
      hasInitializedRef.current = true;
      return;
    }
    if (!isContainerVisible()) return;
    try {
      if (typeof map.invalidateSize === 'function') map.invalidateSize({ animate: false });
      if (typeof map.flyTo === 'function') map.flyTo(center, 14, { duration: 1.0 });
    } catch {
      // Ignore transient Leaflet projection error when tab collapses mid-animation
    }
  }, [center, map]);

  useEffect(() => {
    if (typeof map.invalidateSize !== 'function') return;
    const syncSize = () => {
      const container = typeof map.getContainer === 'function' ? map.getContainer() : null;
      if (!container || container.clientWidth <= 0 || container.clientHeight <= 0) return;
      try {
        map.invalidateSize({ animate: false });
      } catch {
        // Ignore transient resize race
      }
    };
    const t1 = setTimeout(syncSize, 80);
    const t2 = setTimeout(syncSize, 350);
    let ro;
    const containerParent = typeof map.getContainer === 'function' ? map.getContainer()?.parentElement : null;
    if (containerParent && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncSize);
      ro.observe(containerParent);
    }
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      if (ro) ro.disconnect();
    };
  }, [map, triggerKey]);

  return null;
};

const FarmManager = ({ embedded = false, onPlotChanged = null }) => {
  const { t } = useTranslation();

  const [farms, setFarms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingFarm, setEditingFarm] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [confirmModal, setConfirmModal] = useState({ isOpen: false, id: null });
  const [locating, setLocating] = useState(false);
  const [activeCenter, setActiveCenter] = useState([12.9716, 77.5946]); // Karnataka / South India default view
  const [tracingFarm, setTracingFarm] = useState(null);
  const [draftBoundary, setDraftBoundary] = useState([]);
  const [mobileView, setMobileView] = useState('list'); // 'list' | 'map' on < md
  const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleResize = () => setIsDesktopViewport(window.innerWidth >= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  const [mapLayer, setMapLayer] = useState(() => {
    try {
      const saved = localStorage.getItem('dr_agri_plot_map_layer');
      return ['street', 'satellite', 'hybrid'].includes(saved) ? saved : 'satellite';
    } catch {
      return 'satellite';
    }
  });

  const handleSelectMapLayer = (layer) => {
    setMapLayer(layer);
    try {
      localStorage.setItem('dr_agri_plot_map_layer', layer);
    } catch {}
  };

  const tracedAcres = useMemo(() => computePolygonAcres(draftBoundary), [draftBoundary]);

  const handleSaveBoundary = async () => {
    if (!tracingFarm) return;
    if (draftBoundary.length < 3) {
      toast.info('Tap at least 3 corner points on the map to outline your plot boundary.');
      return;
    }
    try {
      const payload = {
        name: tracingFarm.name,
        area_acres: Number(tracingFarm.area_acres || 1),
        crop: tracingFarm.crop || 'Mixed',
        status: tracingFarm.status || 'Active',
        location_name: tracingFarm.location_name,
        latitude: tracingFarm.latitude,
        longitude: tracingFarm.longitude,
        soil_type: tracingFarm.soil_type,
        water_source: tracingFarm.water_source,
        irrigation_type: tracingFarm.irrigation_type,
        description: tracingFarm.description,
        boundary_points: draftBoundary,
      };
      const res = await api.put(`/farms/${tracingFarm.id}`, payload);
      setFarms((prev) => prev.map((f) => (f.id === tracingFarm.id ? res.data : f)));
      toast.success(`Boundary saved for ${tracingFarm.name} (${draftBoundary.length} vertices).`);
      setTracingFarm(null);
      setDraftBoundary([]);
      onPlotChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to save plot boundary.');
    }
  };

  useEffect(() => { fetchFarms(); }, []);

  const fetchFarms = async () => {
    

    try {
      const res = await api.get('/farms');
      setFarms(res.data);
      if (res.data.length > 0) {
        // Find first farm with coordinates
        const validFarm = res.data.find(f => f.latitude && f.longitude);
        if (validFarm) {
          setActiveCenter([parseFloat(validFarm.latitude), parseFloat(validFarm.longitude)]);
        }
      }
    } catch {
      toast.error('Failed to load farms');
    } finally {
      setLoading(false);
    }
  };

  const openAddModal = () => {
    

    setEditingFarm(null);
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEditModal = (farm) => {
    

    setEditingFarm(farm);
    setForm({
      name: farm.name || '',
      area_acres: farm.area_acres || '',
      crop: farm.crop || '',
      status: farm.status || 'Active',
      location_name: farm.location_name || '',
      latitude: farm.latitude || '',
      longitude: farm.longitude || '',
      soil_type: farm.soil_type || '',
      water_source: farm.water_source || '',
      irrigation_type: farm.irrigation_type || '',
      description: farm.description || '',
      boundary_points: farm.boundary_points || null,
    });
    setShowModal(true);
  };

  const detectLocation = () => {
    

    setLocating(true);
    navigator.geolocation?.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
          const data = await res.json();
          const locName = data.address?.village || data.address?.town || data.address?.city || data.address?.county || 'GPS Location';
          setForm(prev => ({ ...prev, latitude: lat.toFixed(6), longitude: lng.toFixed(6), location_name: locName }));
          setActiveCenter([lat, lng]);
        } catch {
          setForm(prev => ({ ...prev, latitude: lat.toFixed(6), longitude: lng.toFixed(6), location_name: 'GPS Location' }));
          setActiveCenter([lat, lng]);
        }
        setLocating(false);
        toast.success('Location detected!');
      },
      () => { toast.error('Location access denied'); setLocating(false); }
    );
  };

  const handleSearchLocation = async (e) => {
    

    e.preventDefault();
    if (!form.location_name) return;
    toast.info('Searching map...');
    try {
      const res = await api.get(`/geocode?q=${encodeURIComponent(form.location_name)}`);
      if (res.data && res.data.lat) {
        const lat = res.data.lat;
        const lng = res.data.lon;
        setForm(p => ({ ...p, latitude: lat, longitude: lng }));
        setActiveCenter([lat, lng]);
        toast.success('Location found!');
      } else {
        toast.error('Location not found. Try adding city/state.');
      }
    } catch {
      toast.error('Search failed.');
    }
  };

  const handleSave = async () => {
    const parsedArea = parseFloat(form.area_acres);
    if (!form.name?.trim() || Number.isNaN(parsedArea) || parsedArea <= 0) {
      toast.error('Plot name and area greater than 0 acres are required.');
      return;
    }
    setSaving(true);

    let lat = form.latitude;
    let lng = form.longitude;

    if (form.location_name && (!lat || !lng)) {
      try {
        const res = await api.get(`/geocode?q=${encodeURIComponent(form.location_name)}`);
        if (res.data && res.data.lat) {
          lat = res.data.lat;
          lng = res.data.lon;
        }
      } catch (e) {
        console.error("Geocoding failed", e);
      }
    }

    const payload = {
      ...form,
      name: form.name.trim(),
      area_acres: parsedArea,
      location_name: form.location_name,
      latitude: lat ? parseFloat(lat) : null,
      longitude: lng ? parseFloat(lng) : null,
    };
    try {
      if (editingFarm) {
        const res = await api.put(`/farms/${editingFarm.id}`, payload);
        setFarms(prev => prev.map(f => f.id === editingFarm.id ? res.data : f));
        toast.success('Farm plot updated!');
      } else {
        const res = await api.post('/farms', payload);
        setFarms(prev => [...prev, res.data]);
        toast.success('Farm plot added!');
      }
      setShowModal(false);
      onPlotChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to save farm plot.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClick = (id) => {
    setConfirmModal({ isOpen: true, id });
  };

  const performDelete = async () => {
    try {
      await api.delete(`/farms/${confirmModal.id}`);
      setFarms(prev => prev.filter(f => f.id !== confirmModal.id));
      toast.success('Farm plot deleted');
      onPlotChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to delete farm plot');
    }
  };

  const handleFarmClick = (farm) => {
    if (farm.latitude && farm.longitude) {
      setActiveCenter([parseFloat(farm.latitude), parseFloat(farm.longitude)]);
    }
    setMobileView('map');
  };

  const totalAcres = farms.reduce((acc, f) => acc + (f.area_acres || 0), 0);
  const HeadingTag = embedded ? 'h2' : 'h1';

  return (
    <div className="space-y-3">
      {/* Mobile List / Map Switcher */}
      <div className="flex md:hidden items-center justify-between gap-2 bg-white dark:bg-[#13261F] p-1.5 rounded-2xl border border-gray-200 dark:border-[#1E3B2F]">
        <button
          type="button"
          onClick={() => setMobileView('list')}
          className={`flex-1 min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            mobileView === 'list' ? 'bg-[#096B50] text-white shadow-sm' : 'text-gray-600 dark:text-gray-300'
          }`}
        >
          <List size={15} /> {t('plot_list_view', 'Plot List')} ({farms.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileView('map')}
          className={`flex-1 min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            mobileView === 'map' ? 'bg-[#096B50] text-white shadow-sm' : 'text-gray-600 dark:text-gray-300'
          }`}
        >
          <MapIcon size={15} /> {t('map_view', 'Map View')}
        </button>
      </div>

      <div className={`flex flex-col md:flex-row w-full overflow-hidden bg-gray-50 dark:bg-[#0D1A15] transition-colors rounded-2xl border border-gray-200 dark:border-[#1E3B2F] shadow-sm ${embedded ? 'md:h-[620px]' : 'md:h-[calc(100dvh-7.5rem)]'}`}>
        <ConfirmModal
          isOpen={confirmModal.isOpen}
          onClose={() => setConfirmModal({ isOpen: false, id: null })}
          onConfirm={performDelete}
          title="Delete Farm Plot"
          message="Are you sure you want to delete this farm plot and its registered crops? This action cannot be undone."
          confirmText="Delete"
          isDanger={true}
        />

        {/* ─── LEFT SIDEBAR (List View) ─── */}
        <div className={`${mobileView === 'list' ? 'flex' : 'hidden md:flex'} w-full md:w-[360px] lg:w-[410px] bg-white dark:bg-[#13261F] border-b md:border-b-0 md:border-r border-gray-200 dark:border-[#1E3B2F] flex-col md:h-full z-10 shadow-sm shrink-0`}>
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-gray-100 dark:border-[#1E3B2F] bg-white dark:bg-[#13261F] shrink-0">
            <div className="flex justify-between items-center mb-4 gap-3">
              <HeadingTag className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <MapPin className="text-[#096B50] dark:text-[#D3F881] shrink-0" />
                {t("farm_plots", "Farm Plots")}
              </HeadingTag>
              <button
                type="button"
                onClick={openAddModal}
                className="bg-[#096B50] text-white px-3.5 min-w-[44px] min-h-[44px] rounded-xl hover:bg-[#103D32] transition shadow-sm flex items-center gap-1.5 text-xs font-bold cursor-pointer shrink-0"
                title="Add New Farm Plot"
                aria-label="Add New Farm Plot"
              >
                <Plus size={18} />
                <span className="hidden sm:inline">{t('add_plot_btn', 'Add Plot')}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#F7F9F4] dark:bg-[#0D1A15] p-3 rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
                <p className="text-xs text-gray-500 dark:text-gray-400 font-bold uppercase tracking-wider mb-1">{t("total_area")}</p>
                <p className="text-xl font-black text-gray-900 dark:text-white">{totalAcres.toFixed(1)} <span className="text-sm font-medium text-gray-500 dark:text-gray-400">{t("ac")}</span></p>
              </div>
              <div className="bg-[#096B50]/10 dark:bg-[#096B50]/25 p-3 rounded-xl border border-[#096B50]/20 dark:border-[#1E3B2F]">
                <p className="text-xs text-[#096B50] dark:text-[#D3F881] font-bold uppercase tracking-wider mb-1">{t("active_plots")}</p>
                <p className="text-xl font-black text-[#103D32] dark:text-white">{farms.length}</p>
              </div>
            </div>
          </div>

          {/* Scrollable Farm List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3.5 bg-[#F7F9F4]/60 dark:bg-[#0D1A15]/60">
            {loading ? (
              <p className="text-center py-10 text-gray-400 font-medium">{t("loading_the_data___")}</p>
            ) : farms.length === 0 ? (
              <div className="text-center py-5 sm:py-10 px-4">
                <div className="w-12 h-12 sm:w-14 sm:h-14 bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-full flex items-center justify-center mx-auto mb-2.5 sm:mb-3">
                  <Tractor className="text-[#096B50] dark:text-[#D3F881] w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <h3 className="text-gray-900 dark:text-white font-bold mb-1">{t("no_farms_mapped")}</h3>
                <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mb-4 pr-8 sm:pr-0">{t("add_your_first_farm_")}</p>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="w-full min-h-[44px] bg-[#096B50] text-white py-2.5 px-4 rounded-xl font-bold hover:bg-[#103D32] transition cursor-pointer"
                >
                  {t("map_new_farm", "Add Your First Plot")}
                </button>
              </div>
            ) : (
              farms.map(farm => {
                const boundaryAcres = computePolygonAcres(farm.boundary_points);
                return (
                  <motion.div
                    key={farm.id}
                    initial={{ opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    onClick={() => handleFarmClick(farm)}
                    className="bg-white dark:bg-[#13261F] rounded-2xl p-4 sm:p-5 border border-gray-200 dark:border-[#1E3B2F] shadow-sm hover:border-[#096B50] transition cursor-pointer group"
                  >
                    <div className="flex justify-between items-start gap-2 mb-3">
                      <div className="min-w-0">
                        <h3 className="font-bold text-gray-900 dark:text-white text-lg group-hover:text-[#096B50] dark:group-hover:text-[#D3F881] transition truncate">{farm.name}</h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 flex items-center gap-1 font-medium">
                          <Target size={12} className="shrink-0" />
                          <span>{farm.area_acres} {t("acres_label", "acres")} · {farm.crop || 'Mixed'}</span>
                        </p>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider shrink-0 ${farm.status === 'Active' ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'}`}>
                        {farm.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 mb-3.5">
                      {farm.soil_type && <span className="bg-[#F7F9F4] dark:bg-[#0D1A15] text-gray-700 dark:text-gray-300 text-xs px-2.5 py-1 rounded-lg font-medium border border-gray-200/70 dark:border-[#1E3B2F]">{farm.soil_type}</span>}
                      {farm.irrigation_type && <span className="bg-[#F7F9F4] dark:bg-[#0D1A15] text-gray-700 dark:text-gray-300 text-xs px-2.5 py-1 rounded-lg font-medium border border-gray-200/70 dark:border-[#1E3B2F]">{farm.irrigation_type}</span>}
                      {boundaryAcres && (
                        <span className="bg-[#096B50]/10 dark:bg-[#096B50]/25 text-[#096B50] dark:text-[#D3F881] text-xs px-2.5 py-1 rounded-lg font-bold">
                          GPS Boundary (~{boundaryAcres} ac)
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 pt-3 border-t border-gray-100 dark:border-[#1E3B2F]">
                      <Link
                        to={`/crops?farm_id=${farm.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="flex-1 min-w-[110px] min-h-[40px] bg-[#096B50]/10 dark:bg-[#096B50]/25 text-[#096B50] dark:text-[#D3F881] text-xs font-bold px-3 py-2 rounded-xl text-center hover:bg-[#096B50]/20 transition flex items-center justify-center gap-1"
                      >
                        {t("manage_crops")}<ChevronRight size={12} />
                      </Link>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setTracingFarm(farm);
                          setDraftBoundary(Array.isArray(farm.boundary_points) ? farm.boundary_points : []);
                          handleFarmClick(farm);
                        }}
                        className="px-3 min-h-[40px] bg-teal-50 dark:bg-teal-900/30 text-teal-800 dark:text-teal-200 rounded-xl text-xs font-bold hover:bg-teal-100 transition cursor-pointer"
                        title="Trace Plot Boundary"
                      >
                        Boundary
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); openEditModal(farm); }}
                        aria-label={`Edit ${farm.name}`}
                        className="min-w-[40px] min-h-[40px] p-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-700 transition flex items-center justify-center cursor-pointer"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleDeleteClick(farm.id); }}
                        aria-label={`Delete ${farm.name}`}
                        className="min-w-[40px] min-h-[40px] p-2 bg-red-50 dark:bg-rose-950/40 text-red-600 dark:text-rose-300 rounded-xl hover:bg-red-100 transition flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </motion.div>
                );
              })
            )}
          </div>
        </div>

        {/* ─── RIGHT AREA (Interactive Map) ─── */}
        <div className={`${mobileView === 'map' ? 'block' : 'hidden md:block'} flex-1 relative isolate bg-emerald-50/40 dark:bg-[#0D1A15] z-0 h-[420px] sm:h-[460px] md:h-full min-h-[360px] w-full`}>
          {/* Map Overlay Controls */}
          <div className="absolute top-3 right-3 sm:top-4 sm:right-4 z-[1001] flex flex-col gap-2 max-w-[260px]">
            <div className="bg-white/95 dark:bg-[#13261F]/95 backdrop-blur rounded-xl p-2.5 sm:p-3 shadow-lg border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-gray-700 dark:text-gray-200 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                <span>{farms.filter((f) => f.latitude && f.longitude).length}/{farms.length} Geo-Mapped Plots</span>
              </div>
              {tracingFarm && (
                <div className="pt-1.5 border-t border-gray-200 dark:border-[#1E3B2F] space-y-1.5">
                  <p className="text-xs text-[#096B50] dark:text-[#D3F881]">
                    Tap corners for {tracingFarm.name} ({draftBoundary.length} pts{tracedAcres ? ` • ~${tracedAcres} ac` : ''})
                  </p>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={handleSaveBoundary} className="px-2.5 py-1.5 rounded-lg bg-[#096B50] text-white text-xs cursor-pointer">Save</button>
                    <button type="button" onClick={() => setDraftBoundary([])} className="px-2.5 py-1.5 rounded-lg bg-gray-200 dark:bg-gray-700 text-xs cursor-pointer">Clear</button>
                    <button type="button" onClick={() => { setTracingFarm(null); setDraftBoundary([]); }} className="px-2.5 py-1.5 rounded-lg bg-red-100 text-red-700 text-xs cursor-pointer">Cancel</button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Map Layer Switcher (Street / Satellite / Hybrid) */}
          <div
            role="group"
            aria-label="Map view mode"
            className="absolute bottom-7 sm:bottom-4 left-3 z-[1001] bg-white/95 dark:bg-[#13261F]/95 backdrop-blur-md p-1 rounded-xl shadow-lg border border-gray-200 dark:border-[#1E3B2F] flex items-center gap-1"
          >
            {[
              { id: 'street', label: t('map_layer_street', 'Map'), icon: MapIcon },
              { id: 'satellite', label: t('map_layer_satellite', 'Satellite'), icon: Globe },
              { id: 'hybrid', label: t('map_layer_hybrid', 'Hybrid'), icon: Layers },
            ].map((mode) => {
              const Icon = mode.icon;
              const isSelected = mapLayer === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleSelectMapLayer(mode.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition cursor-pointer ${
                    isSelected
                      ? 'bg-[#096B50] text-white shadow-xs'
                      : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
                  }`}
                >
                  <Icon size={13} className="shrink-0" />
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>

          {(isDesktopViewport || mobileView === 'map') ? (
          <MapContainer center={activeCenter} zoom={13} maxZoom={20} style={{ height: '100%', width: '100%', minHeight: '360px' }} zoomControl={true}>
            <MapController center={activeCenter} triggerKey={`${mobileView}-${mapLayer}`} />
            <BoundaryClickHandler
              enabled={Boolean(tracingFarm)}
              onAddPoint={(pt) => setDraftBoundary((prev) => [...prev, pt])}
            />
            {mapLayer === 'street' ? (
              <TileLayer
                key="osm-street"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                maxZoom={19}
                className="map-tiles"
              />
            ) : (
              <>
                <TileLayer
                  key="esri-satellite"
                  attribution='Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics'
                  url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                  maxNativeZoom={19}
                  maxZoom={20}
                  className="satellite-tiles"
                />
                {mapLayer === 'hybrid' && (
                  <TileLayer
                    key="esri-labels"
                    url="https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
                    maxNativeZoom={19}
                    maxZoom={20}
                    className="satellite-tiles"
                  />
                )}
              </>
            )}
            {draftBoundary.length >= 2 && (
              <Polygon positions={draftBoundary} pathOptions={{ color: '#D3F881', fillColor: '#096B50', fillOpacity: 0.35, weight: 3 }} />
            )}
            {farms.map(farm => {
              if (!farm.latitude || !farm.longitude) return null;
              return (
                <React.Fragment key={farm.id}>
                  {Array.isArray(farm.boundary_points) && farm.boundary_points.length >= 3 && (
                    <Polygon
                      positions={farm.boundary_points}
                      pathOptions={{
                        color: mapLayer === 'street' ? '#096B50' : '#D3F881',
                        fillColor: mapLayer === 'street' ? '#10b981' : '#22c55e',
                        fillOpacity: mapLayer === 'street' ? 0.25 : 0.28,
                        weight: mapLayer === 'street' ? 2 : 3,
                      }}
                    />
                  )}
                  <Marker position={[parseFloat(farm.latitude), parseFloat(farm.longitude)]}>
                    <Popup className="farm-popup">
                      <div className="p-1">
                        <h4 className="font-bold text-gray-900 mb-1">{farm.name}</h4>
                        <p className="text-xs text-gray-600 mb-2">{farm.area_acres} acres · {farm.crop || 'Mixed'}</p>
                        <Link to={`/crops?farm_id=${farm.id}`} className="text-xs font-bold text-[#096B50] hover:underline">
                          {t("view_plot_crops", "View Plot Crops")}
                        </Link>
                      </div>
                    </Popup>
                  </Marker>
                </React.Fragment>
              );
            })}
          </MapContainer>
          ) : null}

          <style>{`
            html.dark .map-tiles {
              filter: invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%);
            }
            html.dark .satellite-tiles {
              filter: none;
            }
            .leaflet-popup-content-wrapper {
              border-radius: 12px;
              box-shadow: 0 10px 25px -5px rgba(0,0,0,0.1);
            }
          `}</style>
        </div>
      </div>

      {/* ── Add / Edit Modal ── */}
      <AnimatePresence>
        {showModal && (
          <motion.div className="fixed inset-0 z-[500] flex items-center justify-center p-3 sm:p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-gray-900/60 dark:bg-black/80 backdrop-blur-sm" onClick={() => setShowModal(false)} />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={editingFarm ? t('edit_farm_plot', 'Edit Farm Plot') : 'Register New Farm Plot'}
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col my-auto"
            >
              <div className="bg-white/90 dark:bg-[#13261F] border-b border-gray-100 dark:border-[#1E3B2F] px-4 sm:px-6 py-3.5 sm:py-4 flex justify-between items-center rounded-t-2xl sm:rounded-t-3xl shrink-0 z-10">
                <h3 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white tracking-tight">{editingFarm ? t('edit_farm_plot', 'Edit Farm Plot') : 'Register New Farm Plot'}</h3>
                <button type="button" onClick={() => setShowModal(false)} aria-label="Close modal" className="p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl transition cursor-pointer"><X size={20} /></button>
              </div>

              <div className="p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-y-auto">
                {/* Basic Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <FormField label="Farm Name *" value={form.name} onChange={v => setForm(p => ({ ...p, name: v }))} placeholder="e.g. North Field" />
                  <FormField label="Area (Acres) *" value={form.area_acres} onChange={v => setForm(p => ({ ...p, area_acres: v }))} placeholder="e.g. 5.5" type="number" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <FormField label="Primary Crop" value={form.crop} onChange={v => setForm(p => ({ ...p, crop: v }))} placeholder="e.g. Tomato, Wheat" />
                  <div>
                    <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">{t("status")}</label>
                    <select value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value }))}
                      className="w-full bg-gray-50 dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-gray-900 dark:text-white rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[#096B50] outline-none transition">
                      <option value="Active">{t("active", "Active")}</option>
                      <option value="Fallow">{t("fallow", "Fallow")}</option>
                      <option value="Harvested">{t("harvested", "Harvested")}</option>
                      <option value="Preparing">{t("preparing", "Preparing")}</option>
                    </select>
                  </div>
                </div>

                {/* Soil & Water */}
                <div className="border-t border-gray-100 dark:border-[#1E3B2F] pt-6">
                  <p className="text-xs font-black text-gray-500 dark:text-gray-400 mb-4 uppercase tracking-widest">{t("soil_irrigation_details", "Soil & Irrigation Details")}</p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <SelectField label="Soil Type" value={form.soil_type} onChange={v => setForm(p => ({ ...p, soil_type: v }))} options={SOIL_TYPES} />
                    <SelectField label="Water Source" value={form.water_source} onChange={v => setForm(p => ({ ...p, water_source: v }))} options={WATER_SOURCES} />
                    <SelectField label="Irrigation Type" value={form.irrigation_type} onChange={v => setForm(p => ({ ...p, irrigation_type: v }))} options={IRRIGATION_TYPES} />
                  </div>
                </div>

                {/* GPS */}
                <div className="border-t border-gray-100 dark:border-[#1E3B2F] pt-6">
                  <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
                    <p className="text-xs font-black text-gray-500 dark:text-gray-400 uppercase tracking-widest">{t("plot_location_gps", "Plot Location & GPS")}</p>
                    <button type="button" onClick={detectLocation} disabled={locating}
                      className="flex items-center gap-1.5 text-xs text-[#096B50] dark:text-[#D3F881] font-black uppercase tracking-wider bg-[#096B50]/10 dark:bg-[#096B50]/25 px-3 py-2 min-h-[38px] rounded-lg transition border border-[#096B50]/20 cursor-pointer">
                      <Navigation size={14} /> {locating ? 'Detecting...' : 'Use My GPS Location'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-4">
                    <div>
                      <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">{t("plot_location_label", "Village, Taluk, or District")}</label>
                      <div className="flex gap-2">
                        <input 
                          type="text" 
                          value={form.location_name} 
                          onChange={e => setForm(p => ({ ...p, location_name: e.target.value, latitude: '', longitude: '' }))} 
                          placeholder="e.g. Mandya, Karnataka" 
                          className="w-full bg-gray-50 dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-gray-900 dark:text-white rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[#096B50] outline-none transition placeholder-gray-400 dark:placeholder-gray-500" 
                        />
                        <button 
                          onClick={handleSearchLocation} 
                          className="bg-[#096B50]/15 dark:bg-[#096B50]/30 hover:bg-[#096B50]/25 text-[#096B50] dark:text-[#D3F881] px-4 sm:px-5 rounded-xl font-bold transition text-sm whitespace-nowrap shadow-sm cursor-pointer"
                          type="button"
                        >{t("find_on_map", "Find on Map")}</button>
                      </div>
                      {form.latitude && form.longitude && (
                        <p className="text-xs text-[#096B50] dark:text-[#D3F881] mt-2 font-medium">
                          {t("coords_saved_prefix", "GPS Coordinates Saved: ")}{parseFloat(form.latitude).toFixed(4)}, {parseFloat(form.longitude).toFixed(4)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Notes */}
                <div className="border-t border-gray-100 dark:border-[#1E3B2F] pt-6">
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">{t("plot_notes_label", "Plot Notes (Optional)")}</label>
                  <textarea
                    value={form.description}
                    onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
                    placeholder="Any additional notes about soil slope, drainage, or access..."
                    rows={3}
                    className="w-full bg-gray-50 dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-gray-900 dark:text-white rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[#096B50] outline-none resize-none transition"
                  />
                </div>
              </div>

              <div className="bg-gray-50 dark:bg-[#0D1A15] border-t border-gray-100 dark:border-[#1E3B2F] px-6 py-4 rounded-b-3xl flex gap-3 shrink-0">
                <button type="button" onClick={() => setShowModal(false)} className="flex-1 py-3 min-h-[44px] bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-xl font-bold text-gray-700 dark:text-gray-200 hover:bg-gray-50 transition cursor-pointer">{t("cancel")}</button>
                <button type="button" onClick={handleSave} disabled={saving}
                  className="flex-1 py-3 min-h-[44px] bg-[#096B50] text-white rounded-xl font-bold hover:bg-[#103D32] transition disabled:opacity-70 shadow-sm cursor-pointer">
                  {saving ? 'Saving Plot...' : editingFarm ? t('save_plot_changes', 'Save Changes') : t('register_farm_btn', 'Save Farm Plot')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const FormField = ({ label, value, onChange, placeholder, type = 'text' }) => (
  <div>
    <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">{label}</label>
    <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
      className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 text-gray-900 dark:text-white rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-emerald-500 outline-none transition placeholder-gray-400 dark:placeholder-gray-600" />
  </div>
);

const SelectField = ({ label, value, onChange, options }) => {
  const { t } = useTranslation();
  return (
    <div>
      <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">{label}</label>
      <select 
        value={value} 
        onChange={e => onChange(e.target.value)}
        className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 text-gray-900 dark:text-white rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-emerald-500 outline-none transition"
      >
        <option value="">{t("select___") || "Select..."}</option>
        {options.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
};

export default FarmManager;
