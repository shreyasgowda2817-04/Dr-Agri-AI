import useSpeechRecognition from '../hooks/useSpeechRecognition';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSelector } from 'react-redux';
import {
  SlidersHorizontal, EllipsisVertical, Mic, Square,
  TrendingUp,
  TrendingDown,
  Brain,
  AlertCircle,
  IndianRupee,
  MapPin,
  Database,
  Bell,
  Search,
  Download,
  RefreshCw,
  Trash2,
  ArrowRight,
  Truck,
  CheckCircle2,
  Clock,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import {
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import api from '../services/api';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import useQueryTab from '../hooks/useQueryTab';
import PageTabBar from '../components/ui/PageTabBar';
import {
  classifyCommodityCategory,
  getLocalizedCropDisplay,
  matchesMultilingualCommoditySearch,
  scoreNlpCommodityMatch,
  searchAndRankCommodities,
} from '../utils/commodityTaxonomy';

const EMPTY_CATALOG = {
  states: [],
  districts_by_state: {},
  markets_by_district: {},
  commodities: [],
  categories: [],
  commodity_categories: {},
  commodities_by_category: {},
  commodities_by_state: {},
  commodities_by_market: {},
  varieties_by_commodity: {},
  grades_by_commodity: {},
  prediction_supported_commodities: [],
  prediction_supported_keys: [],
  counts: {
    states: 0,
    districts: 0,
    markets: 0,
    commodities: 0,
    categories: 0,
    prediction_supported_commodities: 0,
    total_records: 0,
  },
  sync_status: {},
};

const normalizeCatalog = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return EMPTY_CATALOG;
  }
  return {
    ...EMPTY_CATALOG,
    ...raw,
    states: Array.isArray(raw.states) ? raw.states : [],
    districts_by_state: raw.districts_by_state && typeof raw.districts_by_state === 'object' ? raw.districts_by_state : {},
    markets_by_district: raw.markets_by_district && typeof raw.markets_by_district === 'object' ? raw.markets_by_district : {},
    commodities: Array.isArray(raw.commodities) ? raw.commodities : [],
    categories: Array.isArray(raw.categories) ? raw.categories : [],
    commodity_categories: raw.commodity_categories && typeof raw.commodity_categories === 'object' ? raw.commodity_categories : {},
    commodities_by_category: raw.commodities_by_category && typeof raw.commodities_by_category === 'object' ? raw.commodities_by_category : {},
    commodities_by_state: raw.commodities_by_state && typeof raw.commodities_by_state === 'object' ? raw.commodities_by_state : {},
    commodities_by_market: raw.commodities_by_market && typeof raw.commodities_by_market === 'object' ? raw.commodities_by_market : {},
    varieties_by_commodity: raw.varieties_by_commodity && typeof raw.varieties_by_commodity === 'object' ? raw.varieties_by_commodity : {},
    grades_by_commodity: raw.grades_by_commodity && typeof raw.grades_by_commodity === 'object' ? raw.grades_by_commodity : {},
    prediction_supported_commodities: Array.isArray(raw.prediction_supported_commodities) ? raw.prediction_supported_commodities : [],
    prediction_supported_keys: Array.isArray(raw.prediction_supported_keys) ? raw.prediction_supported_keys : [],
    counts: raw.counts && typeof raw.counts === 'object' ? { ...EMPTY_CATALOG.counts, ...raw.counts } : EMPTY_CATALOG.counts,
    sync_status: raw.sync_status && typeof raw.sync_status === 'object' ? raw.sync_status : {},
  };
};

const matchProfileToken = (candidates, textSources) => {
  if (!Array.isArray(candidates) || candidates.length === 0) return '';
  const combined = textSources
    .filter(Boolean)
    .map((s) => String(s).toLowerCase())
    .join(' , ');
  if (!combined.trim()) return '';
  const parts = combined
    .split(/[,\-/]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const part of parts) {
    const exact = candidates.find((c) => c.toLowerCase() === part);
    if (exact) return exact;
  }
  for (const c of candidates) {
    if (combined.includes(c.toLowerCase())) return c;
  }
  return '';
};

const formatSyncTime = (isoStr) => {
  if (!isoStr) return null;
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString();
};

const CustomTooltip = ({ active, payload, label, t }) => {
  if (active && payload && payload.length) {
    const historical = payload.find((p) => p.dataKey === 'actual_price');
    const predicted = payload.find((p) => p.dataKey === 'predicted_price');
    const upper = payload.find((p) => p.dataKey === 'upper_bound');
    const lower = payload.find((p) => p.dataKey === 'lower_bound');

    return (
      <div className="bg-gray-900 text-white p-4 rounded-xl shadow-xl border border-gray-700 min-w-[200px]">
        <p className="text-gray-300 font-bold mb-2 text-xs uppercase tracking-wider">{label}</p>
        {historical && (
          <div className="flex justify-between items-center mb-1">
            <span className="text-gray-300 text-xs">{t('market_historical', 'Historical')}:</span>
            <span className="font-black text-base">₹{historical.value}</span>
          </div>
        )}
        {predicted && (
          <>
            <div className="flex justify-between items-center mb-1">
              <span className="text-emerald-300 text-xs">{t('market_predicted', 'Predicted')}:</span>
              <span className="font-black text-[#D3F881] text-base">₹{predicted.value}</span>
            </div>
            {upper && lower && (
              <div className="flex justify-between items-center text-xs text-gray-400 mt-2 pt-2 border-t border-gray-700">
                <span>{t('market_confidence_range', 'Range')}:</span>
                <span>₹{lower.value} - ₹{upper.value}</span>
              </div>
            )}
          </>
        )}
      </div>
    );
  }
  return null;
};

const CommodityPrices = () => {
  const { t, i18n } = useTranslation();
  const user = useSelector((s) => s?.auth?.user);
  const [activeTab, setActiveTab] = useQueryTab(['prices', 'predictor', 'alerts'], 'prices');

  // Dynamic Catalog from Backend
  const [catalog, setCatalog] = useState(EMPTY_CATALOG);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogReady, setCatalogReady] = useState(false);
  const [distinctCommodities, setDistinctCommodities] = useState(null);
  const appliedProfileDefaultsRef = useRef(false);
  const ratesReqIdRef = useRef(0);
  const ratesAbortRef = useRef(null);

  // Location, Category, Commodity, Variety & Grade Filters
  const savedKey = user?.id ? 'mandi-filters:' + user.id : null;
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1024);
  const [sheet, setSheet] = useState('');
  const dialogRef = useRef(null);
  const editingFilters = sheet === 'filters';
  const copy = text => text.split('|')[{kn:1,hi:2}[i18n.language?.slice(0,2)] || 0];
  const voice = useSpeechRecognition(i18n.language, {continuous:false});
  useEffect(() => {
    const resize = () => setCompact(window.innerWidth < 1024);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    if (!compact || !sheet) return;
    const node = dialogRef.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (node.showModal) node.showModal();
    else node.open = true;
    return () => { node.close?.(); document.body.style.overflow = overflow; };
  }, [compact, sheet]);
  useEffect(() => { setSheet(''); }, [compact,activeTab]);

  const [category, setCategory] = useState('');
  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const [market, setMarket] = useState('');
  const [crop, setCrop] = useState('');
  const [commoditySearch, setCommoditySearch] = useState('');
  const [variety, setVariety] = useState('');
  const [grade, setGrade] = useState('');
  const [horizon, setHorizon] = useState(7);

  // Rates Tab State
  const [rates, setRates] = useState([]);
  const [ratesSummary, setRatesSummary] = useState(null);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [ratesError, setRatesError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('price_desc');
  const [transportCost, setTransportCost] = useState('');
  const [priceUnit, setPriceUnit] = useState('quintal'); // 'quintal' | 'kg'
  const [page, setPage] = useState(1);

  // Predictor Tab State
  const [loadingPredict, setLoadingPredict] = useState(false);
  const [forecast, setForecast] = useState(null);
  const [predictError, setPredictError] = useState(null);

  // MongoDB Price Alerts State
  const [alerts, setAlerts] = useState([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertTarget, setAlertTarget] = useState('');
  const [alertCondition, setAlertCondition] = useState('above');
  const [savingAlert, setSavingAlert] = useState(false);

  // Load Dynamic Catalog
  const loadCatalog = useCallback(async (forceRefresh = false) => {
    setCatalogLoading(true);
    try {
      const res = await api.get('/commodity/catalog', {
        params: forceRefresh ? { refresh: true } : undefined,
      });
      const parsed = normalizeCatalog(res?.data);
      setCatalog(parsed);
      return parsed;
    } catch {
      return EMPTY_CATALOG;
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadCatalog(false)
      .then((loaded) => {
        if (!active || appliedProfileDefaultsRef.current) return;
        appliedProfileDefaultsRef.current = true;
        if (savedKey) {
          try {
            const saved = JSON.parse(sessionStorage.getItem(savedKey));
            if (saved && (!saved.state || loaded.states.includes(saved.state)) &&
                ['state','district','market','category','crop','variety','grade'].every(k=>typeof saved[k] === 'string')) {
              setState(saved.state);
              setDistrict(saved.district);
              setMarket(saved.market);
              setCategory(saved.category);
              setCrop(saved.crop);
              setVariety(saved.variety);
              setGrade(saved.grade);
              return;
            }
          } catch { /* Storage can be disabled. Use the existing profile defaults. */ }
        }
        if (loaded.states.length > 0) {
          const matchedState =
            matchProfileToken(loaded.states, [user?.state, user?.location]) ||
            loaded.states.find((s) => s.toLowerCase() === 'karnataka') ||
            loaded.states[0];
          setState(matchedState);

          const stateDists = loaded.districts_by_state[matchedState] || [];
          const matchedDist = matchProfileToken(stateDists, [user?.district, user?.location]);
          if (matchedDist) {
            setDistrict(matchedDist);
          }
        }
      })
      .finally(() => {
        if (active) setCatalogReady(true);
      });
    return () => {
      active = false;
    };
  }, [loadCatalog, savedKey, user?.district, user?.location, user?.state]);

  useEffect(() => {
    if (!savedKey || !compact || !catalogReady || activeTab !== 'prices') return;
    try {
      sessionStorage.setItem(savedKey, JSON.stringify({state,district,market,category,crop,variety,grade}));
    } catch { /* Filters still work without storage. */ }
  }, [savedKey, compact, catalogReady, activeTab, state, district, market, category, crop, variety, grade]);

  // Fetch distinct commodities from complete DB for current location filters (never from paginated rates)
  useEffect(() => {
    if (!catalogReady) return;
    let active = true;
    api
      .get('/commodity/commodities', {
        params: {
          ...(state ? { state } : {}),
          ...(district ? { district } : {}),
          ...(market ? { market } : {}),
          ...(category ? { category } : {}),
        },
      })
      .then((res) => {
        if (active && Array.isArray(res?.data?.commodities)) {
          setDistinctCommodities(res.data.commodities);
        } else if (active) {
          setDistinctCommodities(null);
        }
      })
      .catch(() => {
        if (active) setDistinctCommodities(null);
      });
    return () => {
      active = false;
    };
  }, [catalogReady, category, district, market, state]);

  // Derived Cascading Options
  const availableStates = useMemo(() => {
    if (catalog.states.length > 0) return catalog.states;
    const fromRates = Array.from(new Set(rates.map((r) => r.state).filter(Boolean))).sort();
    return fromRates;
  }, [catalog.states, rates]);

  const stateDistricts = useMemo(() => {
    if (state && Array.isArray(catalog.districts_by_state[state])) {
      return catalog.districts_by_state[state];
    }
    return Array.from(new Set(Object.values(catalog.districts_by_state).flat())).sort();
  }, [catalog.districts_by_state, state]);

  const districtMarkets = useMemo(() => {
    if (state && district) {
      const exact = catalog.markets_by_district[`${state}||${district}`];
      if (Array.isArray(exact)) return exact;
    }
    if (state) {
      const prefix = `${state}||`;
      return Array.from(
        new Set(
          Object.entries(catalog.markets_by_district)
            .filter(([k]) => k.startsWith(prefix))
            .flatMap(([, list]) => list || [])
        )
      ).sort();
    }
    return Array.from(new Set(Object.values(catalog.markets_by_district).flat())).sort();
  }, [catalog.markets_by_district, district, state]);

  const baseCommodities = useMemo(() => {
    let list = [];
    if (Array.isArray(distinctCommodities) && distinctCommodities.length > 0) {
      list = distinctCommodities;
    } else if (state && district && market && Array.isArray(catalog.commodities_by_market[`${state}||${district}||${market}`]) && catalog.commodities_by_market[`${state}||${district}||${market}`].length > 0) {
      list = catalog.commodities_by_market[`${state}||${district}||${market}`];
    } else if (state && Array.isArray(catalog.commodities_by_state[state])) {
      list = catalog.commodities_by_state[state];
    } else if (catalog.commodities.length > 0) {
      list = catalog.commodities;
    } else {
      list = Array.from(new Set(rates.map((r) => r.commodity).filter(Boolean))).sort();
    }
    if (category) {
      list = list.filter((c) => classifyCommodityCategory(c, catalog.commodity_categories) === category);
    }
    return list;
  }, [catalog.commodities, catalog.commodities_by_market, catalog.commodities_by_state, catalog.commodity_categories, category, distinctCommodities, district, market, rates, state]);

  const availableCategories = useMemo(() => {
    if (Array.isArray(catalog.categories) && catalog.categories.length > 0) return catalog.categories;
    const derived = new Set(
      catalog.commodities.map((c) => classifyCommodityCategory(c, catalog.commodity_categories))
    );
    return Array.from(derived).sort();
  }, [catalog.categories, catalog.commodities, catalog.commodity_categories]);

  const filteredCommodities = useMemo(() => {
    const q = commoditySearch.trim();
    if (!q) return baseCommodities;
    return searchAndRankCommodities(baseCommodities, q, catalog.commodity_categories);
  }, [baseCommodities, catalog.commodity_categories, commoditySearch]);

  const availableVarieties = useMemo(() => {
    const set = new Set();
    if (crop && Array.isArray(catalog.varieties_by_commodity[crop])) {
      catalog.varieties_by_commodity[crop].forEach((v) => set.add(v));
    } else if (!crop) {
      Object.values(catalog.varieties_by_commodity).forEach((arr) =>
        (arr || []).forEach((v) => set.add(v))
      );
    }
    rates.forEach((r) => {
      if (!crop || r.commodity?.toLowerCase() === crop.toLowerCase()) {
        if (r.variety) set.add(r.variety);
        (r.varieties || []).forEach((v) => set.add(v));
      }
    });
    return Array.from(set).sort();
  }, [catalog.varieties_by_commodity, crop, rates]);

  const availableGrades = useMemo(() => {
    const set = new Set();
    if (crop && Array.isArray(catalog.grades_by_commodity[crop])) {
      catalog.grades_by_commodity[crop].forEach((g) => set.add(g));
    } else if (!crop) {
      Object.values(catalog.grades_by_commodity).forEach((arr) =>
        (arr || []).forEach((g) => set.add(g))
      );
    }
    rates.forEach((r) => {
      if (!crop || r.commodity?.toLowerCase() === crop.toLowerCase()) {
        if (r.grade) set.add(r.grade);
        (r.grades || []).forEach((g) => set.add(g));
      }
    });
    return Array.from(set).sort();
  }, [catalog.grades_by_commodity, crop, rates]);

  const handleCategoryChange = (nextCategory) => {
    setCategory(nextCategory);
    setCommoditySearch('');
    setVariety('');
    setGrade('');
    setPage(1);
    if (crop && nextCategory && classifyCommodityCategory(crop, catalog.commodity_categories) !== nextCategory) {
      setCrop('');
    }
  };

  const handleStateChange = (nextState) => {
    setState(nextState);
    setDistrict('');
    setMarket('');
    setCommoditySearch('');
    setVariety('');
    setGrade('');
    setRates([]);
    setRatesSummary(null);
    setPage(1);

    const nextStateCrops = nextState ? catalog.commodities_by_state[nextState] || [] : catalog.commodities;
    if (crop && nextStateCrops.length > 0 && !nextStateCrops.includes(crop)) {
      setCrop('');
    }
  };

  const handleDistrictChange = (nextDist) => {
    setDistrict(nextDist);
    setCommoditySearch('');
    setMarket('');
    setVariety('');
    setGrade('');
    setRates([]);
    setRatesSummary(null);
    setPage(1);
  };

  const handleMarketChange = (nextMarket) => {
    setVariety('');
    setGrade('');
    setMarket(nextMarket);
    setCommoditySearch('');
    setRates([]);
    setRatesSummary(null);
    setPage(1);
    if (nextMarket && state && district) {
      const mktCrops = catalog.commodities_by_market[`${state}||${district}||${nextMarket}`] || [];
      if (crop && mktCrops.length > 0 && !mktCrops.includes(crop)) {
        setCrop('');
      }
    }
  };

  const handleCropChange = (nextCrop) => {
    setCrop(nextCrop);
    setVariety('');
    setGrade('');
    setPage(1);
  };

  const handleCommoditySearchChange = (val) => {
    setCommoditySearch(val);
    const trimmed = val.trim();
    if (trimmed) {
      const ranked = searchAndRankCommodities(baseCommodities, trimmed, catalog.commodity_categories);
      if (ranked.length === 1) {
        handleCropChange(ranked[0]);
      } else if (ranked.length > 1 && scoreNlpCommodityMatch(ranked[0], trimmed, catalog.commodity_categories) === 100) {
        handleCropChange(ranked[0]);
      }
    }
  };

  const selectCrop = value => {
    setCommoditySearch('');
    handleCropChange(value);
  };
  const searchCrop = value => {
    if (crop) handleCropChange('');
    handleCommoditySearchChange(value);
  };
  const { finalTranscript, resetTranscript } = voice;
  const searchRef = useRef(null);
  useEffect(() => { searchRef.current = searchCrop; });
  useEffect(() => {
    if (compact && activeTab === 'prices' && finalTranscript) {
      searchRef.current(finalTranscript.trim().replace(/[.?!।]+$/, ''));
      resetTranscript();
    }
  }, [finalTranscript, resetTranscript, activeTab, compact]);

  const handleCommoditySearchKeyDown = (e) => {
    if (e.key === 'Enter' && commoditySearch.trim()) {
      e.preventDefault();
      if (filteredCommodities.length > 0) {
        handleCropChange(filteredCommodities[0]);
      }
    }
  };

  const loadMarketRates = useCallback(
    async (syncLive = false) => {
      if (ratesAbortRef.current) {
        ratesAbortRef.current.abort();
      }
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      ratesAbortRef.current = controller;
      const reqId = ++ratesReqIdRef.current;

      setRatesLoading(true);
      setRatesError(null);
      try {
        const res = await api.get('/commodity/rates', {
          params: {
            ...(state ? { state } : {}),
            ...(district ? { district } : {}),
            ...(market ? { market } : {}),
            ...(category ? { category } : {}),
            ...(crop ? { crop } : {}),
            ...(variety ? { variety } : {}),
            ...(grade ? { grade } : {}),
            ...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
            page,
            limit: 24,
            ...(syncLive ? { sync_live: true } : {}),
          },
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (reqId !== ratesReqIdRef.current) return;
        setRates(Array.isArray(res?.data?.rates) ? res.data.rates : []);
        setRatesSummary(res?.data?.summary || null);
        if (syncLive) {
          loadCatalog(true);
        }
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED' || reqId !== ratesReqIdRef.current) {
          return;
        }
        setRates([]);
        setRatesSummary(null);
        setRatesError(
          err?.response?.data?.detail ||
            t('market_error_msg', 'Could not load APMC commodity rates. Please check your connection and try again.')
        );
      } finally {
        if (reqId === ratesReqIdRef.current) {
          setRatesLoading(false);
        }
      }
    },
    [category, crop, district, grade, loadCatalog, market, page, searchQuery, state, t, variety]
  );

  const loadAlerts = useCallback(async () => {
    setAlertsLoading(true);
    try {
      const res = await api.get('/commodity/alerts');
      setAlerts(Array.isArray(res?.data?.alerts) ? res.data.alerts : []);
    } catch {
      setAlerts([]);
    } finally {
      setAlertsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'prices' && catalogReady && !editingFilters) {
      loadMarketRates(false);
    }
  }, [activeTab, catalogReady, loadMarketRates, editingFilters]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const effectivePredictState = state || availableStates[0] || 'Karnataka';
  const effectivePredictDistrict = district || stateDistricts[0] || '';
  const effectivePredictMarket = market || districtMarkets[0] || '';
  const effectivePredictCrop =
    crop ||
    catalog.prediction_supported_commodities.find((c) => baseCommodities.includes(c)) ||
    baseCommodities[0] ||
    '';

  const runPrediction = useCallback(
    async (targetParams = null) => {
      const reqPayload = targetParams || {
        crop: effectivePredictCrop,
        state: effectivePredictState,
        district: effectivePredictDistrict,
        market: effectivePredictMarket,
        horizonDays: Number(horizon) || 7,
      };
      if (!reqPayload.crop || !reqPayload.market) {
        setPredictError(t('market_prediction_requires_history', 'Price comparison is active. Select a commodity & mandi with 30+ daily records to forecast.'));
        return;
      }
      setLoadingPredict(true);
      setPredictError(null);
      setForecast(null);

      try {
        const res = await api.post('/commodity/predict', reqPayload);
        if (res?.data?.predictionAvailable) {
          setForecast(res.data);
        } else {
          const msg = res?.data?.message || t('failed_to_load_commodity_f', 'Prediction unavailable for this market.');
          setPredictError(msg);
          toast.error(msg);
        }
      } catch (err) {
        const msg =
          err?.response?.data?.message ||
          err?.response?.data?.detail ||
          t('failed_to_load_commodity_f', 'Failed to load forecast');
        setPredictError(msg);
        toast.error(msg);
      } finally {
        setLoadingPredict(false);
      }
    },
    [effectivePredictCrop, effectivePredictDistrict, effectivePredictMarket, effectivePredictState, horizon, t]
  );

  const handlePredictSubmit = async (e) => {
    e.preventDefault();
    await runPrediction();
  };

  const handleJumpToPredictor = (item) => {
    const nextState = item.state || state;
    const nextDistrict = item.district || district;
    const nextMarket = item.market || market;
    const nextCrop = item.commodity || crop;

    setState(nextState);
    setDistrict(nextDistrict);
    setMarket(nextMarket);
    setCommoditySearch('');
    setCrop(nextCrop);
    setActiveTab('predictor');
    runPrediction({
      crop: nextCrop,
      state: nextState,
      district: nextDistrict,
      market: nextMarket,
      horizonDays: Number(horizon) || 7,
    });
  };

  const handleCreateAlert = async (e) => {
    e?.preventDefault?.();
    const numericTarget = Number(alertTarget);
    if (!numericTarget || numericTarget <= 0) {
      toast.error('Please enter a valid target price (₹/Qtl).');
      return;
    }
    const alertCrop = effectivePredictCrop;
    const alertState = effectivePredictState;
    const alertDistrict = effectivePredictDistrict || stateDistricts[0] || alertState;
    const alertMarket = effectivePredictMarket || districtMarkets[0] || alertDistrict;

    if (!alertCrop || !alertMarket) {
      toast.error('Select a valid commodity and mandi first.');
      return;
    }

    setSavingAlert(true);
    try {
      const res = await api.post('/commodity/alerts', {
        crop: alertCrop,
        state: alertState,
        district: alertDistrict,
        market: alertMarket,
        target_price: numericTarget,
        condition: alertCondition,
      });
      if (res?.data?.id) {
        setAlerts((prev) => [res.data, ...prev]);
        setAlertTarget('');
        toast.success(
          res.data.triggered_now
            ? `Alert saved — ${alertCrop} is already at ₹${res.data.current_price}!`
            : `Price watch alert saved for ${alertMarket} (${alertCrop})`
        );
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Sign in to save persistent price alerts.');
    } finally {
      setSavingAlert(false);
    }
  };

  const handleDeleteAlert = async (alertId) => {
    try {
      await api.delete(`/commodity/alerts/${alertId}`);
      setAlerts((prev) => prev.filter((a) => a.id !== alertId));
      toast.info('Price alert deleted');
    } catch {
      toast.error('Could not delete price alert.');
    }
  };

  const filteredRates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const stLow = state.trim().toLowerCase();
    const distLow = district.trim().toLowerCase();
    const mktLow = market.trim().toLowerCase();
    const cropLow = crop.trim().toLowerCase();
    const list = rates.filter((r) => {
      if (stLow && String(r.state || '').trim().toLowerCase() !== stLow) return false;
      if (distLow && String(r.district || '').trim().toLowerCase() !== distLow) return false;
      if (mktLow && String(r.market || '').trim().toLowerCase() !== mktLow) return false;
      if (cropLow && String(r.commodity || '').trim().toLowerCase() !== cropLow) return false;
      if (category && classifyCommodityCategory(r.commodity, catalog.commodity_categories) !== category) return false;
      if (!q) return true;
      return (
        String(r.market || '').toLowerCase().includes(q) ||
        String(r.district || '').toLowerCase().includes(q) ||
        matchesMultilingualCommoditySearch(r.commodity, q) ||
        classifyCommodityCategory(r.commodity, catalog.commodity_categories).toLowerCase().includes(q) ||
        String(r.variety || '').toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return (a.modal_price || 0) - (b.modal_price || 0);
      if (sortBy === 'name_asc') return String(a.market || '').localeCompare(String(b.market || ''));
      return (b.modal_price || 0) - (a.modal_price || 0);
    });
  }, [catalog.commodity_categories, category, crop, district, market, rates, searchQuery, sortBy, state]);

  const handleExportCsv = () => {
    if (!filteredRates.length) return;
    const isKg = priceUnit === 'kg';
    const factor = isKg ? 0.01 : 1;
    const unitLabel = isKg ? 'kg' : 'Quintal';
    const headers = ['State', 'District', 'Market', 'Commodity', 'Variety', 'Grade', 'Min Price', 'Max Price', 'Modal Price', 'Net Return', 'Change %', 'Unit', 'Date', 'Status'];
    const rawCost = Math.max(0, Number(transportCost) || 0);
    const unitCost = isKg ? rawCost / 100 : rawCost;
    const fmt = (val) => (isKg ? Number(val * factor).toFixed(2) : Math.round(Number(val || 0)));
    const lines = [
      headers.join(','),
      ...filteredRates.map((r) =>
        [
          r.state,
          r.district,
          r.market,
          r.commodity,
          r.variety || 'FAQ',
          r.grade || 'FAQ',
          fmt(r.min_price),
          fmt(r.max_price),
          fmt(r.modal_price),
          isKg ? Math.max(0, Number(r.modal_price || 0) * factor - unitCost).toFixed(2) : Math.max(0, Math.round((r.modal_price || 0) - unitCost)),
          r.change_pct ?? '',
          unitLabel,
          r.date,
          r.price_status === 'live' ? 'Live Today' : 'Recorded',
        ]
          .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mandi-rates-${(crop || 'all').toLowerCase()}-${(state || 'india').toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const costNum = Math.max(0, Number(transportCost) || 0);
  const lastSyncDisplay = formatSyncTime(ratesSummary?.last_successful_sync_at || catalog.sync_status?.last_successful_sync_at);
  const isLiveFeedActive = Boolean(ratesSummary?.live_data_available);

  const openSheet = name => {
    if (voice.isListening) voice.stopListening();
    setSheet(name);
  };
  const resetFilters = () => {
    handleStateChange('');
    handleCropChange('');
    setCategory('');
    setSearchQuery('');
    setTransportCost('');
    setSortBy('price_desc');
  };
  const chips = [
    ['state',state,()=>handleStateChange('')],
    ['district',district,()=>handleDistrictChange('')],
    ['market',market,()=>handleMarketChange('')],
    ['category',category,()=>handleCategoryChange('')],
    ['crop',crop && getLocalizedCropDisplay(crop,i18n.language),()=>selectCrop('')],
    ['variety',variety,()=>{setVariety('');setPage(1);}],
    ['grade',grade,()=>{setGrade('');setPage(1);}],
    ['search',searchQuery,()=>{setSearchQuery('');setPage(1);}],
    ['transport',transportCost && '₹'+transportCost+'/q',()=>setTransportCost('')],
  ];
  // Only infer a single commodity when every result is on this page.
  const totalRows = ratesSummary?.total_results ?? ratesSummary?.markets_count;
  const comparableCrop = crop || (rates.length && rates.length === totalRows &&
    rates.every(row => row.commodity === rates[0].commodity) ? rates[0].commodity : '');
  const filterPanel = (
          <div className="bg-white dark:bg-[#13261F] p-4 sm:p-5 rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-end [&>div]:min-w-0">
              {/* 1. State */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t('market_state_label', 'State')}
                </label>
                <select
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                  value={state}
                  onChange={(e) => handleStateChange(e.target.value)}
                  aria-label="Select state"
                >
                  <option value="">{t('market_all_option', 'All States')}</option>
                  {availableStates.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              {/* 2. District */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t('market_district_label', 'District')}
                </label>
                <select
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                  value={district}
                  onChange={(e) => handleDistrictChange(e.target.value)}
                  aria-label="Select district"
                >
                  <option value="">{t('market_all_option', 'All Districts')}</option>
                  {stateDistricts.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>

              {/* 3. Market (Mandi) */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t('market_mandi_label', 'Market (Mandi)')}
                </label>
                <select
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                  value={market}
                  onChange={(e) => handleMarketChange(e.target.value)}
                  aria-label="Select market"
                >
                  <option value="">{t('market_all_option', 'All Markets')}</option>
                  {districtMarkets.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>

              {/* Agricultural Category */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t('market_category_label', 'Category')}
                </label>
                <select
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  aria-label="Select category"
                >
                  <option value="">{t('market_all_option', 'All Categories')}</option>
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 items-end [&>div]:min-w-0">
              {/* 4. Searchable Commodity Selector */}
              <div className="col-span-2 space-y-1.5">
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
                  {t('market_crop_label', 'Commodity')} ({baseCommodities.length})
                </label>
                <div className="flex gap-2">
                  {!compact && <div className="relative flex-1 min-w-0">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      value={commoditySearch}
                      onChange={(e) => handleCommoditySearchChange(e.target.value)}
                      onKeyDown={handleCommoditySearchKeyDown}
                      placeholder={t('market_commodity_search_placeholder', 'Try: aalu, bhindi, ರಾಗಿ, ಟೊಮೆಟೊ price...')}
                      aria-label="Search commodity"
                      className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl pl-8 pr-7 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                    />
                    {commoditySearch && (
                      <button
                        type="button"
                        onClick={() => setCommoditySearch('')}
                        aria-label="Clear commodity search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>}
                  <select
                    className="w-full md:w-44 border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-2.5 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                    value={crop}
                    onChange={(e) => selectCrop(e.target.value)}
                    aria-label="Select commodity"
                    disabled={catalogLoading && baseCommodities.length === 0}
                  >
                    <option value="">{t('market_all_option', 'All Commodities')}</option>
                    {(compact ? baseCommodities : filteredCommodities).map((c) => (
                      <option key={c} value={c}>{getLocalizedCropDisplay(c, i18n.language)}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 5. Variety */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t('market_variety_label', 'Variety')}
                </label>
                <select
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                  value={variety}
                  onChange={(e) => {
                    setVariety(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Select variety"
                >
                  <option value="">{t('market_all_option', 'All Varieties')}</option>
                  {availableVarieties.map((v) => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
              </div>

              {/* 6. Grade */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t('market_grade_label', 'Grade')}
                </label>
                <select
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                  value={grade}
                  onChange={(e) => {
                    setGrade(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Select grade"
                >
                  <option value="">{t('market_all_option', 'All Grades')}</option>
                  {availableGrades.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>

              {/* Transport Cost */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  <Truck size={12} className="inline mr-1 text-[#047857]" />
                  {t('market_transport_cost', 'Transport Cost / Qtl (₹)')}
                </label>
                <input
                  type="number"
                  min="0"
                  aria-label={t("market_transport_cost", "Transport Cost / Qtl (₹)")} placeholder="e.g. 150"
                  value={transportCost}
                  onChange={(e) => setTransportCost(e.target.value)}
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                />
              </div>

              {/* Quick Filter / Sort */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {copy("Sort|ವಿಂಗಡಿಸಿ|क्रम")}
                </label>
                <select
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  aria-label="Sort markets"
                >
                  <option value="price_desc">{compact ? copy('High to low|ಗರಿಷ್ಠ ಮೊದಲು|अधिक से कम') : t('market_sort_highest', 'Highest Price First')}</option>
                  <option value="price_asc">{compact ? copy('Low to high|ಕನಿಷ್ಠ ಮೊದಲು|कम से अधिक') : t('market_sort_lowest', 'Lowest Price First')}</option>
                  <option value="name_asc">{compact ? copy('Mandi A–Z|ಮಂಡಿ A–Z|मंडी A–Z') : t('market_sort_name', 'Market Name (A-Z)')}</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="relative flex-1 min-w-0 max-w-md">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder={t('market_search_placeholder', 'Search market or district...')}
                  aria-label="Search market or district"
                  className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl pl-9 pr-3 py-2 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                />
              </div>

              {!compact && filteredCommodities.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCropChange('')}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                      crop === ''
                        ? 'bg-[#047857] text-white'
                        : 'bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-[#1E3B2F]'
                    }`}
                  >
                    {t('market_all_option', 'All')}
                  </button>
                  {filteredCommodities.slice(0, 8).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => handleCropChange(c)}
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                        crop === c
                          ? 'bg-[#047857] text-white'
                          : 'bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-[#1E3B2F] hover:border-[#047857]'
                      }`}
                    >
                      {getLocalizedCropDisplay(c, i18n.language)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

  );
  const tools = copy('Market tools|ಮಾರುಕಟ್ಟೆ ಆಯ್ಕೆಗಳು|मंडी विकल्प');
  return (
    <div className="w-full max-w-7xl mx-auto space-y-1 lg:space-y-5">
      {compact && <>
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold">{activeTab==='prices'?copy('Mandi prices|ಮಾರುಕಟ್ಟೆ ಬೆಲೆ|मंडी भाव'):activeTab==='alerts'?t('market_tab_alerts','Price Alerts'):t('price_predictor','Price Predictor')}</h1>
          {activeTab!=='prices' && <button className="text-sm p-2 font-semibold" onClick={()=>setActiveTab('prices')}>{copy('Prices|ಬೆಲೆ|भाव')}</button>}
          <button type="button" className="grid place-items-center size-11" aria-label={tools} aria-haspopup="dialog" onClick={()=>openSheet('tools')}><EllipsisVertical size={21}/></button>
        </div>
        {sheet && <dialog ref={dialogRef} aria-labelledby="price-sheet-title" onCancel={()=>setSheet('')}
          onClick={e=>{if(e.target===dialogRef.current)setSheet('');}}
          className="m-auto mb-0 w-full max-w-lg max-h-[90dvh] rounded-t-3xl bg-white dark:bg-gray-900 dark:text-white backdrop:bg-black/40 overflow-y-auto overscroll-contain [&_select]:min-h-11 [&_input]:min-h-11">
          <div className="sticky top-0 z-10 bg-white dark:bg-gray-900 flex justify-between items-center px-4 py-2 border-b dark:border-gray-700">
            <h2 id="price-sheet-title" className="text-lg font-bold">{sheet==='filters'?copy('Filters|ಫಿಲ್ಟರ್|फ़िल्टर'):tools}</h2>
            <button type="button" aria-label={copy('Close|ಮುಚ್ಚಿ|बंद करें')} className="grid size-11 place-items-center" onClick={()=>setSheet('')}><X size={20}/></button>
          </div>
          {sheet==='filters'?<>
            {filterPanel}
            <div className="sticky bottom-0 bg-white dark:bg-gray-900 flex gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] font-semibold">
              <button className="px-4 min-h-12 rounded-xl border" onClick={resetFilters}>{copy('Reset|ಮರುಹೊಂದಿಸಿ|रीसेट')}</button>
              <button className="flex-1 min-h-12 rounded-xl bg-emerald-700 text-white" onClick={()=>setSheet('')}>{copy('Show results|ಫಲಿತಾಂಶ ನೋಡಿ|नतीजे देखें')}</button>
            </div>
          </>:<div className="grid gap-2 p-5 pb-10 [&_button]:min-h-12 [&_button]:flex [&_button]:items-center [&_button]:gap-3">
            <button onClick={()=>{setSheet('');setActiveTab('prices');}}><MapPin size={18}/>{t('commodity_prices','Commodity Prices')}</button>
            <button onClick={()=>{setSheet('');setActiveTab('predictor');}}><Brain size={18}/>{t('price_predictor','Price Predictor')}</button>
            <button onClick={()=>{setSheet('');setActiveTab('alerts');}}><Bell size={18}/>{t('market_tab_alerts','Price Alerts')} ({alerts.length})</button>
            {activeTab==='prices' && filteredRates.length>0 && <button onClick={handleExportCsv}><Download size={18}/>{t('market_export_csv','Export CSV')}</button>}
            {lastSyncDisplay && <p className="text-sm">{t('market_last_synced','Last Synced')} · {lastSyncDisplay}</p>}
          </div>}
        </dialog>}
      </>}
      {!compact && <>
      {/* Page Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
        <div>
          <h1 className="text-[20px] sm:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">
            {t('market_title', 'Market Insights & Mandi Prices')}
          </h1>
          <p className="text-gray-600 dark:text-gray-300 font-medium text-sm mt-0.5">
            {t('market_subtitle', 'Compare APMC mandi rates, transport-adjusted returns, price alerts, and ML price forecasts.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {catalog.counts?.commodities > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-[#1E3B2F]">
              {catalog.counts.commodities} {t('market_crop_label', 'Commodities')} • {catalog.counts.markets || ratesSummary?.markets_count || 0} Mandis
            </span>
          )}
          {ratesSummary && (
            <div
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border ${
                isLiveFeedActive
                  ? 'bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/40 dark:text-[#D3F881] dark:border-emerald-800'
                  : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-800'
              }`}
            >
              <Database size={13} />
              <span>
                {isLiveFeedActive
                  ? t('market_status_live', 'Live Today')
                  : `${t('market_status_recorded', 'Recorded')}${ratesSummary.latest_date ? ` • ${ratesSummary.latest_date}` : ''}`}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Internal Tabs */}
      <PageTabBar
        tabs={[
          { id: 'prices', label: t('commodity_prices', 'Commodity Prices'), icon: MapPin },
          { id: 'predictor', label: t('price_predictor', 'Price Predictor'), icon: Brain },
          { id: 'alerts', label: t('market_tab_alerts', 'Price Alerts'), icon: Bell, count: alerts.length },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      </>}
      {/* ─── TAB 1: MANDI RATES & COMPARISON ─── */}
      {activeTab === 'prices' && (
        <div className="space-y-1 lg:space-y-5">
          {compact ? (
            <>
              <div className="sticky top-14 sm:top-16 z-20 space-y-2 py-2 bg-gray-50 dark:bg-gray-900">
                <div className="flex gap-2">
                  <div className="relative flex items-center min-w-0 flex-1">
                    <Search size={17} className="absolute left-3 text-gray-500"/>
                    <input type="search" aria-label="Search commodity" placeholder={copy('Search crops|ಬೆಳೆ ಹುಡುಕಿ|फसल खोजें')}
                      value={commoditySearch} onChange={e=>searchCrop(e.target.value)} onKeyDown={handleCommoditySearchKeyDown}
                      className="min-w-0 w-full h-12 pl-9 pr-11 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-base"/>
                    {voice.hasSupport && <button type="button" aria-label={voice.isListening ? 'Stop voice search' : 'Voice search'} onClick={voice.toggleListening}
                      className="absolute right-0 grid place-items-center size-11 text-emerald-700 dark:text-emerald-300">
                      {voice.isListening ? <Square size={17}/> : <Mic size={19}/>}
                    </button>}
                  </div>
                  <button type="button" aria-haspopup="dialog" onClick={()=>openSheet('filters')}
                    className="inline-flex gap-1.5 items-center px-3 bg-emerald-700 rounded-xl text-white font-semibold text-sm">
                    <SlidersHorizontal size={16}/>{copy('Filters|ಫಿಲ್ಟರ್|फ़िल्टर')}
                  </button>
                </div>
                {(voice.error || voice.isListening) && <p role="status" className="text-sm">{voice.error || voice.interimTranscript || copy('Listening…|ಕೇಳುತ್ತಿದ್ದೇನೆ…|सुन रहा हूँ…')}</p>}
                <div className="flex gap-2 overflow-x-auto whitespace-nowrap text-sm items-center">
                  {chips.map(([key,value,remove])=>value && <button type="button" key={key} onClick={remove}
                    className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-50 min-h-9 px-3">
                    {value}<X size={14}/>
                  </button>)}
                  {filteredCommodities.filter(c=>c!==crop).slice(0,8).map(c=>
                    <button type="button" key={c} className="min-h-9 px-3 rounded-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800" onClick={()=>selectCrop(c)}>
                      {getLocalizedCropDisplay(c,i18n.language)}
                    </button>)}
                </div>
                {commoditySearch && !filteredCommodities.length && <p role="status" className="text-sm">{copy('No matching crop. Try another name.|ಬೆಳೆ ಸಿಗಲಿಲ್ಲ.|फसल नहीं मिली।')}</p>}
              </div>
              {ratesSummary && <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                <Clock size={15} className={isLiveFeedActive?'text-emerald-600':'text-amber-600'}/>
                <span className="flex-1">{isLiveFeedActive?t('market_status_live','Live Today'):t('market_status_recorded','Recorded')} · {ratesSummary.latest_date || '—'}</span>
                <button type="button" aria-label={t('refresh','Refresh')} className="grid place-items-center size-11" onClick={()=>loadMarketRates(Boolean(ratesSummary.live_api_configured))}><RefreshCw size={17} className={ratesLoading?'animate-spin':''}/></button>
              </div>}
            </>
          ) : filterPanel}

          {/* Honest Farmer Data Provenance Banner (Zero Developer Key Warnings) */}
          {!compact && ratesSummary && (
            <div
              className={`px-4 py-3 rounded-2xl border text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-2 ${
                isLiveFeedActive
                  ? 'bg-emerald-50/80 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-amber-50/80 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  {isLiveFeedActive
                    ? t('market_live_banner', 'Live Agmarknet / APMC rate feed connected.')
                    : t(
                        'market_live_unavailable_banner',
                        'Latest prices are temporarily unavailable. Showing previously recorded market prices.'
                      )}
                </span>
                {ratesSummary.latest_date && (
                  <span className="inline-flex items-center gap-1 text-xs opacity-85">
                    <Clock size={12} /> {t('market_reporting_date', 'Reported')}: {ratesSummary.latest_date}
                  </span>
                )}
                {lastSyncDisplay && (
                  <span className="text-xs opacity-85">
                    {t('market_last_synced', 'Last Synced')}: {lastSyncDisplay}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => loadMarketRates(Boolean(ratesSummary.live_api_configured))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-[#0D1A15] font-bold text-[#047857] dark:text-[#D3F881] cursor-pointer text-xs"
                >
                  <RefreshCw size={12} /> {t('refresh', 'Refresh')}
                </button>
                {filteredRates.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#047857] text-white font-bold cursor-pointer text-xs"
                  >
                    <Download size={12} /> {t('market_export_csv', 'Export CSV')}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* KPI Summary Cards */}
          {comparableCrop && !ratesLoading && ratesSummary && ratesSummary.markets_count > 0 && (
            <details open={!compact}>
              <summary className="lg:hidden cursor-pointer py-2 font-semibold">{copy("Compare prices|ಬೆಲೆ ಹೋಲಿಸಿ|भाव तुलना")} · {getLocalizedCropDisplay(comparableCrop,i18n.language)}</summary>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-white dark:bg-[#13261F] p-4 rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F]">
                <p className="text-xs font-bold text-gray-500 dark:text-gray-400">{t('market_highest_kpi', 'Highest Price Mandi')}</p>
                <p className="text-2xl font-black text-[#047857] dark:text-[#D3F881] mt-1">
                  {ratesSummary.highest_price
                    ? priceUnit === 'kg'
                      ? `₹${(Number(ratesSummary.highest_price) / 100).toFixed(2)}/kg`
                      : `₹${ratesSummary.highest_price}`
                    : '—'}
                </p>
                <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 truncate">
                  {ratesSummary.highest_market || '—'} • {priceUnit === 'kg' ? 'per kg' : 'per Quintal'}
                </p>
              </div>

              <div className="bg-white dark:bg-[#13261F] p-4 rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F]">
                <p className="text-xs font-bold text-gray-500 dark:text-gray-400">{copy("Average modal price|ಸರಾಸರಿ ಬೆಲೆ|औसत भाव")}</p>
                <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">
                  {ratesSummary.average_modal_price
                    ? priceUnit === 'kg'
                      ? `₹${(Number(ratesSummary.average_modal_price) / 100).toFixed(2)}/kg`
                      : `₹${ratesSummary.average_modal_price}`
                    : '—'}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {getLocalizedCropDisplay(comparableCrop,i18n.language)} • {state || 'India'} ({priceUnit === 'kg' ? 'per kg' : 'per Qtl'})
                </p>
              </div>

              <div className="bg-white dark:bg-[#13261F] p-4 rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F]">
                <p className="text-xs font-bold text-gray-500 dark:text-gray-400">{t('market_lowest_kpi', 'Lowest Price Mandi')}</p>
                <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">
                  {ratesSummary.lowest_price
                    ? priceUnit === 'kg'
                      ? `₹${(Number(ratesSummary.lowest_price) / 100).toFixed(2)}/kg`
                      : `₹${ratesSummary.lowest_price}`
                    : '—'}
                </p>
                <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 truncate">
                  {ratesSummary.lowest_market || '—'} • {priceUnit === 'kg' ? 'per kg' : 'per Quintal'}
                </p>
              </div>

              <div className="bg-white dark:bg-[#13261F] p-4 rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F]">
                <p className="text-xs font-bold text-gray-500 dark:text-gray-400">{copy("Price records|ಬೆಲೆ ದಾಖಲೆಗಳು|भाव रिकॉर्ड")}</p>
                <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">{totalRows}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{ratesSummary.latest_date || 'Latest'}</p>
              </div>
            </div>
            </details>
          )}

          {/* Error or Rates Grid + Pagination */}
          <div className="bg-white dark:bg-[#13261F] p-3 md:p-5 rounded-2xl sm:rounded-3xl border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-gray-900 dark:text-white text-lg">
                  {crop || t('market_all_option', 'All Commodities')} • {state || 'India'} ({totalRows ?? filteredRates.length})
                </h2>
                {ratesLoading && rates.length > 0 && (
                  <span className="text-xs font-semibold text-[#047857] dark:text-[#D3F881] inline-flex items-center gap-1">
                    <RefreshCw size={12} className="animate-spin" />
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-gray-200 dark:border-[#1E3B2F] p-0.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setPriceUnit('quintal')}
                    className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${priceUnit === 'quintal' ? 'bg-[#047857] text-white' : 'text-gray-600 dark:text-gray-300'}`}
                  >
                    ₹ / Quintal
                  </button>
                  <button
                    type="button"
                    onClick={() => setPriceUnit('kg')}
                    className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${priceUnit === 'kg' ? 'bg-[#047857] text-white' : 'text-gray-600 dark:text-gray-300'}`}
                  >
                    ₹ / kg
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('predictor')}
                  className="hidden lg:block px-3.5 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#065f46] cursor-pointer"
                >
                  {t('price_predictor', 'Price Predictor')}
                </button>
              </div>
            </div>

            {ratesError ? (
              <div className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-sm text-rose-900 dark:text-rose-200 font-semibold">
                  <AlertCircle size={18} className="shrink-0" />
                  <span>{ratesError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => loadMarketRates(false)}
                  className="px-4 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold cursor-pointer"
                >
                  {t('retry', 'Retry')}
                </button>
              </div>
            ) : ratesLoading && rates.length === 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 animate-pulse">
                {[1, 2, 3, 4, 5, 6].map((idx) => (
                  <div key={idx} className="h-36 rounded-2xl bg-gray-100 dark:bg-slate-800" />
                ))}
              </div>
            ) : filteredRates.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 py-6 text-center">
                {t('market_empty_msg', 'No APMC commodity rate data found matching these filters.')}
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {filteredRates.map((m, idx) => {
                    const isKg = priceUnit === 'kg';
                    const factor = isKg ? 0.01 : 1;
                    const displayModal = m.modal_price > 0 ? (isKg ? (m.modal_price / 100).toFixed(2) : m.modal_price) : 0;
                    const displayMin = isKg ? (Number(m.min_price || 0) / 100).toFixed(2) : m.min_price;
                    const displayMax = isKg ? (Number(m.max_price || 0) / 100).toFixed(2) : m.max_price;
                    const unitCost = isKg ? costNum / 100 : costNum;
                    const netReturn = m.modal_price && costNum > 0
                      ? Math.max(0, Number(m.modal_price * factor - unitCost)).toFixed(isKg ? 2 : 0)
                      : null;
                    const chg = m.change_pct;
                    const rowIsLive = m.price_status === 'live';
                    return (
                      <div
                        key={`${m.state}-${m.district}-${m.market}-${m.commodity}-${idx}`}
                        className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/80 dark:border-[#1E3B2F] flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-gray-900 dark:text-white text-base truncate">
                                  {getLocalizedCropDisplay(m.commodity, i18n.language)}
                                </span>
                                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-[#047857] dark:bg-emerald-950/40 dark:text-emerald-300">
                                  {m.category || classifyCommodityCategory(m.commodity, catalog.commodity_categories)}
                                </span>
                                <span
                                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                    rowIsLive
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                      : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  }`}
                                >
                                  {rowIsLive ? t('market_status_live', 'Live Today') : t('market_status_recorded', 'Recorded')}
                                </span>
                              </div>
                              <div className="text-xs font-semibold text-gray-700 dark:text-gray-200 truncate mt-0.5">
                                {m.market} • {m.district}
                              </div>
                              <div className="text-xs text-gray-500 dark:text-gray-400 truncate">
                                {m.variety || 'FAQ'} • {m.grade || 'FAQ'}
                              </div>
                            </div>
                            {chg !== null && chg !== undefined && (
                              <span
                                className={`inline-flex items-center gap-0.5 text-xs font-bold px-2 py-0.5 rounded-full shrink-0 ${
                                  chg >= 0
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                                }`}
                              >
                                {chg >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                                {chg > 0 ? `+${chg}%` : `${chg}%`}
                              </span>
                            )}
                          </div>

                          <div className="mt-2.5 flex items-baseline gap-2">
                            <span className="text-2xl font-black text-[#047857] dark:text-[#D3F881]">
                              {m.modal_price > 0 ? `₹${displayModal}` : t('market_price_unavailable', 'Price unavailable')}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-gray-400">
                              / {isKg ? 'kg (1 Qtl = 100 kg)' : (m.unit || 'Quintal')}
                            </span>
                          </div>

                          <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                            {t('market_min_max_range', 'Min–Max')}: ₹{displayMin} – ₹{displayMax} • {m.date}
                          </div>

                          {netReturn !== null && (
                            <div className="mt-1.5 text-xs font-bold text-[#096B50] dark:text-[#D3F881]">
                              {t('market_net_rate', 'Est. Net Return')}: ₹{netReturn} / {isKg ? 'kg' : 'Quintal'}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleJumpToPredictor(m)}
                          className="w-full py-2 px-3 rounded-xl border border-[#047857]/30 bg-white dark:bg-[#13261F] text-[#047857] dark:text-[#D3F881] text-xs font-bold hover:bg-[#047857] hover:text-white transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Brain size={14} />
                          <span>
                            {m.prediction_eligible === false && !ratesSummary?.live_api_configured
                              ? `${t('market_open_predictor', 'Forecast This Mandi')} (History building)`
                              : t('market_open_predictor', 'Forecast This Mandi')}
                          </span>
                          <ArrowRight size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {ratesSummary && ratesSummary.total_pages > 1 && (
                  <div className="flex items-center justify-between pt-3 border-t border-gray-100 dark:border-[#1E3B2F] text-sm">
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      Page {ratesSummary.page} of {ratesSummary.total_pages} ({ratesSummary.total_results} total)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft size={14} /> Previous
                      </button>
                      <button
                        type="button"
                        disabled={page >= ratesSummary.total_pages}
                        onClick={() => setPage((p) => Math.min(ratesSummary.total_pages, p + 1))}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Next <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ─── TAB 2: ML PRICE PREDICTOR ─── */}
      {activeTab === 'predictor' && (
        <div className="space-y-6">
          <div className="px-4 py-3 rounded-2xl bg-emerald-50/70 dark:bg-[#13261F] border border-emerald-200/80 dark:border-[#1E3B2F] text-xs sm:text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2.5">
            <Brain size={16} className="text-[#047857] shrink-0" />
            <span>{t('market_prediction_requires_history', 'Price comparison is active for all stored commodities. ML forecasting activates automatically once 30+ daily records exist for this mandi & commodity.')}</span>
          </div>

          <form
            onSubmit={handlePredictSubmit}
            className="bg-white dark:bg-[#13261F] p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5 items-end"
          >
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                {t('market_state_label', 'State')}
              </label>
              <select
                className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                value={effectivePredictState}
                onChange={(e) => handleStateChange(e.target.value)}
              >
                {availableStates.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                {t('market_district_label', 'District')}
              </label>
              <select
                className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                value={effectivePredictDistrict}
                onChange={(e) => handleDistrictChange(e.target.value)}
              >
                {stateDistricts.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                {t('market_mandi_label', 'Market (Mandi)')}
              </label>
              <select
                className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                value={effectivePredictMarket}
                onChange={(e) => handleMarketChange(e.target.value)}
              >
                {districtMarkets.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                {t('market_crop_label', 'Commodity')}
              </label>
              <select
                className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                value={effectivePredictCrop}
                onChange={(e) => handleCropChange(e.target.value)}
              >
                {baseCommodities.map((c) => {
                  const mlReady =
                    catalog.prediction_supported_keys.includes(
                      `${effectivePredictState}||${effectivePredictDistrict}||${effectivePredictMarket}||${c}`
                    ) || catalog.prediction_supported_commodities.includes(c);
                  return (
                    <option key={c} value={c}>
                      {mlReady ? getLocalizedCropDisplay(c, i18n.language) : `${getLocalizedCropDisplay(c, i18n.language)} (Price Lookup)`}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                {t('market_horizon_label', 'Horizon')}
              </label>
              <select
                className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-[#047857]"
                value={horizon}
                onChange={(e) => setHorizon(Number(e.target.value))}
                aria-label="Forecast horizon"
              >
                <option value={7}>7 Days</option>
                <option value={14}>14 Days</option>
              </select>
            </div>

            <div>
              <button
                type="submit"
                disabled={loadingPredict}
                className="w-full bg-[#047857] hover:bg-[#065f46] text-white font-bold py-2.5 px-4 rounded-xl transition flex items-center justify-center gap-2 disabled:opacity-50 text-sm cursor-pointer"
              >
                <Brain size={17} />
                <span>{loadingPredict ? t('market_forecasting', 'Fetching history & forecasting...') : t('market_predict_btn', 'Predict')}</span>
              </button>
            </div>
          </form>

          {predictError && !forecast && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-200 flex items-center gap-3">
              <AlertCircle size={18} className="shrink-0" />
              <span>{predictError}</span>
            </div>
          )}

          {forecast && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="col-span-1 flex flex-col gap-5">
                <div
                  className={`rounded-2xl sm:rounded-3xl p-5 sm:p-6 text-white shadow-lg ${
                    forecast.action_color === 'orange'
                      ? 'bg-gradient-to-br from-amber-500 to-orange-600'
                      : forecast.action_color === 'blue'
                        ? 'bg-gradient-to-br from-[#047857] to-[#0f766e]'
                        : 'bg-gradient-to-br from-[#047857] to-emerald-700'
                  }`}
                >
                  <h2 className="text-2xl sm:text-3xl font-black mb-1.5">{forecast.recommendation}</h2>
                  <p className="text-white/90 text-sm leading-relaxed font-medium mb-4">{forecast.message}</p>

                  <div className="bg-black/20 backdrop-blur-md rounded-2xl p-4 space-y-2.5 border border-white/15">
                    <div className="flex justify-between items-center">
                      <p className="text-white/80 text-xs font-bold uppercase">{t('market_latest_price', 'Latest Price')}</p>
                      <p className="text-xl font-black">
                        {forecast.latestMarketPrice > 0 ? `₹${forecast.latestMarketPrice}` : t('market_price_unavailable', 'Price unavailable')}
                      </p>
                    </div>
                    <div className="flex justify-between items-center">
                      <p className="text-white/80 text-xs font-bold uppercase">{forecast.horizonDays}-Day Forecast</p>
                      <p className="text-xl font-black flex items-center gap-1">
                        {forecast.predictedPrice > 0 ? `₹${forecast.predictedPrice}` : '—'}
                        {forecast.predictedPrice >= forecast.latestMarketPrice ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                      </p>
                    </div>
                    <div className="flex justify-between items-center pt-2 border-t border-white/20 text-xs">
                      <span className="text-white/80 font-bold uppercase">{t('market_confidence_range', 'Confidence Range')}</span>
                      <span className="font-bold">₹{forecast.predictionRange?.low} – ₹{forecast.predictionRange?.high}</span>
                    </div>
                  </div>
                </div>

                {/* Metadata + Inline Alert */}
                <div className="bg-white dark:bg-[#13261F] p-5 rounded-2xl sm:rounded-3xl border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs space-y-4">
                  <h3 className="font-bold text-gray-900 dark:text-white text-base flex items-center gap-2 border-b border-gray-100 dark:border-[#1E3B2F] pb-3">
                    <Database size={17} className="text-[#047857]" /> {t('market_source_label', 'Source')} &amp; Metrics
                  </h3>
                  <div className="text-xs sm:text-sm font-medium text-gray-600 dark:text-gray-300 space-y-2">
                    <div className="flex justify-between"><span className="text-gray-400">{t('market_source_label', 'Source')}:</span><span>{forecast.dataSource}</span></div>
                    <div className="flex justify-between"><span className="text-gray-400">{t('market_mandi_label', 'Market')}:</span><span>{forecast.market} ({forecast.district || effectivePredictDistrict})</span></div>
                    <div className="flex justify-between"><span className="text-gray-400">{t('market_unit_label', 'Unit')}:</span><span>{forecast.unit || 'Quintal'}</span></div>
                    <div className="flex justify-between"><span className="text-gray-400">{t('market_date_label', 'Price Date')}:</span><span>{forecast.latestMarketPriceDate}</span></div>
                    <div className="flex justify-between">
                      <span className="text-gray-400">{t('market_demand_label', 'Demand Signal')}:</span>
                      <span className="font-bold text-[#047857] dark:text-[#D3F881]">
                        {forecast.predictedPrice > forecast.latestMarketPrice
                          ? t('market_demand_rising', 'Rising Demand')
                          : t('market_demand_steady', 'Steady Supply')}
                      </span>
                    </div>
                    <div className="flex justify-between"><span className="text-gray-400">Model:</span><span>{forecast.model} v{forecast.modelVersion}</span></div>
                  </div>

                  {/* Persistent MongoDB Price Watch Alert */}
                  <div className="pt-3 border-t border-gray-100 dark:border-[#1E3B2F] space-y-2">
                    <label className="text-xs font-bold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                      <Bell size={13} className="text-[#047857]" /> {t('market_alert_target', 'Target Price Alert (₹/Qtl)')}
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={alertCondition}
                        onChange={(e) => setAlertCondition(e.target.value)}
                        className="border border-gray-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-800 dark:text-white rounded-xl px-2 py-1.5 text-xs font-bold"
                        aria-label="Alert condition"
                      >
                        <option value="above">{t('market_alert_above', 'Above')}</option>
                        <option value="below">{t('market_alert_below', 'Below')}</option>
                      </select>
                      <input
                        type="number"
                        value={alertTarget}
                        onChange={(e) => setAlertTarget(e.target.value)}
                        placeholder={`e.g. ${forecast.predictedPrice || 2500}`}
                        className="flex-1 min-w-0 border border-gray-200 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white rounded-xl px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleCreateAlert}
                        disabled={savingAlert}
                        className="px-3 py-1.5 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#065f46] disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {t('market_save_alert', 'Save Alert')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Price Trajectory Chart */}
              <div className="lg:col-span-2 bg-white dark:bg-[#13261F] p-5 sm:p-6 rounded-2xl sm:rounded-3xl border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs min-w-0 overflow-hidden">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-5 gap-2">
                  <h2 className="font-bold text-gray-900 dark:text-white flex items-center gap-2 text-base sm:text-lg truncate">
                    <IndianRupee className="text-[#047857] dark:text-[#D3F881] shrink-0" />
                    {t('market_trajectory_title', 'Price Trajectory')}: {forecast.crop} ({forecast.unit})
                  </h2>
                  <div className="flex items-center gap-4 text-xs sm:text-sm font-bold text-gray-600 dark:text-gray-300 shrink-0">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-slate-800 dark:bg-slate-200"></span>
                      {t('market_historical', 'Historical')}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#047857] dark:bg-[#D3F881]"></span>
                      {t('market_predicted', 'Predicted')}
                    </span>
                  </div>
                </div>

                <div className="h-[280px] sm:h-[360px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={forecast.chart_data} margin={{ top: 16, right: 16, bottom: 16, left: 10 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-gray-200 dark:text-gray-700" />
                      <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b', fontWeight: 'bold' }} axisLine={false} tickLine={false} minTickGap={25} />
                      <YAxis domain={['auto', 'auto']} tick={{ fontSize: 12, fill: '#64748b', fontWeight: 'bold' }} axisLine={false} tickLine={false} tickFormatter={(val) => `₹${val}`} />
                      <Tooltip content={<CustomTooltip t={t} />} />
                      <Area type="monotone" dataKey="upper_bound" stroke="none" fill="#047857" fillOpacity={0.14} activeDot={false} />
                      <Area type="monotone" dataKey="lower_bound" stroke="none" fill="#047857" fillOpacity={0.04} activeDot={false} />
                      <Line type="monotone" dataKey="actual_price" name="Historical Price" stroke="#1e293b" strokeWidth={2.5} dot={false} activeDot={{ r: 5 }} />
                      <Line type="monotone" dataKey="predicted_price" name="AI Prediction" stroke="#047857" strokeWidth={3} strokeDasharray="5 5" dot={{ r: 3 }} activeDot={{ r: 6 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* Disclaimer */}
          <div className="bg-emerald-50/70 dark:bg-[#13261F] border border-emerald-200/80 dark:border-[#1E3B2F] rounded-2xl p-4 flex items-start gap-3">
            <AlertCircle className="text-[#047857] dark:text-[#D3F881] w-5 h-5 shrink-0 mt-0.5" />
            <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 font-medium leading-relaxed">
              {t('ai_predictions_are_g', 'Market forecasts are advisory estimates based on historical APMC records.')}
            </p>
          </div>
        </div>
      )}

      {/* ─── TAB 3: PERSISTENT PRICE WATCH ALERTS ─── */}
      {activeTab === 'alerts' && (
        <div className="space-y-5">
          <form
            onSubmit={handleCreateAlert}
            className="bg-white dark:bg-[#13261F] p-5 rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">{t('market_state_label', 'State')}</label>
              <select value={effectivePredictState} onChange={(e) => handleStateChange(e.target.value)} className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2 bg-[#F8FAFC] dark:bg-[#0D1A15] text-sm">
                {availableStates.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">{t('market_mandi_label', 'Market')}</label>
              <select value={effectivePredictMarket} onChange={(e) => handleMarketChange(e.target.value)} className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2 bg-[#F8FAFC] dark:bg-[#0D1A15] text-sm">
                {districtMarkets.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">{t('market_crop_label', 'Commodity')}</label>
              <select value={effectivePredictCrop} onChange={(e) => handleCropChange(e.target.value)} className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2 bg-[#F8FAFC] dark:bg-[#0D1A15] text-sm">
                {baseCommodities.map((c) => <option key={c} value={c}>{getLocalizedCropDisplay(c, i18n.language)}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">Condition</label>
              <select value={alertCondition} onChange={(e) => setAlertCondition(e.target.value)} className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2 bg-[#F8FAFC] dark:bg-[#0D1A15] text-sm">
                <option value="above">{t('market_alert_above', 'Rise Above')}</option>
                <option value="below">{t('market_alert_below', 'Drop Below')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">{t('market_alert_target', 'Target Price (₹/Qtl)')}</label>
              <input
                type="number"
                min="1"
                value={alertTarget}
                onChange={(e) => setAlertTarget(e.target.value)}
                placeholder="e.g. 2800"
                className="w-full border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2 bg-[#F8FAFC] dark:bg-[#0D1A15] text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={savingAlert}
              className="w-full py-2.5 px-4 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white text-sm font-bold cursor-pointer"
            >
              {t('market_save_alert', 'Save Alert')}
            </button>
          </form>

          <div className="bg-white dark:bg-[#13261F] p-5 rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs space-y-3">
            <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Bell size={18} className="text-[#047857]" /> {t('market_tab_alerts', 'Price Alerts')} ({alerts.length})
            </h2>
            {alertsLoading ? (
              <div className="space-y-2 animate-pulse">
                <div className="h-14 rounded-xl bg-gray-100 dark:bg-slate-800" />
                <div className="h-14 rounded-xl bg-gray-100 dark:bg-slate-800" />
              </div>
            ) : alerts.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 py-6 text-center">
                {t('market_no_alerts', 'No price watch alerts saved yet.')}
              </p>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-[#1E3B2F]">
                {alerts.map((al) => (
                  <div key={al.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-gray-900 dark:text-white">{al.crop} — {al.market}</span>
                        <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-[#047857]/10 text-[#047857] dark:text-[#D3F881]">
                          {al.condition === 'above' ? t('market_alert_above', 'Rise Above') : t('market_alert_below', 'Drop Below')} ₹{al.target_price}
                        </span>
                        {al.triggered_now && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            <CheckCircle2 size={12} /> Triggered (₹{al.current_price})
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        {al.district}, {al.state} • {t('market_latest_price', 'Latest Price')}: {al.current_price != null ? `₹${al.current_price}/qtl` : 'N/A'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteAlert(al.id)}
                      aria-label={`Delete alert for ${al.crop} ${al.market}`}
                      className="p-2 text-gray-400 hover:text-rose-600 rounded-xl hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CommodityPrices;
