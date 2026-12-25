import { useTranslation } from 'react-i18next';
import { AlertTriangle, RefreshCw } from 'lucide-react';

/**
 * Accessible, farmer-friendly inline alert component for authentication flows.
 * Uses soft red styling with high-contrast dark red text (>= 16px), clear warning icon,
 * optional Retry action for temporary failures, and Support Reference ID when logged.
 */
const AuthErrorAlert = ({ errorInfo, message, onRetry = null }) => {
  const { t } = useTranslation();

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
      className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/80 text-red-900 dark:text-red-100 p-4 rounded-xl mb-5 flex items-start gap-3"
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
            {requestId && (
              <span className="text-xs font-mono text-red-800/85 dark:text-red-200/85 select-all">
                {t('auth_support_ref', 'Reference ID')}: {requestId}
              </span>
            )}
            {retryable && (
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[44px] px-3.5 py-2 rounded-lg bg-red-100 hover:bg-red-200 dark:bg-red-900/60 dark:hover:bg-red-900 text-red-900 dark:text-red-100 text-sm font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw size={15} aria-hidden="true" />
                <span>{t('auth_retry', 'Try Again')}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default AuthErrorAlert;
