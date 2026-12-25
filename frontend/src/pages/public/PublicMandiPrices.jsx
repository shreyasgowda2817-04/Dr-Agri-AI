import React, { useState, useEffect, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { TrendingUp, Search, RefreshCw, AlertCircle, Clock, ArrowRight, Calculator } from 'lucide-react';
import PublicPageLayout from '../../components/layout/PublicPageLayout.jsx';
import SEO from '../../seo/SEO.jsx';
import { getRouteMetadata } from '../../seo/routeMetadata.js';
import { buildWebPageSchema, buildBreadcrumbSchema } from '../../seo/structuredData.js';
import { SEO_SITE_URL } from '../../seo/seoConfig.js';
import { buildLocalizedPath } from '../../seo/canonical.js';
import { trackMarketPriceView } from '../../seo/analytics.js';
import { normalizeAppUiLang } from '../../utils/languageUtils.js';
import api from '../../services/api';

function formatSlugLabel(slug) {
  if (!slug) return '';
  return String(slug)
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatIST(isoStr) {
  if (!isoStr) return 'Unavailable';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(isoStr)) + ' IST';
  } catch {
    return String(isoStr);
  }
}

const PublicMandiPrices = ({ forcedLang = 'en' }) => {
  const lang = normalizeAppUiLang(forcedLang);
  const { stateSlug, commoditySlug } = useParams();

  const initialState = stateSlug ? formatSlugLabel(stateSlug) : 'Karnataka';
  const initialCrop = commoditySlug ? formatSlugLabel(commoditySlug) : '';

  const [selectedState, setSelectedState] = useState(initialState);
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedCrop, setSelectedCrop] = useState(initialCrop);
  const [searchText, setSearchText] = useState('');

  const [catalog, setCatalog] = useState(null);
  const [rates, setRates] = useState([]);
  const [rateMeta, setRateMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setSelectedState(stateSlug ? formatSlugLabel(stateSlug) : 'Karnataka');
    setSelectedCrop(commoditySlug ? formatSlugLabel(commoditySlug) : '');
    setSelectedDistrict('');
  }, [stateSlug, commoditySlug]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [catRes, ratesRes] = await Promise.all([
        api.get('/commodity/catalog'),
        api.get('/commodity/rates', {
          params: {
            state: selectedState || undefined,
            district: selectedDistrict || undefined,
            crop: selectedCrop || undefined,
            search: searchText.trim() || undefined,
            limit: 40,
          },
        }),
      ]);
      setCatalog(catRes?.data || null);
      const rData = ratesRes?.data || {};
      setRates(Array.isArray(rData.rates) ? rData.rates : []);
      setRateMeta(rData);
      trackMarketPriceView(selectedState || 'All', selectedCrop || 'All');
    } catch {
      setErrorMsg('Latest market prices could not be retrieved right now. Please try again.');
      setRates([]);
    } finally {
      setLoading(false);
    }
  }, [selectedState, selectedDistrict, selectedCrop, searchText]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const baseMeta = getRouteMetadata('mandi-prices', lang);
  const locationPart = stateSlug ? ` in ${formatSlugLabel(stateSlug)}` : '';
  const cropPart = commoditySlug ? `${formatSlugLabel(commoditySlug)} ` : '';
  const pageTitle = stateSlug || commoditySlug
    ? `Today ${cropPart}Mandi Price${locationPart} | Dr Agri AI`
    : baseMeta.title;
  const pageHeading = stateSlug || commoditySlug
    ? `${cropPart}Mandi Prices${locationPart}`
    : baseMeta.h1;
  const pathSuffix = [
    '/mandi-prices',
    stateSlug ? `/${stateSlug}` : '',
    commoditySlug ? `/${commoditySlug}` : '',
  ].join('');
  const path = buildLocalizedPath(lang, pathSuffix);

  // Strict Policy: Never let empty or error-state market pages be indexed as thin content!
  const shouldNoindex = Boolean(errorMsg || (!loading && rates.length === 0 && (stateSlug || commoditySlug)));

  const breadcrumbs = [
    { name: lang === 'kn' ? 'ಮುಖಪುಟ' : lang === 'hi' ? 'होम' : 'Home', url: `/${lang}` },
    { name: lang === 'kn' ? 'ಮಂಡಿ ದರ' : lang === 'hi' ? 'मंडी भाव' : 'Mandi Prices', url: buildLocalizedPath(lang, '/mandi-prices') },
    ...(stateSlug ? [{ name: formatSlugLabel(stateSlug), url: buildLocalizedPath(lang, `/mandi-prices/${stateSlug}`) }] : []),
    ...(commoditySlug ? [{ name: formatSlugLabel(commoditySlug), url: path }] : []),
  ];

  const statesList = Array.isArray(catalog?.states) ? catalog.states : ['Karnataka'];
  const districtsList =
    (catalog?.districts_by_state && selectedState && catalog.districts_by_state[selectedState]) ||
    catalog?.districts ||
    [];
  const commoditiesList = Array.isArray(catalog?.commodities) ? catalog.commodities.slice(0, 60) : [];

  const isHistoricalOrStale = rateMeta?.data_freshness === 'historical' || rateMeta?.is_stale;

  return (
    <PublicPageLayout lang={lang} breadcrumbs={breadcrumbs} preserveAuthTarget="/prices">
      <SEO
        title={pageTitle}
        description={baseMeta.description}
        pathname={path}
        lang={lang}
        ogImage={baseMeta.ogImage}
        noindex={shouldNoindex}
        jsonLd={
          shouldNoindex
            ? []
            : [
                buildWebPageSchema({
                  title: pageTitle,
                  description: baseMeta.description,
                  url: `${SEO_SITE_URL}${path}`,
                  lang,
                  image: baseMeta.ogImage,
                  dateModified: '2026-12-20',
                }),
                buildBreadcrumbSchema(breadcrumbs),
              ]
        }
      />

      <section className="bg-white dark:bg-[#0F2920] border border-[#096B50]/15 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#047857] dark:text-[#D3F881] text-xs font-bold">
            <TrendingUp size={13} /> AGMARKNET / APMC Verified Data Directory
          </span>
          {rateMeta?.last_synced_at && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-gray-50 dark:bg-[#103D32] text-gray-700 dark:text-emerald-100 border border-gray-200 dark:border-emerald-800 text-xs font-semibold">
              <Clock size={12} /> Last Synced: {formatIST(rateMeta.last_synced_at)}
            </span>
          )}
        </div>
        <div>
          <h1 className="text-[20px] sm:text-2xl font-bold text-[#103D32] dark:text-white tracking-tight leading-tight">{pageHeading}</h1>
          <p className="text-sm text-gray-600 dark:text-emerald-100/85 max-w-3xl mt-1 leading-snug">{baseMeta.description}</p>
        </div>
        <div className="flex gap-2 text-xs overflow-x-auto pb-0.5 hide-scrollbar">
          <Link to={buildLocalizedPath(lang, '/mandi-prices/karnataka')} className="shrink-0 px-3 py-1.5 rounded-xl bg-[#F7F9F4] dark:bg-[#103D32] hover:bg-emerald-50 text-[#103D32] dark:text-white border border-[#096B50]/15 font-bold">
            Karnataka Mandis
          </Link>
          <Link to={buildLocalizedPath(lang, '/mandi-prices/karnataka/tomato')} className="shrink-0 px-3 py-1.5 rounded-xl bg-[#F7F9F4] dark:bg-[#103D32] hover:bg-emerald-50 text-[#103D32] dark:text-white border border-[#096B50]/15 font-bold">
            Tomato Karnataka
          </Link>
          <Link to={buildLocalizedPath(lang, '/mandi-prices/karnataka/onion')} className="shrink-0 px-3 py-1.5 rounded-xl bg-[#F7F9F4] dark:bg-[#103D32] hover:bg-emerald-50 text-[#103D32] dark:text-white border border-[#096B50]/15 font-bold">
            Onion Karnataka
          </Link>
          <Link to={buildLocalizedPath(lang, '/mandi-prices/karnataka/ragi')} className="shrink-0 px-3 py-1.5 rounded-xl bg-[#F7F9F4] dark:bg-[#103D32] hover:bg-emerald-50 text-[#103D32] dark:text-white border border-[#096B50]/15 font-bold">
            Ragi Karnataka
          </Link>
        </div>
      </section>

      <section className="bg-white dark:bg-[#0F2920] rounded-3xl p-5 border border-[#096B50]/15 space-y-4">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-bold mb-1">State</label>
            <select
              value={selectedState}
              onChange={(e) => {
                setSelectedState(e.target.value);
                setSelectedDistrict('');
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-sm font-semibold"
            >
              <option value="">All States</option>
              {statesList.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">District</label>
            <select
              value={selectedDistrict}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-sm font-semibold"
            >
              <option value="">All Districts</option>
              {districtsList.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Commodity</label>
            <select
              value={selectedCrop}
              onChange={(e) => setSelectedCrop(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-sm font-semibold"
            >
              <option value="">All Commodities</option>
              {commoditiesList.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Search (EN / ಕನ್ನಡ / हिंदी / NLP)</label>
            <div className="relative flex gap-2">
              <div className="relative flex-1">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#096B50]" />
                <input
                  type="search"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="e.g. aalu, ಟೊಮೆಟೊ, adike"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-sm"
                />
              </div>
              <button
                type="button"
                onClick={loadData}
                aria-label="Refresh mandi prices"
                className="px-3 py-2.5 rounded-xl bg-[#096B50] text-white cursor-pointer"
              >
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>
        </div>

        {isHistoricalOrStale && (
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
            Showing previously recorded AGMARKNET / APMC market arrivals (check arrival date column per market; historical rates are never labeled as today&apos;s live quotes).
          </div>
        )}

        {errorMsg ? (
          <div className="p-6 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-center space-y-3">
            <AlertCircle className="mx-auto text-amber-600" size={28} />
            <p className="text-sm font-bold text-amber-900 dark:text-amber-200">{errorMsg}</p>
            <button
              type="button"
              onClick={loadData}
              className="px-4 py-2 rounded-xl bg-[#096B50] text-white text-xs font-bold cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="p-8 text-center text-sm font-bold text-[#096B50] dark:text-[#D3F881]">
            Loading verified market records...
          </div>
        ) : rates.length === 0 ? (
          <div className="p-8 text-center space-y-2 border border-dashed border-[#096B50]/20 rounded-2xl">
            <p className="font-bold text-sm">No verified market arrivals match these filters yet.</p>
            <p className="text-xs text-gray-500">Try clearing the district or commodity filter above to inspect all available mandis.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[#096B50]/15 text-[#4A6B5D] dark:text-emerald-200 uppercase text-xs">
                  <th className="py-3 pr-3">Commodity / Variety</th>
                  <th className="py-3 pr-3">Market / District</th>
                  <th className="py-3 pr-3">Min (₹/q)</th>
                  <th className="py-3 pr-3">Max (₹/q)</th>
                  <th className="py-3 pr-3">Modal (₹/q)</th>
                  <th className="py-3">Arrival Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#096B50]/10">
                {rates.map((r, i) => (
                  <tr key={`${r.market}-${r.commodity}-${r.variety}-${i}`} className="hover:bg-[#F7F9F4]/60 dark:hover:bg-[#103D32]/40">
                    <td className="py-3 pr-3 font-bold">
                      {r.commodity}
                      <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">
                        {[r.variety, r.grade].filter(Boolean).join(' • ') || 'Standard FAQ'}
                      </span>
                    </td>
                    <td className="py-3 pr-3">
                      {r.market}
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        {r.district}, {r.state}
                      </span>
                    </td>
                    <td className="py-3 pr-3">₹{Number(r.min_price || 0).toLocaleString('en-IN')}</td>
                    <td className="py-3 pr-3">₹{Number(r.max_price || 0).toLocaleString('en-IN')}</td>
                    <td className="py-3 pr-3 font-black text-[#096B50] dark:text-[#D3F881]">
                      ₹{Number(r.modal_price || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 text-xs">{r.arrival_date || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 border border-[#096B50]/15 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-black flex items-center gap-2">
            <Calculator size={18} className="text-[#096B50] dark:text-[#D3F881]" /> Estimate Net Mandi Realization After Freight
          </h2>
          <p className="text-xs text-gray-600 dark:text-gray-300">
            Account for round-trip transport distance, loading fees, and APMC commission before choosing a mandi.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={buildLocalizedPath(lang, '/farm-calculators')} className="px-4 py-2.5 rounded-xl bg-[#096B50] text-white text-xs font-bold inline-flex items-center gap-1.5">
            Transport Calculator <ArrowRight size={14} />
          </Link>
          <Link to="/prices" className="px-4 py-2.5 rounded-xl border border-[#096B50]/25 text-xs font-bold">
            Open Full Forecast Workspace
          </Link>
        </div>
      </section>
    </PublicPageLayout>
  );
};

export default PublicMandiPrices;
