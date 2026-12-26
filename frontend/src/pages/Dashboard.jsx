import ListenButton from '../components/ui/ListenButton';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useSelector } from 'react-redux';
import api from '../services/api';
import useFetchWithCache from '../hooks/useFetchWithCache';
import { useTranslation } from 'react-i18next';
import {
  Activity, IndianRupee, Target, Bell, ArrowRight,
  Zap, AlertTriangle, ShieldCheck, HeartPulse, CheckCircle,
  Sun, CloudSun, Cloud, CloudLightning, Snowflake, CloudFog, CloudDrizzle, CloudRain,
  MapPin, CloudOff, Sparkles, Sprout, CalendarDays, Video, TrendingUp, History,
  Search, RefreshCw
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import SmartFarmAlerts from '../components/dashboard/SmartFarmAlerts';
import PremiumWeatherWidget from '../components/weather/PremiumWeatherWidget';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import GovernmentSchemes from '../components/GovernmentSchemes';
import SponsoredAds from '../components/ads/SponsoredAds';

const DEFAULT_WIDGET_PREFS = {
  intelligence: true,
  kpis: true,
  health_chart: true,
  tasks_crops: true,
  reports_experts: true,
  weather: true,
  alerts_schemes: true,
};

const istDayKey = (date) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata'}).format(date);

const Dashboard = () => {
  const { t, i18n } = useTranslation();
  const copy = (en, kn, hi) => ({kn,hi})[i18n?.language?.slice(0,2)] || en;
  const unavailable = copy('Unavailable','ಲಭ್ಯವಿಲ್ಲ','उपलब्ध नहीं');
  const [tasksFailed, setTasksFailed] = useState(false);
  const { user } = useSelector((state) => state.auth);

  // Cached real API slices
  const { data: historyData, loading: loadingHistory, error: errorHistory } = useFetchWithCache('/reports/history', []);
  const { data: finance, loading: loadingFinance, error: errorFinance } = useFetchWithCache('/finance/summary', { total_revenue: 0, total_expenses: 0, net_profit: 0, chart_data: [] });
  const { data: farmsData, loading: loadingFarms, error: errorFarms } = useFetchWithCache('/finance/farms', []);
  const { data: cropsData, loading: loadingCrops, error: errorCrops } = useFetchWithCache('/crops', []);

  const history = useMemo(
    () => (Array.isArray(historyData) ? historyData : (historyData?.items || [])),
    [historyData]
  );
  const farms = Array.isArray(farmsData) ? farmsData : [];
  const crops = Array.isArray(cropsData) ? cropsData : [];

  // Widget preferences (configured in Settings -> Preferences)
  const [widgetPrefs] = useState(() => {
    try {
      const saved = localStorage.getItem('dr_agri_dashboard_widgets');
      return saved ? { ...DEFAULT_WIDGET_PREFS, ...JSON.parse(saved) } : DEFAULT_WIDGET_PREFS;
    } catch {
      return DEFAULT_WIDGET_PREFS;
    }
  });

  // Weather & Telemetry State
  const [searchParams] = useSearchParams();
  const weatherKey = user?.id ? 'dr_agri_weather:' + user.id : null;
  const cachedWeather = (() => {
    try {
      const cached = weatherKey && JSON.parse(sessionStorage.getItem(weatherKey));
      return cached?.current ? {...cached, is_stale:true} : null;
    } catch {
      return null;
    }
  })();
  const [weather, setWeather] = useState(cachedWeather);
  const [loadingTelemetry, setLoadingTelemetry] = useState(!cachedWeather);
  const [searchingCity, setSearchingCity] = useState(false);
  const [isGpsActive, setIsGpsActive] = useState(false);
  const [gpsLocationName, setGpsLocationName] = useState('Detecting area...');
  const [selectedWeatherPlotId, setSelectedWeatherPlotId] = useState('');
  const [fallbackCityQuery, setFallbackCityQuery] = useState('');
  const lastWeatherUrlRef = useRef('');

  // Real Farm Health Score from /health-score
  const [healthScore, setHealthScore] = useState(null);
  const [loadingHealth, setLoadingHealth] = useState(true);

  // Tasks, Notifications, Experts
  const [tasks, setTasks] = useState([]);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [experts, setExperts] = useState([]);
  const [unreadNotifications, setUnreadNotifications] = useState(null);

  // Chart range ('7d' | '30d')
  const [chartRange, setChartRange] = useState('7d');

  const fetchWeather = async (url, customLabel = null) => {
    if (customLabel) setSearchingCity(true);
    lastWeatherUrlRef.current = url;
    try {
      const res = await api.get(url);
      if (res?.data && !res.data.error && (res.data.current || res.data.temperature !== undefined)) {
        const normalized = res.data.current
          ? res.data
          : {
              ...res.data,
              current: {
                temperature_2m: res.data.temperature,
                relative_humidity_2m: res.data.humidity,
                apparent_temperature: res.data.feels_like,
                wind_speed_10m: res.data.wind_speed == null ? null : Math.round(res.data.wind_speed * 3.6),
                weather_code: null,
              },
              daily: {
                time: [],
                weather_code: [],
                temperature_2m_max: [],
                temperature_2m_min: [],
                precipitation_probability_max: [res.data.rain_probability],
              },
            };
        setWeather(normalized);
        if (customLabel) setGpsLocationName(normalized.location_name || customLabel);
        try {
          if (weatherKey) sessionStorage.setItem(weatherKey, JSON.stringify(normalized));
        } catch {
          // ignore
        }
      } else setWeather(null);
    } catch {
      setWeather(prev => !customLabel && prev ? {...prev,is_stale:true} : null);
    } finally {
      setLoadingTelemetry(false);
      setSearchingCity(false);
    }
  };

  const requestGpsOrProfileWeather = (forceRefresh = false) => {
    const suffix = forceRefresh ? '&refresh=true' : '';
    setSelectedWeatherPlotId('');
    if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setIsGpsActive(true);
          fetchWeather(`/weather/forecast?lat=${position.coords.latitude}&lon=${position.coords.longitude}${suffix}`);
          fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${position.coords.latitude}&lon=${position.coords.longitude}&accept-language=en`)
            .then((res) => res.json())
            .then((data) => {
              if (data?.address) {
                const locality = data.address.suburb || data.address.neighbourhood || data.address.city_district || data.address.city || data.address.town || data.address.village || 'Current Location';
                setGpsLocationName(locality);
              } else {
                setGpsLocationName('Current Location');
              }
            })
            .catch(() => setGpsLocationName('Current Location'));
        },
        () => {
          setIsGpsActive(false);
          const fallbackLoc = user?.location ? `/weather/forecast?city=${encodeURIComponent(user.location)}${suffix}` : '/weather';
          fetchWeather(fallbackLoc);
        },
        { timeout: 5000 }
      );
    } else {
      setIsGpsActive(false);
      const fallbackLoc = user?.location ? `/weather/forecast?city=${encodeURIComponent(user.location)}${suffix}` : '/weather';
      fetchWeather(fallbackLoc);
    }
  };

  const handleSelectWeatherPlot = (plotId) => {
    setSelectedWeatherPlotId(plotId);
    if (!plotId) {
      requestGpsOrProfileWeather();
      return;
    }
    const chosen = farms.find((f) => String(f.id || f._id) === String(plotId));
    if (!chosen) return;
    setIsGpsActive(false);
    const lat = chosen.latitude ?? chosen.location_lat;
    const lon = chosen.longitude ?? chosen.location_lon;
    if (lat != null && lon != null) {
      fetchWeather(`/weather/forecast?lat=${lat}&lon=${lon}`, chosen.location_name || chosen.name);
    } else if (chosen.location_name || chosen.village) {
      const city = chosen.location_name || chosen.village;
      fetchWeather(`/weather/forecast?city=${encodeURIComponent(city)}`, chosen.name);
    } else {
      fetchWeather(`/weather?farm_id=${encodeURIComponent(plotId)}`, chosen.name);
    }
  };

  const handleRefreshWeather = () => {
    const base = lastWeatherUrlRef.current;
    if (base && base.includes('/weather/forecast')) {
      const sep = base.includes('?') ? '&' : '?';
      fetchWeather(`${base.replace(/(&|\?)refresh=true/g, '')}${sep}refresh=true`, weather?.location_name || 'Updated');
    } else {
      requestGpsOrProfileWeather(true);
    }
  };

  useEffect(() => {
    // 1. Real Farm Health Score
    api.get('/health-score')
      .then((res) => {
        if (res?.data && typeof res.data.score === 'number') {
          setHealthScore(res.data);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingHealth(false));

    // 2. Tasks
    api.get('/calendar/tasks')
      .then((res) => {
        setTasksFailed(!Array.isArray(res?.data));
        setTasks(Array.isArray(res?.data) ? res.data : []);
      })
      .catch(() => setTasksFailed(true))
      .finally(() => setLoadingTasks(false));

    // 3. Experts
    api.get('/consultations/experts')
      .then((res) => {
        setExperts(Array.isArray(res?.data) ? res.data : []);
      })
      .catch(() => {});

    // 4. Unread notifications count
    api.get('/notifications/unread-count')
      .then((res) => {
        if (typeof res?.data?.unread_count === 'number') {
          setUnreadNotifications(res.data.unread_count);
        }
      })
      .catch(() => {});

    // 5. Weather / GPS
    requestGpsOrProfileWeather();
  }, [user?.location]);

  useEffect(() => {
    if (searchParams.get('focus') === 'weather') {
      const el = document.getElementById('farm-weather-section');
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [searchParams, loadingTelemetry]);

  const handleCompleteTask = async (taskId) => {
    try {
      await api.put(`/calendar/tasks/${taskId}/complete`);
      setTasks((prev) => prev.map((tk) => (tk.id === taskId ? { ...tk, is_completed: true } : tk)));
    } catch {
      // handled silently
    }
  };

  const diseasesFound = history.filter(
    (h) =>
      !h.is_uncertain &&
      h.disease_name &&
      !h.disease_name.toLowerCase().includes('healthy') &&
      !h.disease_name.toLowerCase().includes('background')
  ).length;

  const { dynamicChart, hasRealHistoryTrend } = useMemo(() => {
    const days = chartRange === '30d' ? 30 : 7;
    const byDate = new Map();
    for (const report of history) {
      if (!report.created_at || report.is_uncertain || report.is_validated_severity === false ||
          report.severity_percentage == null || String(report.severity_percentage).trim() === '') continue;
      const date = new Date(report.created_at);
      const severity = Number(report.severity_percentage);
      if (!Number.isFinite(date.getTime()) || !Number.isFinite(severity) || severity < 0 || severity > 100) continue;
      const key = istDayKey(date);
      const entries = byDate.get(key) || [];
      entries.push(severity);
      byDate.set(key, entries);
    }
    const points = [];
    for (let i = days - 1; i >= 0; i--) {
      const dt = new Date(Date.now() - i * 86400000);
      const entries = byDate.get(istDayKey(dt));
      points.push({
        name: dt.toLocaleDateString(i18n?.language || 'en-IN', {timeZone:'Asia/Kolkata', month:'short', day:'numeric'}),
        severity: entries ? Math.round(entries.reduce((a,b) => a+b, 0) / entries.length) : null,
      });
    }
    return {dynamicChart: points, hasRealHistoryTrend: points.some(point => point.severity != null)};
  }, [history, chartRange, i18n?.language]);

  const todayIstKey = istDayKey(new Date());

  const [showDetails, setShowDetails] = useState(() => typeof window === 'undefined' || window.innerWidth >= 768);
  const taskDate = task => Date.parse(task.scheduled_date) || Infinity;
  const pendingTasks = tasks.filter(task => !task.is_completed)
    .sort((a, b) => taskDate(a) - taskDate(b)).slice(0, 4);
  const overdueTasksCount = useMemo(
    () =>
      tasks.filter((tk) => {
        if (tk.is_completed) return false;
        if (tk.due_bucket) return tk.due_bucket === 'overdue';
        if (!tk.scheduled_date) return false;
        const dt = new Date(tk.scheduled_date);
        return !Number.isNaN(dt.getTime()) && istDayKey(dt) < todayIstKey;
      }).length,
    [tasks, todayIstKey]
  );
  const totalOpenTasksCount = useMemo(() => tasks.filter((tk) => !tk.is_completed).length, [tasks]);
  const alertDataMissing = tasksFailed || errorHistory || unreadNotifications == null;
  const actionableAttentionCount = diseasesFound + overdueTasksCount + unreadNotifications;

  const totalRevenueVal = Number(finance?.total_revenue || 0);
  const totalExpensesVal = Number(finance?.total_expenses ?? finance?.total_expense ?? 0);
  const netBalance = (finance?.net_profit !== undefined && finance?.net_profit !== null
    ? Number(finance.net_profit)
    : totalRevenueVal - totalExpensesVal
  ).toFixed(0);

  const renderWeatherIcon = (code = 0, size = 14) => {
    if ([0].includes(code)) return <Sun size={size} className="text-amber-400 shrink-0" />;
    if ([1, 2, 3].includes(code)) return <CloudSun size={size} className="text-amber-400 shrink-0" />;
    if ([45, 48].includes(code)) return <CloudFog size={size} className="text-gray-300 shrink-0" />;
    if ([51, 53, 55, 56, 57].includes(code)) return <CloudDrizzle size={size} className="text-blue-300 shrink-0" />;
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return <CloudRain size={size} className="text-blue-400 shrink-0" />;
    if ([71, 73, 75, 77, 85, 86].includes(code)) return <Snowflake size={size} className="text-blue-200 shrink-0" />;
    if ([95, 96, 99].includes(code)) return <CloudLightning size={size} className="text-purple-400 shrink-0" />;
    return <Cloud size={size} className="text-gray-300 shrink-0" />;
  };

  const advice = alertDataMissing
    ? copy('Some updates are unavailable. Check your connection and retry.', 'ಕೆಲವು ಮಾಹಿತಿ ಲಭ್ಯವಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.', 'कुछ जानकारी उपलब्ध नहीं है। कनेक्शन जाँचकर फिर कोशिश करें।')
    : overdueTasksCount > 0
      ? copy(`You have ${overdueTasksCount} overdue farm task${overdueTasksCount === 1 ? '' : 's'}. Check your daily tasks.`, `ಬಾಕಿ ಇರುವ ಕೆಲಸಗಳು ${overdueTasksCount}. ದಿನದ ಕೆಲಸಗಳನ್ನು ನೋಡಿ.`, `समय पर पूरे नहीं हुए कामों की संख्या ${overdueTasksCount} है। आज के काम देखें।`)
      : !healthScore
        ? copy('Add your farm plot and scan a leaf for advice.', 'ನಿಮ್ಮ ಜಮೀನು ಸೇರಿಸಿ ಮತ್ತು ಸಲಹೆಗಾಗಿ ಎಲೆಯನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.', 'अपना खेत जोड़ें और सलाह के लिए पत्ती स्कैन करें।')
        : healthScore.score < 700
          ? copy('Check your crop alerts and inspect the plants.', 'ಬೆಳೆಯ ಎಚ್ಚರಿಕೆಗಳನ್ನು ನೋಡಿ ಮತ್ತು ಗಿಡಗಳನ್ನು ಪರೀಕ್ಷಿಸಿ.', 'फसल की सूचनाएँ देखें और पौधों की जाँच करें।')
          : !weather?.is_stale && weather?.current?.relative_humidity_2m > 75
            ? copy('Humidity is high. Check the lower leaves for spots.', 'ತೇವಾಂಶ ಹೆಚ್ಚಿದೆ. ಕೆಳಗಿನ ಎಲೆಗಳಲ್ಲಿ ಕಲೆಗಳಿವೆಯೇ ನೋಡಿ.', 'नमी अधिक है। नीचे की पत्तियों पर धब्बे देखें।')
            : copy('Check your tasks and the latest weather before starting field work.', 'ಕೆಲಸ ಆರಂಭಿಸುವ ಮೊದಲು ಇಂದಿನ ಕೆಲಸಗಳು ಮತ್ತು ಹವಾಮಾನ ನೋಡಿ.', 'खेत का काम शुरू करने से पहले आज के काम और मौसम देखें।');

  return (
    <div className="w-full max-w-7xl mx-auto overflow-hidden space-y-4 sm:space-y-5">
      {/* ─── MOBILE-ONLY ILLUSTRATIVE HERO BANNER (< 768px) ─── */}
      <div className="block md:hidden w-full rounded-2xl sm:rounded-3xl overflow-hidden relative shadow-lg border border-[#096B50]/30 bg-gray-950">
        <picture className="contents">
          <source media="(min-width: 768px)" srcSet="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" />
          <source type="image/webp" srcSet="/dr_agri_banner.webp" />
        <img
          fetchPriority="high" src="/dr_agri_banner.png"
          alt="Dr Agri AI Farmer and Crop Field"
          className="absolute inset-0 w-full h-full object-cover object-[78%_center] select-none"
        />
        </picture>
        <div className="absolute inset-0 bg-gradient-to-t from-gray-950 via-gray-950/80 to-gray-900/35"></div>
        <div className="absolute inset-0 bg-gradient-to-r from-gray-950/95 via-gray-950/70 to-transparent"></div>

        <div className="relative z-10 p-4 xs:p-5 flex flex-col justify-between min-h-[190px] gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1.5 bg-[#103D32]/90 backdrop-blur-md px-2.5 py-1 rounded-full border border-[#D3F881]/30 text-[11px] font-bold text-[#D3F881] shadow-xs">
              <Sparkles size={12} />
              <span>Dr. Agri AI</span>
              <span className="opacity-60">•</span>
              <span className="text-emerald-100 font-medium">{copy('Smart Farm','ನನ್ನ ಜಮೀನು','मेरा खेत')}</span>
            </div>

            {loadingTelemetry ? (
              <div className="inline-flex items-center gap-1.5 bg-black/55 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/15 text-[11px] text-gray-300 animate-pulse">
                <Cloud size={13} />
                <span>{copy('Locating…','ಸ್ಥಳ ಹುಡುಕಲಾಗುತ್ತಿದೆ…','स्थान खोज रहे हैं…')}</span>
              </div>
            ) : weather?.current?.temperature_2m != null && !weather.is_stale ? (
              <div className="inline-flex items-center gap-1.5 bg-black/60 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/20 shadow-xs text-white">
                {renderWeatherIcon(weather.current.weather_code, 13)}
                <span className="font-extrabold text-xs">{Math.round(weather.current.temperature_2m)}{t('_c')}</span>
                <span className="text-white/30 text-[10px]">•</span>
                <span className="text-[#D3F881] text-[11px] font-medium truncate max-w-[115px] flex items-center gap-0.5">
                  <MapPin size={10} className="shrink-0" />
                  {weather.location_name || (isGpsActive ? gpsLocationName : (user?.location || 'My Farm'))}
                </span>
              </div>
            ) : null}
          </div>

          <div className="mt-3 xs:mt-4 space-y-2">
            <div>
              <p className="text-[#D3F881] text-xs font-bold tracking-wide uppercase flex items-center gap-1">
                <span>{t('welcome')}, {user?.name ? user.name.split(' ')[0] : 'Farmer'}</span>
              </p>
              <h2 className="text-xl xs:text-2xl font-black text-white tracking-tight leading-tight mt-0.5 drop-shadow-xs">
                {t('live_crop_monitoring')}
              </h2>
            </div>

            <p className="text-gray-100 text-base font-medium leading-snug max-w-[270px] xs:max-w-xs drop-shadow-xs">
              {copy('Take a leaf photo to check for signs of disease.', 'ರೋಗದ ಲಕ್ಷಣಗಳನ್ನು ನೋಡಲು ಎಲೆಯ ಫೋಟೋ ತೆಗೆಯಿರಿ.', 'रोग के लक्षण देखने के लिए पत्ती की फोटो लें।')}
            </p>

            <div className="pt-1.5 flex items-center gap-2.5 flex-wrap">
              <Link
                to="/scan"
                className="inline-flex items-center justify-center gap-2 bg-[#096B50] hover:bg-[#103D32] active:scale-95 text-white px-3 min-h-12 rounded-xl text-base font-bold shadow-lg border border-[#D3F881]/40 transition-all duration-150"
              >
                <Zap size={16} />
                <span>{copy('Scan Now', 'ಈಗ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ', 'अभी स्कैन करें')}</span>
                <ArrowRight size={14} className="text-[#D3F881]" />
              </Link>
              <Link
                to="/notifications"
                className="inline-flex items-center gap-1.5 bg-white/10 backdrop-blur-md text-white px-3 min-h-12 rounded-xl text-base font-bold border border-white/15"
              >
                <Bell size={14} /> {unreadNotifications > 0 && unreadNotifications} {copy('Alerts','ಸೂಚನೆಗಳು','सूचनाएँ')}
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* ─── DESKTOP & TABLET BANNER HEADER (>= 768px) ─── */}
      <div className="hidden md:flex w-full min-h-[16rem] sm:h-72 rounded-3xl overflow-hidden relative shadow-sm border border-gray-200 dark:border-[#1E3B2F] flex-col justify-between">
        <picture className="contents">
          <source media="(max-width: 767px)" srcSet="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" />
          <source type="image/webp" srcSet="/dashboard-banner.webp" />
          <img loading="lazy" decoding="async" src="/dashboard-banner.jpg"
          alt="Smart Farm Dashboard Banner"
          className="absolute inset-0 w-full h-full object-cover object-[center_25%]"
        />
        </picture>
        <div className="absolute inset-0 bg-gradient-to-b from-gray-900/85 via-gray-900/35 to-gray-900/90"></div>

        <div className="relative z-10 p-6 md:p-8 flex justify-between items-start gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-bold text-white tracking-tight drop-shadow-sm">
                {t('overview')}
              </h1>
              {weather?.current?.temperature_2m != null && !weather.is_stale && (
                <div className="flex items-center gap-1.5 bg-black/45 backdrop-blur-md px-3 py-1 rounded-full border border-white/20 shadow-sm">
                  {renderWeatherIcon(weather.current.weather_code, 15)}
                  <span className="text-white font-bold text-sm">{Math.round(weather.current.temperature_2m)}{t('_c')}</span>
                </div>
              )}
            </div>
            <p className="text-gray-200 text-sm mt-1 drop-shadow-sm font-medium">
              {t('welcome')} {user?.name}. {t('heres_whats_happening')}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Link to="/scan" className="bg-[#096B50] hover:bg-[#103D32] text-white px-5 py-2.5 rounded-xl text-sm font-bold transition flex items-center gap-2 shadow-lg border border-[#D3F881]/40">
              <Zap size={16} />{t("new_ai_scan")}
            </Link>
          </div>
        </div>

        <div className="relative z-10 p-6 md:p-8 flex justify-between items-end mt-auto">
          <div className="text-white">
            <p className="text-xs font-bold tracking-wider text-[#D3F881] mb-0.5 uppercase">{t("dr_agri_1_0")}</p>
            <h2 className="text-2xl font-semibold tracking-tight">{t('live_crop_monitoring')}</h2>
          </div>
        </div>
      </div>

      {/* Proactive Copilot Insight */}
      {widgetPrefs.intelligence && (
        <div className="bg-gradient-to-r from-[#096B50]/10 to-teal-50 dark:from-[#13261F] dark:to-[#0D1A15] border border-[#096B50]/20 dark:border-[#1E3B2F] rounded-2xl p-4 sm:p-5 flex items-start gap-3 sm:gap-4">
          <div className="hidden sm:flex w-10 h-10 bg-white dark:bg-[#103D32] rounded-full items-center justify-center flex-shrink-0 shadow-sm border border-[#096B50]/20">
            <ShieldCheck size={18} className="text-[#096B50] dark:text-[#D3F881]" />
          </div>
          <div className="w-full min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">{copy("Today's Farm Advice", 'ಇಂದಿನ ಕೃಷಿ ಸಲಹೆ', 'आज की खेती की सलाह')}</h3>
              <Link to="/notifications" className="min-h-11 inline-flex items-center text-sm font-bold text-[#096B50] dark:text-[#D3F881] hover:underline shrink-0">
                {copy('Alerts','ಸೂಚನೆಗಳು','सूचनाएँ')} {unreadNotifications != null && '('+unreadNotifications+')'}
              </Link>
            </div>
            {loadingHealth ? <div className="animate-pulse bg-gray-200 dark:bg-gray-700 h-4 w-full rounded"/> : <>
              <p className="text-gray-800 dark:text-gray-200 text-base leading-relaxed">{advice}</p>
              <ListenButton language={i18n?.language || 'en'} text={advice}/>
            </>}
          </div>
        </div>
      )}

      {/* Upcoming Tasks & Registered Crops */}
      {widgetPrefs.tasks_crops && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          {/* Tasks Card */}
          <div className="bg-white dark:bg-[#13261F] rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] p-5 shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between mb-4 gap-2">
              <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <CalendarDays size={18} className="text-[#096B50] dark:text-[#D3F881]" />
                {t('daily_tasks', 'Daily Farm Tasks')}
              </h2>
              <Link to="/crops?tab=tasks" className="min-h-11 inline-flex items-center text-sm font-bold text-[#096B50] dark:text-[#D3F881] hover:underline shrink-0">
                {t('view_all', 'View All')}
              </Link>
            </div>
            {loadingTasks ? (
              <div className="space-y-2 animate-pulse">
                <div className="h-10 bg-gray-100 dark:bg-gray-800 rounded-xl"></div>
                <div className="h-10 bg-gray-100 dark:bg-gray-800 rounded-xl"></div>
              </div>
            ) : tasksFailed ? unavailable : pendingTasks.length === 0 ? (
              <div className="text-sm text-gray-500 dark:text-gray-400 py-4">
                {copy('No pending farm tasks.', 'ಬಾಕಿ ಕೆಲಸಗಳಿಲ್ಲ.', 'कोई काम बाकी नहीं है।')} <Link to="/crops?tab=tasks" className="text-[#096B50] font-bold hover:underline">{copy('Add a task','ಕೆಲಸ ಸೇರಿಸಿ','काम जोड़ें')}</Link>.
              </div>
            ) : (
              <div className="space-y-2.5">
                {pendingTasks.map((task) => {
                  const schedDt = task.scheduled_date ? new Date(task.scheduled_date) : null;
                  const schedKey = schedDt && !Number.isNaN(schedDt.getTime()) ? istDayKey(schedDt) : null;
                  const isOverdue = task.due_bucket
                    ? task.due_bucket === 'overdue'
                    : Boolean(schedKey && schedKey < todayIstKey);
                  const isToday = !isOverdue && (task.due_bucket ? task.due_bucket === 'today' : schedKey === todayIstKey);
                  return (
                    <div key={task.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F]">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-base font-bold text-gray-900 dark:text-white break-words">{task.title}</span>
                          {isOverdue && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                              {t('overdue_tasks', 'Overdue')}
                            </span>
                          )}
                          {isToday && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                              {t('due_today', 'Due Today')}
                            </span>
                          )}
                          {task.ai_adjusted && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                              <CloudRain size={10} /> {t('ai_shifted', 'AI Shifted')}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                          {task.plot_name ? `${task.plot_name} • ` : ''}{task.task_type} • {schedDt ? schedDt.toLocaleDateString() : 'Scheduled'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCompleteTask(task.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#096B50] text-white text-xs font-bold hover:bg-[#103D32] shrink-0 cursor-pointer"
                      >
                        {t('done_filter', 'Done')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Registered Crops Card */}
          <div className="bg-white dark:bg-[#13261F] rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] p-5 shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Sprout size={18} className="text-[#096B50] dark:text-[#D3F881]" />
                Registered Crops & Acreage
              </h2>
              <Link to="/crops" className="text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
                Manage Crops
              </Link>
            </div>
            {loadingCrops ? (
              <div className="space-y-2 animate-pulse">
                <div className="h-10 bg-gray-100 dark:bg-gray-800 rounded-xl"></div>
                <div className="h-10 bg-gray-100 dark:bg-gray-800 rounded-xl"></div>
              </div>
            ) : errorCrops ? unavailable : crops.length === 0 ? (
              <div className="text-sm text-gray-500 dark:text-gray-400 py-4">
                {copy('No crops logged yet.', 'ಇನ್ನೂ ಬೆಳೆ ಸೇರಿಸಿಲ್ಲ.', 'अभी कोई फसल नहीं जोड़ी है।')} <Link to="/crops" className="text-[#096B50] font-bold hover:underline">{copy('Add crops sown this season', 'ಈ ಹಂಗಾಮಿನ ಬೆಳೆ ಸೇರಿಸಿ', 'इस मौसम की फसल जोड़ें')}</Link>.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {crops.slice(0, 4).map((c, idx) => (
                  <div key={c.id || idx} className="p-3 rounded-xl bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F]">
                    <div className="font-bold text-sm text-gray-900 dark:text-white truncate">{c.crop_name || c.name}</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {c.variety || 'Standard'} {c.area_acres ? `• ${c.area_acres} ac` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {(widgetPrefs.kpis || widgetPrefs.health_chart) && (
        <button type="button" aria-expanded={showDetails} onClick={() => setShowDetails(!showDetails)}
          className="min-h-12 w-full rounded-xl border bg-white dark:bg-[#13261F] text-emerald-800 dark:text-emerald-200 font-semibold">
          {showDetails ? copy('Hide farm summary','ಜಮೀನಿನ ಸಾರಾಂಶ ಮರೆಮಾಡಿ','खेत का सारांश छिपाएँ')
            : copy('Show farm summary and charts','ಜಮೀನಿನ ಸಾರಾಂಶ ಮತ್ತು ಚಾರ್ಟ್ ನೋಡಿ','खेत का सारांश और चार्ट देखें')}
        </button>
      )}
      {/* KPI Grid */}
      {showDetails && widgetPrefs.kpis && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          <StatCard
            isLoading={loadingHealth}
            title={t('overall_risk_tier')}
            value={healthScore ? (healthScore.score >= 750 ? t('prime') : healthScore.score >= 600 ? 'Standard' : 'Attention') : 'No Data'}
            trend={healthScore ? `${healthScore.score}/1000` : 'Unscored'}
            icon={<Activity className="text-[#096B50] dark:text-[#D3F881]" />}
          />
          <StatCard
            isLoading={loadingHistory || loadingTasks}
            title="Active Farm Alerts"
            value={alertDataMissing ? "—" : actionableAttentionCount.toString()}
            trend={
              alertDataMissing ? unavailable : actionableAttentionCount > 0
                ? `${overdueTasksCount} overdue • ${diseasesFound} scan${diseasesFound === 1 ? '' : 's'}`
                : totalOpenTasksCount > 0
                  ? `${totalOpenTasksCount} due soon`
                  : 'All Clear'
            }
            icon={<AlertTriangle className="text-amber-500" />}
            isAlert={actionableAttentionCount > 0}
          />
          <StatCard
            isLoading={loadingFinance}
            title="Net Farm Balance"
            value={errorFinance ? "—" : `₹${Number(netBalance).toLocaleString('en-IN')}`}
            trend={errorFinance ? unavailable : `Rev ₹${totalRevenueVal.toLocaleString('en-IN')} • Exp ₹${totalExpensesVal.toLocaleString('en-IN')}`}
            icon={<IndianRupee className="text-purple-500" />}
          />
          <StatCard
            isLoading={loadingFarms}
            title="Plots & Crops"
            value={errorFarms || errorCrops ? "—" : `${farms.length} / ${crops.length}`}
            trend={errorFarms || errorCrops ? unavailable : t('connected')}
            icon={<Target className="text-blue-500" />}
          />
        </div>
      )}

      {/* Health Score Gauge + Crop Trend Chart */}
      {showDetails && widgetPrefs.health_chart && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
          <div className="lg:col-span-1 bg-white dark:bg-[#13261F] rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] p-4 sm:p-6 shadow-sm flex flex-col min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white flex items-center gap-2 mb-4">
              <HeartPulse size={18} className="text-rose-500" />{t("health_score")}
            </h2>

            <div className="flex-1 flex flex-col items-center justify-center">
              {loadingHealth ? (
                <div className="animate-pulse flex flex-col items-center w-full">
                  <div className="w-40 h-40 border-[12px] border-gray-200 dark:border-gray-700 rounded-full mb-4"></div>
                  <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-24 mb-2"></div>
                </div>
              ) : healthScore ? (
                <>
                  <div
                    className="relative w-40 h-40 sm:w-44 sm:h-44 flex items-center justify-center rounded-full border-[12px] shadow-inner mb-4"
                    style={{ borderColor: healthScore.score >= 750 ? '#096B50' : healthScore.score >= 600 ? '#F59E0B' : '#EF4444' }}
                  >
                    <div className="text-center">
                      <span className="text-3xl sm:text-4xl font-black text-gray-900 dark:text-white">{healthScore.score}</span>
                      <span className="block text-xs font-bold text-gray-400 mt-1 uppercase tracking-wider">{t("out_of_1000")}</span>
                    </div>
                  </div>

                  <div className="w-full mt-2 space-y-1.5">
                    <p className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">{t("score_factors")}</p>
                    {(healthScore.details || []).map((detail, idx) => (
                      <div key={idx} className="flex items-start gap-2 text-xs sm:text-sm">
                        {detail.includes('+') ? (
                          <CheckCircle size={14} className="text-[#096B50] dark:text-[#D3F881] shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5" />
                        )}
                        <span className="text-gray-700 dark:text-gray-300 leading-tight">{detail}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center text-gray-500 py-8 text-center">
                  <HeartPulse size={28} className="mb-2 opacity-50" />
                  <p className="text-sm font-medium">{t("no_health_data_avail")}</p>
                  <Link to="/crops?tab=plots" className="text-xs font-bold text-[#096B50] mt-2 hover:underline">Register farm plot</Link>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-2 bg-white dark:bg-[#13261F] rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] p-4 sm:p-6 shadow-sm min-w-0">
            <div className="flex justify-between items-center mb-4 gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white">Crop Health</h2>
                <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                  {copy('Average reported severity by day','ದಿನದ ಸರಾಸರಿ ತೀವ್ರತೆ','दिन के अनुसार औसत गंभीरता')}
                </p>
              </div>
              <select
                value={chartRange}
                onChange={(e) => setChartRange(e.target.value)}
                aria-label="Chart time range"
                className="bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-xs sm:text-sm font-semibold text-gray-700 dark:text-gray-200 rounded-xl py-1.5 px-3 outline-none shrink-0"
              >
                <option value="7d">{t("last_7_days")}</option>
                <option value="30d">{t("last_30_days")}</option>
              </select>
            </div>
            <div className="h-[220px] sm:h-72 w-full min-w-0">
              {loadingHistory ? (
                <div className="w-full h-full bg-gray-100 dark:bg-gray-700 rounded-xl animate-pulse"></div>
              ) : !hasRealHistoryTrend ? (
                <p className="text-sm">{errorHistory ? unavailable : copy('No severity readings for these dates.', 'ಈ ದಿನಗಳ ತೀವ್ರತೆಯ ಮಾಹಿತಿ ಇಲ್ಲ.', 'इन तारीखों के लिए गंभीरता का डेटा नहीं है।')}</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dynamicChart} margin={{ top: 4, right: 4, left: -22, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorRisk" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#EF4444" stopOpacity={0.14} />
                        <stop offset="95%" stopColor="#EF4444" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-gray-100 dark:text-gray-700" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#6B7280', fontSize: 11 }} dy={6} />
                    <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{ fill: '#6B7280', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{ borderRadius: '10px', border: 'none', backgroundColor: 'rgba(16, 61, 50, 0.95)', boxShadow: '0 4px 12px rgba(0,0,0,0.2)' }}
                      itemStyle={{ color: '#F9FAFB', fontSize: '13px', fontWeight: '500' }}
                    />
                    <Area type="linear" dataKey="severity" dot={{ r: 3 }} stroke="#EF4444" strokeWidth={2} fill="url(#colorRisk)" name={copy('Severity %','ತೀವ್ರತೆ %','गंभीरता %')} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Recent Disease Reports + Experts & Mandi Link */}
      {widgetPrefs.reports_experts && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          <div className="bg-white dark:bg-[#13261F] rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <History size={18} className="text-[#096B50] dark:text-[#D3F881]" />
                Recent Disease Reports
              </h2>
              <Link to="/scan?tab=history" className="text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
                View All ({history.length})
              </Link>
            </div>
            {errorHistory ? unavailable : history.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 py-3">
                {copy('No crop scans recorded yet.', 'ಇನ್ನೂ ಸ್ಕ್ಯಾನ್ ಮಾಡಿಲ್ಲ.', 'अभी कोई स्कैन नहीं है।')} <Link to="/scan" className="text-[#096B50] font-bold hover:underline">{copy('Scan a leaf photo', 'ಎಲೆಯ ಚಿತ್ರ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ', 'पत्ते की फोटो स्कैन करें')}</Link>.
              </p>
            ) : (
              <div className="space-y-2.5">
                {history.slice(0, 3).map((rep) => {
                  const id = rep.id || rep._id;
                  return (
                    <Link
                      key={id}
                      to={`/reports/${id}`}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F] hover:border-[#096B50] transition"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-gray-900 dark:text-white truncate">{rep.disease_name || 'Scan Report'}</div>
                        <div className="text-xs text-gray-500">{rep.crop_name || 'Crop'} • {rep.created_at ? new Date(rep.created_at).toLocaleDateString() : ''}</div>
                      </div>
                      <span className="text-xs font-bold text-[#096B50] dark:text-[#D3F881] shrink-0">Open</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#13261F] rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] p-5 shadow-sm flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <Video size={18} className="text-[#096B50] dark:text-[#D3F881]" />
                  Agronomy Experts & Mandi Prices
                </h2>
                <Link to="/consult" className="text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:underline">
                  Book Consult
                </Link>
              </div>
              {experts.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Connect live with certified agronomy specialists whenever scan confidence is low.
                </p>
              ) : (
                <div className="space-y-2">
                  {experts.slice(0, 2).map((exp) => (
                    <div key={exp.id || exp._id} className="flex items-center justify-between p-2.5 rounded-xl bg-[#F7F9F4] dark:bg-[#0D1A15]">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-gray-900 dark:text-white truncate">{exp.name}</div>
                        <div className="text-xs text-gray-500 truncate">{exp.specialty || 'Crop Pathology Expert'}</div>
                      </div>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                        Available
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <Link
              to="/prices"
              className="flex items-center justify-between p-3.5 rounded-xl bg-[#103D32] text-white hover:bg-[#096B50] transition"
            >
              <div className="flex items-center gap-2.5">
                <TrendingUp size={18} className="text-[#D3F881]" />
                <div>
                  <div className="text-sm font-bold">Mandi Price Predictor</div>
                  <div className="text-[11px] text-emerald-100/80">Check live mandi prices &amp; APMC forecasts</div>
                </div>
              </div>
              <ArrowRight size={16} className="text-[#D3F881]" />
            </Link>
          </div>
        </div>
      )}

      {/* Premium Animated Weather Widget */}
      {widgetPrefs.weather && (
        loadingTelemetry ? (
          <div className="w-full bg-white dark:bg-[#13261F] rounded-2xl border border-gray-200 dark:border-[#1E3B2F] overflow-hidden shadow-sm min-h-[300px] p-8 flex flex-col justify-between animate-pulse">
            <div className="space-y-4">
              <div className="h-16 bg-gray-200 dark:bg-gray-700 rounded-lg w-32"></div>
              <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-48"></div>
            </div>
            <div className="h-24 bg-gray-200 dark:bg-gray-700 rounded-2xl w-full"></div>
          </div>
        ) : weather && weather.current ? (
          <PremiumWeatherWidget
            weather={weather}
            locationName={isGpsActive ? gpsLocationName : (user?.location || 'Bangalore')}
            searchingCity={searchingCity}
            farms={farms}
            selectedPlotId={selectedWeatherPlotId}
            onSelectPlot={handleSelectWeatherPlot}
            onRefresh={handleRefreshWeather}
            onUseGps={() => requestGpsOrProfileWeather(true)}
            isGpsActive={isGpsActive}
            onSelectCity={(cityName) =>
              fetchWeather(`/weather/forecast?city=${encodeURIComponent(cityName)}`, cityName)
            }
          />
        ) : (
          <div id="farm-weather-section" className="w-full bg-white dark:bg-[#13261F] rounded-2xl border border-gray-200 dark:border-[#1E3B2F] shadow-sm p-8 flex flex-col items-center justify-center text-center text-gray-500 space-y-4">
            <CloudOff size={44} className="text-gray-300 dark:text-gray-600" />
            <div>
              <p className="text-sm font-bold text-gray-800 dark:text-gray-200">{t("weather_data_not_ava")}</p>
              <p className="text-xs mt-1 opacity-80">{t("please_update_your_l")}</p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!fallbackCityQuery.trim()) return;
                fetchWeather(`/weather/forecast?city=${encodeURIComponent(fallbackCityQuery.trim())}`, fallbackCityQuery.trim());
              }}
              className="flex flex-wrap items-center justify-center gap-2 w-full max-w-md"
            >
              <div className="relative flex-1 min-w-[200px]">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={fallbackCityQuery}
                  onChange={(e) => setFallbackCityQuery(e.target.value)}
                  placeholder={t('weather_search_placeholder', 'Search village or town...')}
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#096B50]"
                />
              </div>
              <button
                type="submit"
                disabled={searchingCity || !fallbackCityQuery.trim()}
                className="px-4 py-2 rounded-xl bg-[#096B50] text-white text-xs font-bold hover:bg-[#103D32] disabled:opacity-50 cursor-pointer"
              >
                {t('weather_update_btn', 'Update')}
              </button>
              <button
                type="button"
                onClick={() => requestGpsOrProfileWeather(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:bg-[#096B50]/10 cursor-pointer"
              >
                <RefreshCw size={13} /> {t('weather_retry', 'Retry Weather')}
              </button>
            </form>
          </div>
        )
      )}

      {/* Sponsored Agricultural Innovations Banner */}
      <SponsoredAds placement="dashboard" layout="banner" state={user?.location || ''} />

      {widgetPrefs.alerts_schemes && (
        <>
          <SmartFarmAlerts />
          <GovernmentSchemes user={user} />
        </>
      )}
    </div>
  );
};

const StatCard = ({ title, value, trend, icon, isAlert, isLoading }) => (
  <div className="bg-white dark:bg-[#13261F] p-5 rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] shadow-sm flex flex-col justify-between hover:shadow-md transition">
    <div className="flex justify-between items-start mb-4">
      <div className="text-gray-500 dark:text-gray-400">{icon}</div>
      <span className={`text-xs font-semibold px-2 py-0.5 rounded-md ${isAlert ? 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800' : 'bg-[#F7F9F4] dark:bg-[#0D1A15] text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-[#1E3B2F]'}`}>
        {trend}
      </span>
    </div>
    {isLoading ? (
      <div className="animate-pulse">
        <div className="h-8 bg-gray-200 dark:bg-gray-700 rounded w-16 mb-1"></div>
        <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-24 mt-2"></div>
      </div>
    ) : (
      <div>
        <h3 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">{value}</h3>
        <p className="text-gray-500 dark:text-gray-400 text-sm mt-0.5">{title}</p>
      </div>
    )}
  </div>
);

export default Dashboard;
