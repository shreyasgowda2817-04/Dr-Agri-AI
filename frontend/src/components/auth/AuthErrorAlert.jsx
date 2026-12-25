import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ChevronDown, RefreshCw } from 'lucide-react';

/**
 * Accessible, compact farmer-friendly inline alert component for authentication flows.
 * Displays calm, actionable messaging (>= 16px dark red text), an optional Retry trigger,
 * and tucks technical Reference IDs behind a collapsible "Technical details" toggle.
 */
const AuthErrorAlert = ({ errorInfo, message, onRetry = null }) => {
  const { t } = useTranslation();
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);

  const resolvedMessage =
    typeof errorInfo === 'object' && errorInfo !== null
      ? errorInfo.message
      : message || (typeof errorInfo === 'string' ? errorInfo : '');

  if (!resolvedMessage) return null;

  const retryable = Boolean(errorInfo && typeof errorInfo === 'object' && errorInfo.retryable && onRetry);
  const requestId =
    errorInfo && typeof errorInfo === 'object' && errorInfo.requestId ? errorInfo.requestId : null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/80 text-red-900 dark:text-red-100 p-3.5 sm:p-4 rounded-xl mb-5 flex items-start gap-3"
    >
      <AlertTriangle
        size={20}
        aria-hidden="true"
        className="text-red-700 dark:text-red-300 shrink-0 mt-0.5"
      />
      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-base font-medium leading-snug break-words">{resolvedMessage}</p>

        {(requestId || retryable) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            {retryable && (
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-red-100 hover:bg-red-200 dark:bg-red-900/60 dark:hover:bg-red-900 text-red-900 dark:text-red-100 text-sm font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw size={15} aria-hidden="true" />
                <span>{t('auth_retry', 'Try Again')}</span>
              </button>
            )}

            {requestId && (
              <div className="ml-auto">
                <button
                  type="button"
                  aria-expanded={showTechnicalDetails}
                  onClick={() => setShowTechnicalDetails((v) => !v)}
                  className="min-h-[32px] inline-flex items-center gap-1 text-xs font-semibold text-red-800/80 dark:text-red-200/80 hover:text-red-950 dark:hover:text-white cursor-pointer"
                >
                  <span>{t('auth_technical_details', 'Technical details')}</span>
                  <ChevronDown
                    size={14}
                    className={`transition-transform duration-150 ${showTechnicalDetails ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>
            )}
          </div>
        )}

        {requestId && showTechnicalDetails && (
          <div className="pt-1.5 border-t border-red-200/70 dark:border-red-800/50 text-xs font-mono text-red-800/90 dark:text-red-200/90 break-all select-all">
            {t('auth_support_ref', 'Reference ID')}: {requestId}
          </div>
        )}
      </div>
    </div>
  );
};

export default AuthErrorAlert;
