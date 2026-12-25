import React, { useState, useEffect } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  Camera,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Share2,
  BookOpen,
  Calendar,
  ArrowLeft,
  ShieldCheck,
  CloudRain,
  Stethoscope,
} from 'lucide-react';
import PublicPageLayout from '../../components/layout/PublicPageLayout.jsx';
import SEO from '../../seo/SEO.jsx';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildFAQSchema,
} from '../../seo/structuredData.js';
import { SEO_SITE_URL } from '../../seo/seoConfig.js';
import { buildLocalizedPath } from '../../seo/canonical.js';
import { trackShareClick } from '../../seo/analytics.js';
import { normalizeAppUiLang } from '../../utils/languageUtils.js';
import { findCropArticleBySlug } from '../../data/cropLibraryData.js';
import api from '../../services/api';

const CropArticlePage = ({ forcedLang = 'en' }) => {
  const { slug } = useParams();
  const navigate = useNavigate();
  const lang = normalizeAppUiLang(forcedLang);

  const staticArticle = findCropArticleBySlug(slug);
  const [cmsArticle, setCmsArticle] = useState(null);
  const [loadingCms, setLoadingCms] = useState(!staticArticle);
  const [shareNote, setShareNote] = useState('');

  useEffect(() => {
    if (staticArticle) {
      setLoadingCms(false);
      return;
    }
    let active = true;
    setLoadingCms(true);
    api
      ?.get?.(`/cms/articles/by-slug/${encodeURIComponent(slug || '')}`)
      .then((res) => {
        if (active && res?.data) setCmsArticle(res.data);
      })
      .catch(() => {
        if (active) setCmsArticle(null);
      })
      .finally(() => {
        if (active) setLoadingCms(false);
      });
    return () => {
      active = false;
    };
  }, [slug, staticArticle]);

  const handleShare = () => {
    trackShareClick('crop_library_article', slug);
    const shareUrl = `${SEO_SITE_URL}${buildLocalizedPath(lang, `/crop-library/${slug}`)}`;
    navigator?.clipboard?.writeText?.(shareUrl).then(() => {
      setShareNote('Link copied!');
      setTimeout(() => setShareNote(''), 2000);
    }).catch(() => {});
  };

  const handleScanCta = () => {
    try {
      sessionStorage.setItem('post_auth_redirect', '/scan');
    } catch {}
    navigate('/scan');
  };

  // Loading fallback while checking backend CMS slug
  if (!staticArticle && loadingCms) {
    return (
      <PublicPageLayout lang={lang} preserveAuthTarget="/scan">
        <SEO title="Loading Guide | Dr Agri AI" pathname={buildLocalizedPath(lang, `/crop-library/${slug}`)} noindex trackView={false} />
        <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-10 text-center border border-[#096B50]/15">
          <p className="text-sm font-bold text-[#096B50] dark:text-[#D3F881]">Loading crop guide...</p>
        </div>
      </PublicPageLayout>
    );
  }

  // Unverified / Draft / Nonexistent guard — MUST emit noindex
  if (!staticArticle && (!cmsArticle || !cmsArticle.is_published || cmsArticle.indexing_status === 'noindex')) {
    return (
      <PublicPageLayout lang={lang} preserveAuthTarget="/scan">
        <SEO
          title="Crop Guide Not Available | Dr Agri AI"
          description="This agricultural guide is unavailable or currently pending editorial verification."
          pathname={buildLocalizedPath(lang, `/crop-library/${slug || 'missing'}`)}
          noindex
          nofollow
          trackView={false}
        />
        <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-8 text-center border border-[#096B50]/15 space-y-4 max-w-xl mx-auto">
          <AlertTriangle size={36} className="mx-auto text-amber-600" />
          <h1 className="text-2xl font-black">Crop Guide Unavailable or Pending Verification</h1>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Unverified drafts are excluded from public indexing. Browse our verified Crop Knowledge Centre instead.
          </p>
          <Link
            to={buildLocalizedPath(lang, '/crop-library')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#096B50] text-white font-bold text-sm"
          >
            <ArrowLeft size={16} /> Back to Crop Library
          </Link>
        </div>
      </PublicPageLayout>
    );
  }

  // Map either static article OR CMS published article cleanly
  const isCms = !staticArticle && Boolean(cmsArticle);
  const path = buildLocalizedPath(lang, `/crop-library/${slug}`);
  const titleText = isCms
    ? cmsArticle.meta_title || `${cmsArticle.title} | Dr Agri AI`
    : `${staticArticle.diseaseName[lang] || staticArticle.diseaseName.en} | Dr Agri AI`;
  const headingText = isCms
    ? cmsArticle.title
    : staticArticle.diseaseName[lang] || staticArticle.diseaseName.en;
  const descText = isCms
    ? cmsArticle.meta_description || String(cmsArticle.content || '').slice(0, 155)
    : staticArticle.metaDescription[lang] || staticArticle.metaDescription.en;
  const cropLabel = isCms
    ? cmsArticle.crop_name || 'Agriculture'
    : staticArticle.cropName[lang] || staticArticle.cropName.en;
  const publishedDate = isCms
    ? (cmsArticle.published_at || cmsArticle.created_at || '2026-12-20').slice(0, 10)
    : staticArticle.publishedAt;
  const modifiedDate = isCms
    ? (cmsArticle.updated_at || '2026-12-20').slice(0, 10)
    : staticArticle.updatedAt;
  const refs = isCms
    ? (cmsArticle.reference_urls || []).map((u) => ({ title: u, url: u }))
    : staticArticle.references;
  const faqs = isCms ? [] : staticArticle.faqs[lang] || staticArticle.faqs.en;

  const breadcrumbs = [
    { name: lang === 'kn' ? 'ಮುಖಪುಟ' : lang === 'hi' ? 'होम' : 'Home', url: `/${lang}` },
    { name: lang === 'kn' ? 'ಬೆಳೆ ಕೋಶ' : lang === 'hi' ? 'फसल कोष' : 'Crop Library', url: buildLocalizedPath(lang, '/crop-library') },
    { name: headingText, url: path },
  ];

  const schemas = [
    buildArticleSchema({
      title: headingText,
      description: descText,
      url: `${SEO_SITE_URL}${path}`,
      lang,
      datePublished: publishedDate,
      dateModified: modifiedDate,
      authorName: isCms ? cmsArticle.author_name || 'Dr Agri AI Editorial Desk' : 'Dr Agri AI Agricultural Desk',
      citations: refs,
    }),
    buildBreadcrumbSchema(breadcrumbs),
    ...(faqs.length > 0 ? [buildFAQSchema(faqs)] : []),
  ];

  return (
    <PublicPageLayout lang={lang} breadcrumbs={breadcrumbs} preserveAuthTarget="/scan">
      <SEO
        title={titleText}
        description={descText}
        pathname={path}
        lang={lang}
        ogType="article"
        ogImage={`${SEO_SITE_URL}/images/og/og-disease.png`}
        jsonLd={schemas}
      />

      <article className="space-y-5">
        <div className="bg-white dark:bg-[#0F2920] border border-[#096B50]/15 rounded-2xl p-4 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="px-2.5 py-0.5 rounded-full bg-[#096B50] text-white">{cropLabel}</span>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881] border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1">
              <ShieldCheck size={12} />
              {isCms ? cmsArticle.review_status || 'Published Reference' : staticArticle.reviewStatus}
            </span>
            <span className="text-xs text-gray-500 dark:text-emerald-100/75 inline-flex items-center gap-1">
              <Calendar size={12} /> Updated: {modifiedDate}
            </span>
          </div>

          <h1 className="text-[20px] sm:text-2xl font-bold text-[#103D32] dark:text-white tracking-tight leading-tight">{headingText}</h1>
          {!isCms && (
            <p className="text-xs sm:text-sm text-[#047857] dark:text-[#D3F881] font-semibold">
              {staticArticle.localNames} &bull; {staticArticle.pathogenOrCause}
            </p>
          )}
          <p className="text-sm text-gray-600 dark:text-emerald-100/85 max-w-3xl leading-snug">{descText}</p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleScanCta}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white font-bold text-sm inline-flex items-center gap-2 transition cursor-pointer"
            >
              <Camera size={16} /> Scan Your Crop Leaf
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#096B50]/25 text-[#103D32] dark:text-white font-bold text-sm inline-flex items-center gap-2 hover:bg-[#F7F9F4] dark:hover:bg-[#103D32] transition cursor-pointer"
            >
              <Share2 size={15} /> {shareNote || 'Copy Guide Link'}
            </button>
          </div>
        </div>

        {isCms ? (
          <section className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 sm:p-8 border border-[#096B50]/15 prose dark:prose-invert max-w-none space-y-4">
            <p className="whitespace-pre-line text-sm sm:text-base leading-relaxed">{cmsArticle.content}</p>
          </section>
        ) : (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-6">
              <section className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 border border-[#096B50]/15 space-y-3">
                <h2 className="text-lg font-black flex items-center gap-2">
                  <CheckCircle2 size={18} className="text-[#096B50] dark:text-[#D3F881]" /> Common Symptoms &amp; Early Signs
                </h2>
                <ul className="space-y-2 text-sm text-gray-700 dark:text-gray-200 list-disc pl-5">
                  {(staticArticle.symptoms[lang] || staticArticle.symptoms.en).map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                <div className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50 text-xs sm:text-sm">
                  <strong className="text-[#096B50] dark:text-[#D3F881]">Early Warning Signs: </strong>
                  {staticArticle.earlySigns[lang] || staticArticle.earlySigns.en}
                </div>
              </section>

              <section className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 border border-[#096B50]/15 space-y-4">
                <h2 className="text-lg font-black flex items-center gap-2">
                  <CloudRain size={18} className="text-[#096B50] dark:text-[#D3F881]" /> Causes, Lookalikes &amp; Weather Triggers
                </h2>
                <div className="space-y-3 text-sm text-gray-700 dark:text-gray-200">
                  <p><strong>Primary Causes:</strong> {staticArticle.causes[lang] || staticArticle.causes.en}</p>
                  <p><strong>Similar-Looking Conditions:</strong> {staticArticle.lookalikes[lang] || staticArticle.lookalikes.en}</p>
                  <p><strong>Favorable Conditions:</strong> {staticArticle.environmentalFactors[lang] || staticArticle.environmentalFactors.en}</p>
                </div>
              </section>

              <section className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 border border-[#096B50]/15 space-y-3">
                <h2 className="text-lg font-black flex items-center gap-2">
                  <ShieldCheck size={18} className="text-[#096B50] dark:text-[#D3F881]" /> Verified Preventive Practices
                </h2>
                <ul className="space-y-2 text-sm text-gray-700 dark:text-gray-200 list-disc pl-5">
                  {(staticArticle.preventiveInfo[lang] || staticArticle.preventiveInfo.en).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 rounded-xl border border-amber-200 dark:border-amber-800">
                  Advisory Note: AI photo assessments provide preliminary screening only. Always confirm chemical inputs and exact rates with an authorized agronomist or local Krishi Vigyan Kendra (KVK).
                </p>
              </section>

              {faqs.length > 0 && (
                <section className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 border border-[#096B50]/15 space-y-3">
                  <h2 className="text-lg font-black">Frequently Asked Questions</h2>
                  {faqs.map((faq) => (
                    <div key={faq.question} className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50 space-y-1">
                      <h3 className="font-bold text-sm">{faq.question}</h3>
                      <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300">{faq.answer}</p>
                    </div>
                  ))}
                </section>
              )}
            </div>

            <aside className="lg:col-span-4 space-y-5">
              <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-5 border border-[#096B50]/15 space-y-3">
                <h2 className="text-sm font-black uppercase tracking-wider text-[#096B50] dark:text-[#D3F881] flex items-center gap-1.5">
                  <Camera size={16} /> How to Photograph Symptoms
                </h2>
                <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-200 leading-relaxed">
                  {staticArticle.howToPhotograph[lang] || staticArticle.howToPhotograph.en}
                </p>
              </div>

              <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-5 border border-[#096B50]/15 space-y-3">
                <h2 className="text-sm font-black uppercase tracking-wider text-[#096B50] dark:text-[#D3F881] flex items-center gap-1.5">
                  <Stethoscope size={16} /> When to Contact an Expert
                </h2>
                <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-200 leading-relaxed">
                  {staticArticle.whenToContactExpert[lang] || staticArticle.whenToContactExpert.en}
                </p>
                <Link
                  to={buildLocalizedPath(lang, '/ask-an-agronomist')}
                  className="inline-flex items-center gap-1 text-xs font-black text-[#096B50] dark:text-[#D3F881] underline"
                >
                  Book Expert Review
                </Link>
              </div>

              {refs.length > 0 && (
                <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-5 border border-[#096B50]/15 space-y-2.5">
                  <h2 className="text-sm font-black uppercase tracking-wider text-[#096B50] dark:text-[#D3F881] flex items-center gap-1.5">
                    <BookOpen size={16} /> Institutional References
                  </h2>
                  <ul className="space-y-2 text-xs">
                    {refs.map((r) => (
                      <li key={r.url}>
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#096B50] dark:text-[#D3F881] hover:underline font-semibold"
                        >
                          <span>{r.title}</span>
                          <ExternalLink size={12} />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {Array.isArray(staticArticle.relatedSlugs) && staticArticle.relatedSlugs.length > 0 && (
                <div className="bg-white dark:bg-[#0F2920] rounded-3xl p-5 border border-[#096B50]/15 space-y-2.5">
                  <h2 className="text-sm font-black uppercase tracking-wider text-[#096B50] dark:text-[#D3F881]">
                    Related Crop Guides
                  </h2>
                  <div className="flex flex-col gap-2">
                    {staticArticle.relatedSlugs.map((rs) => (
                      <Link
                        key={rs}
                        to={buildLocalizedPath(lang, `/crop-library/${rs}`)}
                        className="text-xs font-bold px-3 py-2 rounded-xl bg-[#F7F9F4] dark:bg-[#103D32] hover:text-[#096B50] dark:hover:text-[#D3F881] transition"
                      >
                        {rs.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </div>
        )}
      </article>
    </PublicPageLayout>
  );
};

export default CropArticlePage;
