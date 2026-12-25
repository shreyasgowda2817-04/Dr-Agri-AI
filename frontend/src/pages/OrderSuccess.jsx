import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CheckCircle, FileText, Truck, ArrowRight } from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';

const OrderSuccess = () => {
  const { t } = useTranslation();
  const { orderId } = useParams();
  const navigate = useNavigate();
  const [downloading, setDownloading] = useState(false);
  const [orderDetail, setOrderDetail] = useState(null);

  useEffect(() => {
    if (!orderId) return;
    api
      .get(`/payments/orders/${orderId}`)
      .then((res) => setOrderDetail(res.data))
      .catch(() => setOrderDetail(null));
  }, [orderId]);

  const handleDownloadInvoice = async () => {
    setDownloading(true);
    try {
      const response = await api.get(`/invoices/${orderId}/pdf`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Invoice_${orderId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
    } catch {
      toast.error('Failed to download invoice PDF.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white dark:bg-[#11261E] border border-slate-200 dark:border-[#1E3B2F] rounded-2xl sm:rounded-3xl shadow-sm overflow-hidden text-center"
      >
        <div className="px-5 py-5 sm:px-6 sm:py-6 border-b border-emerald-100 dark:border-[#1E3B2F] bg-emerald-50/70 dark:bg-emerald-950/35 flex flex-col sm:flex-row items-center justify-center gap-3 text-center sm:text-left">
          <div className="w-12 h-12 rounded-2xl bg-[#047857] text-white flex items-center justify-center shrink-0 shadow-xs">
            <CheckCircle size={28} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">{t('order_successful_', 'Order Confirmed!')}</h1>
            <p className="text-gray-600 dark:text-emerald-100/90 font-medium text-sm mt-0.5">
              {t('thank_you_for_shoppi', 'Thank you for ordering from Dr Agri AI.')}
            </p>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          <p className="text-slate-600 dark:text-slate-300 text-sm">
            {t('your_order', 'Order Reference:')}{' '}
            <strong className="text-slate-900 dark:text-white bg-slate-100 dark:bg-[#0B1B15] px-3 py-1 rounded-lg">
              {orderId}
            </strong>
          </p>

          {orderDetail && (
            <div className="text-left p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1B15] border border-slate-200 dark:border-[#1E3B2F] space-y-2 text-xs sm:text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Payment Method</span>
                <span className="font-bold uppercase text-slate-900 dark:text-white">
                  {orderDetail.payment_method} ({orderDetail.payment_status})
                </span>
              </div>
              {orderDetail.expected_delivery && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Expected Delivery</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {new Date(orderDetail.expected_delivery).toLocaleDateString()}
                  </span>
                </div>
              )}
              {orderDetail.shipping_address && (
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 shrink-0">Delivery Address</span>
                  <span className="font-medium text-right text-slate-700 dark:text-slate-300">
                    {orderDetail.shipping_address}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 dark:border-[#1E3B2F] pt-2 font-bold text-slate-900 dark:text-white">
                <span>Total Paid / Payable</span>
                <span>₹{Number(orderDetail.total_amount || 0).toFixed(2)}</span>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row justify-center gap-3">
            <button
              onClick={handleDownloadInvoice}
              disabled={downloading}
              className="flex items-center justify-center gap-2 px-6 py-3 bg-slate-100 dark:bg-[#0B1B15] text-slate-700 dark:text-slate-200 rounded-xl font-bold hover:bg-slate-200 transition disabled:opacity-50 cursor-pointer"
            >
              <FileText size={18} />
              {downloading ? 'Generating PDF...' : 'Download Invoice'}
            </button>
            <button
              onClick={() => navigate(`/tracking/${orderId}`)}
              className="flex items-center justify-center gap-2 px-6 py-3 bg-[#047857] hover:bg-[#065f46] text-white rounded-xl font-bold transition shadow-md cursor-pointer"
            >
              <Truck size={18} />
              {t('track_delivery', 'Track Order')}
            </button>
          </div>

          <div className="pt-6 border-t border-slate-100 dark:border-[#1E3B2F] flex flex-wrap items-center justify-center gap-6">
            <Link to="/marketplace/orders" className="text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-[#047857]">
              View All Orders
            </Link>
            <button
              onClick={() => navigate('/marketplace')}
              className="text-[#047857] dark:text-[#D3F881] font-bold text-sm flex items-center gap-1.5 cursor-pointer"
            >
              <span>{t('continue_shopping', 'Continue Shopping')}</span>
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default OrderSuccess;
