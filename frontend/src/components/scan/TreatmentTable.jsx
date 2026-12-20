import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { FlaskConical, Leaf, Sprout, ShieldCheck, Clock, Info, AlertTriangle } from 'lucide-react';

const TreatmentTable = ({ result }) => {
  const [activeTab, setActiveTab] = useState('organic');

  if (!result) return null;

  const isUncertain = Boolean(
    result.is_uncertain ||
    result.is_validated_severity === false ||
    ['needs_retake', 'unavailable'].includes(String(result.diagnostic_status || '').toLowerCase()) ||
    (result.confidence_score != null && Number(result.confidence_score) < 55)
  );

  if (isUncertain) {
    return (
      <div className="bg-amber-50 dark:bg-amber-950/30 rounded-2xl p-5 border border-amber-200 dark:border-amber-800 flex items-start gap-3">
        <AlertTriangle className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" size={20} />
        <div>
          <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
            Treatment Recommendations Held Back
          </h3>
          <p className="text-sm text-amber-800 dark:text-amber-300 mt-1 leading-relaxed">
            Do not spray medicines until the problem is confirmed. Retake a clear leaf photo in natural daylight or consult a crop expert first.
          </p>
        </div>
      </div>
    );
  }

  const cropName = result.crop_name || result.crop?.name || 'your crop';
  const recTreatment = result.recommended_treatment || {};
  const organicRemedies = recTreatment.organic_remedies || result.treatments?.organic?.disease_control || [];
  const chemicalList = recTreatment.pesticides || result.treatments?.chemical?.disease_control || [];
  const fertilizers = recTreatment.fertilizers || result.treatments?.chemical?.fertilizers || [];
  const culturalList = recTreatment.preventive_measures || result.treatments?.organic?.cultural || [];

  const tabs = [
    { id: 'organic', label: `Natural / Organic (${organicRemedies.length})`, icon: Leaf },
    { id: 'chemical', label: `Spray / Medicine (${chemicalList.length})`, icon: FlaskConical },
    { id: 'nutrition', label: `Plant Food (${fertilizers.length})`, icon: Sprout },
    { id: 'cultural', label: `Farm Care (${culturalList.length})`, icon: ShieldCheck },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white dark:bg-[#13261F] rounded-2xl p-5 sm:p-6 shadow-xs border border-gray-200/80 dark:border-[#1E3B2F]"
    >
      <div className="mb-4">
        <h3 className="text-lg font-bold text-gray-900 dark:text-white">Treatment Options</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
          Suggested care steps for {cropName}. Always follow product labels and check with a local expert if unsure.
        </p>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-5 border-b border-gray-100 dark:border-[#1E3B2F]">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition shrink-0 border cursor-pointer ${
                active
                  ? 'bg-[#047857] text-white border-[#047857]'
                  : 'bg-[#F8FAFC] dark:bg-[#0D1A15] hover:border-[#047857] text-gray-700 dark:text-gray-300 border-gray-200 dark:border-[#1E3B2F]'
              }`}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'organic' && (
        <div className="space-y-2.5">
          {organicRemedies.length > 0 ? (
            organicRemedies.map((remedy, idx) => (
              <div key={idx} className="flex items-start gap-3 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 rounded-xl border border-emerald-100 dark:border-emerald-900">
                <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 text-[#047857] dark:text-[#D3F881] flex items-center justify-center shrink-0 mt-0.5">
                  <Leaf size={14} />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    {typeof remedy === 'object' ? (remedy.name || remedy.purpose) : remedy}
                  </h4>
                  {typeof remedy === 'object' && remedy.purpose && (
                    <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">{remedy.purpose}</p>
                  )}
                  {typeof remedy === 'object' && remedy.dosage && (
                    <span className="inline-block mt-2 text-xs font-bold text-[#047857] dark:text-[#D3F881] bg-white dark:bg-[#0D1A15] px-2.5 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800">
                      Amount: {remedy.dosage}
                    </span>
                  )}
                </div>
              </div>
            ))
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400 py-4 text-center">No organic treatments listed for this result.</p>
          )}
        </div>
      )}

      {activeTab === 'chemical' && (
        <div className="space-y-4">
          <div className="p-3 bg-amber-50 dark:bg-amber-950/30 rounded-xl border border-amber-200/80 dark:border-amber-800 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
            <Info size={15} className="text-amber-600 shrink-0 mt-0.5" />
            <span>Check the bottle label carefully for approved crop use, dosage, and safe days before harvest.</span>
          </div>

          {chemicalList.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
              <table className="w-full text-left text-xs text-gray-700 dark:text-gray-300">
                <thead className="bg-[#F8FAFC] dark:bg-[#0D1A15] text-xs uppercase font-bold text-gray-500 dark:text-gray-400">
                  <tr>
                    <th className="px-4 py-3">Medicine Name</th>
                    <th className="px-4 py-3">How to Use</th>
                    <th className="px-4 py-3">Dosage</th>
                    <th className="px-4 py-3">Waiting Period</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-[#1E3B2F] bg-white dark:bg-[#13261F]">
                  {chemicalList.map((item, idx) => {
                    const name = typeof item === 'object' ? item.name : item;
                    const category = typeof item === 'object' ? item.category : null;
                    const method = typeof item === 'object' ? (item.method || 'Check label') : 'Check label';
                    const dosage = typeof item === 'object' ? (item.dosage || 'Follow label') : 'Follow label';
                    const wait = typeof item === 'object' ? (item.waiting_period || item.phi_days || 'Check label') : 'Check label';
                    return (
                      <tr key={idx}>
                        <td className="px-4 py-3.5 font-bold text-gray-900 dark:text-white">
                          {name}
                          {category && <span className="block text-xs font-medium text-[#047857] dark:text-[#D3F881] mt-0.5">{category}</span>}
                        </td>
                        <td className="px-4 py-3.5">{method}</td>
                        <td className="px-4 py-3.5 font-semibold text-[#047857] dark:text-[#D3F881]">{dosage}</td>
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center gap-1 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800">
                            <Clock size={11} /> {wait}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400 py-4 text-center">No chemical spray needed or listed for this result.</p>
          )}
        </div>
      )}

      {activeTab === 'nutrition' && (
        <div className="space-y-2.5">
          {fertilizers.length > 0 ? (
            fertilizers.map((fert, idx) => (
              <div key={idx} className="flex items-start gap-3 bg-[#F8FAFC] dark:bg-[#0D1A15] p-4 rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
                <div className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-300 flex items-center justify-center shrink-0 mt-0.5">
                  <Sprout size={14} />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    {typeof fert === 'object' ? fert.name : fert}
                  </h4>
                  {typeof fert === 'object' && fert.why_relevant && (
                    <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">{fert.why_relevant}</p>
                  )}
                  {typeof fert === 'object' && fert.dosage && (
                    <span className="inline-block mt-2 text-xs font-bold text-blue-700 dark:text-blue-300">
                      Amount: {fert.dosage}
                    </span>
                  )}
                </div>
              </div>
            ))
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400 py-4 text-center">No extra fertilizer suggestions listed.</p>
          )}
        </div>
      )}

      {activeTab === 'cultural' && (
        <div className="space-y-2.5">
          {culturalList.length > 0 ? (
            culturalList.map((tip, idx) => (
              <div key={idx} className="flex items-start gap-3 bg-[#F8FAFC] dark:bg-[#0D1A15] p-3.5 rounded-xl border border-gray-200/70 dark:border-[#1E3B2F]">
                <ShieldCheck size={16} className="text-[#047857] dark:text-[#D3F881] shrink-0 mt-0.5" />
                <span className="text-sm text-gray-700 dark:text-gray-200">
                  {typeof tip === 'object' ? (tip.purpose || tip.name) : tip}
                </span>
              </div>
            ))
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400 py-4 text-center">See the Prevention tab for daily field care tips.</p>
          )}
        </div>
      )}
    </motion.div>
  );
};

export default TreatmentTable;
