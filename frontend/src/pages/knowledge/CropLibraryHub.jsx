import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Search, ArrowRight, ShieldCheck, Calendar, Sprout } from 'lucide-react';
import PublicPageLayout from '../../components/layout/PublicPageLayout.jsx';
import SEO from '../../seo/SEO.jsx';
import { getRouteMetadata } from '../../seo/routeMetadata.js';
import { buildWebPageSchema, buildBreadcrumbSchema } from '../../seo/structuredData.js';
import { SEO_SITE_URL } from '../../seo/seoConfig.js';
import { buildLocalizedPath } from '../../seo/canonical.js';
import { normalizeAppUiLang } from '../../utils/languageUtils.js';
import { getPublishedCropLibraryArticles } from '../../data/cropLibraryData.js';
import api from '../../services/api';

const CropLibraryHub = ({ forcedLang = 'en' }) => {
  const lang = normalizeAppUiLang(forcedLang);
  const [query, setQuery] = useState('');
  const [selectedCrop, setSelectedCrop] = useState('All');
  const [cmsGuides, setCmsGuides] = useState([]);

  useEffect(() => {
    let active = true;
    api
      ?.get?.('/cms/articles')
      .then((res) => {
        if (!active || !Array.isArray(res?.data)) return;
        const guides = res.data.filter(
          (a) =>
            a &&
            a.is_published &&
            a.slug &&
            a.indexing_status !== 'noindex' &&
            (a.article_type === 'Guide' || a.article_type === 'Blog')
        );
        setCmsGuides(guides);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const staticArticles = getPublishedCropLibraryArticles();
  const cropFilters = useMemo(() => {
    const unique = new Set(staticArticles.map((a) => a.cropKey));
    return ['All', ...Array.from(unique)];
  }, [staticArticles]);

  const filteredStatic = useMemo(() => {
    const q = query.trim().toLowerCase();
    return staticArticles.filter((a) => {
      if (selectedCrop !== 'All' && a.cropKey !== selectedCrop) return false;
      if (!q) return true;
      return (
        a.diseaseName[lang]?.toLowerCase().includes(q) ||
        a.diseaseName.en.toLowerCase().includes(q) ||
        a.cropName[lang]?.toLowerCase().includes(q) ||
        a.cropName.en.toLowerCase().includes(q) ||
        a.localNames.toLowerCase().includes(q) ||
        a.pathogenOrCause.toLowerCase().includes(q)
      );
    });
  }, [staticArticles, selectedCrop, query, lang]);

  const meta = getRouteMetadata('crop-library', lang);
  const path = buildLocalizedPath(lang, '/crop-library');
  const breadcrumbs = [
    { name: lang === 'kn' ? 'ಮುಖಪುಟ' : lang === 'hi' ? 'होम' : 'Home', url: `/${lang}` },
    { name: lang === 'kn' ? 'ಬೆಳೆ ಜ್ಞಾನ ಕೇಂದ್ರ' : lang === 'hi' ? 'फसल ज्ञान केंद्र' : 'Crop Library', url: path },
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
    <PublicPageLayout lang={lang} breadcrumbs={breadcrumbs} preserveAuthTarget="/scan">
      <SEO
        title={meta.title}
        description={meta.description}
        pathname={path}
        lang={lang}
        ogImage={meta.ogImage}
        jsonLd={schemas}
      />

      <section className="space-y-1.5 min-w-0">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#047857] dark:text-[#D3F881] text-xs font-bold">
          <BookOpen size={13} /> ICAR, UAS Bengaluru, UAS Dharwad, TNAU &amp; IRRI Grounded
        </span>
        <h1 className="text-[20px] sm:text-2xl font-bold text-[#103D32] dark:text-white tracking-tight leading-tight">{meta.h1}</h1>
        <p className="text-sm text-gray-600 dark:text-emerald-100/85 max-w-3xl leading-snug">{meta.description}</p>
      </section>

      <section className="bg-white dark:bg-[#0F2920] rounded-2xl p-3.5 sm:p-4 border border-[#096B50]/15 flex flex-col md:flex-row gap-3 md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#096B50]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              lang === 'kn'
                ? 'ಬೆಳೆ ಅಥವಾ ರೋಗ ಹುಡುಕಿ (ಉದಾ: ಟೊಮೆಟೊ, ರಾಗಿ, ಬೆಂಕಿ ರೋಗ)...'
                : lang === 'hi'
                  ? 'फसल या रोग खोजें (जैसे टमाटर, धान, रागी)...'
                  : 'Search crop or symptom (e.g., tomato leaf curl, benki roga, paddy blast)...'
            }
            className="w-full pl-10 pr-4 py-2.5 rounded-2xl border border-[#096B50]/20 bg-[#F7F9F4] dark:bg-[#071A14] text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#096B50]"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {cropFilters.map((crop) => (
            <button
              key={crop}
              type="button"
              onClick={() => setSelectedCrop(crop)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                selectedCrop === crop
                  ? 'bg-[#096B50] text-white'
                  : 'bg-[#F7F9F4] dark:bg-[#103D32] text-[#103D32] dark:text-emerald-100 border border-[#096B50]/15'
              }`}
            >
              {crop}
            </button>
          ))}
        </div>
      </section>

      <section className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredStatic.map((art) => (
          <Link
            key={art.slug}
            to={buildLocalizedPath(lang, `/crop-library/${art.slug}`)}
            className="group bg-white dark:bg-[#0F2920] rounded-3xl p-5 border border-[#096B50]/15 hover:border-[#096B50] transition flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="px-2.5 py-0.5 rounded-full bg-[#096B50]/10 dark:bg-[#D3F881]/15 text-[#096B50] dark:text-[#D3F881]">
                  {art.cropName[lang] || art.cropName.en}
                </span>
                <span className="inline-flex items-center gap-1 text-gray-500 dark:text-gray-400">
                  <Calendar size={12} /> {art.updatedAt}
                </span>
              </div>
              <h2 className="text-lg font-black text-[#103D32] dark:text-white group-hover:text-[#096B50] dark:group-hover:text-[#D3F881] transition">
                {art.diseaseName[lang] || art.diseaseName.en}
              </h2>
              <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed line-clamp-3">
                {art.metaDescription[lang] || art.metaDescription.en}
              </p>
              <p className="text-xs font-semibold text-[#4A6B5D] dark:text-emerald-300">
                {art.pathogenOrCause}
              </p>
            </div>
            <div className="pt-3 border-t border-[#096B50]/10 flex items-center justify-between text-xs font-bold text-[#096B50] dark:text-[#D3F881]">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck size={14} /> {art.references.length} Institutional Sources
              </span>
              <span className="inline-flex items-center gap-1">
                Read Guide <ArrowRight size={14} />
              </span>
            </div>
          </Link>
        ))}
      </section>

      {cmsGuides.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl font-black flex items-center gap-2">
            <Sprout size={20} className="text-[#096B50] dark:text-[#D3F881]" /> Published CMS Agronomy Bulletins
          </h2>
          <div className="grid md:grid-cols-2 gap-4">
            {cmsGuides.map((g) => (
              <Link
                key={g.id || g.slug}
                to={buildLocalizedPath(lang, `/crop-library/${g.slug}`)}
                className="bg-white dark:bg-[#0F2920] rounded-2xl p-5 border border-[#096B50]/15 hover:border-[#096B50] transition space-y-2"
              >
                <span className="text-xs font-bold uppercase text-[#096B50] dark:text-[#D3F881]">
                  {g.crop_name || g.article_type}
                </span>
                <h3 className="text-base font-black">{g.title}</h3>
                <p className="text-xs text-gray-600 dark:text-gray-300 line-clamp-2">
                  {g.meta_description || String(g.content || '').slice(0, 140)}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}
    </PublicPageLayout>
  );
};

export default CropLibraryHub;
