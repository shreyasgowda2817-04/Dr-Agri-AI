import RetryPanel from '../components/ui/RetryPanel';
import { useTranslation } from "react-i18next";
import { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import ConfirmModal from '../components/ui/ConfirmModal';
import { Link, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {Leaf, Plus, Trash2, Edit3, CalendarDays, X, Sprout, Camera, TrendingUp, QrCode, Printer, MapPin, CheckSquare, PieChart, Search, AlertTriangle} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import api from '../services/api';
import { toast } from 'react-toastify';
import { compressCropImage } from '../utils/imageUtils';
import PageTabBar from '../components/ui/PageTabBar';
import Calendar from './Calendar';

const FarmManager = lazy(() => import('./FarmManager'));
const Finance = lazy(() => import('./Finance'));

const CROP_STAGES = ['Seedling', 'Vegetative', 'Flowering', 'Fruiting', 'Ripening', 'Harvest', 'Post-Harvest'];

const STAGE_COLORS = {
  Seedling: 'bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-200',
  Vegetative: 'bg-green-100 text-green-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  Flowering: 'bg-pink-100 text-pink-800 dark:bg-pink-900/40 dark:text-pink-200',
  Fruiting: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200',
  Ripening: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  Harvest: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-200',
  'Post-Harvest': 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
};

const COMMON_CROPS = [
  'Tomato', 'Wheat', 'Rice', 'Maize', 'Cotton', 'Sugarcane', 'Soybean',
  'Groundnut', 'Sunflower', 'Bajra', 'Jowar', 'Potato', 'Onion', 'Chilli',
  'Banana', 'Mango', 'Grapes', 'Pomegranate', 'Cabbage', 'Brinjal'
];

const EMPTY_FORM = {
  farm_id: '', crop_name: '', variety: '', planting_date: '', expected_harvest_date: '',
  crop_stage: 'Seedling', area_acres: '', notes: ''
};

const CropManager = () => {
  const { t } = useTranslation();
  

  const [searchParams, setSearchParams] = useSearchParams();
  const farmIdFilter = searchParams.get('farm_id');
  const validCropTabs = ['crops', 'plots', 'tasks', 'finance'];
  const requestedTab = searchParams.get('tab');
  const normalizedRequested = requestedTab === 'calendar' ? 'tasks' : requestedTab;
  const activeTab = validCropTabs.includes(normalizedRequested) ? normalizedRequested : 'crops';

  const setActiveTab = (nextTab) => {
    const normalized = validCropTabs.includes(nextTab) ? nextTab : 'crops';
    const nextParams = new URLSearchParams(searchParams);
    if (normalized === 'crops') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', normalized);
    }
    setSearchParams(nextParams);
  };

  const [farms, setFarms] = useState([]);
  const [crops, setCrops] = useState([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingCrop, setEditingCrop] = useState(null);
  const [form, setForm] = useState({ ...EMPTY_FORM, farm_id: farmIdFilter || '' });
  const [saving, setSaving] = useState(false);
  const createKey = useRef(null);
  const submitLock = useRef(false);

  // Custom Confirm Modal State
  const [confirmModal, setConfirmModal] = useState({ isOpen: false, id: null });
  const [filterFarm, setFilterFarm] = useState(farmIdFilter || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [photoCrop, setPhotoCrop] = useState(null);
  const [photoNote, setPhotoNote] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [qrCrop, setQrCrop] = useState(null);

  useEffect(() => {
    fetchData();
  }, [filterFarm]);

  useEffect(() => {
    const nextFarmId = farmIdFilter || '';
    if (nextFarmId !== filterFarm) {
      setFilterFarm(nextFarmId);
    }
  }, [farmIdFilter]);

  const fetchData = async () => {
    setLoadFailed(false);
    

    setLoading(true);
    try {
      const [farmsRes, cropsRes] = await Promise.all([
        api.get('/farms'),
        api.get('/crops' + (filterFarm ? `?farm_id=${filterFarm}` : ''))
      ]);
      setFarms(farmsRes.data);
      setCrops(cropsRes.data);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const openAdd = () => {
    

    setEditingCrop(null);
    createKey.current = crypto.randomUUID();
    setForm({ ...EMPTY_FORM, farm_id: filterFarm || (farms[0]?.id || '') });
    setShowModal(true);
  };

  const openEdit = (crop) => {
    

    setEditingCrop(crop);
    setForm({
      farm_id: crop.farm_id || '',
      crop_name: crop.crop_name || '',
      variety: crop.variety || '',
      planting_date: crop.planting_date ? String(crop.planting_date).slice(0, 10) : '',
      expected_harvest_date: crop.expected_harvest_date ? String(crop.expected_harvest_date).slice(0, 10) : '',
      crop_stage: crop.crop_stage || 'Seedling',
      area_acres: crop.area_acres || '',
      notes: crop.notes || '',
    });
    setShowModal(true);
  };

  const handleSave = async () => {
    

    if (!form.farm_id || !form.crop_name?.trim()) {
      toast.error('Please select a farm and enter a crop name.');
      return;
    }
    if (form.planting_date && form.expected_harvest_date && new Date(form.expected_harvest_date) < new Date(form.planting_date)) {
      toast.error('Expected harvest date cannot be earlier than planting date.');
      return;
    }
    const parsedArea = form.area_acres ? parseFloat(form.area_acres) : null;
    if (parsedArea !== null) {
      if (parsedArea <= 0) {
        toast.error('Crop area must be greater than zero acres.');
        return;
      }
      const targetFarm = farms.find((f) => f.id === form.farm_id);
      if (targetFarm?.area_acres && parsedArea > Number(targetFarm.area_acres)) {
        toast.error(`Crop area cannot exceed plot size (${targetFarm.area_acres} acres).`);
        return;
      }
    }
    if (submitLock.current) return;
    submitLock.current = true;
    setSaving(true);
    try {
      const payload = {
        ...form,
        crop_name: form.crop_name.trim(),
        area_acres: parsedArea,
      };
      if (editingCrop) {
        const res = await api.put(`/crops/${editingCrop.id}`, payload);
        setCrops(prev => prev.map(c => c.id === editingCrop.id ? res.data : c));
        toast.success('Crop updated!');
      } else {
        const res = await api.post('/crops', { ...payload, idempotency_key: createKey.current ||= crypto.randomUUID() });
        setCrops(prev => [...prev, res.data]);
        toast.success('Crop registered!');
      }
      setShowModal(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save crop.');
    } finally {
      submitLock.current = false;
      setSaving(false);
    }
  };

  const handleCloseHarvestCycle = async (crop) => {
    try {
      const res = await api.post(`/crops/${crop.id}/close-harvest`);
      setCrops((prev) => prev.map((c) => (c.id === crop.id ? res.data : c)));
      toast.success(`${crop.crop_name} marked as harvested & closed.`);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not update crop harvest status.');
    }
  };

  const handleDeleteClick = (id) => {
    

    setConfirmModal({ isOpen: true, id });
  };

  const performDelete = async () => {
    

    try {
      await api.delete(`/crops/${confirmModal.id}`);
      setCrops(prev => prev.filter(c => c.id !== confirmModal.id));
      toast.success('Crop deleted');
    } catch {
      toast.error('Failed to delete crop');
    }
  };

  const getFarmName = (farmId) => farms.find(f => f.id === farmId)?.name || 'Unknown Farm';

  const daysUntilHarvest = (dateStr) => {
    if (!dateStr) return null;
    const diff = Math.ceil((new Date(dateStr) - new Date()) / (1000 * 60 * 60 * 24));
    return diff;
  };

  const handlePhotoFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !file.type?.startsWith('image/')) return;
    const compressed = await compressCropImage(file);
    const reader = new FileReader();
    reader.onload = () => setPhotoDataUrl(String(reader.result || ''));
    reader.readAsDataURL(compressed.file);
  };

  const handleSaveCropPhoto = async (e) => {
    e.preventDefault();
    if (!photoCrop || !photoDataUrl) return;
    setSavingPhoto(true);
    try {
      const res = await api.post(`/crops/${photoCrop.id}/photos`, {
        image_url: photoDataUrl,
        stage: photoCrop.crop_stage,
        notes: photoNote.trim(),
      });
      const addedPhoto = res.data?.photo;
      if (addedPhoto) {
        setCrops((prev) =>
          prev.map((c) => (c.id === photoCrop.id ? { ...c, images: [...(c.images || []), addedPhoto] } : c))
        );
        setPhotoCrop((prev) => (prev ? { ...prev, images: [...(prev.images || []), addedPhoto] } : prev));
      }
      setPhotoDataUrl('');
      setPhotoNote('');
      toast.success('Progress photo logged for crop comparison!');
    } catch {
      toast.error('Could not save crop photo.');
    } finally {
      setSavingPhoto(false);
    }
  };

  const totalLandAcres = useMemo(
    () => farms.reduce((sum, f) => sum + (Number(f.area_acres) || 0), 0),
    [farms]
  );

  const activeCropCount = useMemo(
    () => crops.filter((c) => c.is_active !== false && c.crop_stage !== 'Post-Harvest').length,
    [crops]
  );

  const attentionCount = useMemo(
    () => crops.filter((c) => (c.is_harvest_overdue || c.needs_stage_reconciliation) && c.crop_stage !== 'Post-Harvest').length,
    [crops]
  );

  const visibleCrops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return crops.filter((crop) => {
      if (stageFilter === 'ATTENTION') {
        if (!((crop.is_harvest_overdue || crop.needs_stage_reconciliation) && crop.crop_stage !== 'Post-Harvest')) {
          return false;
        }
      } else if (stageFilter !== 'ALL' && crop.crop_stage !== stageFilter) {
        return false;
      }
      if (!q) return true;
      const hay = `${crop.crop_name || ''} ${crop.variety || ''} ${crop.notes || ''} ${getFarmName(crop.farm_id)}`.toLowerCase();
      return hay.includes(q);
    });
  }, [crops, stageFilter, searchQuery, farms]);

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal({ isOpen: false, id: null })}
        onConfirm={performDelete}
        title="Delete Crop"
        message="Are you sure you want to delete this crop record? This action cannot be undone."
        confirmText="Delete"
        isDanger={true}
      />

      {/* Unified My Farm Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-3 sm:mb-4 gap-3">
        <div>
          <h1 className="text-[20px] sm:text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Leaf className="text-[#096B50] dark:text-[#D3F881] shrink-0" size={22} />
            {t("nav_my_farm", "My Farm")}
          </h1>
          <p className="text-gray-600 dark:text-gray-300 text-sm mt-0.5">
            {t("my_farm_subtitle", "Manage your farm plots, registered crops, daily tasks, and seasonal finances.")}
          </p>
        </div>
        {activeTab === 'crops' && (
          <button
            type="button"
            onClick={openAdd}
            className="w-full sm:w-auto justify-center bg-[#096B50] text-white px-5 py-2.5 min-h-[44px] rounded-xl font-bold flex items-center gap-2 hover:bg-[#103D32] transition shadow-sm text-sm cursor-pointer"
          >
            <Plus size={18} />{t("register_crop", "Register Crop")}
          </button>
        )}
      </div>

      {/* Tabs */}
      <PageTabBar
        ariaLabel="My Farm sections"
        tabs={[
          { id: 'crops', label: t('my_crops', 'Registered Crops'), icon: Sprout, count: loadFailed || loading ? undefined : crops.length },
          { id: 'plots', label: t('farm_plots', 'Farm Plots'), icon: MapPin, count: loadFailed || loading ? undefined : farms.length },
          { id: 'tasks', label: t('daily_tasks', 'Daily Tasks'), icon: CheckSquare },
          { id: 'finance', label: t('farm_finance', 'Farm Finance'), icon: PieChart },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === 'plots' ? (
        <Suspense fallback={<div className="py-12 text-center text-sm font-medium text-gray-500 dark:text-gray-400">Loading farm plots map...</div>}>
          <FarmManager embedded onPlotChanged={fetchData} />
        </Suspense>
      ) : activeTab === 'tasks' ? (
        <Calendar farmIdFilter={filterFarm} embedded viewMode="tasks" />
      ) : activeTab === 'finance' ? (
        <Suspense fallback={<div className="py-12 text-center text-sm font-medium text-gray-500 dark:text-gray-400">Loading farm finance ledger...</div>}>
          <Finance embedded />
        </Suspense>
      ) : loadFailed ? <RetryPanel retry={fetchData}/> : (
        <>
          {/* Real DB Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
            <button
              type="button"
              onClick={() => setActiveTab('plots')}
              className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F] text-left hover:border-[#096B50]/50 transition cursor-pointer"
            >
              <div className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">{t('farm_plots', 'Farm Plots')}</div>
              <div className="text-2xl font-black text-gray-900 dark:text-white mt-0.5">{farms.length}</div>
            </button>
            <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F]">
              <div className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">{t('total_land', 'Total Land')}</div>
              <div className="text-2xl font-black text-[#096B50] dark:text-[#D3F881] mt-0.5">
                {totalLandAcres % 1 === 0 ? totalLandAcres : totalLandAcres.toFixed(1)} <span className="text-xs font-bold">{t('acres_unit', 'ac')}</span>
              </div>
            </div>
            <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F]">
              <div className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">{t('active_crops', 'Active Crops')}</div>
              <div className="text-2xl font-black text-gray-900 dark:text-white mt-0.5">{activeCropCount}</div>
            </div>
            <button
              type="button"
              onClick={() => setStageFilter((prev) => (prev === 'ATTENTION' ? 'ALL' : 'ATTENTION'))}
              className={`p-3.5 sm:p-4 rounded-2xl border text-left transition cursor-pointer ${
                attentionCount > 0
                  ? 'bg-amber-50/80 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800/60'
                  : 'bg-white dark:bg-[#13261F] border-gray-200/80 dark:border-[#1E3B2F]'
              } ${stageFilter === 'ATTENTION' ? 'ring-2 ring-amber-500' : ''}`}
            >
              <div className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 flex items-center gap-1">
                {attentionCount > 0 && <AlertTriangle size={12} className="text-amber-600 dark:text-amber-400" />}
                {t('attention_needed', 'Attention Needed')}
              </div>
              <div className={`text-2xl font-black mt-0.5 ${attentionCount > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-gray-900 dark:text-white'}`}>
                {attentionCount}
              </div>
            </button>
          </div>

          {/* Search, Stage & Plot Filter Bar */}
          <div className="bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F] rounded-2xl p-3.5 mb-6 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('search_crops_placeholder', 'Search crop name, variety, or plot...')}
                  aria-label="Search crops"
                  className="w-full pl-10 pr-4 py-2.5 min-h-[44px] rounded-xl text-sm bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-[#096B50] outline-none"
                />
              </div>
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
                aria-label="Filter by growth stage"
                className="sm:w-52 px-3.5 py-2.5 min-h-[44px] rounded-xl text-sm font-bold bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-gray-800 dark:text-gray-100 outline-none focus:ring-2 focus:ring-[#096B50]"
              >
                <option value="ALL">All Stages ({crops.length})</option>
                {attentionCount > 0 && <option value="ATTENTION">Needs Attention ({attentionCount})</option>}
                {CROP_STAGES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>

            {farms.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-0.5 max-w-full">
                <FilterPill label="All Plots" active={filterFarm === ''} onClick={() => setFilterFarm('')} />
                {farms.map(f => (
                  <FilterPill key={f.id} label={f.name} active={filterFarm === f.id} onClick={() => setFilterFarm(f.id)} />
                ))}
              </div>
            )}
          </div>

      {/* Crop Grid */}
      {loading ? (
        <p className="text-center py-20 text-gray-400 dark:text-gray-500">{t("loading_crops___")}</p>
      ) : visibleCrops.length === 0 ? (
        <div className="text-center py-14 sm:py-16 bg-white dark:bg-[#13261F] rounded-3xl border border-dashed border-gray-200 dark:border-[#1E3B2F] p-5">
          <Leaf className="w-14 h-14 text-gray-300 dark:text-gray-600 mx-auto mb-3" />
          <h3 className="text-xl font-bold text-gray-800 dark:text-white mb-2">
            {crops.length > 0 ? t('no_matching_crops', 'No crops match your filter') : t("no_crops_registered_")}
          </h3>
          <p className="text-gray-500 dark:text-gray-400 mb-6 text-sm max-w-md mx-auto">
            {crops.length > 0
              ? 'Try clearing the search box or stage filter to see all registered crops.'
              : farms.length === 0
                ? t('create_plot_before_crop', 'Start by mapping a farm plot so you can assign crops, track tasks, and manage finances.')
                : t("register_crops_to_tr")}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            {crops.length > 0 ? (
              <button
                type="button"
                onClick={() => { setSearchQuery(''); setStageFilter('ALL'); setFilterFarm(''); }}
                className="bg-[#096B50] text-white px-5 py-3 min-h-[44px] rounded-xl font-bold hover:bg-[#103D32] transition text-sm cursor-pointer"
              >
                Reset Filters
              </button>
            ) : farms.length === 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('plots')}
                  className="bg-[#096B50] text-white px-6 py-3 min-h-[44px] rounded-xl font-bold hover:bg-[#103D32] transition text-sm inline-flex items-center gap-2 cursor-pointer"
                >
                  <MapPin size={16} /> {t('map_first_plot', 'Add Your First Farm Plot')}
                </button>
                <button
                  type="button"
                  onClick={openAdd}
                  className="bg-white dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-gray-800 dark:text-gray-200 px-5 py-3 min-h-[44px] rounded-xl font-bold hover:border-[#096B50] transition text-sm cursor-pointer"
                >
                  {t('register_first_crop', 'Register First Crop')}
                </button>
              </>
            ) : (
              <button onClick={openAdd} className="bg-[#096B50] text-white px-6 py-3 min-h-[44px] rounded-xl font-bold hover:bg-[#103D32] transition text-sm cursor-pointer">
                {t('register_first_crop', 'Register First Crop')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {visibleCrops.map(crop => {
            const harvestDays = daysUntilHarvest(crop.expected_harvest_date);
            return (
              <motion.div
                key={crop.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white dark:bg-[#13261F] rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] shadow-sm overflow-hidden hover:shadow-md transition"
              >
                {/* Stage Color Bar */}
                <div className="h-1.5 w-full" style={{ background: getStageGradient(crop.crop_stage) }} />

                <div className="p-5">
                  <div className="flex justify-between items-start gap-2 mb-3">
                    <div className="min-w-0">
                      <h3 className="font-extrabold text-gray-900 dark:text-white text-lg leading-tight truncate">{crop.crop_name}</h3>
                      {crop.variety && <p className="text-sm text-gray-500 dark:text-gray-400 truncate">{crop.variety}</p>}
                    </div>
                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${STAGE_COLORS[crop.crop_stage] || 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'}`}>
                      {crop.crop_stage || 'Unknown'}
                    </span>
                  </div>

                  {/* Farm badge */}
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-1.5 font-medium">
                    <MapPin size={13} className="text-[#096B50] dark:text-[#D3F881] shrink-0" />
                    <span className="truncate">{getFarmName(crop.farm_id)}{crop.area_acres ? ` · ${crop.area_acres} acres` : ''}</span>
                  </p>

                  {/* Growth Timeline Progress */}
                  {crop.growth_progress_pct > 0 && (
                    <div className="mb-3">
                      <div className="flex justify-between text-xs font-bold text-gray-500 dark:text-gray-400 mb-1">
                        <span>Growth Timeline</span>
                        <span className="text-[#096B50] dark:text-[#D3F881]">{crop.growth_progress_pct}%</span>
                      </div>
                      <div className="h-2 bg-gray-100 dark:bg-[#0D1A15] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#096B50] dark:bg-[#D3F881] rounded-full transition-all"
                          style={{ width: `${crop.growth_progress_pct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Validated Stage Yield Estimate */}
                  {crop.yield_estimate?.is_validated && (
                    <div className="mb-3 px-3 py-2 rounded-xl bg-[#096B50]/10 dark:bg-[#096B50]/25 text-[#103D32] dark:text-[#D3F881] text-xs font-bold flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1"><TrendingUp size={13} /> Est. Yield</span>
                      <span>{crop.yield_estimate.min_quintals}–{crop.yield_estimate.max_quintals} qtl</span>
                    </div>
                  )}

                  {/* Dates */}
                  <div className="space-y-1.5 mb-4">
                    {crop.planting_date && (
                      <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                        <CalendarDays size={13} className="text-green-500 shrink-0" />
                        <span>{t("planted_")}<strong>{new Date(crop.planting_date).toLocaleDateString()}</strong></span>
                      </div>
                    )}
                    {crop.expected_harvest_date && (
                      <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                        <CalendarDays size={13} className="text-amber-500 shrink-0" />
                        <span>{t("harvest_")}<strong>{new Date(crop.expected_harvest_date).toLocaleDateString()}</strong>
                          {harvestDays !== null && (
                            <span className={`ml-1.5 text-xs font-bold ${harvestDays < 0 ? 'text-red-500 dark:text-rose-400' : harvestDays < 14 ? 'text-amber-500 dark:text-amber-400' : 'text-green-600 dark:text-emerald-400'}`}>
                              ({harvestDays < 0 ? `${Math.abs(harvestDays)}d ago` : `${harvestDays}d`})
                            </span>
                          )}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Harvest Overdue Reconciliation Banner */}
                  {(crop.is_harvest_overdue || crop.needs_stage_reconciliation) && crop.crop_stage !== 'Post-Harvest' && (
                    <div className="mb-3 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 text-xs flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        Harvest overdue{crop.days_overdue ? ` (${crop.days_overdue}d)` : ''} — stage reconciliation needed
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCloseHarvestCycle(crop)}
                        className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700 transition shrink-0 cursor-pointer"
                      >
                        Mark Harvested
                      </button>
                    </div>
                  )}

                  {/* Notes */}
                  {crop.notes && (
                    <p className="text-xs text-gray-500 dark:text-gray-400 italic mb-4 line-clamp-2">{crop.notes}</p>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setPhotoCrop(crop)}
                      className="py-2 px-3 min-h-[40px] bg-[#096B50]/10 dark:bg-[#096B50]/25 text-[#096B50] dark:text-[#D3F881] rounded-xl text-xs font-bold hover:bg-[#096B50]/20 transition flex items-center gap-1 cursor-pointer"
                    >
                      <Camera size={13} /> Photos ({crop.images?.length || 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFilterFarm(crop.farm_id || '');
                        setActiveTab('tasks');
                      }}
                      className="py-2 px-3 min-h-[40px] bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-200 rounded-xl text-xs font-bold hover:bg-indigo-100 transition flex items-center gap-1 cursor-pointer"
                    >
                      <CalendarDays size={13} /> {t('daily_tasks', 'Daily Tasks')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrCrop(crop)}
                      className="p-2 min-w-[40px] min-h-[40px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-200 rounded-xl hover:bg-emerald-100 transition flex items-center justify-center cursor-pointer"
                      title="QR Crop Trace Record"
                      aria-label="QR Crop Trace Record"
                    >
                      <QrCode size={15} />
                    </button>
                    <button onClick={() => openEdit(crop)}
                      className="flex-1 py-2 px-3 min-h-[40px] bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 rounded-xl text-xs font-semibold hover:bg-gray-200 dark:hover:bg-gray-700 transition flex items-center justify-center gap-1 cursor-pointer">
                      <Edit3 size={14} />{t("edit")}</button>
                    <button onClick={() => handleDeleteClick(crop.id)}
                      aria-label={`Delete ${crop.crop_name}`}
                      className="p-2 min-w-[40px] min-h-[40px] bg-red-50 dark:bg-rose-950/40 text-red-500 dark:text-rose-300 rounded-xl hover:bg-red-100 transition flex items-center justify-center cursor-pointer">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
      </>
      )}

      {/* ── Modal ── */}
      <AnimatePresence>
        {showModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowModal(false)} />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={editingCrop ? 'Edit Crop' : 'Register Crop'}
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            >
              <div className="sticky top-0 bg-white dark:bg-[#13261F] border-b border-gray-100 dark:border-[#1E3B2F] px-6 py-4 flex justify-between items-center rounded-t-3xl z-10">
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">{editingCrop ? 'Edit Crop' : 'Register Crop'}</h3>
                <button type="button" onClick={() => setShowModal(false)} aria-label="Close modal" className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl text-gray-500 dark:text-gray-300"><X size={18} /></button>
              </div>

              <div className="p-6 space-y-4">
                {/* Farm */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t("farm__")}</label>
                  {farms.length === 0 ? (
                    <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                      <span>No farm plot found yet. Map a plot first to link your crop.</span>
                      <button
                        type="button"
                        onClick={() => { setShowModal(false); setActiveTab('plots'); }}
                        className="px-3 py-1.5 rounded-lg bg-[#096B50] text-white font-bold shrink-0 cursor-pointer"
                      >
                        Go to Farm Plots
                      </button>
                    </div>
                  ) : (
                    <select value={form.farm_id} onChange={e => setForm(p => ({ ...p, farm_id: e.target.value }))}
                      className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-[#096B50] outline-none bg-white dark:bg-[#0D1A15] text-gray-900 dark:text-white">
                      <option value="">{t("select_farm")}</option>
                      {farms.map(f => <option key={f.id} value={f.id}>{f.name} ({f.area_acres} ac)</option>)}
                    </select>
                  )}
                </div>

                {/* Crop Name with suggestions */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t("crop_name__")}</label>
                  <input
                    list="crop-suggestions"
                    value={form.crop_name}
                    onChange={e => setForm(p => ({ ...p, crop_name: e.target.value }))}
                    placeholder="e.g. Tomato"
                    className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-white dark:bg-[#0D1A15] text-gray-900 dark:text-white rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-[#096B50] outline-none"
                  />
                  <datalist id="crop-suggestions">
                    {COMMON_CROPS.map(c => <option key={c} value={c} />)}
                  </datalist>
                </div>

                <MField label="Variety (optional)" value={form.variety} onChange={v => setForm(p => ({ ...p, variety: v }))} placeholder="e.g. Cherry, Durum, Basmati" />

                {/* Stage */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t("crop_stage")}</label>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {CROP_STAGES.map(stage => (
                      <button
                        type="button"
                        key={stage}
                        onClick={() => setForm(p => ({ ...p, crop_stage: stage }))}
                        className={`py-2 px-1.5 rounded-xl text-xs font-bold transition border cursor-pointer ${
                          form.crop_stage === stage
                            ? 'border-[#096B50] bg-[#096B50]/10 dark:bg-[#096B50]/30 text-[#096B50] dark:text-[#D3F881]'
                            : 'border-gray-200 dark:border-[#1E3B2F] text-gray-600 dark:text-gray-300 hover:border-gray-300'
                        }`}
                      >
                        {stage}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dates */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <MField label="Planting Date" value={form.planting_date} onChange={v => setForm(p => ({ ...p, planting_date: v }))} type="date" />
                  <MField label="Expected Harvest" value={form.expected_harvest_date} onChange={v => setForm(p => ({ ...p, expected_harvest_date: v }))} type="date" />
                </div>

                <MField label="Area (Acres)" value={form.area_acres} onChange={v => setForm(p => ({ ...p, area_acres: v }))} placeholder="e.g. 2.5" type="number" />

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t("notes")}</label>
                  <textarea value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))}
                    placeholder="Any observations or notes about this crop..."
                    rows={3}
                    className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-white dark:bg-[#0D1A15] text-gray-900 dark:text-white rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-[#096B50] outline-none resize-none" />
                </div>
              </div>

              <div className="sticky bottom-0 bg-white dark:bg-[#13261F] border-t border-gray-100 dark:border-[#1E3B2F] px-6 py-4 rounded-b-3xl flex gap-3">
                <button type="button" onClick={() => setShowModal(false)} className="flex-1 py-3 min-h-[44px] border border-gray-200 dark:border-[#1E3B2F] rounded-xl font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition cursor-pointer">{t("cancel")}</button>
                <button type="button" onClick={handleSave} disabled={saving}
                  className="flex-1 py-3 min-h-[44px] bg-[#096B50] text-white rounded-xl font-bold hover:bg-[#103D32] transition disabled:opacity-70 cursor-pointer">
                  {saving ? 'Saving...' : editingCrop ? 'Update Crop' : 'Register Crop'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Before-and-After Growth Photo Comparison Modal */}
      {photoCrop && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-3xl max-w-2xl w-full p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-[#1E3B2F] pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-gray-900 dark:text-white">{photoCrop.crop_name} — Before & After Progress</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">Compare chronological crop field photos for {getFarmName(photoCrop.farm_id)}</p>
              </div>
              <button type="button" onClick={() => setPhotoCrop(null)} aria-label="Close photo modal" className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-300">
                <X size={18} />
              </button>
            </div>

            {photoCrop.images?.length >= 2 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F7F9F4] dark:bg-[#0D1A15] p-4 rounded-2xl border border-gray-200 dark:border-[#1E3B2F]">
                <div>
                  <div className="text-xs font-bold uppercase text-gray-500 dark:text-gray-400 mb-1">Before ({photoCrop.images[0].stage})</div>
                  <img src={photoCrop.images[0].image_url} alt="Before" className="w-full h-40 object-cover rounded-xl" />
                </div>
                <div>
                  <div className="text-xs font-bold uppercase text-[#096B50] dark:text-[#D3F881] mb-1">
                    Latest ({photoCrop.images[photoCrop.images.length - 1].stage})
                  </div>
                  <img src={photoCrop.images[photoCrop.images.length - 1].image_url} alt="After" className="w-full h-40 object-cover rounded-xl" />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {(photoCrop.images || []).map((img, i) => (
                <div key={img.id || i} className="border border-gray-100 dark:border-[#1E3B2F] rounded-xl overflow-hidden bg-gray-50 dark:bg-[#0D1A15]">
                  <img src={img.image_url} alt={img.stage || 'Crop'} className="w-full h-24 object-cover" />
                  <div className="p-2 text-xs">
                    <div className="font-bold text-gray-800 dark:text-gray-100">{img.stage}</div>
                    <div className="text-gray-400 dark:text-gray-500">{img.captured_at ? new Date(img.captured_at).toLocaleDateString() : ''}</div>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleSaveCropPhoto} className="space-y-3 border-t border-gray-100 dark:border-[#1E3B2F] pt-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <input type="file" accept="image/*" onChange={handlePhotoFileChange} className="text-xs flex-1 dark:text-gray-300" />
                <input
                  type="text"
                  value={photoNote}
                  onChange={(e) => setPhotoNote(e.target.value)}
                  placeholder="Observation notes..."
                  className="border border-gray-200 dark:border-[#1E3B2F] bg-white dark:bg-[#0D1A15] text-gray-900 dark:text-white rounded-xl px-3 py-2 text-xs flex-1"
                />
                <button
                  type="submit"
                  disabled={!photoDataUrl || savingPhoto}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl bg-[#096B50] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {savingPhoto ? 'Saving...' : 'Upload Photo'}
                </button>
              </div>
              <Link to="/scan?tab=history" className="inline-block text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
                View Disease Scan History for this crop →
              </Link>
            </form>
          </div>
        </div>
      )}

      {/* ── QR Crop Record Printable Modal ── */}
      {qrCrop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-gray-100 dark:border-[#1E3B2F] pb-3">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <QrCode size={18} className="text-[#096B50] dark:text-[#D3F881]" /> Traceable Crop Record
              </h3>
              <button type="button" onClick={() => setQrCrop(null)} aria-label="Close QR modal" className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl text-gray-500 dark:text-gray-300">
                <X size={18} />
              </button>
            </div>
            <div className="flex flex-col items-center gap-3 p-4 bg-[#F7F9F4] dark:bg-[#0D1A15] rounded-2xl border border-gray-200 dark:border-[#1E3B2F]">
              <div className="bg-white p-3 rounded-xl border border-gray-200">
                <QRCodeSVG
                  value={`${typeof window !== 'undefined' ? window.location.origin : 'https://dragri.ai'}/crops?crop_id=${encodeURIComponent(qrCrop.id)}`}
                  size={128}
                  fgColor="#103D32"
                  bgColor="#FFFFFF"
                />
              </div>
              <div className="text-center text-xs space-y-1">
                <p className="font-extrabold text-sm text-gray-900 dark:text-white">{qrCrop.crop_name}{qrCrop.variety ? ` (${qrCrop.variety})` : ''}</p>
                <p className="text-gray-600 dark:text-gray-300">Plot: {getFarmName(qrCrop.farm_id)} • Stage: {qrCrop.crop_stage || 'N/A'}</p>
                <p className="font-mono text-xs text-gray-500 dark:text-gray-400">ID: {qrCrop.id}</p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-2.5 min-h-[44px] rounded-xl bg-[#096B50] text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#103D32] cursor-pointer"
              >
                <Printer size={14} /> Print Trace Card
              </button>
              <button
                type="button"
                onClick={() => setQrCrop(null)}
                className="px-4 py-2.5 min-h-[44px] rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-gray-700 dark:text-gray-200 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const FilterPill = ({ label, active, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`px-4 py-2 min-h-[40px] rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap transition cursor-pointer ${
      active
        ? 'bg-[#096B50] text-white shadow-sm'
        : 'bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-gray-600 dark:text-gray-300 hover:border-[#096B50]'
    }`}
  >
    {label}
  </button>
);

const MField = ({ label, value, onChange, placeholder, type = 'text' }) => (
  <div>
    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{label}</label>
    <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
      className="w-full border border-gray-200 dark:border-[#1E3B2F] bg-white dark:bg-[#0D1A15] text-gray-900 dark:text-white rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-[#096B50] outline-none placeholder-gray-400" />
  </div>
);

const getStageGradient = (stage) => {
  

  const map = {
    Seedling: 'linear-gradient(to right, #84cc16, #65a30d)',
    Vegetative: 'linear-gradient(to right, #22c55e, #16a34a)',
    Flowering: 'linear-gradient(to right, #f472b6, #ec4899)',
    Fruiting: 'linear-gradient(to right, #fb923c, #ea580c)',
    Ripening: 'linear-gradient(to right, #fbbf24, #d97706)',
    Harvest: 'linear-gradient(to right, #facc15, #ca8a04)',
    'Post-Harvest': 'linear-gradient(to right, #9ca3af, #6b7280)',
  };
  return map[stage] || '#e5e7eb';
};

export default CropManager;
