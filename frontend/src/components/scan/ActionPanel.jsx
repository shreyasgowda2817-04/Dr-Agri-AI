import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Download,
  Share2,
  Volume2,
  VolumeX,
  Save,
  Scan,
  Check,
  UserCheck,
  Clock,
  X,
  Send,
  ShieldCheck,
} from 'lucide-react';
import api from '../../services/api';
import { toast } from 'react-toastify';
import { stopSpeaking } from '../../utils/languageUtils';

const ActionPanel = ({
  result,
  onDownloadPDF,
  onShare,
  onListen,
  onSaveHistory,
  onScanAnother,
  onUpdateReport,
}) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => () => stopSpeaking(), []);
  const [showExpertModal, setShowExpertModal] = useState(false);
  const [expertNotes, setExpertNotes] = useState('');
  const [preferredContact, setPreferredContact] = useState('in_app');
  const [submittingExpert, setSubmittingExpert] = useState(false);

  const reportId = result?.id || result?._id;
  const isExpertRequested =
    result?.expert_review?.status === 'pending' ||
    result?.diagnostic_status === 'Expert Review Pending';
  const isExpertConfirmed =
    result?.diagnostic_status === 'expert_confirmed' ||
    result?.diagnostic_status === 'Confirmed by Expert' ||
    result?.expert_review?.status === 'reviewed';

  const handleShareClick = () => {
    onShare?.();
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const handleListenClick = () => {
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    setIsSpeaking(true);
    onListen?.(() => setIsSpeaking(false));
  };

  const handleRequestExpertSubmit = async (e) => {
    e.preventDefault();
    if (!reportId) {
      toast.error('Please save or run a scan first before asking an expert.');
      return;
    }
    setSubmittingExpert(true);
    try {
      const res = await api.post(`/reports/${reportId}/request-expert`, {
        notes: expertNotes.trim() || undefined,
        preferred_contact: preferredContact,
      });
      toast.success('Sent to crop expert for review!');
      setShowExpertModal(false);
      setExpertNotes('');
      if (onUpdateReport) {
        onUpdateReport(
          res.data?.report || {
            ...result,
            expert_review: res.data?.expert_review || { status: 'pending' },
          }
        );
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not send expert review request.');
    } finally {
      setSubmittingExpert(false);
    }
  };

  const btnBase =
    'flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl border text-xs font-bold transition cursor-pointer';

  return (
    <>
      <div className="bg-white dark:bg-[#13261F] rounded-2xl p-4 sm:p-5 shadow-xs border border-gray-200/80 dark:border-[#1E3B2F]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('report_actions', 'Report Actions')}</h3>
          {isExpertConfirmed ? (
            <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              <ShieldCheck size={13} /> Confirmed by Expert
            </span>
          ) : isExpertRequested ? (
            <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
              <Clock size={13} /> Expert Review Pending
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <button
            type="button"
            onClick={handleListenClick}
            className={`${btnBase} ${
              isSpeaking
                ? 'bg-amber-500 text-white border-amber-500'
                : 'bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-700 dark:text-gray-200 border-gray-200 dark:border-[#1E3B2F] hover:border-[#047857] hover:text-[#047857]'
            }`}
          >
            {isSpeaking ? <VolumeX size={18} className="animate-pulse" /> : <Volume2 size={18} />}
            <span>{isSpeaking ? t('stop_reading', 'Stop Listening') : t('listen_to_report', 'Listen to Report')}</span>
          </button>

          <button
            type="button"
            onClick={onDownloadPDF}
            className={`${btnBase} bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-700 dark:text-gray-200 border-gray-200 dark:border-[#1E3B2F] hover:border-[#047857] hover:text-[#047857]`}
          >
            <Download size={18} />
            <span>{t('download_pdf', 'Download PDF')}</span>
          </button>

          <button
            type="button"
            onClick={onSaveHistory}
            className={`${btnBase} bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-700 dark:text-gray-200 border-gray-200 dark:border-[#1E3B2F] hover:border-[#047857] hover:text-[#047857]`}
          >
            <Save size={18} />
            <span>{t('save_report', 'Save Report')}</span>
          </button>

          <button
            type="button"
            onClick={handleShareClick}
            className={`${btnBase} bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-700 dark:text-gray-200 border-gray-200 dark:border-[#1E3B2F] hover:border-[#047857] hover:text-[#047857]`}
          >
            {copied ? <Check size={18} className="text-[#047857]" /> : <Share2 size={18} />}
            <span>{copied ? t('share_ready', 'Share Ready') : t('share_report', 'Share Report')}</span>
          </button>

          <button
            id="action-ask-expert-btn"
            type="button"
            onClick={() => setShowExpertModal(true)}
            disabled={isExpertRequested || isExpertConfirmed}
            className={`${btnBase} ${
              isExpertRequested || isExpertConfirmed
                ? 'bg-gray-100 dark:bg-slate-800 text-gray-400 border-gray-200 dark:border-slate-700 cursor-not-allowed'
                : 'bg-[#047857]/10 text-[#047857] dark:text-[#D3F881] border-[#047857]/30 hover:bg-[#047857] hover:text-white'
            }`}
          >
            <UserCheck size={18} />
            <span>{isExpertConfirmed ? 'Verified' : isExpertRequested ? 'Requested' : t('consult_expert', 'Consult Expert')}</span>
          </button>

          <button
            type="button"
            onClick={onScanAnother}
            className={`${btnBase} bg-[#047857] text-white border-[#047857] hover:bg-[#065f46]`}
          >
            <Scan size={18} />
            <span>{t('scan_another_crop', 'Scan Another Crop')}</span>
          </button>
        </div>
      </div>

      {/* Expert Review Modal */}
      <AnimatePresence>
        {showExpertModal && (
          <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-white dark:bg-[#13261F] rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-gray-200 dark:border-[#1E3B2F]"
            >
              <div className="flex items-center justify-between pb-4 border-b border-gray-100 dark:border-[#1E3B2F]">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#047857]/10 text-[#047857] dark:text-[#D3F881] flex items-center justify-center">
                    <UserCheck size={19} />
                  </div>
                  <div>
                    <h4 className="font-bold text-gray-900 dark:text-white text-base">Consult a Crop Expert</h4>
                    <p className="text-xs text-gray-500 dark:text-gray-400">Share this scan with a qualified agronomist</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowExpertModal(false)}
                  aria-label="Close expert modal"
                  className="p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleRequestExpertSubmit} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    What should the expert check?
                  </label>
                  <textarea
                    rows={4}
                    value={expertNotes}
                    onChange={(e) => setExpertNotes(e.target.value)}
                    placeholder="Example: Yellow edges started 3 days after rain on lower leaves."
                    className="w-full text-sm p-3 bg-[#F8FAFC] dark:bg-[#0D1A15] text-gray-900 dark:text-white border border-gray-200 dark:border-[#1E3B2F] rounded-xl focus:ring-2 focus:ring-[#047857] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    Preferred Contact
                  </label>
                  <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
                    {[
                      { id: 'in_app', label: 'In-App Reply' },
                      { id: 'whatsapp_call', label: 'Phone / WhatsApp' },
                    ].map((opt) => (
                      <label
                        key={opt.id}
                        className={`p-3 rounded-xl border flex items-center gap-2 cursor-pointer ${
                          preferredContact === opt.id
                            ? 'border-[#047857] bg-emerald-50 dark:bg-emerald-950/30 text-[#047857] dark:text-[#D3F881]'
                            : 'border-gray-200 dark:border-[#1E3B2F] text-gray-600 dark:text-gray-300'
                        }`}
                      >
                        <input
                          type="radio"
                          name="contact_pref"
                          value={opt.id}
                          checked={preferredContact === opt.id}
                          onChange={() => setPreferredContact(opt.id)}
                          className="accent-[#047857]"
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowExpertModal(false)}
                    className="px-4 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingExpert}
                    className="px-5 py-2 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Send size={14} />
                    {submittingExpert ? 'Sending...' : 'Send Request'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};

export default ActionPanel;
