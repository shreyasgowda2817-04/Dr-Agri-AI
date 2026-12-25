import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Sun, Moon } from 'lucide-react';
import { applyDocumentLanguage } from '../../utils/languageUtils';

/**
 * Shared accessible header bar across authentication screens:
 * - Page heading & plain subtitle
 * - EN / ಕನ್ನಡ / हिंदी language switcher (>=44px touch targets)
 * - Persistent Light / Dark theme toggle (>=44px touch target)
 */
const AuthControlsHeader = ({ title, subtitle }) => {
  const { i18n } = useTranslation();
  const [isDark, setIsDark] = useState(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    setIsDark(document.documentElement.classList.contains('dark'));
  }, []);

  const currentLang = String(i18n?.language || 'en');

  const handleLangChange = (code) => {
    applyDocumentLanguage(code);
    try {
      localStorage.setItem('selectedLanguage', code);
    } catch {}
    i18n?.changeLanguage?.(code);
  };

  const toggleTheme = () => {
    if (typeof document === 'undefined') return;
    const nextDark = !isDark;
    document.documentElement.classList.toggle('dark', nextDark);
    try {
      localStorage.setItem('theme', nextDark ? 'dark' : 'light');
    } catch {}
    setIsDark(nextDark);
  };

  return (
    <div className="space-y-2.5 mb-5">
      <div className="flex items-center justify-end gap-1.5">
        <div
          className="inline-flex bg-slate-100 dark:bg-[#071A14] border border-slate-200 dark:border-emerald-900/60 rounded-xl p-0.5"
          role="group"
          aria-label="Language"
        >
          {[
            { code: 'en', label: 'EN', aria: 'English' },
            { code: 'kn', label: 'ಕನ್ನಡ', aria: 'Kannada' },
            { code: 'hi', label: 'हिंदी', aria: 'Hindi' },
          ].map((item) => {
            const active = currentLang.startsWith(item.code);
            return (
              <button
                key={item.code}
                type="button"
                aria-label={item.aria}
                aria-pressed={active}
                onClick={() => handleLangChange(item.code)}
                className={`min-h-[44px] px-2.5 sm:px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                  active
                    ? 'bg-[#096B50] text-white shadow-2xs'
                    : 'text-slate-700 dark:text-emerald-100 hover:text-[#103D32] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-emerald-900/60 bg-slate-100 dark:bg-[#071A14] text-slate-700 dark:text-[#D3F881] hover:bg-slate-200 dark:hover:bg-[#103D32] transition cursor-pointer"
        >
          {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>

      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#103D32] dark:text-white tracking-tight leading-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="text-slate-600 dark:text-emerald-100/80 text-sm mt-1 leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
};

export default AuthControlsHeader;
