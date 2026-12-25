import React, { useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Globe, Menu, X } from 'lucide-react';
import { LogoIcon } from '../common/AppLogo';
import Footer from './Footer';
import ConsentBanner from '../common/ConsentBanner.jsx';
import Breadcrumbs from '../../seo/Breadcrumbs.jsx';
import { trackLanguageChanged } from '../../seo/analytics.js';
import { applyDocumentLanguage, normalizeAppUiLang } from '../../utils/languageUtils';
import { splitLocalePath, buildLocalizedPath } from '../../seo/canonical.js';

const NAV_LABELS = {
  en: [
    { label: 'Disease Scan', slug: '/crop-disease-detection' },
    { label: 'Crop Library', slug: '/crop-library' },
    { label: 'Mandi Prices', slug: '/mandi-prices' },
    { label: 'Weather', slug: '/farm-weather' },
    { label: 'Calculators', slug: '/farm-calculators' },
    { label: 'Experts', slug: '/ask-an-agronomist' },
  ],
  kn: [
    { label: 'ರೋಗ ಪತ್ತೆ', slug: '/crop-disease-detection' },
    { label: 'ಬೆಳೆ ಕೋಶ', slug: '/crop-library' },
    { label: 'ಮಂಡಿ ದರ', slug: '/mandi-prices' },
    { label: 'ಹವಾಮಾನ', slug: '/farm-weather' },
    { label: 'ಕ್ಯಾಲ್ಕುಲೇಟರ್', slug: '/farm-calculators' },
    { label: 'ತಜ್ಞರ ಸಲಹೆ', slug: '/ask-an-agronomist' },
  ],
  hi: [
    { label: 'रोग पहचान', slug: '/crop-disease-detection' },
    { label: 'फसल कोष', slug: '/crop-library' },
    { label: 'मंडी भाव', slug: '/mandi-prices' },
    { label: 'मौसम', slug: '/farm-weather' },
    { label: 'कैलकुलेटर', slug: '/farm-calculators' },
    { label: 'विशेषज्ञ सलाह', slug: '/ask-an-agronomist' },
  ],
};

/**
 * Shared public SEO layout preserving brand palette (#103D32, #096B50, #D3F881, #F7F9F4),
 * multilingual URL switcher (/en, /kn, /hi), HTML5 semantic landmarks, breadcrumbs, and mobile-visible public footer.
 */
const PublicPageLayout = ({
  lang = 'en',
  breadcrumbs = [],
  children,
  preserveAuthTarget = '/scan',
}) => {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  const activeLang = normalizeAppUiLang(lang);

  useEffect(() => {
    applyDocumentLanguage(activeLang);
    if (i18n?.language !== activeLang) {
      i18n?.changeLanguage?.(activeLang);
    }
  }, [activeLang, i18n]);

  const handleLanguageChange = (nextLang) => {
    applyDocumentLanguage(nextLang);
    i18n?.changeLanguage?.(nextLang);
    trackLanguageChanged(nextLang, 'public_nav');
    const { isLocalized, baseSlug } = splitLocalePath(location.pathname);
    if (isLocalized) {
      navigate(buildLocalizedPath(nextLang, baseSlug));
    }
  };

  const handleProtectedAction = (target = preserveAuthTarget) => {
    try {
      sessionStorage.setItem('post_auth_redirect', target);
    } catch {}
    navigate(target);
  };

  const navItems = NAV_LABELS[activeLang] || NAV_LABELS.en;
  const loginLabel = activeLang === 'kn' ? 'ಲಾಗಿನ್' : activeLang === 'hi' ? 'लॉगिन' : 'Sign In';
  const scanLabel = activeLang === 'kn' ? 'ಬೆಳೆ ಸ್ಕ್ಯಾನ್' : activeLang === 'hi' ? 'फसल स्कैन' : 'Scan Crop';

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F9F4] dark:bg-[#071A14] text-[#103D32] dark:text-[#F7F9F4] font-sans">
      <header
        className="sticky top-0 z-40 bg-white dark:bg-[#103D32] border-b border-[#096B50]/10"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 min-h-[56px] sm:min-h-[64px] py-1.5 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link to={`/${activeLang}`} className="flex items-center gap-2 group shrink-0 min-h-[44px]">
              <LogoIcon size={32} className="sm:w-10 sm:h-10" />
              <span className="font-black text-base sm:text-lg text-[#103D32] dark:text-white tracking-tight truncate">Dr Agri AI</span>
            </Link>
          </div>

          <nav aria-label="Public navigation" className="hidden lg:flex items-center gap-5 text-sm font-bold text-[#103D32]/85 dark:text-emerald-100">
            {navItems.map((item) => {
              const target = buildLocalizedPath(activeLang, item.slug);
              const isActive = location.pathname.startsWith(target);
              return (
                <Link
                  key={item.slug}
                  to={target}
                  className={`transition whitespace-nowrap ${
                    isActive
                      ? 'text-[#096B50] dark:text-[#D3F881] underline underline-offset-4'
                      : 'hover:text-[#096B50] dark:hover:text-[#D3F881]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center bg-[#F7F9F4] dark:bg-[#071A14] rounded-xl p-1 border border-[#096B50]/15" role="group" aria-label="Select language">
              {[
                { code: 'en', label: 'EN' },
                { code: 'kn', label: 'ಕನ್ನಡ' },
                { code: 'hi', label: 'हिंदी' },
              ].map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => handleLanguageChange(l.code)}
                  className={`px-2 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    activeLang === l.code
                      ? 'bg-[#096B50] text-white'
                      : 'text-[#103D32] dark:text-gray-200 hover:bg-white dark:hover:bg-[#103D32]'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => handleProtectedAction('/scan')}
              className="hidden sm:inline-flex min-h-[38px] items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white text-xs sm:text-sm font-bold transition cursor-pointer"
            >
              <span>{scanLabel}</span>
              <ArrowRight size={14} />
            </button>

            <Link
              to={`/login?next=${encodeURIComponent(preserveAuthTarget)}`}
              className="hidden md:inline-flex min-h-[38px] items-center px-3 py-2 rounded-xl border border-[#096B50]/25 text-xs font-bold text-[#096B50] dark:text-[#D3F881] hover:bg-[#096B50]/5 transition"
            >
              {loginLabel}
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle public menu"
              aria-expanded={mobileMenuOpen}
              className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-[#096B50]/20 text-[#103D32] dark:text-white cursor-pointer"
            >
              {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav aria-label="Mobile public navigation" className="lg:hidden border-t border-[#096B50]/10 bg-white dark:bg-[#103D32] px-4 py-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {navItems.map((item) => (
                <Link
                  key={item.slug}
                  to={buildLocalizedPath(activeLang, item.slug)}
                  onClick={() => setMobileMenuOpen(false)}
                  className="px-3 py-2 rounded-xl bg-[#F7F9F4] dark:bg-[#071A14] text-xs font-bold text-[#103D32] dark:text-emerald-100"
                >
                  {item.label}
                </Link>
              ))}
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleProtectedAction('/scan');
                }}
                className="flex-1 py-2.5 rounded-xl bg-[#096B50] text-white text-xs font-bold"
              >
                {scanLabel}
              </button>
              <Link
                to={`/login?next=${encodeURIComponent(preserveAuthTarget)}`}
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-[#096B50]/30 text-xs font-bold text-center"
              >
                {loginLabel}
              </Link>
            </div>
          </nav>
        )}
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-4 sm:space-y-5">
        {breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
        {children}
      </main>

      <Footer forceVisible />
      <ConsentBanner />
    </div>
  );
};

export default PublicPageLayout;
