import React, { useState, useEffect, useCallback } from 'react';
import { CloudSun, Droplets, Wind, RefreshCw, AlertCircle, ShieldCheck, Thermometer } from 'lucide-react';
import PublicPageLayout from '../../components/layout/PublicPageLayout.jsx';
import SEO from '../../seo/SEO.jsx';
import { getRouteMetadata } from '../../seo/routeMetadata.js';
import { buildWebPageSchema, buildBreadcrumbSchema } from '../../seo/structuredData.js';
import { SEO_SITE_URL } from '../../seo/seoConfig.js';
import { buildLocalizedPath } from '../../seo/canonical.js';
import { trackWeatherView } from '../../seo/analytics.js';
import { normalizeAppUiLang } from '../../utils/languageUtils.js';
import api from '../../services/api';

const AGRI_HUBS = [
  'Bengaluru Rural',
  'Doddaballapur',
  'Kolar',
  'Chikkaballapur',
  'Mandya',
  'Mysuru',
  'Shivamogga',
  'Dharwad',
  'Belagavi',
  'Tumakuru',
];

const PublicFarmWeather = ({ forcedLang = 'en' }) => {
  const lang = normalizeAppUiLang(forcedLang);
  const [selectedCity, setSelectedCity] = useState('Doddaballapur');
  const [customCity, setCustomCity] = useState('');
  const [forecast, setForecast] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const loadWeather = useCallback(async (hubCity) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await api.get('/weather/forecast', { params: { city: hubCity } });
      setForecast(res?.data || null);
      trackWeatherView(hubCity);
    } catch {
      setErrorMsg(`Live agricultural forecast for ${hubCity} is temporarily unavailable.`);
      setForecast(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWeather(selectedCity);
  }, [selectedCity, loadWeather]);

  const handleSearchHub = (e) => {
    e.preventDefault();
    const trimmed = customCity.trim();
    if (!trimmed) return;
    setSelectedCity(trimmed);
  };

  const meta = getRouteMetadata('farm-weather', lang);
  const path = buildLocalizedPath(lang, '/farm-weather');
  const breadcrumbs = [
    { name: lang === 'kn' ? 'ಮುಖಪುಟ' : lang === 'hi' ? 'होम' : 'Home', url: `/${lang}` },
    { name: lang === 'kn' ? 'ಹವಾಮಾನ' : lang === 'hi' ? 'मौसम' : 'Farm Weather', url: path },
  ];

  const schemas = [
    buildWebPageSchema({
      title: meta.title,
      description: meta.description,
      url: `${SEO_SITE_URL}${path}`,
      lang,
      image: meta.ogImage,
      dateModified: '2026-12-20',
    }),
    buildBreadcrumbSchema(breadcrumbs),
  ];

  const current = forecast?.current || {};
  const daily = forecast?.daily || {};
  const agri = forecast?.agricultural_summary || {};
  const dayDates = Array.isArray(daily.time) ? daily.time.slice(0, 7) : [];

  return (
    <PublicPageLayout lang={lang} breadcrumbs={breadcrumbs} preserveAuthTarget="/dashboard">
      <SEO
        title={meta.title}
        description={meta.description}
        pathname={path}
        lang={lang}
        ogImage={meta.ogImage}
        jsonLd={schemas}
      />

      <section className="space-y-1.5 min-w-0">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#047857] dark:text-[#D3F881] text-xs font-bold">
          <CloudSun size={13} /> Open-Meteo Public Agricultural Hub Forecast
        </span>
        <h1 className="text-[20px] sm:text-2xl font-bold text-[#103D32] dark:text-white tracking-tight leading-tight">{meta.h1}</h1>
        <p className="text-sm text-gray-600 dark:text-emerald-100/85 max-w-3xl leading-snug">{meta.description}</p>
      </section>

      <section className="bg-white dark:bg-[#0F2920] rounded-2xl p-4 sm:p-5 border border-[#096B50]/15 space-y-4">
        <div className="flex flex-col md:flex-row gap-2.5 md:items-center justify-between">
          <div className="flex gap-1.5 overflow-x-auto pb-1 md:pb-0 md:flex-wrap hide-scrollbar">
            {AGRI_HUBS.map((hub) => (
              <button
                key={hub}
                type="button"
                onClick={() => setSelectedCity(hub)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  selectedCity.toLowerCase() === hub.toLowerCase()
                    ? 'bg-[#096B50] text-white'
                    : 'bg-[#F7F9F4] dark:bg-[#103D32] text-[#103D32] dark:text-emerald-100 border border-[#096B50]/15'
                }`}
              >
                {hub}
              </button>
            ))}
          </div>
          <form onSubmit={handleSearchHub} className="flex gap-2">
            <input
              type="text"
              value={customCity}
              onChange={(e) => setCustomCity(e.target.value)}
              placeholder="Search town/taluk..."
              className="px-3.5 py-2 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-xs sm:text-sm"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#096B50] text-white text-xs font-bold cursor-pointer">
              Check
            </button>
          </form>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm font-bold text-[#096B50] dark:text-[#D3F881]">
            Fetching weather forecast for {selectedCity}...
          </div>
        ) : errorMsg ? (
          <div className="p-6 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-center space-y-3">
            <AlertCircle className="mx-auto text-amber-600" size={28} />
            <p className="text-sm font-bold text-amber-900 dark:text-amber-200">{errorMsg}</p>
            <button
              type="button"
              onClick={() => loadWeather(selectedCity)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#096B50] text-white text-xs font-bold cursor-pointer"
            >
              <RefreshCw size={14} /> Retry
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-300">
              <span>
                Showing Forecast For: <strong>{forecast?.location_name || selectedCity}</strong> &middot; Source: {forecast?.source || 'Open-Meteo'}
              </span>
              {forecast?.fetched_at && (
                <span>
                  Updated: {new Date(forecast.fetched_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                  {forecast?.is_stale ? ' (Cached fallback)' : ''}
                </span>
              )}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/60 border border-[#096B50]/10">
                <span className="text-xs font-bold text-[#4A6B5D] dark:text-emerald-200 flex items-center gap-1">
                  <Thermometer size={14} /> Current Temp
                </span>
                <p className="text-2xl font-black mt-1">{current.temperature_2m ?? '—'}°C</p>
              </div>
              <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/60 border border-[#096B50]/10">
                <span className="text-xs font-bold text-[#4A6B5D] dark:text-emerald-200 flex items-center gap-1">
                  <Droplets size={14} /> Humidity
                </span>
                <p className="text-2xl font-black mt-1">{current.relative_humidity_2m ?? '—'}%</p>
              </div>
              <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/60 border border-[#096B50]/10">
                <span className="text-xs font-bold text-[#4A6B5D] dark:text-emerald-200 flex items-center gap-1">
                  <Wind size={14} /> Wind Speed
                </span>
                <p className="text-2xl font-black mt-1">{current.wind_speed_10m ?? '—'} km/h</p>
              </div>
              <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/60 border border-[#096B50]/10">
                <span className="text-xs font-bold text-[#4A6B5D] dark:text-emerald-200 flex items-center gap-1">
                  <ShieldCheck size={14} /> Best Spray Window
                </span>
                <p className="text-lg font-black mt-1 text-[#096B50] dark:text-[#D3F881]">
                  {agri.best_spray_window || (agri.spray_safe_now ? 'Calm Now' : 'Avoid High Wind/Rain')}
                </p>
              </div>
            </div>

            {dayDates.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                {dayDates.map((dateStr, idx) => (
                  <div key={dateStr} className="p-3 rounded-2xl border border-[#096B50]/15 bg-[#F7F9F4] dark:bg-[#071A14] text-center space-y-1">
                    <span className="block text-xs font-bold text-[#096B50] dark:text-[#D3F881]">{dateStr}</span>
                    <span className="block text-sm font-black">
                      {daily.temperature_2m_max?.[idx] ?? '—'}° / {daily.temperature_2m_min?.[idx] ?? '—'}°C
                    </span>
                    <span className="block text-xs text-gray-500 dark:text-gray-400">
                      Rain: {daily.precipitation_probability_max?.[idx] ?? 0}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </PublicPageLayout>
  );
};

export default PublicFarmWeather;
