import { useTranslation } from "react-i18next";
import { Link } from 'react-router-dom';
import { Sprout, Mail, Phone, MapPin, ExternalLink } from 'lucide-react';
import { LogoIcon } from '../common/AppLogo';
import { normalizeAppUiLang } from '../../utils/languageUtils';

const Footer = ({ className = '', forceVisible = false }) => {
  const { t, i18n } = useTranslation();
  const lang = normalizeAppUiLang(i18n?.language || 'en');

  const visibilityClass = forceVisible ? 'block' : 'hidden md:block';

  return (
    <footer className={`${visibilityClass} bg-gray-900 text-gray-300 border-t border-gray-800/80 w-full min-w-0 overflow-hidden ${className}`}>
      {/* ================= MOBILE COMPACT VIEW (< sm) ================= */}
      <div className="block sm:hidden px-4 pt-4 pb-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <Link to="/" className="inline-flex items-center gap-1.5 text-white group">
              <Sprout size={18} className="text-emerald-500 group-hover:scale-105 transition-transform shrink-0" />
              <span className="text-sm font-bold tracking-tight">{t("dr_agri_ai")}</span>
            </Link>
            <p className="text-gray-400 text-xs leading-tight truncate">
              {t("empowering_farmers_w")}
            </p>
          </div>
          <a
            href="https://github.com/shreyasgowda2817-04/Dr-Agri-AI"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-800 text-xs font-bold text-emerald-300 hover:bg-emerald-700 hover:text-white transition shrink-0"
          >
            GitHub <ExternalLink size={12} />
          </a>
        </div>

        {/* 2-Column Public & Platform Links */}
        <div className="grid grid-cols-2 gap-3 pt-0.5">
          <div>
            <h4 className="text-white text-xs font-bold uppercase tracking-wider mb-1">{t("quick_links")}</h4>
            <ul className="space-y-0.5 text-xs">
              <li><Link to={`/${lang}/crop-disease-detection`} className="text-gray-400 hover:text-emerald-400 transition inline-block py-0.5">{t("ai_disease_scan")}</Link></li>
              <li><Link to={`/${lang}/crop-library`} className="text-gray-400 hover:text-emerald-400 transition inline-block py-0.5">Crop Library</Link></li>
              <li><Link to={`/${lang}/mandi-prices`} className="text-gray-400 hover:text-emerald-400 transition inline-block py-0.5">{t("commodity_prices")}</Link></li>
              <li><Link to={`/${lang}/farm-calculators`} className="text-gray-400 hover:text-emerald-400 transition inline-block py-0.5">Farm Calculators</Link></li>
              <li><Link to="/marketplace" className="text-gray-400 hover:text-emerald-400 transition inline-block py-0.5">{t("marketplace")}</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="text-white text-xs font-bold uppercase tracking-wider mb-1">{t("solutions")}</h4>
            <ul className="space-y-0.5 text-xs">
              <li><Link to="/dashboard" className="text-gray-400 hover:text-emerald-400 transition inline-block py-0.5">{t("for_farmers")}</Link></li>
              <li><Link to={`/${lang}/farm-weather`} className="text-gray-400 hover:text-emerald-400 transition inline-block py-0.5">Farm Weather</Link></li>
              <li><Link to={`/${lang}/ask-an-agronomist`} className="text-gray-400 hover:text-emerald-400 transition inline-block py-0.5">{t("call___consultation")}</Link></li>
              <li><Link to={`/${lang}/government-schemes`} className="text-gray-400 hover:text-emerald-400 transition inline-block py-0.5">{t("government_schemes")}</Link></li>
              <li><Link to="/demo" className="text-gray-400 hover:text-emerald-400 transition inline-block py-0.5">Interactive Demo</Link></li>
            </ul>
          </div>
        </div>

        <div className="pt-2 border-t border-gray-800/60 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-gray-400">
          <div className="flex items-center gap-1.5">
            <MapPin size={12} className="text-emerald-500 shrink-0" />
            <span>Bengaluru, Karnataka, India</span>
          </div>
          <a href="tel:+91900343432" className="flex items-center gap-1.5 hover:text-emerald-400 transition">
            <Phone size={12} className="text-emerald-500 shrink-0" />
            <span>+91 900 343 432</span>
          </a>
          <a href="mailto:support@dragri.ai" className="flex items-center gap-1.5 hover:text-emerald-400 transition">
            <Mail size={12} className="text-emerald-500 shrink-0" />
            <span>support@dragri.ai</span>
          </a>
        </div>

        <div className="pt-2 border-t border-gray-800/60 flex flex-col items-center gap-1 text-xs text-gray-400 text-center">
          <div className="flex flex-wrap justify-center gap-3">
            <Link to="/privacy" className="hover:text-gray-200 transition py-0.5">{t("privacy_policy")}</Link>
            <Link to="/terms" className="hover:text-gray-200 transition py-0.5">{t("terms_of_service")}</Link>
            <Link to="/schemes" className="hover:text-gray-200 transition py-0.5">{t("government_schemes")}</Link>
          </div>
          <p>&copy; {new Date().getFullYear()} Dr Agri AI · Founded by Shreyas Gowda HG</p>
        </div>
      </div>

      {/* ================= TABLET & DESKTOP VIEW (>= sm) ================= */}
      <div className="hidden sm:block max-w-7xl mx-auto px-6 lg:px-8 pt-10 lg:pt-14 pb-8 sm:pb-10">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-12 mb-8 sm:mb-10">
          {/* Brand */}
          <div className="space-y-3 lg:col-span-1">
            <Link to="/" className="inline-flex items-center gap-2.5 text-white group">
              <LogoIcon size={32} />
              <span className="text-xl font-black tracking-tight">{t("dr_agri_ai")}</span>
            </Link>
            <p className="text-gray-400 text-xs sm:text-sm leading-relaxed max-w-sm break-words">
              {t("empowering_farmers_w")}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-bold">
              <Link to="/en" className="px-2 py-1 rounded bg-gray-800 hover:bg-emerald-700 text-gray-200 transition">EN</Link>
              <Link to="/kn" className="px-2 py-1 rounded bg-gray-800 hover:bg-emerald-700 text-gray-200 transition">ಕನ್ನಡ</Link>
              <Link to="/hi" className="px-2 py-1 rounded bg-gray-800 hover:bg-emerald-700 text-gray-200 transition">हिंदी</Link>
              <a
                href="https://github.com/shreyasgowda2817-04/Dr-Agri-AI"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-gray-800 hover:bg-emerald-700 text-emerald-300 transition"
              >
                GitHub <ExternalLink size={12} />
              </a>
            </div>
          </div>

          {/* Public SEO Resources */}
          <div>
            <h3 className="text-white text-xs sm:text-sm font-bold uppercase tracking-wider mb-3">{t("quick_links")}</h3>
            <ul className="space-y-2 text-xs sm:text-sm">
              <li><Link to={`/${lang}/crop-disease-detection`} className="hover:text-emerald-400 transition inline-block">{t("ai_disease_scan")}</Link></li>
              <li><Link to={`/${lang}/crop-library`} className="hover:text-emerald-400 transition inline-block">Crop Disease Library</Link></li>
              <li><Link to={`/${lang}/mandi-prices`} className="hover:text-emerald-400 transition inline-block">{t("commodity_prices")}</Link></li>
              <li><Link to={`/${lang}/farm-calculators`} className="hover:text-emerald-400 transition inline-block">Farm Calculators</Link></li>
              <li><Link to="/marketplace" className="hover:text-emerald-400 transition inline-block">{t("marketplace")}</Link></li>
            </ul>
          </div>

          {/* Solutions */}
          <div>
            <h3 className="text-white text-xs sm:text-sm font-bold uppercase tracking-wider mb-3">{t("solutions")}</h3>
            <ul className="space-y-2 text-xs sm:text-sm">
              <li><Link to="/dashboard" className="hover:text-emerald-400 transition inline-block">{t("for_farmers")}</Link></li>
              <li><Link to={`/${lang}/farm-weather`} className="hover:text-emerald-400 transition inline-block">Farm Weather Forecast</Link></li>
              <li><Link to={`/${lang}/ask-an-agronomist`} className="hover:text-emerald-400 transition inline-block">{t("call___consultation")}</Link></li>
              <li><Link to={`/${lang}/government-schemes`} className="hover:text-emerald-400 transition inline-block">{t("government_schemes")}</Link></li>
              <li><Link to={`/${lang}/farm-management`} className="hover:text-emerald-400 transition inline-block">Farm Management</Link></li>
            </ul>
          </div>

          {/* Contact */}
          <div>
            <h3 className="text-white text-xs sm:text-sm font-bold uppercase tracking-wider mb-3">{t("contact_us")}</h3>
            <ul className="space-y-2.5 text-xs sm:text-sm">
              <li className="flex items-start gap-2.5">
                <MapPin size={16} className="text-emerald-500 shrink-0 mt-0.5" />
                <span className="leading-snug break-words">Bengaluru, Karnataka, India</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Phone size={16} className="text-emerald-500 shrink-0 mt-0.5" />
                <a href="tel:+91900343432" className="hover:text-emerald-400 transition leading-snug">+91 900 343 432</a>
              </li>
              <li className="flex items-start gap-2.5">
                <Mail size={16} className="text-emerald-500 shrink-0 mt-0.5" />
                <a href="mailto:support@dragri.ai" className="hover:text-emerald-400 transition leading-snug break-all">support@dragri.ai</a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom */}
        <div className="pt-6 border-t border-gray-800/80 flex flex-col sm:flex-row justify-between items-center gap-3 sm:gap-4 text-xs sm:text-sm text-gray-400">
          <p>&copy; {new Date().getFullYear()} Dr Agri AI &middot; Founded by Shreyas Gowda HG</p>
          <div className="flex flex-wrap justify-center gap-6">
            <Link to="/privacy" className="hover:text-gray-200 transition">{t("privacy_policy")}</Link>
            <Link to="/terms" className="hover:text-gray-200 transition">{t("terms_of_service")}</Link>
            <Link to="/track" className="hover:text-gray-200 transition">{t("track_order")}</Link>
            <Link to="/demo" className="hover:text-gray-200 transition">Interactive Demo</Link>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
