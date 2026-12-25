import { useTranslation } from "react-i18next";
import { useState, useEffect } from 'react';
import { Building2, Handshake, ShieldCheck, Leaf, Tractor, Activity } from 'lucide-react';
import api from '../services/api';
import { motion } from 'framer-motion';
import { toast } from 'react-toastify';

const EnterpriseB2B = () => {
  const { t } = useTranslation();
  

  const [partners, setPartners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submittingKey, setSubmittingKey] = useState(null);

  const handleSubmitInquiry = async (partner, crop) => {
    const key = `${partner.id}-${crop.name}`;
    try {
      setSubmittingKey(key);
      await api.post('/b2b/inquiries', {
        partner_id: partner.id,
        partner_name: partner.name,
        crop_name: crop.name,
        volume_tons: Number(crop.volume_tons || 0),
      });
      toast.success(`Contract bid inquiry saved for ${crop.name} with ${partner.name}.`);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Please sign in or verify network to submit inquiry.');
    } finally {
      setSubmittingKey(null);
    }
  };

  useEffect(() => {
    const fetchB2BData = async () => {
      

      try {
        const res = await api.get('/b2b/partners');
        setPartners(res.data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchB2BData();
  }, []);

  return (
    <div className="max-w-7xl mx-auto space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex items-start sm:items-center gap-3">
        <Building2 className="w-8 h-8 text-[#047857] shrink-0" />
        <div>
          <h1 className="text-[20px] sm:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">{t("enterprise_smart_con")}</h1>
          <p className="text-gray-600 dark:text-gray-300 mt-0.5 text-sm">{t("direct__transparent_")}</p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center items-center h-64">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-500"></div>
        </div>
      ) : partners.length === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-3xl border border-dashed border-gray-300 dark:border-gray-700 p-12 text-center max-w-xl mx-auto">
          <Building2 className="w-12 h-12 text-gray-400 mx-auto mb-3" />
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">No Registered FPO Partners Yet</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Verified Farmer Producer Organizations and their available bulk harvests will appear here once onboarded.
          </p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-2 gap-8">
          {partners.map((partner, idx) => (
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.1 }}
              key={partner.id} 
              className="bg-white rounded-3xl shadow-lg border border-gray-100 overflow-hidden"
            >
              <div className="bg-[#F8FAFC] dark:bg-slate-800/70 border-b border-gray-200 dark:border-slate-700 p-4 sm:p-5 flex flex-wrap justify-between items-center gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white truncate">{partner.name}</h2>
                  <p className="text-gray-600 dark:text-slate-300 text-xs sm:text-sm font-medium flex items-center gap-1.5 mt-0.5"><Tractor size={15} className="text-[#047857]"/> {partner.organization_type}</p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs font-bold text-gray-500 dark:text-slate-400 uppercase tracking-wider">{t("farm_health_score")}</p>
                  <p className={`text-xl sm:text-2xl font-bold ${partner.farm_health_score >= 85 ? 'text-[#047857] dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {partner.farm_health_score != null ? `${partner.farm_health_score}/100` : 'No telemetry'}
                  </p>
                </div>
              </div>
              
              <div className="p-6">
                <h3 className="font-bold text-gray-900 mb-4 uppercase tracking-widest text-sm flex items-center gap-2">
                  <Leaf size={16} className="text-emerald-500" />{t("available_harvests")}</h3>
                
                <div className="space-y-4">
                  {(partner.available_crops || []).length === 0 ? (
                    <p className="text-sm text-gray-500">No active harvest lots listed by member farms yet.</p>
                  ) : partner.available_crops.map((crop, cIdx) => {
                    const key = `${partner.id}-${crop.name}`;
                    return (
                    <div key={cIdx} className="bg-gray-50 rounded-2xl p-3.5 sm:p-4 border border-gray-100 flex flex-wrap justify-between items-center gap-3 hover:shadow-md transition">
                      <div>
                        <p className="font-bold text-lg text-gray-900">{crop.name}</p>
                        <p className="text-sm text-gray-500 flex items-center gap-1 mt-1">
                          <Activity size={14} className="text-blue-500"/>{t("disease_risk_")}<span className={crop.disease_risk === 'Low' ? 'text-emerald-600 font-bold' : 'text-red-600 font-bold'}>{crop.disease_risk}</span>
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-black text-xl text-gray-900">
                          {crop.is_estimated ? `~${crop.volume_tons}` : crop.volume_tons}{' '}
                          <span className="text-sm text-gray-500 font-medium">{t("tons")}</span>
                        </p>
                        {crop.is_estimated && (
                          <p className="text-[11px] font-medium text-amber-700">Estimated harvest yield</p>
                        )}
                        <button
                          type="button"
                          disabled={submittingKey === key}
                          onClick={() => handleSubmitInquiry(partner, crop)}
                          className="mt-2 bg-emerald-100 text-emerald-700 px-4 py-1.5 rounded-full text-xs font-bold hover:bg-emerald-200 transition flex items-center gap-1 disabled:opacity-60"
                        >
                          <Handshake size={14} />{submittingKey === key ? 'Submitting...' : t("bid_contract")}</button>
                      </div>
                    </div>
                  );})}
                </div>
              </div>
              
              <div className="bg-gray-50 p-4 border-t border-gray-100 flex items-center justify-between">
                <p className="text-sm font-medium text-gray-500 flex items-center gap-2">
                  <ShieldCheck size={18} className={partner.is_verified ? 'text-emerald-500' : 'text-amber-500'}/>
                  {partner.is_verified ? t("verified_by_dr_agri_") : 'Registered Organization (Verification Pending)'}
                </p>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
};

export default EnterpriseB2B;
