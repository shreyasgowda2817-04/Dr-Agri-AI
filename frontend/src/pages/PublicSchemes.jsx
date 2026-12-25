import { useTranslation } from 'react-i18next';
import { useState, useEffect } from 'react';
import { FileText, Calendar, ArrowRight, ExternalLink, Landmark, ShieldCheck } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import PublicPageLayout from '../components/layout/PublicPageLayout.jsx';
import SEO from '../seo/SEO.jsx';
import { getRouteMetadata } from '../seo/routeMetadata.js';
import { buildWebPageSchema, buildBreadcrumbSchema } from '../seo/structuredData.js';
import { SEO_SITE_URL } from '../seo/seoConfig.js';
import { buildLocalizedPath } from '../seo/canonical.js';
import { normalizeAppUiLang } from '../utils/languageUtils.js';
import api from '../services/api';

const PublicSchemes = ({ forcedLang = null }) => {
  const { t, i18n } = useTranslation();
  const lang = normalizeAppUiLang(forcedLang || i18n?.language || 'en');

  const [schemes, setSchemes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [expanded, setExpanded] = useState({});
  const [eligibilityModal, setEligibilityModal] = useState(null);
  const [acreageInput, setAcreageInput] = useState('2');
  const [stateInput, setStateInput] = useState('Karnataka');
  const [eligibilityResult, setEligibilityResult] = useState(null);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [stateFilter, setStateFilter] = useState('All');

  const fetchSchemes = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cmsRes, schemeRes] = await Promise.allSettled([
        api.get('/cms/articles'),
        api.get('/schemes/'),
      ]);

      const combined = [];
      const seenTitles = new Set();

      if (cmsRes.status === 'fulfilled' && Array.isArray(cmsRes.value?.data)) {
        cmsRes.value.data
          .filter((a) => a && a.article_type === 'Scheme' && a.is_published !== false)
          .forEach((a) => {
            const key = String(a.title || '').trim().toLowerCase();
            if (!seenTitles.has(key)) {
              seenTitles.add(key);
              combined.push(a);
            }
          });
      }

      if (schemeRes.status === 'fulfilled' && Array.isArray(schemeRes.value?.data)) {
        schemeRes.value.data
          .filter((s) => s && s.is_approved !== false && s.is_active !== false)
          .forEach((s) => {
            const key = String(s.title || '').trim().toLowerCase();
            if (!seenTitles.has(key)) {
              seenTitles.add(key);
              const localizedBody =
                (lang === 'kn' && s.kannada_summary) ||
                (lang === 'hi' && s.hindi_summary) ||
                s.description ||
                '';
              combined.push({
                id: s.id,
                scheme_code: s.scheme_code,
                title: s.title,
                category: s.category || 'Government Scheme',
                official_source: s.official_source,
                last_verified_at: s.last_verified_at,
                content: `${localizedBody}\n\n**Eligibility:** ${s.eligibility || 'Refer official portal'}`,
                eligibility: s.eligibility,
                apply_link: s.apply_link,
                state: s.state || 'All India',
                max_land_area_acres: s.max_land_area_acres,
                tags: [s.state || 'All India', s.category || 'Scheme'].filter(Boolean),
                created_at: s.last_verified_at || s.created_at || '2026-12-24',
              });
            }
          });
      }

      if (cmsRes.status === 'rejected' && schemeRes.status === 'rejected') {
        setErrorMsg('Government scheme directory could not be loaded right now. Please try again.');
      }

      setSchemes(combined);
    } catch {
      setErrorMsg('Government scheme directory could not be loaded right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSchemes();
  }, []);

  const toggleExpand = (id) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const categories = ['All', ...new Set(schemes.map((s) => s.category || 'Scheme').filter(Boolean))];
  const states = ['All', ...new Set(schemes.map((s) => s.state || 'All India').filter(Boolean))];
  const filteredSchemes = schemes.filter((s) => {
    const catOk = categoryFilter === 'All' || (s.category || 'Scheme') === categoryFilter;
    const stateOk = stateFilter === 'All' || (s.state || 'All India') === stateFilter;
    return catOk && stateOk;
  });

  const meta = getRouteMetadata('government-schemes', lang);
  const path = forcedLang ? buildLocalizedPath(lang, '/government-schemes') : '/schemes';
  const breadcrumbs = [
    { name: lang === 'kn' ? 'ಮುಖಪುಟ' : lang === 'hi' ? 'होम' : 'Home', url: forcedLang ? `/${lang}` : '/' },
    { name: lang === 'kn' ? 'ಸರ್ಕಾರಿ ಯೋಜನೆಗಳು' : lang === 'hi' ? 'सरकारी योजनाएं' : 'Government Schemes', url: path },
  ];

  const schemas = [
    buildWebPageSchema({
      title: meta.title,
      description: meta.description,
      url: `${SEO_SITE_URL}${path}`,
      lang,
      image: meta.ogImage,
      dateModified: '2026-12-20',
    }),
    buildBreadcrumbSchema(breadcrumbs),
  ];

  return (
    <PublicPageLayout lang={lang} breadcrumbs={breadcrumbs} preserveAuthTarget="/dashboard">
      <SEO
        title={meta.title}
        description={meta.description}
        pathname={path}
        lang={lang}
        ogImage={meta.ogImage}
        xDefaultPath="/en/government-schemes"
        jsonLd={schemas}
      />

      <section className="space-y-1.5 min-w-0">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#047857] dark:text-[#D3F881] text-xs font-bold">
          <Landmark size={13} /> Official Farmer Assistance &amp; Subsidies
        </span>
        <h1 className="text-[20px] sm:text-2xl font-bold text-[#103D32] dark:text-white tracking-tight leading-tight">{meta.h1}</h1>
        <p className="text-sm text-gray-600 dark:text-emerald-100/85 max-w-3xl leading-snug">{meta.description}</p>
      </section>

      {!loading && schemes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5 bg-white dark:bg-[#0F2920] p-3 rounded-2xl border border-[#096B50]/15">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-xs font-bold"
          >
            {categories.map((c) => <option key={c} value={c}>{c === 'All' ? 'All Categories' : c}</option>)}
          </select>
          <select
            aria-label="Filter by region"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-xs font-bold"
          >
            {states.map((st) => <option key={st} value={st}>{st === 'All' ? 'All Regions' : st}</option>)}
          </select>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center p-12">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#096B50]" />
        </div>
      ) : errorMsg ? (
        <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-8 border border-amber-300 dark:border-amber-700 text-center space-y-3">
          <p className="text-sm font-bold text-amber-800 dark:text-amber-200">{errorMsg}</p>
          <button
            type="button"
            onClick={fetchSchemes}
            className="px-5 py-2.5 rounded-2xl bg-[#096B50] text-white text-xs font-bold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : filteredSchemes.length === 0 ? (
        <div className="text-center bg-white dark:bg-[#0F2920] rounded-3xl p-12 border border-[#096B50]/15">
          <FileText size={44} className="mx-auto text-gray-300 dark:text-gray-600 mb-3" />
          <h2 className="text-xl font-black mb-1">{t('No Active Schemes')}</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Published government schemes from the CMS or Ministry catalog appear here automatically.</p>
        </div>
      ) : (
        <div className="grid gap-6">
          {filteredSchemes.map((scheme) => (
            <article
              key={scheme.id || scheme.title}
              className="bg-white dark:bg-[#0F2920] rounded-3xl overflow-hidden border border-[#096B50]/15 flex flex-col md:flex-row"
            >
              <div className="w-full md:w-1/3 h-44 md:h-auto bg-[#F7F9F4] dark:bg-[#103D32] relative flex items-center justify-center">
                {scheme.image_url ? (
                  <img
                    src={scheme.image_url}
                    alt={scheme.alt_text || scheme.title}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <Landmark size={36} className="text-[#096B50]/40 dark:text-[#D3F881]/40" />
                )}
                <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                  {scheme.tags?.map((tag) => (
                    <span key={tag} className="bg-white/90 text-[#103D32] text-xs font-bold px-2 py-0.5 rounded-md shadow-xs uppercase">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>

              <div className="w-full md:w-2/3 p-6 flex flex-col justify-between space-y-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400 font-semibold mb-2">
                    <span className="inline-flex items-center gap-1">
                      <Calendar size={13} />
                      <span>{scheme.created_at ? new Date(scheme.created_at).toLocaleDateString('en-IN') : 'Active'}</span>
                    </span>
                    {scheme.last_verified_at && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-bold">
                        <ShieldCheck size={12} /> Verified {scheme.last_verified_at}
                      </span>
                    )}
                    {scheme.official_source && (
                      <span className="text-gray-500 dark:text-gray-400">• {scheme.official_source}</span>
                    )}
                  </div>
                  <h2 className="text-xl font-black text-[#103D32] dark:text-white mb-2">{scheme.title}</h2>
                  <div className="prose prose-sm dark:prose-invert text-gray-700 dark:text-gray-300 line-clamp-3">
                    <ReactMarkdown>{scheme.content}</ReactMarkdown>
                  </div>
                </div>

                <div className="pt-4 border-t border-gray-100 dark:border-gray-800 flex flex-wrap justify-between items-center gap-3">
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => toggleExpand(scheme.id)}
                      className="text-[#096B50] dark:text-[#D3F881] font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>{expanded[scheme.id] ? 'Hide Details' : 'Read Full Details'}</span>
                      <ArrowRight size={15} />
                    </button>
                    {scheme.apply_link && (
                      <a
                        href={scheme.apply_link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#096B50] dark:text-[#D3F881] underline"
                      >
                        Official Portal <ExternalLink size={13} />
                      </a>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEligibilityModal(scheme);
                      setEligibilityResult(null);
                    }}
                    className="bg-[#096B50]/10 dark:bg-[#D3F881]/15 text-[#096B50] dark:text-[#D3F881] px-4 py-2 rounded-xl text-xs font-bold border border-[#096B50]/20 hover:bg-[#096B50]/20 transition cursor-pointer"
                  >
                    Check Eligibility
                  </button>
                </div>

                {expanded[scheme.id] && (
                  <div className="pt-4 border-t border-dashed border-gray-200 dark:border-gray-700">
                    <div className="prose prose-sm dark:prose-invert max-w-none text-gray-700 dark:text-gray-300">
                      <ReactMarkdown>{scheme.content}</ReactMarkdown>
                    </div>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {eligibilityModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F2920] rounded-3xl max-w-md w-full p-6 border border-[#096B50]/20 shadow-2xl space-y-4">
            <h3 className="text-xl font-black">{eligibilityModal.title}</h3>
            <p className="text-xs text-gray-500 dark:text-gray-300">Quickly screen land-size &amp; state conditions before visiting the official government portal.</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">Land (Acres)</label>
                <input
                  type="number"
                  min="0.1"
                  step="0.5"
                  value={acreageInput}
                  onChange={(e) => setAcreageInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">State</label>
                <input
                  type="text"
                  value={stateInput}
                  onChange={(e) => setStateInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-sm font-semibold"
                />
              </div>
            </div>
            {eligibilityResult && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                {eligibilityResult}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEligibilityModal(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const maxAcres = eligibilityModal.max_land_area_acres;
                  const stateRule = eligibilityModal.state;
                  const landVal = Number(acreageInput) || 0;
                  const stateMismatch = stateRule && stateRule !== 'All India' && stateRule.toLowerCase() !== stateInput.trim().toLowerCase();
                  const acreExceeded = maxAcres && landVal > maxAcres;
                  if (stateMismatch || acreExceeded) {
                    setEligibilityResult(
                      `Note: This scheme lists State=${stateRule || 'All'} and max land=${maxAcres || 'No limit'} acres. Verify rules on the official portal.`
                    );
                  } else {
                    setEligibilityResult(
                      `Preliminary check matches (${stateInput}, ${acreageInput} acres). Confirm Aadhaar & official portal guidelines before applying.`
                    );
                  }
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#096B50] text-white cursor-pointer"
              >
                Verify Criteria
              </button>
            </div>
          </div>
        </div>
      )}
    </PublicPageLayout>
  );
};

export default PublicSchemes;
