import React from 'react';
import { motion } from 'framer-motion';
import { CloudRain, Thermometer, Droplets, Wind, CalendarClock, CheckCircle2, AlertTriangle, Info } from 'lucide-react';

const AIInsights = ({ result }) => {
  if (!result) return null;

  const weather = result.weather_intelligence || {};
  const snapshot = result.weather_snapshot || {};
  const sprayWindow = weather.spray_window || {};

  const hasLiveWeather =
    weather.temperature !== undefined && weather.temperature !== null ||
    weather.humidity !== undefined && weather.humidity !== null ||
    snapshot.temperature;

  if (!hasLiveWeather) {
    return (
      <div className="bg-white dark:bg-[#13261F] rounded-2xl p-5 border border-gray-200/80 dark:border-[#1E3B2F] flex items-start gap-3">
        <Info size={18} className="text-gray-400 shrink-0 mt-0.5" />
        <div>
          <h4 className="text-sm font-bold text-gray-900 dark:text-white">Field Weather Unavailable</h4>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
            Live weather and spray timing were not recorded for this scan. Allow location access during your next scan to check wind and rain risk before spraying.
          </p>
        </div>
      </div>
    );
  }

  const temp = weather.temperature != null ? `${weather.temperature}°C` : snapshot.temperature || 'Not available';
  const humidity = weather.humidity != null ? `${weather.humidity}%` : snapshot.humidity || 'Not available';
  const windSpeed = weather.wind_speed != null ? `${weather.wind_speed} km/h` : snapshot.wind_speed || 'Not available';
  const rainProb = weather.rain_probability != null ? `${weather.rain_probability}%` : snapshot.rain_probability || 'Not available';
  const sprayStatus = sprayWindow.status || 'unavailable';

  const badgeMap = {
    delay: {
      cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
      icon: <AlertTriangle size={14} />,
      title: 'Wait Before Spraying',
    },
    suboptimal: {
      cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
      icon: <AlertTriangle size={14} />,
      title: 'Spray Early Morning',
    },
    optimal: {
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
      icon: <CheckCircle2 size={14} />,
      title: 'Good Spray Conditions',
    },
  };
  const badge = badgeMap[sprayStatus] || {
    cls: 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    icon: <Info size={14} />,
    title: 'Check Weather First',
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white dark:bg-[#13261F] rounded-2xl p-5 sm:p-6 shadow-xs border border-gray-200/80 dark:border-[#1E3B2F]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <CloudRain className="text-[#047857] dark:text-[#D3F881]" size={20} />
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">Weather & Spray Timing</h3>
        </div>
        <span className="text-xs text-gray-500 dark:text-gray-400">
          Source: {weather.source || 'Open-Meteo'}
        </span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F] flex items-center gap-2.5">
          <Thermometer className="text-amber-500 shrink-0" size={18} />
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block">Temperature</span>
            <span className="text-sm font-bold text-gray-900 dark:text-white">{temp}</span>
          </div>
        </div>
        <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F] flex items-center gap-2.5">
          <Droplets className="text-blue-500 shrink-0" size={18} />
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block">Humidity</span>
            <span className="text-sm font-bold text-gray-900 dark:text-white">{humidity}</span>
          </div>
        </div>
        <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F] flex items-center gap-2.5">
          <Wind className="text-teal-500 shrink-0" size={18} />
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block">Wind</span>
            <span className="text-sm font-bold text-gray-900 dark:text-white">{windSpeed}</span>
          </div>
        </div>
        <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F] flex items-center gap-2.5">
          <CloudRain className="text-indigo-500 shrink-0" size={18} />
          <div>
            <span className="text-xs text-gray-500 dark:text-gray-400 block">Rain Chance</span>
            <span className="text-sm font-bold text-gray-900 dark:text-white">{rainProb}</span>
          </div>
        </div>
      </div>

      {weather.conducive_conditions && (
        <p className="mb-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
          {weather.conducive_conditions}
        </p>
      )}

      <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${badge.cls}`}>
            {badge.icon}
            {badge.title}
          </span>
          {sprayWindow.recommended_time && (
            <p className="text-sm font-bold text-gray-900 dark:text-white mt-2 flex items-center gap-1.5">
              <CalendarClock size={14} className="text-[#047857]" />
              {sprayWindow.recommended_time}
            </p>
          )}
          {sprayWindow.reason && (
            <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">{sprayWindow.reason}</p>
          )}
        </div>
      </div>
    </motion.div>
  );
};

export default AIInsights;
