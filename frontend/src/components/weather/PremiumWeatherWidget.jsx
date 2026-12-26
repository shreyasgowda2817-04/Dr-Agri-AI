import { useTranslation } from "react-i18next";
import React, { useState } from 'react';
import { WeatherVisuals, getWeatherBackgroundClass } from './WeatherAnimations';
import {
  CloudRain,
  Droplets,
  Sprout,
  MapPin,
  AlertTriangle,
  CloudSun,
  Sun,
  CloudFog,
  CloudDrizzle,
  Snowflake,
  CloudLightning,
  Cloud,
  Clock,
  Search,
  RefreshCw,
  Compass,
  Wind,
} from 'lucide-react';
import { toSpeechLocale } from '../../utils/languageUtils';

export const WeatherIcon = ({ code, size = 24, className = "" }) => {
  if ([0].includes(code)) return <Sun size={size} className={`text-yellow-400 ${className}`} />;
  if ([1, 2, 3].includes(code)) return <CloudSun size={size} className={`text-blue-100 ${className}`} />;
  if ([45, 48].includes(code)) return <CloudFog size={size} className={`text-gray-300 ${className}`} />;
  if ([51, 53, 55, 56, 57].includes(code)) return <CloudDrizzle size={size} className={`text-blue-200 ${className}`} />;
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return <CloudRain size={size} className={`text-blue-300 ${className}`} />;
  if ([71, 73, 75, 77, 85, 86].includes(code)) return <Snowflake size={size} className={`text-white ${className}`} />;
  if ([95, 96, 99].includes(code)) return <CloudLightning size={size} className={`text-yellow-200 ${className}`} />;
  return <Cloud size={size} className={`text-gray-300 ${className}`} />;
};

const getConditionString = (code, t) => {
  if ([0].includes(code)) return t('cond_clear', 'Clear');
  if ([1, 2, 3].includes(code)) return t('cond_partly_cloudy', 'Partly Cloudy');
  if ([45, 48].includes(code)) return t('cond_fog', 'Fog');
  if ([51, 53, 55, 56, 57].includes(code)) return t('cond_light_rain', 'Light Rain');
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return t('cond_rain', 'Rain');
  if ([71, 73, 75, 77, 85, 86].includes(code)) return t('cond_snow', 'Snow');
  if ([95, 96, 99].includes(code)) return t('cond_thunderstorm', 'Thunderstorm');
  return t('cond_unknown', 'Unknown');
};

const computeSprayWindowFromHourly = (hourly) => {
  if (!Array.isArray(hourly?.time) || hourly.time.length === 0) return null;
  const safeHours = [];
  for (let i = 0; i < Math.min(24, hourly.time.length); i++) {
    const dt = new Date(hourly.time[i]);
    if (Number.isNaN(dt.getTime())) continue;
    const hr = dt.getHours();
    if (hr < 6 || hr > 18) continue;
    if (![hourly.precipitation_probability?.[i], hourly.wind_speed_10m?.[i], hourly.temperature_2m?.[i]].every(Number.isFinite)) continue;
    const rainProb = hourly.precipitation_probability[i];
    const wSpeed = hourly.wind_speed_10m[i];
    const hTemp = hourly.temperature_2m[i];
    if (rainProb < 35 && wSpeed <= 15 && hTemp <= 35) {
      safeHours.push(hr);
    }
  }
  if (safeHours.length === 0) return null;
  let bestStart = safeHours[0];
  let bestEnd = safeHours[0];
  let runStart = safeHours[0];
  let runPrev = safeHours[0];
  let bestLen = 1;
  for (let i = 1; i < safeHours.length; i++) {
    const h = safeHours[i];
    if (h === runPrev + 1) {
      runPrev = h;
      if (runPrev - runStart + 1 > bestLen) {
        bestLen = runPrev - runStart + 1;
        bestStart = runStart;
        bestEnd = runPrev;
      }
    } else {
      runStart = h;
      runPrev = h;
    }
  }
  const formatHour = (h) => `${h % 12 === 0 ? 12 : h % 12} ${h >= 12 ? 'PM' : 'AM'}`;
  return `${formatHour(bestStart)} – ${formatHour(Math.min(bestEnd + 1, 19))}`;
};

const PremiumWeatherWidget = ({
  weather,
  locationName,
  onSelectCity,
  searchingCity = false,
  farms = [],
  selectedPlotId = '',
  onSelectPlot,
  onRefresh,
  onUseGps,
  isGpsActive = false,
}) => {
  const { t, i18n } = useTranslation();
  const [cityQuery, setCityQuery] = useState('');

  if (!weather || !weather.current) return null;

  const locale = toSpeechLocale(i18n?.language || 'en');
  const current = weather.current;
  const daily = weather.daily || {};
  const hourly = weather.hourly || {};
  const code = current.weather_code;
  const isDay = current.is_day;
  const displayPlace = weather.location_name || locationName || 'Farm Location';

  const rainTodayProb = daily.precipitation_probability_max?.[0];
  const rainExpected = rainTodayProb > 50 || Number(current.precipitation || 0) > 0.5;
  const humidity = current.relative_humidity_2m;
  const highHumidity = humidity > 80;
  const temp = current.temperature_2m;
  const windSpeed = current.wind_speed_10m;
  const uvMax = daily.uv_index_max?.[0] ?? weather.agricultural_summary?.uv_max;

  const hasHourlyForecast = Array.isArray(hourly?.time) && hourly.time.length > 0;
  const incomplete = ![rainTodayProb, humidity, temp, windSpeed].every(Number.isFinite);
  const show = (value,unit) => Number.isFinite(value) ? Math.round(value) + unit : '—';
  const computedSprayWindow = weather.is_stale || incomplete
    ? null
    : computeSprayWindowFromHourly(hourly) ||
      (!rainExpected && windSpeed <= 15 && temp <= 35 ? weather.agricultural_summary?.best_spray_window : null) ||
      null;

  let irrigationNeed = t('adv_irrig_moderate', 'Moderate');
  let riskLevel = t('adv_risk_low', 'Low');
  let farmAdvisory = computedSprayWindow
    ? t('adv_spray_window_match', {
        defaultValue: 'Best spray window today: {{window}} (low wind and dry foliage). Confirm product label directions.',
        window: computedSprayWindow,
      })
    : weather.is_stale
      ? t('adv_spray_stale', 'Forecast cache is stale — refresh weather data before planning foliar sprays.')
      : t('adv_spray_caution', 'Conditions are unfavorable or hourly forecast is unavailable — avoid spraying right now.');

  if (rainExpected) {
    irrigationNeed = t('adv_irrig_low', 'Low (Pause Irrigation)');
    farmAdvisory = t('adv_spray_rain', 'Rain expected today — delay irrigation and chemical foliar sprays.');
  } else if (temp > 32 && humidity < 45) {
    irrigationNeed = t('adv_irrig_high', 'High (Evening Drip Recommended)');
    farmAdvisory = t('adv_spray_heat', 'Heat & moisture stress risk. Irrigate before dusk to reduce evaporation.');
    riskLevel = t('adv_risk_moderate', 'Moderate');
  }

  if (windSpeed > 15) {
    farmAdvisory = t('adv_spray_wind', 'High wind speed (>15 km/h) — avoid pesticide spraying to prevent drift.');
  }

  if (highHumidity) {
    riskLevel = rainExpected ? t('adv_risk_high', 'High (Fungal Risk)') : t('adv_risk_elevated', 'Elevated');
    if (rainExpected) {
      farmAdvisory = t('adv_spray_blight', 'Wet foliage & high humidity increase blight/mildew risk. Inspect lower leaves.');
    }
  }

  const sprayWindowLabel = rainExpected || windSpeed > 15 ? null : computedSprayWindow;
  const sprayUnavailableReason = !sprayWindowLabel
    ? weather.is_stale
      ? t('weather_spray_unavailable_stale', 'Unavailable (stale cache)')
      : incomplete || (!hasHourlyForecast && !weather.agricultural_summary?.best_spray_window)
        ? t('weather_spray_unavailable_forecast', 'Forecast unavailable')
        : t('weather_avoid_spray', 'Avoid spraying today')
    : null;

  if (weather.agricultural_summary?.spray_safe_now === false && sprayWindowLabel) {
    farmAdvisory = t('adv_spray_window_caution', {
      defaultValue: 'Current conditions require caution; use {{window}} only if wind/rain remain calm and confirm label.',
      window: sprayWindowLabel,
    });
  }

  if (incomplete || weather.is_stale) {
    farmAdvisory = t('weather_spray_unavailable_forecast','Forecast unavailable');
    riskLevel = irrigationNeed = '—';
  }

  // Next 10 hourly slots
  const hourlySlots = [];
  if (Array.isArray(hourly.time) && hourly.time.length > 0) {
    const nowMs = Date.now();
    let startIdx = hourly.time.findIndex((iso) => new Date(iso).getTime() >= nowMs - 30 * 60 * 1000);
    if (startIdx < 0) startIdx = 0;
    for (let i = startIdx; i < Math.min(startIdx + 10, hourly.time.length); i++) {
      const dt = new Date(hourly.time[i]);
      if (![hourly.temperature_2m?.[i], hourly.precipitation_probability?.[i], hourly.weather_code?.[i]].every(Number.isFinite)) continue;
      hourlySlots.push({
        label: i === startIdx ? t('weather_now', 'Now') : dt.toLocaleTimeString(locale, { hour: 'numeric', hour12: true }),
        temp: Math.round(hourly.temperature_2m?.[i] ?? temp),
        rainProb: Math.round(hourly.precipitation_probability?.[i] ?? 0),
        code: hourly.weather_code?.[i] ?? code,
      });
    }
  }

  // Real proportional 7-day range bounds (no hardcoded left/right percentages)
  const dailySlice = (daily.time || []).slice(0, 7);
  const weekMins = dailySlice.map((_, i) => Number(daily.temperature_2m_min?.[i] ?? temp));
  const weekMaxs = dailySlice.map((_, i) => Number(daily.temperature_2m_max?.[i] ?? temp));
  const globalMin = weekMins.length ? Math.min(...weekMins) : 0;
  const globalMax = weekMaxs.length ? Math.max(...weekMaxs) : 40;
  const tempSpan = Math.max(globalMax - globalMin, 1);

  const fetchedLabel = weather.fetched_at
    ? new Date(weather.fetched_at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : t('weather_now', 'Now');

  const handleCitySubmit = (e) => {
    e.preventDefault();
    if (!cityQuery.trim() || !onSelectCity) return;
    onSelectCity(cityQuery.trim());
  };

  return (
    <div id="farm-weather-section" className="w-full max-w-full flex flex-col gap-5 mb-8 font-sans overflow-hidden">
      {/* Top Toolbar: Timestamp, Stale Flag, Plot Selector, GPS Reset & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F] rounded-2xl px-4 py-3 shadow-xs">
        <div className="flex items-center flex-wrap gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-[#103D32] dark:text-[#D3F881]">
            <Clock size={14} /> {t('weather_updated', 'Updated')} {fetchedLabel}
          </span>
          {weather.is_stale && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200 font-bold">
              <AlertTriangle size={12} /> {t('weather_stale_data', 'Stale / Cached Data')}
            </span>
          )}
          <span className="text-gray-400 hidden sm:inline">•</span>
          <span className="text-gray-500 dark:text-gray-400 truncate">
            {t('weather_source', 'Source')}: {weather.source || 'Open-Meteo'}
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={searchingCity}
              aria-label="Refresh weather"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F7F9F4] dark:bg-[#0D1A15] text-[#096B50] dark:text-[#D3F881] font-bold hover:bg-[#096B50]/10 transition cursor-pointer"
            >
              <RefreshCw size={12} className={searchingCity ? 'animate-spin' : ''} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {farms.length > 0 && onSelectPlot && (
            <select
              value={selectedPlotId}
              onChange={(e) => onSelectPlot(e.target.value)}
              aria-label={t('weather_plot_selector', 'Select plot weather')}
              className="bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-1.5 text-xs font-bold text-gray-800 dark:text-gray-100 outline-none focus:ring-2 focus:ring-[#096B50]"
            >
              <option value="">{isGpsActive ? t('weather_use_gps', 'Current GPS') : (locationName || 'My Farm')}</option>
              {farms.map((f) => (
                <option key={f.id || f._id} value={f.id || f._id}>
                  {f.name}{f.location_name ? ` (${f.location_name})` : ''}
                </option>
              ))}
            </select>
          )}

          {onUseGps && (
            <button
              type="button"
              onClick={onUseGps}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:border-[#096B50] transition cursor-pointer"
              title={t('weather_use_gps', 'Use GPS')}
            >
              <Compass size={13} />
              <span className="hidden sm:inline">{t('weather_use_gps', 'Use GPS')}</span>
            </button>
          )}

          {onSelectCity && (
            <form onSubmit={handleCitySubmit} className="flex items-center gap-2 flex-1 sm:flex-initial">
              <div className="relative flex-1 sm:w-48">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={cityQuery}
                  onChange={(e) => setCityQuery(e.target.value)}
                  placeholder={t('weather_search_placeholder', 'Search village or town...')}
                  aria-label="Search village or town weather"
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#096B50]"
                />
              </div>
              <button
                type="submit"
                disabled={searchingCity || !cityQuery.trim()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#096B50] text-white text-xs font-bold hover:bg-[#103D32] disabled:opacity-50 transition cursor-pointer"
              >
                {searchingCity ? <RefreshCw size={12} className="animate-spin" /> : t('weather_update_btn', 'Update')}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Top Section: Hero Visual + 7-Day Forecast Column */}
      <div className="flex flex-col lg:flex-row gap-4 sm:gap-6 w-full max-w-full">
        {/* HERO SECTION */}
        <div className={`w-full max-w-full flex-1 weather-container shadow-xl min-h-[300px] sm:min-h-[360px] flex flex-col p-4 sm:p-6 md:p-8 ${getWeatherBackgroundClass(code, isDay)} relative isolate rounded-2xl overflow-hidden`}>
          {code != null && <WeatherVisuals code={code} isDay={isDay} />}

          <div className="z-10 flex flex-col h-full justify-between gap-6">
            <div className="flex justify-between items-start gap-4">
              <div className="min-w-0 flex-1">
                <h3 className="text-5xl sm:text-7xl md:text-8xl font-light tracking-tighter drop-shadow-md">
                  {show(temp,'°')}
                </h3>
                <p className="text-xl sm:text-2xl font-medium mt-1 sm:mt-2 drop-shadow-sm truncate">
                  {code == null ? weather.weather_condition || '—' : getConditionString(code, t)}
                </p>
                <div className="flex items-center gap-1.5 mt-1 sm:mt-2 opacity-90 text-xs sm:text-sm truncate">
                  <MapPin size={14} className="shrink-0" />
                  <span className="truncate">{displayPlace}</span>
                </div>
              </div>
              <div className="shrink-0" hidden={code == null}>
                <WeatherIcon code={code} size={56} className="opacity-90 drop-shadow-xl sm:hidden" />
                <WeatherIcon code={code} size={84} className="opacity-90 drop-shadow-xl hidden sm:block" />
              </div>
            </div>

            {/* Stats Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 mt-auto bg-black/25 backdrop-blur-md rounded-xl sm:rounded-2xl p-3 sm:p-4 border border-white/10 w-full">
              <div className="flex flex-col min-w-0">
                <span className="text-xs text-white/75 font-medium uppercase tracking-wider mb-0.5 truncate">{t("humidity")}</span>
                <span className="font-semibold text-base sm:text-lg">{show(humidity,'%')}</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs text-white/75 font-medium uppercase tracking-wider mb-0.5 truncate">{t("wind")}</span>
                <span className="font-semibold text-base sm:text-lg">{show(windSpeed,' '+t('km_h'))}</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs text-white/75 font-medium uppercase tracking-wider mb-0.5 truncate">{t("feels_like")}</span>
                <span className="font-semibold text-base sm:text-lg">{show(current.apparent_temperature,'°')}</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs text-white/75 font-medium uppercase tracking-wider mb-0.5 truncate">{t("rain_chance")}</span>
                <span className="font-semibold text-base sm:text-lg">{show(rainTodayProb,'%')}</span>
              </div>
            </div>
          </div>
        </div>

        {/* 7-DAY FORECAST LIST */}
        <div className="w-full lg:w-80 bg-white dark:bg-[#13261F] rounded-2xl border border-gray-200/80 dark:border-[#1E3B2F] p-4 sm:p-6 shadow-sm flex flex-col max-w-full">
          <h4 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white mb-4 uppercase tracking-wider">{t("7_day_forecast")}</h4>
          <div className="flex-1 flex flex-col justify-between space-y-2">
            {dailySlice.map((date, idx) => {
              if (![daily.weather_code?.[idx],daily.temperature_2m_max?.[idx],daily.temperature_2m_min?.[idx]].every(Number.isFinite)) return null;
              const dCode = daily.weather_code[idx];
              const max = Math.round(daily.temperature_2m_max?.[idx] ?? 0);
              const min = Math.round(daily.temperature_2m_min?.[idx] ?? 0);
              const parsedDate = new Date(String(date).includes('T') ? date : `${date}T12:00:00`);
              const dayName = idx === 0
                ? t('weather_today', 'Today')
                : (Number.isNaN(parsedDate.getTime()) ? String(date) : parsedDate.toLocaleDateString(locale, { weekday: 'short' }));

              const leftPct = Math.max(0, Math.min(85, ((Number(daily.temperature_2m_min?.[idx] ?? min) - globalMin) / tempSpan) * 100));
              const rawWidthPct = ((Number(daily.temperature_2m_max?.[idx] ?? max) - Number(daily.temperature_2m_min?.[idx] ?? min)) / tempSpan) * 100;
              const widthPct = Math.max(12, Math.min(100 - leftPct, rawWidthPct));

              return (
                <div key={idx} className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-[#1E3B2F] last:border-0 gap-2">
                  <span className={`w-14 text-sm font-medium shrink-0 ${idx === 0 ? 'text-[#096B50] dark:text-[#D3F881] font-bold' : 'text-gray-600 dark:text-gray-300'}`}>
                    {dayName}
                  </span>
                  <WeatherIcon code={dCode} size={20} className="text-gray-700 dark:text-gray-300 shrink-0" />
                  <div className="flex items-center gap-2 sm:gap-3 justify-end flex-1 max-w-[130px] sm:max-w-none sm:w-32 min-w-0">
                    <span className="text-xs sm:text-sm text-gray-500 font-medium w-6 text-right shrink-0">{min}°</span>
                    <div className="flex-1 h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden relative min-w-[36px] sm:min-w-[50px]">
                      <div
                        data-testid={`temp-range-bar-${idx}`}
                        className="absolute top-0 bottom-0 bg-gradient-to-r from-[#096B50] to-[#D3F881] rounded-full"
                        style={{ left: `${leftPct.toFixed(1)}%`, width: `${widthPct.toFixed(1)}%` }}
                      />
                    </div>
                    <span className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white w-6 text-right shrink-0">{max}°</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* HOURLY FORECAST STRIP */}
      {hourlySlots.length > 0 && (
        <div className="bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F] rounded-2xl p-4 shadow-sm">
          <h4 className="text-xs font-extrabold text-[#103D32] dark:text-[#D3F881] uppercase tracking-wider mb-3">
            {t('weather_hourly_title', 'Hourly Forecast & Rain Probability')}
          </h4>
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {hourlySlots.map((slot, idx) => (
              <div
                key={idx}
                className="min-w-[74px] flex flex-col items-center justify-between p-2.5 rounded-xl bg-[#F7F9F4] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F] text-center shrink-0"
              >
                <span className="text-xs font-bold text-gray-600 dark:text-gray-300">{slot.label}</span>
                <div className="my-1.5">
                  <WeatherIcon code={slot.code} size={18} />
                </div>
                <span className="text-sm font-extrabold text-gray-900 dark:text-white">{slot.temp}°</span>
                <span className="text-xs font-semibold text-blue-600 dark:text-blue-300 mt-0.5 flex items-center gap-0.5">
                  <Droplets size={10} /> {slot.rainProb}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AGRICULTURAL ADVISORY */}
      <div className="bg-[#096B50]/10 dark:bg-[#13261F] border border-[#096B50]/20 dark:border-[#1E3B2F] rounded-2xl p-4 sm:p-6 shadow-sm relative overflow-hidden w-full max-w-full">
        <div className="absolute top-0 right-0 p-8 opacity-5 pointer-events-none">
          <Sprout size={120} />
        </div>

        <h4 className="flex items-center gap-2 text-[#103D32] dark:text-[#D3F881] font-bold mb-4 text-sm sm:text-base">
          <Sprout size={20} className="shrink-0" />{t("farm_weather_advisor")}
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 relative z-10">
          <div>
            <div className="text-xs font-bold text-[#096B50] dark:text-emerald-400 uppercase tracking-wider mb-1">{t("irrigation")}</div>
            <div className="font-semibold text-gray-900 dark:text-white text-sm sm:text-base">{irrigationNeed}</div>
          </div>
          <div>
            <div className="text-xs font-bold text-[#096B50] dark:text-emerald-400 uppercase tracking-wider mb-1">{t("weather_spray_window", "Spray Window")}</div>
            <div className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-white text-sm sm:text-base">
              <Wind size={14} className="text-[#096B50] dark:text-[#D3F881] shrink-0" />
              <span>{sprayWindowLabel || sprayUnavailableReason}</span>
            </div>
          </div>
          <div>
            <div className="text-xs font-bold text-[#096B50] dark:text-emerald-400 uppercase tracking-wider mb-1">{t("crop_risk")}</div>
            <div className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-white text-sm sm:text-base">
              {riskLevel !== t('adv_risk_low', 'Low') && <AlertTriangle size={14} className="text-amber-500 shrink-0" />}
              <span>{riskLevel}</span>
              {uvMax != null && (
                <span className="ml-1 text-xs font-bold text-gray-500 dark:text-gray-400">
                  ({t('weather_uv_index', 'UV Max')} {Math.round(uvMax)})
                </span>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs font-bold text-[#096B50] dark:text-emerald-400 uppercase tracking-wider mb-1">{t("advisory")}</div>
            <div className="font-medium text-gray-800 dark:text-gray-200 text-sm sm:text-base">{farmAdvisory}</div>
          </div>
        </div>
        <p className="relative z-10 mt-3 text-[11px] text-gray-600 dark:text-gray-400">
          {weather.agricultural_summary?.product_label_limitation ||
            t('weather_spray_limitation', 'Weather guidance only — verify wind speed, nozzle drift, and pre-harvest interval on the product label.')}
        </p>
      </div>
    </div>
  );
};

export default PremiumWeatherWidget;
