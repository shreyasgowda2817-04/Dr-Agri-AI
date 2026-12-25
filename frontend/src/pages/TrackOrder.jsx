import { useTranslation } from "react-i18next";
import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Package, Truck, Sprout, Factory, CheckCircle, Search, ShieldCheck } from 'lucide-react';
import api from '../services/api';
import { motion } from 'framer-motion';
import Footer from '../components/layout/Footer';
import SEO from '../seo/SEO.jsx';

const TrackOrder = () => {
  const { t } = useTranslation();
  

  const { orderRef } = useParams();
  const [trackingId, setTrackingId] = useState(orderRef || '');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(!!orderRef);
  const [error, setError] = useState('');

  useEffect(() => {
    if (orderRef) {
      handleSearch(orderRef);
    }
  }, [orderRef]);

  const handleSearch = async (ref = trackingId) => {
    

    if (!ref.trim()) return;
    setLoading(true);
    setError('');
    setData(null);
    try {
      const res = await api.get(`/shipping/track/public/${ref}`);
      setData(res.data);
    } catch {
      setError('Order not found or tracking is unavailable.');
    } finally {
      setLoading(false);
    }
  };

  const getIcon = (iconStr) => {
    

    switch (iconStr) {
      case 'Order': return <Package size={24} className="text-blue-500" />;
      case 'Farm': return <Sprout size={24} className="text-emerald-500" />;
      case 'Factory': return <Factory size={24} className="text-purple-500" />;
      case 'Truck': return <Truck size={24} className="text-orange-500" />;
      default: return <CheckCircle size={24} className="text-gray-500" />;
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F9F4] dark:bg-[#071A14] py-5 sm:py-8 px-4 sm:px-6">
      <SEO title="Track Order | Dr Agri AI" pathname={orderRef ? `/track/${orderRef}` : '/track'} noindex nofollow trackView={false} />
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <div className="inline-flex items-center justify-center w-11 h-11 bg-emerald-100 dark:bg-emerald-950/60 rounded-xl text-[#047857] dark:text-[#D3F881] shrink-0">
            <ShieldCheck size={24} />
          </div>
          <div>
            <h1 className="text-[20px] sm:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">{t("food_provenance_trac")}</h1>
            <p className="text-sm text-gray-600 dark:text-gray-300">{t("track your order")}</p>
          </div>
        </div>

        {/* Search Box */}
        <div className="bg-white dark:bg-[#0F2920] rounded-2xl shadow-2xs border border-gray-200 dark:border-[#1E3B2F] p-2.5 sm:p-3 flex items-center gap-2 focus-within:ring-2 focus-within:ring-emerald-500 transition-all">
          <Search className="text-gray-400 ml-1.5 shrink-0" size={18} />
          <input
            type="text"
            className="flex-1 min-w-0 bg-transparent border-none outline-none text-sm sm:text-base font-medium text-gray-900 dark:text-white placeholder-gray-400"
            placeholder="Enter Order Number (e.g., ORD-A1B2C3D4)"
            value={trackingId}
            onChange={e => setTrackingId(e.target.value)}
            onKeyPress={e => e.key === 'Enter' && handleSearch()}
          />
          <button
            type="button"
            onClick={() => handleSearch()}
            className="bg-[#047857] hover:bg-[#065f46] text-white px-4 sm:px-5 min-h-[44px] py-2 rounded-xl font-bold text-sm transition shrink-0 cursor-pointer"
          >{t("track")}</button>
        </div>

        {loading && <div className="text-center text-emerald-600 font-bold animate-pulse">{t("scanning_immutable_l")}</div>}
        {error && <div className="bg-red-50 text-red-600 p-4 rounded-xl text-center font-medium border border-red-100">{error}</div>}

        {data && (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="bg-white dark:bg-[#0F2920] rounded-2xl shadow-sm overflow-hidden border border-gray-200 dark:border-[#1E3B2F]">
            {/* Compact Order Header */}
            <div className="px-4 py-4 sm:px-6 border-b border-emerald-100 dark:border-[#1E3B2F] bg-emerald-50/70 dark:bg-emerald-950/35 flex flex-wrap justify-between items-center gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#047857] dark:text-[#D3F881]">{t("order_details")}</p>
                <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">{data.order_ref}</h2>
              </div>
              {data.estimated_delivery && (
                <div className="text-left sm:text-right">
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-500">{t("est__delivery")}</p>
                  <p className="text-sm sm:text-base font-bold text-gray-900 dark:text-white">{new Date(data.estimated_delivery).toLocaleDateString()}</p>
                </div>
              )}
            </div>

            {/* Items */}
            <div className="p-4 sm:p-6 border-b border-gray-100 dark:border-[#1E3B2F] bg-gray-50/50 dark:bg-transparent">
              <h3 className="font-bold text-gray-900 dark:text-white mb-3 uppercase tracking-wider text-xs">{t("verified_contents")}</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                {data.items.map((item, idx) => (
                  <div key={idx} className="bg-white dark:bg-[#13261F] border border-gray-100 dark:border-[#1E3B2F] p-3 rounded-xl shadow-2xs flex justify-between items-center">
                    <div className="flex items-center gap-2.5">
                      <div className="bg-emerald-100 dark:bg-emerald-950 text-[#047857] dark:text-[#D3F881] w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm">{item.quantity}{t("x")}</div>
                      <p className="font-bold text-sm text-gray-900 dark:text-white">{item.name}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Timeline */}
            <div className="p-4 sm:p-6">
              <h3 className="font-bold text-gray-900 dark:text-white mb-5 uppercase tracking-wider text-xs">{t("provenance timeline")}</h3>
              <div className="relative border-l-2 border-emerald-100 dark:border-emerald-900 ml-4 space-y-6">
                {data.timeline.map((step, idx) => (
                  <div key={idx} className="relative pl-8">
                    <div className="absolute -left-[1.35rem] bg-white p-1 rounded-full border-2 border-emerald-100 shadow-sm">
                      {getIcon(step.icon)}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-gray-400 mb-1">{new Date(step.timestamp).toLocaleString()}</p>
                      <h4 className="text-lg font-black text-gray-900">{step.title}</h4>
                      <p className="text-gray-500 font-medium mt-1">{step.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            
            <div className="bg-gray-900 text-gray-400 p-4 text-center text-xs font-medium">{t("secured by dr agri ai")}</div>
          </motion.div>
        )}
      </div>
      <div className="mt-16">
        <Footer />
      </div>
    </div>
  );
};

export default TrackOrder;
