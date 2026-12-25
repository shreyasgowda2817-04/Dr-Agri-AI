import React, { useState, useMemo } from 'react';
import { Calculator, RotateCcw, Copy, Check, AlertCircle } from 'lucide-react';
import PublicPageLayout from '../../components/layout/PublicPageLayout.jsx';
import SEO from '../../seo/SEO.jsx';
import { getRouteMetadata } from '../../seo/routeMetadata.js';
import {
  buildWebPageSchema,
  buildBreadcrumbSchema,
  buildFAQSchema,
} from '../../seo/structuredData.js';
import { SEO_SITE_URL } from '../../seo/seoConfig.js';
import { buildLocalizedPath } from '../../seo/canonical.js';
import { trackCalculatorUsed } from '../../seo/analytics.js';
import { normalizeAppUiLang } from '../../utils/languageUtils.js';

export const SQFT_PER_ACRE = 43560;
export const GUNTAS_PER_ACRE = 40;
export const SQFT_PER_GUNTA = 1089; // 43560 / 40
export const SQM_PER_ACRE = 4046.8564224;
export const SQFT_PER_HECTARE = 107639.104167;

export function convertLandArea(value, unit) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  let acres = 0;
  switch (unit) {
    case 'acre':
      acres = num;
      break;
    case 'gunta':
      acres = num / GUNTAS_PER_ACRE;
      break;
    case 'hectare':
      acres = num * 2.4710538147;
      break;
    case 'sqft':
      acres = num / SQFT_PER_ACRE;
      break;
    case 'sqm':
      acres = num / SQM_PER_ACRE;
      break;
    default:
      acres = num;
  }
  return {
    acres,
    guntas: acres * GUNTAS_PER_ACRE,
    hectares: acres / 2.4710538147,
    sqft: acres * SQFT_PER_ACRE,
    sqm: acres * SQM_PER_ACRE,
  };
}

const CALCULATOR_TABS = [
  { id: 'land', en: 'Land Area (Acre / Gunta)', kn: 'ಭೂಮಿ ಅಳತೆ (ಎಕರೆ / ಗುಂಟೆ)', hi: 'भूमि क्षेत्रफल (एकड़ / गुंठा)' },
  { id: 'yield', en: 'Crop Yield Estimator', kn: 'ಬೆಳೆ ಇಳುವರಿ ಅಂದಾಜು', hi: 'फसल उपज अनुमान' },
  { id: 'profit', en: 'Profit & Revenue', kn: 'ಆದಾಯ ಮತ್ತು ನಿವ್ವಳ ಲಾಭ', hi: 'आय और शुद्ध लाभ' },
  { id: 'cost_acre', en: 'Cost per Acre', kn: 'ಪ್ರತಿ ಎಕರೆ ವೆಚ್ಚ', hi: 'प्रति एकड़ लागत' },
  { id: 'breakeven', en: 'Break-Even Price', kn: 'ನಷ್ಟವಿಲ್ಲದ ಕನಿಷ್ಠ ಬೆಲೆ', hi: 'ब्रेक-ईवन मंडी भाव' },
  { id: 'transport', en: 'Mandi Transport Margin', kn: 'ಮಂಡಿ ಸಾಗಾಣಿಕೆ ಲಾಭ', hi: 'मंडी परिवहन मुनाफा' },
  { id: 'seed', en: 'Seed Requirement', kn: 'ಬೀಜದ ಪ್ರಮಾಣ', hi: 'बीज की आवश्यकता' },
  { id: 'irrigation', en: 'Drip & Water Volume', kn: 'ಹನಿ ನೀರಾವರಿ ಪ್ರಮಾಣ', hi: 'ड्रिप सिंचाई जल मात्रा' },
  { id: 'compost', en: 'Organic Compost Load', kn: 'ಸಾವಯವ ಗೊಬ್ಬರ ಪ್ರಮಾಣ', hi: 'जैविक खाद आवश्यकता' },
  { id: 'spacing', en: 'Plant Population', kn: 'ಸಸಿಗಳ ಸಂಖ್ಯೆ ಅಂದಾಜು', hi: 'पौधों की संख्या' },
  { id: 'storage', en: 'Storage Moisture Loss', kn: 'ಶೇಖರಣಾ ತೂಕ ನಷ್ಟ', hi: 'भंडारण नमी नुकसान' },
  { id: 'loan', en: 'Seasonal Credit Buffer', kn: 'ಬೆಳೆ ಸಾಲ ಮರುಪಾವತಿ', hi: 'फसल ऋण भुगतान क्षमता' },
];

const CALCULATOR_FAQS = {
  en: [
    {
      question: 'How many guntas equal 1 acre in Karnataka?',
      answer: 'In Karnataka and Maharashtra revenue records, exactly 40 guntas equal 1 acre (43,560 square feet or 4,046.8564 square meters).',
    },
    {
      question: 'Are the numbers I type into these farm calculators stored or shared?',
      answer: 'No. Every calculation runs locally inside your browser. Personal land sizes, costs, and loan numbers are never uploaded or sent to analytics.',
    },
  ],
  kn: [
    {
      question: 'ಕರ್ನಾಟಕದಲ್ಲಿ 1 ಎಕರೆಗೆ ಎಷ್ಟು ಗುಂಟೆಗಳು ಇರುತ್ತವೆ?',
      answer: 'ಕರ್ನಾಟಕದ ಭೂ ದಾಖಲೆಗಳ ಪ್ರಕಾರ 1 ಎಕರೆಗೆ ಸರಿಯಾಗಿ 40 ಗುಂಟೆಗಳು (43,560 ಚದರ ಅಡಿ ಅಥವಾ 4,046.8564 ಚದರ ಮೀಟರ್) ಸಮನಾಗಿರುತ್ತದೆ.',
    },
    {
      question: 'ನಾನು ಹಾಕುವ ಜಮೀನು ಅಥವಾ ವೆಚ್ಚದ ವಿವರಗಳು ಸೇವ್ ಆಗುತ್ತವೆಯೇ?',
      answer: 'ಇಲ್ಲ. ಎಲ್ಲಾ ಲೆಕ್ಕಾಚಾರಗಳು ನಿಮ್ಮ ಫೋನ್ ಅಥವಾ ಬ್ರೌಸರ್ ಒಳಗೆಯೇ ನಡೆಯುತ್ತವೆ ಮತ್ತು ಯಾವುದೇ ವೈಯಕ್ತಿಕ ಮಾಹಿತಿಯನ್ನು ಸರ್ವರ್‌ಗೆ ಕಳುಹಿಸಲಾಗುವುದಿಲ್ಲ.',
    },
  ],
  hi: [
    {
      question: '1 एकड़ में कितने गुंठा और वर्ग फुट होते हैं?',
      answer: 'मानक भारतीय माप के अनुसार 1 एकड़ में ठीक 40 गुंठा (43,560 वर्ग फुट या 4,046.8564 वर्ग मीटर) होते हैं।',
    },
    {
      question: 'क्या मेरे द्वारा दर्ज खेती खर्च या जमीन की जानकारी सहेजी जाती है?',
      answer: 'नहीं। सभी गणनाएं केवल आपके डिवाइस/ब्राउज़र के भीतर होती हैं और कोई भी व्यक्तिगत वित्तीय डेटा साझा नहीं किया जाता है।',
    },
  ],
};

const fmt = (n, decimals = 2) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return Number(n).toLocaleString('en-IN', { maximumFractionDigits: decimals });
};

const FarmCalculators = ({ forcedLang = 'en' }) => {
  const lang = normalizeAppUiLang(forcedLang);
  const [activeTab, setActiveTab] = useState('land');
  const [copied, setCopied] = useState(false);

  // Inputs state with sensible clear starting examples
  const [inputs, setInputs] = useState({
    landValue: '1',
    landUnit: 'acre',
    yieldAcres: '2',
    yieldPerAcreQ: '18',
    profitOutputQ: '36',
    profitPricePerQ: '2200',
    profitCostRs: '34000',
    profitTransportRs: '3200',
    costAcres: '2',
    costSeeds: '4500',
    costFertilizer: '8500',
    costProtection: '3500',
    costLabor: '14000',
    costIrrigation: '2500',
    breakCostRs: '45000',
    breakYieldQ: '25',
    breakCurrentMandiRs: '2200',
    trOutputQ: '30',
    trMandiPriceQ: '2400',
    trDistanceKm: '42',
    trFreightPerKm: '35',
    trLoadingPerQ: '25',
    trCommissionPct: '2',
    seedAcres: '2.5',
    seedRateKgPerAcre: '6',
    seedBufferPct: '10',
    irrAreaSqm: '4047',
    irrDepthMm: '12',
    irrEmitters: '2000',
    irrFlowLph: '4',
    compostAcres: '2',
    compostTonPerAcre: '4',
    spacingAreaSqm: '4047',
    spacingRowCm: '90',
    spacingPlantCm: '45',
    storageWeightKg: '2500',
    storageLossPct: '6',
    storageRatePerKg: '24',
    loanNetSurplusRs: '140000',
    loanBufferPct: '35',
    loanInterestPct: '7',
  });

  const setField = (key, value) => {
    setInputs((prev) => ({ ...prev, [key]: value }));
  };

  const handleTabSwitch = (id) => {
    setActiveTab(id);
    setCopied(false);
    trackCalculatorUsed(id, lang);
  };

  const resetInputs = () => {
    setInputs((prev) => ({ ...prev, landValue: '1', landUnit: 'acre' }));
    setCopied(false);
  };

  const calculation = useMemo(() => {
    const n = (k) => Math.max(0, Number(inputs[k]) || 0);
    switch (activeTab) {
      case 'land': {
        const res = convertLandArea(inputs.landValue, inputs.landUnit);
        if (!res) return { error: 'Enter a valid non-negative land measurement.' };
        return {
          title: 'Land Area Conversion',
          primary: `${fmt(res.acres, 4)} Acres = ${fmt(res.guntas, 2)} Guntas`,
          rows: [
            { label: 'Acres', value: fmt(res.acres, 4) },
            { label: 'Guntas (40/acre)', value: fmt(res.guntas, 2) },
            { label: 'Hectares', value: fmt(res.hectares, 4) },
            { label: 'Square Feet', value: fmt(res.sqft, 0) },
            { label: 'Square Meters', value: fmt(res.sqm, 2) },
          ],
        };
      }
      case 'yield': {
        const totalQ = n('yieldAcres') * n('yieldPerAcreQ');
        const totalKg = totalQ * 100;
        return {
          title: 'Total Harvest Yield',
          primary: `${fmt(totalQ, 2)} Quintals (${fmt(totalKg, 0)} kg)`,
          rows: [
            { label: 'Total Quintals', value: `${fmt(totalQ, 2)} q` },
            { label: 'Total Kilograms', value: `${fmt(totalKg, 0)} kg` },
            { label: 'Metric Tonnes', value: `${fmt(totalKg / 1000, 2)} MT` },
          ],
        };
      }
      case 'profit': {
        const gross = n('profitOutputQ') * n('profitPricePerQ');
        const totalExpense = n('profitCostRs') + n('profitTransportRs');
        const net = gross - totalExpense;
        const marginPct = gross > 0 ? (net / gross) * 100 : 0;
        return {
          title: 'Harvest Revenue & Net Income',
          primary: `Net ${net >= 0 ? 'Profit' : 'Loss'}: ₹${fmt(Math.abs(net), 0)}`,
          rows: [
            { label: 'Gross Revenue', value: `₹${fmt(gross, 0)}` },
            { label: 'Total Cultivation + Transport Cost', value: `₹${fmt(totalExpense, 0)}` },
            { label: 'Net Margin', value: `${fmt(marginPct, 1)}%` },
          ],
        };
      }
      case 'cost_acre': {
        const acres = n('costAcres');
        const total = n('costSeeds') + n('costFertilizer') + n('costProtection') + n('costLabor') + n('costIrrigation');
        if (acres <= 0) return { error: 'Cultivated acres must be greater than zero.' };
        return {
          title: 'Cultivation Cost Breakdown',
          primary: `₹${fmt(total / acres, 0)} / acre`,
          rows: [
            { label: 'Total Season Cost', value: `₹${fmt(total, 0)}` },
            { label: 'Cost per Acre', value: `₹${fmt(total / acres, 0)}` },
            { label: 'Cost per Gunta', value: `₹${fmt(total / (acres * 40), 0)}` },
          ],
        };
      }
      case 'breakeven': {
        const yq = n('breakYieldQ');
        if (yq <= 0) return { error: 'Expected harvest quintals must be greater than zero.' };
        const breakEvenQ = n('breakCostRs') / yq;
        const marketQ = n('breakCurrentMandiRs');
        const diff = marketQ - breakEvenQ;
        return {
          title: 'Break-Even Selling Price',
          primary: `₹${fmt(breakEvenQ, 0)} / quintal minimum`,
          rows: [
            { label: 'Break-Even Price (per kg)', value: `₹${fmt(breakEvenQ / 100, 2)} / kg` },
            { label: 'Mandi Price Gap', value: `${diff >= 0 ? '+' : '-'}₹${fmt(Math.abs(diff), 0)} / q vs current price` },
          ],
        };
      }
      case 'transport': {
        const q = n('trOutputQ');
        const gross = q * n('trMandiPriceQ');
        const freight = n('trDistanceKm') * n('trFreightPerKm') * 2; // round-trip basis
        const loading = q * n('trLoadingPerQ');
        const comm = gross * (n('trCommissionPct') / 100);
        const net = gross - freight - loading - comm;
        const perQ = q > 0 ? net / q : 0;
        return {
          title: 'Net Mandi Realization',
          primary: `₹${fmt(perQ, 0)} / q net after freight & fees`,
          rows: [
            { label: 'Gross Mandi Value', value: `₹${fmt(gross, 0)}` },
            { label: 'Round-Trip Freight Estimate', value: `₹${fmt(freight, 0)}` },
            { label: 'Loading + Commission', value: `₹${fmt(loading + comm, 0)}` },
            { label: 'Net Take-Home', value: `₹${fmt(net, 0)}` },
          ],
        };
      }
      case 'seed': {
        const baseKg = n('seedAcres') * n('seedRateKgPerAcre');
        const totalKg = baseKg * (1 + n('seedBufferPct') / 100);
        return {
          title: 'Seed Requirement Plan',
          primary: `${fmt(totalKg, 2)} kg required`,
          rows: [
            { label: 'Base Seed Qty', value: `${fmt(baseKg, 2)} kg` },
            { label: 'Resowing Buffer', value: `${fmt(totalKg - baseKg, 2)} kg` },
            { label: 'Estimated 5 kg Packs', value: `${Math.ceil(totalKg / 5)} packs` },
          ],
        };
      }
      case 'irrigation': {
        const liters = n('irrAreaSqm') * n('irrDepthMm');
        const totalLph = n('irrEmitters') * n('irrFlowLph');
        const hours = totalLph > 0 ? liters / totalLph : 0;
        return {
          title: 'Drip Irrigation Water Schedule',
          primary: `${fmt(liters, 0)} Liters (~${fmt(hours, 1)} hrs run)`,
          rows: [
            { label: 'Total Water Volume', value: `${fmt(liters, 0)} L` },
            { label: 'Combined Emitter Discharge', value: `${fmt(totalLph, 0)} L/hr` },
            { label: 'Recommended Runtime', value: `${Math.floor(hours)}h ${Math.round((hours % 1) * 60)}m` },
          ],
        };
      }
      case 'compost': {
        const tonnes = n('compostAcres') * n('compostTonPerAcre');
        return {
          title: 'Organic Compost & FYM Estimate',
          primary: `${fmt(tonnes, 1)} Metric Tonnes`,
          rows: [
            { label: 'Total Kilograms', value: `${fmt(tonnes * 1000, 0)} kg` },
            { label: 'Approx 3-Tonne Tractor Loads', value: `${fmt(tonnes / 3, 1)} loads` },
          ],
        };
      }
      case 'spacing': {
        const rowM = n('spacingRowCm') / 100;
        const plantM = n('spacingPlantCm') / 100;
        if (rowM <= 0 || plantM <= 0) return { error: 'Row and plant spacing must be positive.' };
        const count = n('spacingAreaSqm') / (rowM * plantM);
        return {
          title: 'Estimated Plant Population',
          primary: `${fmt(Math.floor(count), 0)} plants in plot`,
          rows: [
            { label: 'Plot Plants', value: `${fmt(Math.floor(count), 0)} plants` },
            { label: 'Density per Acre Equivalent', value: `${fmt(Math.floor(SQM_PER_ACRE / (rowM * plantM)), 0)} / acre` },
          ],
        };
      }
      case 'storage': {
        const lossKg = n('storageWeightKg') * (n('storageLossPct') / 100);
        const netKg = Math.max(0, n('storageWeightKg') - lossKg);
        return {
          title: 'Post-Harvest Moisture Shrinkage',
          primary: `${fmt(netKg, 1)} kg net marketable weight`,
          rows: [
            { label: 'Shrinkage Weight Lost', value: `${fmt(lossKg, 1)} kg` },
            { label: 'Estimated Value Impact', value: `₹${fmt(lossKg * n('storageRatePerKg'), 0)}` },
          ],
        };
      }
      case 'loan': {
        const surplus = n('loanNetSurplusRs');
        const safeCap = surplus * Math.max(0, 1 - n('loanBufferPct') / 100);
        const rate = n('loanInterestPct') / 100;
        const maxPrincipal = rate >= 0 ? safeCap / (1 + rate) : safeCap;
        return {
          title: 'Safe Seasonal Credit Buffer',
          primary: `Max Safe Principal: ₹${fmt(maxPrincipal, 0)}`,
          rows: [
            { label: 'Protected Family / Reserve Buffer', value: `₹${fmt(surplus - safeCap, 0)}` },
            { label: 'Safe Total Annual Repayment', value: `₹${fmt(safeCap, 0)}` },
            { label: 'Est. Annual Interest Cost', value: `₹${fmt(maxPrincipal * rate, 0)}` },
          ],
        };
      }
      default:
        return { error: 'Select a calculator tool.' };
    }
  }, [activeTab, inputs]);

  const copySummary = () => {
    if (!calculation || calculation.error) return;
    const text = `${calculation.title}: ${calculation.primary}\n` +
      (calculation.rows || []).map((r) => `${r.label}: ${r.value}`).join('\n');
    navigator?.clipboard?.writeText?.(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  const meta = getRouteMetadata('farm-calculators', lang);
  const canonicalUrl = `${SEO_SITE_URL}${buildLocalizedPath(lang, '/farm-calculators')}`;
  const faqs = CALCULATOR_FAQS[lang] || CALCULATOR_FAQS.en;
  const breadcrumbs = [
    { name: lang === 'kn' ? 'ಮುಖಪುಟ' : lang === 'hi' ? 'होम' : 'Home', url: `/${lang}` },
    { name: lang === 'kn' ? 'ಕೃಷಿ ಕ್ಯಾಲ್ಕುಲೇಟರ್‌ಗಳು' : lang === 'hi' ? 'कृषि कैलकुलेटर' : 'Farm Calculators', url: buildLocalizedPath(lang, '/farm-calculators') },
  ];

  const schemas = [
    buildWebPageSchema({
      title: meta.title,
      description: meta.description,
      url: canonicalUrl,
      lang,
      image: meta.ogImage,
      dateModified: '2026-12-20',
    }),
    buildBreadcrumbSchema(breadcrumbs),
    buildFAQSchema(faqs),
  ];

  return (
    <PublicPageLayout lang={lang} breadcrumbs={breadcrumbs} preserveAuthTarget="/finance">
      <SEO
        title={meta.title}
        description={meta.description}
        pathname={buildLocalizedPath(lang, '/farm-calculators')}
        lang={lang}
        ogImage={meta.ogImage}
        jsonLd={schemas}
      />

      <section className="space-y-1.5 min-w-0">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#047857] dark:text-[#D3F881] text-xs font-bold">
          <Calculator size={13} /> Free Farmer Planning Tools &middot; No Account Needed
        </div>
        <h1 className="text-[20px] sm:text-2xl font-bold text-[#103D32] dark:text-white tracking-tight leading-tight">
          {meta.h1}
        </h1>
        <p className="text-sm text-gray-600 dark:text-emerald-100/85 max-w-3xl leading-snug">
          {meta.description}
        </p>
      </section>

      <section className="grid lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        <aside className="lg:col-span-4 bg-white dark:bg-[#0F2920] rounded-2xl p-3 sm:p-4 border border-[#096B50]/15 space-y-2 min-w-0">
          <h2 className="text-xs font-black uppercase tracking-wider text-[#096B50] dark:text-[#D3F881] px-1">
            12 Agricultural Calculators
          </h2>
          <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-x-visible pb-1 lg:pb-0 hide-scrollbar">
            {CALCULATOR_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabSwitch(tab.id)}
                className={`shrink-0 lg:w-full text-left px-3.5 py-2 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer whitespace-nowrap lg:whitespace-normal ${
                  activeTab === tab.id
                    ? 'bg-[#096B50] text-white shadow-xs'
                    : 'bg-[#F7F9F4] lg:bg-transparent dark:bg-[#103D32]/50 lg:dark:bg-transparent text-[#103D32] dark:text-emerald-100 hover:bg-[#F7F9F4] dark:hover:bg-[#103D32]/60 border border-[#096B50]/10 lg:border-0'
                }`}
              >
                {tab[lang] || tab.en}
              </button>
            ))}
          </div>
        </aside>

        <div className="lg:col-span-8 bg-white dark:bg-[#0F2920] rounded-2xl p-4 sm:p-6 border border-[#096B50]/15 space-y-4 sm:space-y-5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#096B50]/10 pb-4">
            <h2 className="text-xl font-black">{CALCULATOR_TABS.find((t) => t.id === activeTab)?.[lang] || 'Calculator'}</h2>
            <button
              type="button"
              onClick={resetInputs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-[#096B50]/20 hover:bg-[#F7F9F4] dark:hover:bg-[#103D32] cursor-pointer"
            >
              <RotateCcw size={13} /> Reset
            </button>
          </div>

          {activeTab === 'land' && (
            <div className="grid sm:grid-cols-2 gap-4">
              <FieldInput label="Area Value" value={inputs.landValue} onChange={(v) => setField('landValue', v)} />
              <div>
                <label className="block text-xs font-bold mb-1.5">Input Unit</label>
                <select
                  value={inputs.landUnit}
                  onChange={(e) => setField('landUnit', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-sm font-semibold"
                >
                  <option value="acre">Acres (1 Acre = 40 Guntas)</option>
                  <option value="gunta">Guntas (Karnataka/Maharashtra)</option>
                  <option value="hectare">Hectares</option>
                  <option value="sqft">Square Feet</option>
                  <option value="sqm">Square Meters</option>
                </select>
              </div>
            </div>
          )}

          {activeTab === 'yield' && (
            <div className="grid sm:grid-cols-2 gap-4">
              <FieldInput label="Cultivated Area (Acres)" value={inputs.yieldAcres} onChange={(v) => setField('yieldAcres', v)} />
              <FieldInput label="Expected Yield (Quintals / Acre)" value={inputs.yieldPerAcreQ} onChange={(v) => setField('yieldPerAcreQ', v)} />
            </div>
          )}

          {activeTab === 'profit' && (
            <div className="grid sm:grid-cols-2 gap-4">
              <FieldInput label="Total Harvest (Quintals)" value={inputs.profitOutputQ} onChange={(v) => setField('profitOutputQ', v)} />
              <FieldInput label="Expected Selling Price (₹ / Quintal)" value={inputs.profitPricePerQ} onChange={(v) => setField('profitPricePerQ', v)} />
              <FieldInput label="Total Cultivation Expense (₹)" value={inputs.profitCostRs} onChange={(v) => setField('profitCostRs', v)} />
              <FieldInput label="Mandi Transport & Loading (₹)" value={inputs.profitTransportRs} onChange={(v) => setField('profitTransportRs', v)} />
            </div>
          )}

          {activeTab === 'cost_acre' && (
            <div className="grid sm:grid-cols-2 gap-4">
              <FieldInput label="Plot Size (Acres)" value={inputs.costAcres} onChange={(v) => setField('costAcres', v)} />
              <FieldInput label="Seeds & Nursery Cost (₹)" value={inputs.costSeeds} onChange={(v) => setField('costSeeds', v)} />
              <FieldInput label="Fertilizers & Nutrients (₹)" value={inputs.costFertilizer} onChange={(v) => setField('costFertilizer', v)} />
              <FieldInput label="Crop Protection Inputs (₹)" value={inputs.costProtection} onChange={(v) => setField('costProtection', v)} />
              <FieldInput label="Labor & Harvesting (₹)" value={inputs.costLabor} onChange={(v) => setField('costLabor', v)} />
              <FieldInput label="Irrigation & Electricity (₹)" value={inputs.costIrrigation} onChange={(v) => setField('costIrrigation', v)} />
            </div>
          )}

          {activeTab === 'breakeven' && (
            <div className="grid sm:grid-cols-3 gap-4">
              <FieldInput label="Total Season Cost (₹)" value={inputs.breakCostRs} onChange={(v) => setField('breakCostRs', v)} />
              <FieldInput label="Expected Harvest (Quintals)" value={inputs.breakYieldQ} onChange={(v) => setField('breakYieldQ', v)} />
              <FieldInput label="Current Mandi Price (₹/q)" value={inputs.breakCurrentMandiRs} onChange={(v) => setField('breakCurrentMandiRs', v)} />
            </div>
          )}

          {activeTab === 'transport' && (
            <div className="grid sm:grid-cols-3 gap-4">
              <FieldInput label="Load Size (Quintals)" value={inputs.trOutputQ} onChange={(v) => setField('trOutputQ', v)} />
              <FieldInput label="Mandi Rate (₹ / Quintal)" value={inputs.trMandiPriceQ} onChange={(v) => setField('trMandiPriceQ', v)} />
              <FieldInput label="One-Way Distance (km)" value={inputs.trDistanceKm} onChange={(v) => setField('trDistanceKm', v)} />
              <FieldInput label="Vehicle Freight (₹ / km)" value={inputs.trFreightPerKm} onChange={(v) => setField('trFreightPerKm', v)} />
              <FieldInput label="Loading/Unloading (₹/q)" value={inputs.trLoadingPerQ} onChange={(v) => setField('trLoadingPerQ', v)} />
              <FieldInput label="Market Fee / Commission (%)" value={inputs.trCommissionPct} onChange={(v) => setField('trCommissionPct', v)} />
            </div>
          )}

          {activeTab === 'seed' && (
            <div className="grid sm:grid-cols-3 gap-4">
              <FieldInput label="Area to Sow (Acres)" value={inputs.seedAcres} onChange={(v) => setField('seedAcres', v)} />
              <FieldInput label="Seed Rate (kg / Acre)" value={inputs.seedRateKgPerAcre} onChange={(v) => setField('seedRateKgPerAcre', v)} />
              <FieldInput label="Gap-Fill Buffer (%)" value={inputs.seedBufferPct} onChange={(v) => setField('seedBufferPct', v)} />
            </div>
          )}

          {activeTab === 'irrigation' && (
            <div className="grid sm:grid-cols-2 gap-4">
              <FieldInput label="Irrigated Area (Sq Meters)" value={inputs.irrAreaSqm} onChange={(v) => setField('irrAreaSqm', v)} />
              <FieldInput label="Target Water Depth (mm)" value={inputs.irrDepthMm} onChange={(v) => setField('irrDepthMm', v)} />
              <FieldInput label="Total Drip Drippers" value={inputs.irrEmitters} onChange={(v) => setField('irrEmitters', v)} />
              <FieldInput label="Emitter Flow Rate (Liters/hr)" value={inputs.irrFlowLph} onChange={(v) => setField('irrFlowLph', v)} />
            </div>
          )}

          {activeTab === 'compost' && (
            <div className="grid sm:grid-cols-2 gap-4">
              <FieldInput label="Farm Area (Acres)" value={inputs.compostAcres} onChange={(v) => setField('compostAcres', v)} />
              <FieldInput label="FYM / Compost Rate (Tonnes/Acre)" value={inputs.compostTonPerAcre} onChange={(v) => setField('compostTonPerAcre', v)} />
            </div>
          )}

          {activeTab === 'spacing' && (
            <div className="grid sm:grid-cols-3 gap-4">
              <FieldInput label="Plot Area (Sq Meters)" value={inputs.spacingAreaSqm} onChange={(v) => setField('spacingAreaSqm', v)} />
              <FieldInput label="Row Spacing (cm)" value={inputs.spacingRowCm} onChange={(v) => setField('spacingRowCm', v)} />
              <FieldInput label="Plant-to-Plant Spacing (cm)" value={inputs.spacingPlantCm} onChange={(v) => setField('spacingPlantCm', v)} />
            </div>
          )}

          {activeTab === 'storage' && (
            <div className="grid sm:grid-cols-3 gap-4">
              <FieldInput label="Fresh Harvest Stored (kg)" value={inputs.storageWeightKg} onChange={(v) => setField('storageWeightKg', v)} />
              <FieldInput label="Expected Moisture Loss (%)" value={inputs.storageLossPct} onChange={(v) => setField('storageLossPct', v)} />
              <FieldInput label="Sale Rate (₹ / kg)" value={inputs.storageRatePerKg} onChange={(v) => setField('storageRatePerKg', v)} />
            </div>
          )}

          {activeTab === 'loan' && (
            <div className="grid sm:grid-cols-3 gap-4">
              <FieldInput label="Expected Annual Net Farm Income (₹)" value={inputs.loanNetSurplusRs} onChange={(v) => setField('loanNetSurplusRs', v)} />
              <FieldInput label="Family Emergency Buffer (%)" value={inputs.loanBufferPct} onChange={(v) => setField('loanBufferPct', v)} />
              <FieldInput label="Annual Interest Rate (%)" value={inputs.loanInterestPct} onChange={(v) => setField('loanInterestPct', v)} />
            </div>
          )}

          <div
            aria-live="polite"
            className="rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/60 border border-[#096B50]/20 p-5 space-y-4"
          >
            {calculation.error ? (
              <p className="text-sm font-bold text-amber-700 dark:text-amber-300 flex items-center gap-2">
                <AlertCircle size={16} /> {calculation.error}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#096B50] dark:text-[#D3F881]">
                      {calculation.title}
                    </p>
                    <p className="text-xl sm:text-2xl font-black text-[#103D32] dark:text-white mt-0.5" data-testid="calculator-primary-result">
                      {calculation.primary}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={copySummary}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#071A14] border border-[#096B50]/20 text-xs font-bold cursor-pointer"
                  >
                    {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                    <span>{copied ? 'Copied' : 'Copy Summary'}</span>
                  </button>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {calculation.rows?.map((r) => (
                    <div key={r.label} className="bg-white dark:bg-[#071A14] rounded-xl p-3 border border-[#096B50]/10">
                      <span className="block text-xs text-[#4A6B5D] dark:text-emerald-200/75">{r.label}</span>
                      <span className="block text-base font-black text-[#103D32] dark:text-[#D3F881] mt-0.5">{r.value}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 sm:p-8 border border-[#096B50]/15 space-y-4">
        <h2 className="text-xl font-black">Frequently Asked Questions</h2>
        <div className="grid md:grid-cols-2 gap-4">
          {faqs.map((f) => (
            <div key={f.question} className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50 border border-[#096B50]/10 space-y-1.5">
              <h3 className="font-bold text-sm">{f.question}</h3>
              <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{f.answer}</p>
            </div>
          ))}
        </div>
      </section>
    </PublicPageLayout>
  );
};

const FieldInput = ({ label, value, onChange }) => (
  <div>
    <label className="block text-xs font-bold mb-1.5 text-[#103D32] dark:text-emerald-100">{label}</label>
    <input
      type="number"
      min="0"
      step="any"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full px-3.5 py-2.5 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#096B50]"
    />
  </div>
);

export default FarmCalculators;
