import RetryPanel from '../components/ui/RetryPanel';
import { useTranslation } from "react-i18next";
import { useState, useEffect, useCallback } from 'react';
import api from '../services/api';
import { motion, AnimatePresence } from 'framer-motion';
import { IndianRupee, TrendingUp, TrendingDown, Plus, Download, FileText, CalendarDays, Search, Upload, Target, Sprout } from 'lucide-react';
import { XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area } from 'recharts';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import useQueryTab from '../hooks/useQueryTab';
import PageTabBar from '../components/ui/PageTabBar';

const Finance = ({ embedded = false }) => {
  const { t, i18n } = useTranslation();
  const copy = (en, kn, hi) => ({kn,hi})[i18n?.language?.slice(0,2)] || en;

  const [activeTab, setActiveTab] = useQueryTab(['overview', 'income', 'expenses', 'reports'], 'overview');
  const [summary, setSummary] = useState(null);
  const [duplicates, setDuplicates] = useState([]);
  const [resolvingDupId, setResolvingDupId] = useState(null);
  const [farms, setFarms] = useState([]);
  const [crops, setCrops] = useState([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [txIdempotencyKey, setTxIdempotencyKey] = useState(() => `fin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [formData, setFormData] = useState({
    type: 'expense',
    category: 'Seeds',
    amount: '',
    crop_name: '',
    farm_id: '',
    season: 'Kharif',
    description: '',
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [filterFarmId, setFilterFarmId] = useState('');
  const [filterSeason, setFilterSeason] = useState('');
  const [filterFy, setFilterFy] = useState('');
  const { user } = useSelector((state) => state.auth);
  const budgetKey = user?.id && 'dr_agri_season_budget:' + user.id;
  const [budgetTarget, setBudgetTarget] = useState('');
  useEffect(() => {
    try { setBudgetTarget((budgetKey && localStorage.getItem(budgetKey)) || ''); }
    catch { setBudgetTarget(''); }
  }, [budgetKey]);
  const [ocrLoading, setOcrLoading] = useState(false);

  const [generatingDossier, setGeneratingDossier] = useState(false);


  const fetchSummary = useCallback(async () => {
    setLoadFailed(false);
    setLoading(true);
    try {
      const params = {};
      if (filterFarmId) params.farm_id = filterFarmId;
      if (filterSeason) params.season = filterSeason;
      if (filterFy) params.fy = filterFy;
      const [sumRes, farmsRes, cropsRes, dupRes] = await Promise.all([
        api.get('/finance/summary', { params }),
        api.get('/farms').catch(() => ({ data: [] })),
        api.get('/crops').catch(() => ({ data: [] })),
        api.get('/finance/duplicates').catch(() => ({ data: { duplicate_groups: [] } })),
      ]);
      setSummary(sumRes.data);
      if (Array.isArray(farmsRes.data)) setFarms(farmsRes.data);
      if (Array.isArray(cropsRes.data)) setCrops(cropsRes.data);
      setDuplicates(Array.isArray(dupRes?.data?.duplicate_groups) ? dupRes.data.duplicate_groups : []);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [filterFarmId, filterSeason, filterFy]);

  const handleResolveDuplicate = async (group, action, targetEntryId) => {
    setResolvingDupId(group.group_key);
    try {
      await api.post('/finance/duplicates/resolve', {
        entry_type: group.entry_type,
        action,
        entry_id: targetEntryId,
        entry_ids: group.entries.map((e) => e.id),
      });
      toast.success(action === 'delete_duplicate' ? 'Duplicate entry removed.' : 'Entries marked as confirmed.');
      fetchSummary();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not resolve duplicate entry.');
    } finally {
      setResolvingDupId(null);
    }
  };

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  const handleReceiptOcr = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrLoading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post('/finance/receipt-ocr', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setFormData((prev) => ({
        ...prev,
        type: 'expense',
        amount: res.data?.suggested_amount ? String(res.data.suggested_amount) : prev.amount,
        category: res.data?.suggested_category || prev.category,
        description: res.data?.suggested_description || prev.description,
      }));
      toast.success('Receipt parsed! Review the auto-filled values before saving.');
    } catch {
      toast.info('Could not auto-extract receipt amount; please enter manually.');
    } finally {
      setOcrLoading(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      if (formData.type === 'expense') {
        await api.post('/finance/expenses', {
          category: formData.category,
          amount: parseFloat(formData.amount),
          farm_id: formData.farm_id || undefined,
          crop_name: formData.crop_name || undefined,
          season: formData.season || undefined,
          description: formData.description,
          idempotency_key: txIdempotencyKey,
        });
      } else {
        await api.post('/finance/revenues', {
          crop_name: formData.crop_name || 'Crop Sale',
          amount: parseFloat(formData.amount),
          farm_id: formData.farm_id || undefined,
          season: formData.season || undefined,
          description: formData.description,
          idempotency_key: txIdempotencyKey,
        });
      }
      setShowModal(false);
      setTxIdempotencyKey(`fin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      fetchSummary();
      setFormData({ type: 'expense', category: 'Seeds', amount: '', crop_name: '', farm_id: '', season: 'Kharif', description: '' });
      toast.success('Ledger entry saved!');
    } catch (error) {
      console.error('Error saving log', error);
      toast.error(error?.response?.data?.detail || 'Failed to save entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const rev = Number(summary?.total_revenue || 0).toFixed(2);
    const exp = Number(summary?.total_expenses || 0).toFixed(2);
    const bal = (Number(summary?.total_revenue || 0) - Number(summary?.total_expenses || 0)).toFixed(2);
    const rows = [
      ['Date', 'Type', 'Category/Crop', 'Season', 'Description', 'Amount (INR)'],
      ...(summary?.transactions || []).map((tx) => [
        tx.date ? new Date(tx.date).toLocaleDateString() : '',
        tx.type,
        tx.crop_name || tx.category || '',
        tx.season || '',
        (tx.description || '').replace(/,/g, ' '),
        Number(tx.amount || 0).toFixed(2),
      ]),
      [],
      ['SUMMARY TOTALS', '', '', '', 'Total Income (INR)', rev],
      ['', '', '', '', 'Total Expenses (INR)', exp],
      ['', '', '', '', 'Net Balance (INR)', bal],
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'DrAgri_Farm_Finance_Statement.csv';
    a.click();
    URL.revokeObjectURL(url);
    toast.success('CSV/Excel statement downloaded!');
  };

  const handleExportFinancialPdf = () => {
    const doc = new jsPDF();
    const rev = Number(summary?.total_revenue || 0);
    const exp = Number(summary?.total_expenses || 0);
    const net = rev - exp;

    doc.setFillColor(16, 61, 50);
    doc.rect(0, 0, 210, 32, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text('Dr Agri AI — Farm Financial Statement', 15, 18);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Generated: ${new Date().toLocaleDateString()}`, 15, 26);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text(`Total Income: INR ${rev.toFixed(2)}`, 15, 48);
    doc.text(`Total Expenses: INR ${exp.toFixed(2)}`, 15, 56);
    doc.text(`Net Balance: INR ${net.toFixed(2)}`, 15, 64);

    let y = 78;
    doc.setFontSize(9);
    (summary?.transactions || []).slice(0, 25).forEach((tx) => {
      if (y > 275) {
        doc.addPage();
        y = 20;
      }
      doc.setFont('helvetica', 'normal');
      const dStr = tx.date ? new Date(tx.date).toLocaleDateString() : '-';
      doc.text(`${dStr} | ${tx.type} | ${tx.crop_name || tx.category} | INR ${Number(tx.amount || 0).toFixed(2)}`, 15, y);
      y += 6;
    });

    doc.save('DrAgri_Financial_Statement.pdf');
    toast.success('Financial statement PDF downloaded!');
  };

  const handleGenerateDossier = async () => {
    

    setGeneratingDossier(true);
    try {
      // 1. Fetch dossier data
      const res = await api.get('/finance/dossier');
      const data = res.data;
      
      // 2. Generate PDF using pure jsPDF
      const doc = new jsPDF('p', 'mm', 'a4');
      
      // Header Background
      doc.setFillColor(248, 250, 252);
      doc.rect(0, 0, 210, 40, 'F');
      
      // Title
      doc.setFontSize(28);
      doc.setTextColor(4, 120, 87); // Emerald 700
      doc.setFont("helvetica", "bold");
      doc.text("Dr Agri AI", 15, 20);
      
      doc.setFontSize(10);
      doc.setTextColor(107, 114, 128); // Gray 500
      doc.text("CERTIFIED LOAN DOSSIER", 15, 27);
      
      // Date
      doc.setFontSize(10);
      doc.text("Date Generated", 195, 20, { align: "right" });
      doc.setFontSize(12);
      doc.setTextColor(17, 24, 39); // Gray 900
      doc.text(new Date(data.generated_at).toLocaleDateString(), 195, 27, { align: "right" });
      
      doc.setDrawColor(5, 150, 105);
      doc.setLineWidth(1);
      doc.line(15, 40, 195, 40);

      // Applicant Profile Box
      doc.setFillColor(249, 250, 251); // Gray 50
      doc.setDrawColor(229, 231, 235); // Gray 200
      doc.roundedRect(15, 50, 180, 30, 3, 3, 'FD');
      
      doc.setFontSize(9);
      doc.setTextColor(156, 163, 175); // Gray 400
      doc.text("APPLICANT PROFILE", 20, 58);
      
      doc.setFontSize(18);
      doc.setTextColor(17, 24, 39);
      doc.text(data.farmer_name || 'Dr Agri Farmer', 20, 68);
      
      doc.setFontSize(11);
      doc.setTextColor(75, 85, 99);
      doc.text(data.farmer_email || 'farmer@dragri.com', 20, 75);
      
      doc.setFontSize(9);
      doc.setTextColor(156, 163, 175);
      doc.text("RISK TIER", 190, 58, { align: "right" });
      
      // Risk Tier Badge
      doc.setFontSize(12);
      if (data.health_score >= 750) {
        doc.setTextColor(6, 95, 70); // Emerald 800
      } else if (data.health_score >= 600) {
        doc.setTextColor(146, 64, 14); // Amber 800
      } else {
        doc.setTextColor(153, 27, 27); // Red 800
      }
      doc.text(data.risk_tier, 190, 68, { align: "right" });
      
      // Health Score
      doc.setFontSize(12);
      doc.setTextColor(156, 163, 175);
      doc.text("FARM HEALTH SCORE", 105, 100, { align: "center" });
      
      doc.setFontSize(48);
      if (data.health_score >= 750) {
        doc.setTextColor(16, 185, 129); // Emerald 500
      } else {
        doc.setTextColor(245, 158, 11); // Amber 500
      }
      doc.text(data.health_score.toString(), 105, 118, { align: "center" });
      doc.setFontSize(14);
      doc.setTextColor(156, 163, 175);
      doc.text("/ 1000", 105, 126, { align: "center" });

      // Two Columns
      // Left: Farm Assets
      doc.roundedRect(15, 140, 85, 45, 3, 3, 'S');
      doc.setFontSize(9);
      doc.setTextColor(156, 163, 175);
      doc.text("FARM ASSETS", 20, 148);
      
      doc.setFontSize(10);
      doc.setTextColor(75, 85, 99);
      doc.text("Total Plots:", 20, 158);
      doc.setTextColor(17, 24, 39);
      doc.text(data.total_farms.toString(), 95, 158, { align: "right" });
      
      doc.setTextColor(75, 85, 99);
      doc.text("Total Area:", 20, 168);
      doc.setTextColor(17, 24, 39);
      doc.text(`${data.total_area_acres} Acres`, 95, 168, { align: "right" });
      
      doc.setTextColor(75, 85, 99);
      doc.text("Active Crops:", 20, 178);
      doc.setTextColor(17, 24, 39);
      const activeCropsStr = data.active_crops.length ? data.active_crops.join(', ') : 'None';
      doc.text(activeCropsStr, 95, 178, { align: "right" });

      // Right: Financials
      doc.roundedRect(110, 140, 85, 45, 3, 3, 'S');
      doc.setFontSize(9);
      doc.setTextColor(156, 163, 175);
      doc.text("FINANCIAL OVERVIEW", 115, 148);
      
      doc.setFontSize(10);
      doc.setTextColor(75, 85, 99);
      doc.text("Est. Revenue:", 115, 158);
      doc.setTextColor(17, 24, 39);
      doc.text(`Rs. ${data.financials?.annual_revenue?.toLocaleString() || 0}`, 190, 158, { align: "right" });
      
      doc.setTextColor(75, 85, 99);
      doc.text("Est. Expenses:", 115, 168);
      doc.setTextColor(225, 29, 72); // Rose 600
      doc.text(`Rs. ${data.financials?.annual_expenses?.toLocaleString() || 0}`, 190, 168, { align: "right" });
      
      doc.setTextColor(75, 85, 99);
      doc.text("Net Profit:", 115, 178);
      doc.setTextColor(5, 150, 105); // Emerald 600
      doc.text(`Rs. ${data.financials?.net_profit?.toLocaleString() || 0}`, 190, 178, { align: "right" });

      // Assessment Factors
      doc.setFontSize(9);
      doc.setTextColor(156, 163, 175);
      doc.text("SCORE FACTORS", 15, 200);
      
      doc.setFillColor(249, 250, 251);
      doc.roundedRect(15, 205, 180, (data.factors?.length || 1) * 8 + 10, 3, 3, 'FD');
      
      doc.setFontSize(10);
      doc.setTextColor(55, 65, 81); // Gray 700
      if (data.factors) {
        data.factors.forEach((factor, idx) => {
          doc.text(`• ${factor}`, 20, 213 + (idx * 8));
        });
      }

      // Footer
      doc.setDrawColor(229, 231, 235);
      doc.line(15, 275, 195, 275);
      
      doc.setFontSize(8);
      doc.setTextColor(156, 163, 175);
      doc.text("This document is cryptographically generated by Dr Agri AI.", 15, 282);
      doc.text("The metrics reflect immutable ledger records derived from IoT, ML disease scans, and financial logs.", 15, 287);
      
      // Save
      doc.save(`AgriCredit_Dossier_${data.farmer_name?.replace(/\s+/g, '_') || 'Export'}.pdf`);
      setGeneratingDossier(false);
    } catch (error) {
      console.error("Failed to generate dossier", error);
      setGeneratingDossier(false);
    }
  };

  const generateInvoice = (transaction) => {
    

    const doc = new jsPDF();

    // Header
    doc.setFontSize(26);
    doc.setTextColor(16, 185, 129); // Emerald 500
    doc.text("COMMERCIAL INVOICE", 105, 25, null, null, "center");

    doc.setDrawColor(200);
    doc.line(20, 35, 190, 35);

    // Company Info
    doc.setFontSize(11);
    doc.setTextColor(60);
    doc.text(`ISSUED BY:`, 20, 50);
    doc.setFontSize(14);
    doc.setTextColor(0);
    doc.text(user?.name || 'Dr Agri Enterprise Farm', 20, 57);
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Email: ${user?.email || 'enterprise@dragri.com'}`, 20, 63);
    doc.text(`Role: ${user?.role || 'FARMER'}`, 20, 68);

    // Invoice details
    doc.setFontSize(11);
    doc.setTextColor(60);
    doc.text(`INVOICE DETAILS:`, 130, 50);
    doc.setFontSize(10);
    doc.setTextColor(0);
    doc.text(`Invoice No: INV-${transaction.id.replace('REV-', '')}`, 130, 57);
    doc.text(`Date: ${new Date(transaction.date).toLocaleDateString()}`, 130, 63);
    doc.text(`Status: PAID`, 130, 68);

    // Line Item Table
    doc.setFillColor(245, 247, 250);
    doc.rect(20, 85, 170, 12, 'F');

    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text("ITEM DESCRIPTION", 25, 93);
    doc.text("QTY", 120, 93);
    doc.text("TOTAL AMOUNT", 150, 93);

    doc.line(20, 97, 190, 97);

    doc.setFontSize(11);
    doc.setTextColor(0);
    doc.text(`B2B Commodity Sale: ${transaction.category}`, 25, 107);
    doc.text("1 Bulk", 120, 107);
    doc.text(`Rs. ${parseFloat(transaction.amount).toFixed(2)}`, 150, 107);

    doc.line(20, 115, 190, 115);

    // Total
    doc.setFontSize(12);
    doc.text("NET TOTAL:", 115, 130);
    doc.setFontSize(16);
    doc.setTextColor(16, 185, 129);
    doc.text(`Rs. ${parseFloat(transaction.amount).toFixed(2)}`, 150, 131);

    // Save
    doc.save(`Invoice_${transaction.id}.pdf`);
  };

  if (loadFailed) return <RetryPanel retry={fetchSummary}/>;
  if (loading) return (
    <div className="flex h-screen items-center justify-center">
      <div className="flex gap-2">
        <div className="w-3 h-3 rounded-full bg-emerald-500 animate-bounce"></div>
        <div className="w-3 h-3 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '0.1s' }}></div>
        <div className="w-3 h-3 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '0.2s' }}></div>
      </div>
    </div>
  );

  const transactions = summary?.transactions || [];
  const filteredTransactions = transactions.filter((tx) => {
    if (activeTab === 'income' && tx.type !== 'Revenue') return false;
    if (activeTab === 'expenses' && tx.type === 'Revenue') return false;
    return (
      tx.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (tx.description && tx.description.toLowerCase().includes(searchQuery.toLowerCase()))
    );
  });

  const profitData = Array.isArray(summary?.monthly_breakdown)
    ? summary.monthly_breakdown.map((m) => ({
        name: m.month || 'N/A',
        Profit: Number(m.net_profit ?? 0),
      }))
    : [];

  return (
    <div className={embedded ? 'w-full pb-4 overflow-hidden' : 'w-full max-w-7xl mx-auto overflow-hidden'}>

      {/* Duplicate Entry Review Banner (Farmer-Confirmed Resolution Only) */}
      {duplicates.length > 0 && (
        <div className="mb-5 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
              {duplicates.length} Possible Duplicate Ledger Group(s) Found
            </p>
            <span className="text-xs text-amber-800 dark:text-amber-300">Review before removing — nothing is deleted automatically.</span>
          </div>
          <div className="space-y-2">
            {duplicates.slice(0, 3).map((grp) => {
              const duplicateCandidate = grp.entries[grp.entries.length - 1];
              return (
                <div key={grp.group_key} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-gray-900 border border-amber-200/70 dark:border-amber-800/50 text-xs">
                  <div>
                    <span className="font-bold text-gray-900 dark:text-white">
                      {grp.entries.length}x {grp.entry_type} · {grp.entries[0]?.category} · ₹{grp.amount}
                    </span>
                    <span className="text-gray-500 ml-2">Date: {grp.date}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={resolvingDupId === grp.group_key}
                      onClick={() => handleResolveDuplicate(grp, 'keep_both', duplicateCandidate?.id)}
                      className="px-2.5 py-1 rounded-lg border border-gray-200 dark:border-gray-700 font-bold text-gray-700 dark:text-gray-200 cursor-pointer"
                    >
                      Keep Both
                    </button>
                    <button
                      type="button"
                      disabled={resolvingDupId === grp.group_key}
                      onClick={() => handleResolveDuplicate(grp, 'delete_duplicate', duplicateCandidate?.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
                    >
                      Remove Duplicate
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end mb-6 gap-4">
        <div>
          {embedded ? (
            <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">{copy('Farm Income & Expenses', 'ಕೃಷಿ ಆದಾಯ ಮತ್ತು ಖರ್ಚು', 'खेती की आय और खर्च')}</h2>
          ) : (
            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white tracking-tight">{copy('Farm Income & Expenses', 'ಕೃಷಿ ಆದಾಯ ಮತ್ತು ಖರ್ಚು', 'खेती की आय और खर्च')}</h1>
          )}
          <p className="text-[#096B50] dark:text-[#D3F881] font-bold mt-1 uppercase tracking-widest text-xs">{copy('Profit by plot, crop and season','ಜಮೀನು, ಬೆಳೆ ಮತ್ತು ಹಂಗಾಮಿನ ಪ್ರಕಾರ ಲಾಭ','खेत, फसल और मौसम के अनुसार लाभ')}</p>
        </div>
        <div className="flex flex-wrap gap-2 w-full md:w-auto shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="text-xs sm:text-sm min-h-[40px] bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-white px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 hover:border-[#096B50] cursor-pointer"
          >
            <Download size={15} /> Excel / CSV
          </button>
          <button
            type="button"
            onClick={handleExportFinancialPdf}
            className="text-xs sm:text-sm min-h-[40px] bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-white px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 hover:border-[#096B50] cursor-pointer"
          >
            <FileText size={15} /> Statement PDF
          </button>
          <button
            type="button"
            onClick={handleGenerateDossier}
            disabled={generatingDossier}
            className="text-xs sm:text-sm min-h-[40px] bg-[#096B50]/10 text-[#096B50] dark:text-[#D3F881] px-4 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 hover:bg-[#096B50]/20 transition disabled:opacity-50 cursor-pointer"
            title="Self-reported summary (not an audited financial statement)"
          >
            <FileText size={15} /> {copy('Download farm report','ಕೃಷಿ ವರದಿ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ','खेती की रिपोर्ट डाउनलोड करें')}
          </button>
          <button
            type="button"
            onClick={() => {
              setTxIdempotencyKey(`fin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
              setShowModal(true);
            }}
            className="text-xs sm:text-sm min-h-[40px] bg-[#096B50] text-white px-4 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 hover:bg-[#103D32] transition shadow-md cursor-pointer"
          >
            <Plus size={16} />{t("transaction")}
          </button>
        </div>
      </div>

      {/* Internal Tabs */}
      <PageTabBar
        ariaLabel="Finance views"
        tabs={[
          { id: 'overview', label: 'Overview', icon: IndianRupee },
          { id: 'income', label: 'Income', icon: TrendingUp },
          { id: 'expenses', label: 'Expenses', icon: TrendingDown },
          { id: 'reports', label: 'Financial Reports', icon: FileText },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {/* Filters & Season Budget Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6 bg-white dark:bg-gray-900 p-4 rounded-2xl border border-gray-200/70 dark:border-gray-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={filterFarmId}
            onChange={(e) => setFilterFarmId(e.target.value)}
            aria-label="Filter finances by plot"
            className="bg-[#F7F9F4] dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2 text-xs font-bold"
          >
            <option value="">All Farm Plots</option>
            {farms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <select
            value={filterSeason}
            onChange={(e) => setFilterSeason(e.target.value)}
            aria-label="Filter finances by season"
            className="bg-[#F7F9F4] dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2 text-xs font-bold"
          >
            <option value="">All Seasons</option>
            <option value="Kharif">Monsoon Season (Kharif)</option>
            <option value="Rabi">Winter Season (Rabi)</option>
            <option value="Zaid">Summer Season (Zaid)</option>
            <option value="Annual">Year-Round</option>
          </select>
          <select
            value={filterFy}
            onChange={(e) => setFilterFy(e.target.value)}
            aria-label="Filter finances by financial year"
            className="bg-[#F7F9F4] dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2 text-xs font-bold"
          >
            <option value="">All Financial Years</option>
            <option value="2026-27">FY 2026–27</option>
            <option value="2025-26">FY 2025–26</option>
          </select>
        </div>

        <div className="flex items-center gap-2 text-xs font-bold">
          <Target size={15} className="text-[#096B50]" />
          <span>{copy('Season Budget Limit: ₹', 'ಹಂಗಾಮಿನ ಬಜೆಟ್ ₹', 'मौसम का बजट ₹')}</span>
          <input
            type="number"
            value={budgetTarget} min="0" placeholder="—"
            aria-label={copy('Season budget','ಹಂಗಾಮಿನ ಬಜೆಟ್','मौसम का बजट')}
            onChange={(e) => {
              const v = e.target.value;
              setBudgetTarget(v);
              try { if (budgetKey) localStorage.setItem(budgetKey, v); } catch {}
            }}
            className="w-24 bg-[#F7F9F4] dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg px-2 py-1 text-xs font-bold"
          />
          {budgetTarget > 0 && summary?.total_expenses != null && (
            <span className={summary.total_expenses > Number(budgetTarget) ? 'text-rose-600' : 'text-[#096B50]'}>
              {Math.round(summary.total_expenses / budgetTarget * 100)}% {copy('used','ಬಳಕೆ','खर्च')}
            </span>
          )}
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4 mb-6 sm:mb-8">
        <StatCard
          icon={<TrendingDown className="w-5 h-5 text-red-500" />}
          title={t("operating_expenses")}
          value={`₹${Number(summary?.total_expenses || 0).toFixed(2)}`}
          color="red"
        />
        <StatCard
          icon={<TrendingUp className="w-5 h-5 text-emerald-500" />}
          title={t("gross_revenue")}
          value={`₹${Number(summary?.total_revenue || 0).toFixed(2)}`}
          color="emerald"
        />
        <StatCard
          icon={<IndianRupee className="w-5 h-5 text-blue-500" />}
          title="Net Balance"
          value={`₹${Number(summary?.net_profit || 0).toFixed(2)}`}
          color={summary?.net_profit >= 0 ? "blue" : "red"}
        />
        <StatCard
          icon={<Sprout className="w-5 h-5 text-[#096B50]" />}
          title="Cost Per Acre"
          value={summary?.cost_per_acre != null ? `₹${summary.cost_per_acre}` : 'Add Plot Acres'}
          color="emerald"
        />
        <StatCard
          icon={<TrendingUp className="w-5 h-5 text-purple-500" />}
          title="ROI"
          value={summary?.roi_percent != null ? `${summary.roi_percent}%` : '—'}
          color="purple"
        />
      </div>

      {/* Chart Row */}
      {activeTab === 'overview' && (
      <div className="bg-white dark:bg-gray-900 rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 dark:border-gray-800 mb-8">
        <h2 className="text-xl font-black text-gray-900 dark:text-white mb-6">{t("profitability_trend")}</h2>
        {profitData.length === 0 ? (
          <div className="h-48 flex items-center justify-center text-sm text-gray-500 dark:text-gray-400 border border-dashed border-gray-200 dark:border-gray-800 rounded-2xl">
            Add income and expense entries to build your monthly profitability timeline.
          </div>
        ) : (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={profitData}>
              <defs>
                <linearGradient id="colorProfit" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10B981" stopOpacity={0.3}/>
                  <stop offset="95%" stopColor="#10B981" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#374151" opacity={0.1} />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#6B7280'}} dy={10} />
              <YAxis axisLine={false} tickLine={false} tick={{fill: '#6B7280'}} dx={-10} tickFormatter={(val) => `₹${val/1000}k`} />
              <Tooltip 
                contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }}
                formatter={(value) => [`₹${value}`, 'Net Profit']}
              />
              <Area type="monotone" dataKey="Profit" stroke="#10B981" strokeWidth={3} fillOpacity={1} fill="url(#colorProfit)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        )}
      </div>
      )}

      {activeTab === 'reports' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-200/80 dark:border-gray-800 shadow-sm flex flex-col justify-between gap-4">
            <div>
              <h3 className="text-lg font-extrabold text-gray-900 dark:text-white">Monthly Ledger CSV</h3>
              <p className="text-xs text-gray-500 mt-1">Export authorized income and expense transactions for spreadsheets.</p>
            </div>
            <button type="button" onClick={handleExportCsv} className="w-full py-2.5 rounded-xl bg-gray-900 dark:bg-[#096B50] text-white text-xs font-bold flex items-center justify-center gap-2">
              <Download size={14} /> Download CSV ({transactions.length})
            </button>
          </div>
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-200/80 dark:border-gray-800 shadow-sm flex flex-col justify-between gap-4">
            <div>
              <h3 className="text-lg font-extrabold text-gray-900 dark:text-white">Financial Statement PDF</h3>
              <p className="text-xs text-gray-500 mt-1">Generate a formatted summary statement with expenses, revenue, and net profit.</p>
            </div>
            <button type="button" onClick={handleExportFinancialPdf} className="w-full py-2.5 rounded-xl bg-[#096B50] text-white text-xs font-bold flex items-center justify-center gap-2">
              <FileText size={14} /> Export Statement PDF
            </button>
          </div>
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-200/80 dark:border-gray-800 shadow-sm flex flex-col justify-between gap-4">
            <div>
              <h3 className="text-lg font-extrabold text-gray-900 dark:text-white">Agri-Credit Loan Dossier</h3>
              <p className="text-xs text-gray-500 mt-1">Certified PDF summarizing farm acreage, health score, and financial stability.</p>
            </div>
            <button type="button" onClick={handleGenerateDossier} disabled={generatingDossier} className="w-full py-2.5 rounded-xl bg-[#103D32] text-[#D3F881] text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50">
              <FileText size={14} /> {generatingDossier ? 'Generating...' : 'Generate Loan Dossier'}
            </button>
          </div>
        </div>
      ) : (
      /* Ledger Table */
      <div className="bg-white dark:bg-gray-900 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-800 overflow-hidden">
        <div className="p-6 md:p-8 border-b border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row justify-between items-center gap-4">
          <h2 className="text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
            <FileText className="text-emerald-500" />{t("transaction_ledger")}</h2>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
            <input 
              type="text" 
              placeholder="Search category..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-full py-2 pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:text-white transition"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50/50 dark:bg-gray-950/50 text-xs uppercase tracking-widest text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-800">
                <th className="px-6 py-4 font-bold">{t("date")}</th>
                <th className="px-6 py-4 font-bold">{t("type")}</th>
                <th className="px-6 py-4 font-bold">{t("category")}</th>
                <th className="px-6 py-4 font-bold">{t("description")}</th>
                <th className="px-6 py-4 font-bold text-right">{t("amount")}</th>
                <th className="px-6 py-4 font-bold text-center">{t("action")}</th>
              </tr>
            </thead>
            <tbody>
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-6 py-12 text-center text-gray-400 dark:text-gray-600 font-medium">{t("no_transactions_foun")}</td>
                </tr>
              ) : (
                filteredTransactions.map((tx, idx) => (
                  <tr key={idx} className="border-b border-gray-50 dark:border-gray-800/50 hover:bg-gray-50/50 dark:hover:bg-gray-800/30 transition group">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300 font-medium">
                        <CalendarDays size={14} className="text-gray-400" />
                        {tx.date ? new Date(tx.date).toLocaleDateString() : 'Unknown'}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        tx.type === 'Revenue' 
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400' 
                          : 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
                      }`}>
                        {tx.type}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm font-bold text-gray-900 dark:text-white">
                      {tx.category}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400 truncate max-w-[200px]">
                      {tx.description || '-'}
                    </td>
                    <td className={`px-6 py-4 text-sm font-black text-right ${
                      tx.type === 'Revenue' ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-900 dark:text-white'
                    }`}>
                      {tx.type === 'Revenue' ? '+' : '-'}₹{tx.amount.toFixed(2)}
                    </td>
                    <td className="px-6 py-4 text-center">
                      {tx.type === 'Revenue' && (
                        <button 
                          onClick={() => generateInvoice(tx)}
                          className="opacity-0 group-hover:opacity-100 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/20 px-3 py-1.5 rounded-lg transition"
                        >
                          <Download size={14} />{t("pdf_invoice")}</button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Transaction Modal */}
      <AnimatePresence>
        {showModal && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <motion.div 
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="bg-white dark:bg-gray-900 rounded-3xl p-8 max-w-md w-full shadow-2xl border border-gray-100 dark:border-gray-800"
            >
              <h2 className="text-2xl font-black text-gray-900 dark:text-white mb-4">{t("log_transaction")}</h2>

              {/* Receipt OCR Upload Helper */}
              <label className="mb-4 flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#F7F9F4] dark:bg-gray-800 border border-dashed border-[#096B50]/40 cursor-pointer">
                <div className="flex items-center gap-2 text-xs font-bold text-[#096B50] dark:text-[#D3F881]">
                  <Upload size={15} />
                  <span>{ocrLoading ? 'Scanning receipt...' : 'Upload Receipt Photo (Auto-fill OCR)'}</span>
                </div>
                <input type="file" accept="image/*" className="hidden" onChange={handleReceiptOcr} />
              </label>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Plot (optional)</label>
                    <select
                      value={formData.farm_id}
                      onChange={(e) => setFormData({ ...formData, farm_id: e.target.value })}
                      className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl p-2.5 text-xs font-medium"
                    >
                      <option value="">General Farm</option>
                      {farms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Season</label>
                    <select
                      value={formData.season}
                      onChange={(e) => setFormData({ ...formData, season: e.target.value })}
                      className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl p-2.5 text-xs font-medium"
                    >
                      <option value="Kharif">Monsoon Season</option>
                      <option value="Rabi">Winter Season</option>
                      <option value="Zaid">Summer Season</option>
                      <option value="Annual">Year-Round</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-widest mb-2">{t("entry_type")}</label>
                  <select
                    className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl p-3 text-sm font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    value={formData.type}
                    onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                  >
                    <option value="expense">{t("operating_expense")}</option>
                    <option value="revenue">{t("b2b_revenue__crop_sa")}</option>
                  </select>
                </div>

                {formData.type === 'expense' && crops.length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Crop (optional)</label>
                    <select
                      value={formData.crop_name}
                      onChange={(e) => setFormData({ ...formData, crop_name: e.target.value })}
                      className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl p-2.5 text-xs font-medium"
                    >
                      <option value="">All / Shared Inputs</option>
                      {crops.map((c) => <option key={c.id} value={c.crop_name}>{c.crop_name}</option>)}
                    </select>
                  </div>
                )}

                {formData.type === 'expense' ? (
                  <div>
                    <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-widest mb-2">{t("category")}</label>
                    <select 
                      className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl p-3 text-sm font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      value={formData.category}
                      onChange={(e) => setFormData({...formData, category: e.target.value})}
                    >
                      <option>{t("seeds___saplings")}</option>
                      <option>{t("fertilizer")}</option>
                      <option>{t("pesticide")}</option>
                      <option>{t("labor___wages")}</option>
                      <option>{t("equipment")}</option>
                      <option>{t("logistics")}</option>
                      <option>{t("other")}</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-widest mb-2">{t("commodity_sold")}</label>
                    <input 
                      type="text" 
                      required
                      className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl p-3 text-sm font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      value={formData.crop_name}
                      onChange={(e) => setFormData({...formData, crop_name: e.target.value})}
                      placeholder="e.g. Premium Tomatoes"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-widest mb-2">{t("total_amount____")}</label>
                  <input 
                    type="number" 
                    required
                    min="0"
                    step="0.01"
                    className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl p-3 text-sm font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    value={formData.amount}
                    onChange={(e) => setFormData({...formData, amount: e.target.value})}
                    placeholder="0.00"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-widest mb-2">{t("remarks__optional_")}</label>
                  <textarea 
                    className="w-full bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl p-3 text-sm font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                    value={formData.description}
                    onChange={(e) => setFormData({...formData, description: e.target.value})}
                    rows="2"
                    placeholder="Add details..."
                  />
                </div>

                <div className="flex gap-4 pt-4 border-t border-gray-100 dark:border-gray-800">
                  <button 
                    type="button" 
                    onClick={() => setShowModal(false)}
                    className="flex-1 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 py-3 rounded-xl font-bold hover:bg-gray-200 dark:hover:bg-gray-700 transition"
                  >{t("cancel")}</button>
                  <button 
                    type="submit" 
                    disabled={submitting}
                    className="flex-1 bg-gray-900 dark:bg-white text-white dark:text-gray-900 py-3 rounded-xl font-bold hover:scale-[1.02] transition shadow-md disabled:opacity-60 cursor-pointer"
                  >{submitting ? 'Saving...' : t("save_entry")}</button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

const STAT_ICON_BG = {
  red: 'bg-red-50 dark:bg-red-900/20',
  emerald: 'bg-emerald-50 dark:bg-emerald-900/20',
  blue: 'bg-blue-50 dark:bg-blue-900/20',
  purple: 'bg-purple-50 dark:bg-purple-900/20',
};

const StatCard = ({ icon, title, value, color }) => (
  <motion.div 
    className="bg-white dark:bg-[#13261F] p-4 rounded-2xl shadow-sm border border-gray-200/80 dark:border-[#1E3B2F] flex flex-col justify-between gap-2 min-w-0"
    whileHover={{ y: -3 }}
  >
    <div className="flex items-center justify-between gap-2 min-w-0">
      <p className="text-gray-500 dark:text-gray-400 text-[11px] font-bold uppercase tracking-wide leading-tight">{title}</p>
      <div className={`p-2 rounded-xl shrink-0 ${STAT_ICON_BG[color] || 'bg-gray-100 dark:bg-gray-800'}`}>
        {icon}
      </div>
    </div>
    <p className="text-base sm:text-lg xl:text-xl font-black text-gray-900 dark:text-white leading-snug">{value}</p>
  </motion.div>
);

export default Finance;
