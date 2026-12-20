import React, { useState, useEffect } from 'react';
import { FlaskConical, Droplets, Sprout, Calculator, Loader2 } from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';

const SoilLab = () => {
  const [farms, setFarms] = useState([]);
  const [cropType, setCropType] = useState('Tomato');
  const [areaAcres, setAreaAcres] = useState('2.0');
  const [nVal, setNVal] = useState('35');
  const [pVal, setPVal] = useState('25');
  const [kVal, setKVal] = useState('30');
  const [phVal, setPhVal] = useState('6.5');
  const [soilType, setSoilType] = useState('Loamy');
  const [tempCelsius, setTempCelsius] = useState('28');

  const [soilResult, setSoilResult] = useState(null);
  const [irrigationResult, setIrrigationResult] = useState(null);
  const [submittingSoil, setSubmittingSoil] = useState(false);
  const [submittingIrrigation, setSubmittingIrrigation] = useState(false);

  useEffect(() => {
    api.get('/farms')
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : [];
        setFarms(list);
        if (list.length > 0) {
          if (list[0].crop && list[0].crop !== 'Mixed') setCropType(list[0].crop);
          if (list[0].area_acres) setAreaAcres(String(list[0].area_acres));
          if (list[0].soil_type) setSoilType(list[0].soil_type);
        }
      })
      .catch(() => {});
  }, []);

  const handleAnalyzeSoil = async (e) => {
    e.preventDefault();
    setSubmittingSoil(true);
    try {
      const res = await api.post('/agronomy/soil-test', {
        crop_type: cropType,
        area_acres: parseFloat(areaAcres || '1'),
        n: parseFloat(nVal || '0'),
        p: parseFloat(pVal || '0'),
        k: parseFloat(kVal || '0'),
        ph: parseFloat(phVal || '6.5'),
      });
      setSoilResult(res.data);
      toast.success('Soil nutrient & yield evaluation calculated.');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Soil analysis failed.');
    } finally {
      setSubmittingSoil(false);
    }
  };

  const handleCalculateIrrigation = async (e) => {
    e.preventDefault();
    setSubmittingIrrigation(true);
    try {
      const res = await api.post('/agronomy/irrigation', {
        crop_type: cropType,
        area_acres: parseFloat(areaAcres || '1'),
        soil_type: soilType,
        temperature_celsius: parseFloat(tempCelsius || '28'),
      });
      setIrrigationResult(res.data);
      toast.success('Deterministic irrigation schedule computed.');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Irrigation schedule failed.');
    } finally {
      setSubmittingIrrigation(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto py-6 px-4 pb-24 space-y-6">
      <div className="bg-gradient-to-br from-[#103D32] to-[#096B50] text-white rounded-3xl p-6 shadow-md">
        <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#D3F881] mb-1">
          <FlaskConical size={14} /> Precision Soil & Water Planning
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold">AI Soil Analysis & Smart Irrigation Lab</h1>
        <p className="text-sm text-emerald-100 mt-1">
          Evaluate NPK & pH test card readings for amendment advice and compute deterministic irrigation baselines from your plot parameters.
        </p>
      </div>

      {farms.length > 0 && (
        <div className="flex flex-wrap gap-2 items-center text-xs">
          <span className="font-bold text-gray-500">Prefill from Plot:</span>
          {farms.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                if (f.crop && f.crop !== 'Mixed') setCropType(f.crop);
                if (f.area_acres) setAreaAcres(String(f.area_acres));
                if (f.soil_type) setSoilType(f.soil_type);
              }}
              className="px-3 py-1 rounded-full bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] font-bold text-[#096B50] dark:text-[#D3F881]"
            >
              {f.name} ({f.area_acres} ac)
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Soil Analysis Form */}
        <form onSubmit={handleAnalyzeSoil} className="bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-3xl p-5 shadow-sm space-y-4">
          <h2 className="text-lg font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
            <Sprout size={18} className="text-[#096B50]" /> NPK & Soil pH Evaluator
          </h2>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1">Crop</label>
              <input value={cropType} onChange={(e) => setCropType(e.target.value)} required className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-gray-900 dark:text-white" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1">Area (Acres)</label>
              <input type="number" step="0.1" min="0.1" value={areaAcres} onChange={(e) => setAreaAcres(e.target.value)} required className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-gray-900 dark:text-white" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1">Nitrogen (N kg/ha)</label>
              <input type="number" step="1" value={nVal} onChange={(e) => setNVal(e.target.value)} required className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-gray-900 dark:text-white" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1">Phosphorus (P kg/ha)</label>
              <input type="number" step="1" value={pVal} onChange={(e) => setPVal(e.target.value)} required className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-gray-900 dark:text-white" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1">Potassium (K kg/ha)</label>
              <input type="number" step="1" value={kVal} onChange={(e) => setKVal(e.target.value)} required className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-gray-900 dark:text-white" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1">Soil pH (0–14)</label>
              <input type="number" step="0.1" min="0" max="14" value={phVal} onChange={(e) => setPhVal(e.target.value)} required className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-gray-900 dark:text-white" />
            </div>
          </div>

          <button
            type="submit"
            disabled={submittingSoil}
            className="w-full py-2.5 rounded-xl bg-[#096B50] text-white font-bold text-sm hover:bg-[#103D32] transition flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {submittingSoil ? <Loader2 size={16} className="animate-spin" /> : <Calculator size={16} />}
            Analyze Soil Report
          </button>

          {soilResult && (
            <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#0D1E18] border border-emerald-200/70 dark:border-emerald-900 space-y-2 text-xs">
              <div className="flex justify-between font-bold text-gray-900 dark:text-white">
                <span>Soil Health Score:</span>
                <span className="text-[#096B50] dark:text-[#D3F881]">{soilResult.soil_health_score}/100</span>
              </div>
              <div className="flex justify-between font-bold text-gray-900 dark:text-white">
                <span>Estimated Yield ({soilResult.area_acres} ac):</span>
                <span>{soilResult.predicted_yield_tons} tons</span>
              </div>
              <p className="text-gray-700 dark:text-gray-300 pt-1 border-t border-gray-200 dark:border-[#1E3B2F]">
                <strong>Recommendation:</strong> {soilResult.recommendation}
              </p>
            </div>
          )}
        </form>

        {/* Smart Irrigation Planner */}
        <form onSubmit={handleCalculateIrrigation} className="bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-3xl p-5 shadow-sm space-y-4">
          <h2 className="text-lg font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
            <Droplets size={18} className="text-blue-600" /> Smart Irrigation Scheduler
          </h2>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1">Soil Type</label>
              <select value={soilType} onChange={(e) => setSoilType(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-gray-900 dark:text-white">
                {['Loamy', 'Clay', 'Sandy', 'Silty', 'Black Cotton', 'Red Laterite'].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1">Ambient Temp (°C)</label>
              <input type="number" step="0.5" value={tempCelsius} onChange={(e) => setTempCelsius(e.target.value)} required className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-gray-900 dark:text-white" />
            </div>
          </div>

          <button
            type="submit"
            disabled={submittingIrrigation}
            className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-bold text-sm hover:bg-blue-700 transition flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {submittingIrrigation ? <Loader2 size={16} className="animate-spin" /> : <Droplets size={16} />}
            Compute 7-Day Irrigation Plan
          </button>

          {irrigationResult && (
            <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900 space-y-2 text-xs">
              <div className="flex justify-between font-bold text-blue-900 dark:text-blue-200">
                <span>Daily Baseline Requirement:</span>
                <span>{Number(irrigationResult.daily_average_liters || 0).toLocaleString()} L / day</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                {(irrigationResult.schedule || []).map((row) => (
                  <div key={row.day} className="p-2 rounded-lg bg-white dark:bg-[#0D1E18] border border-blue-100 dark:border-blue-900/50 text-center">
                    <div className="font-bold text-gray-700 dark:text-gray-300">{row.day}</div>
                    <div className="font-black text-blue-700 dark:text-blue-300">{row.liters_recommended} L</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

export default SoilLab;
