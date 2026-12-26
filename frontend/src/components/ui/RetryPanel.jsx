import { useTranslation } from 'react-i18next';
import { RefreshCw } from 'lucide-react';

export default function RetryPanel({ retry }) {
  const { i18n } = useTranslation();
  const [message, action] = {
    kn: ['ಮಾಹಿತಿ ಲಭ್ಯವಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ.', 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ'],
    hi: ['जानकारी नहीं मिली। कनेक्शन जाँचें।', 'फिर कोशिश करें'],
  }[i18n?.language?.slice(0, 2)] || ['Could not load this information. Check your connection.', 'Try again'];
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 p-4 text-base bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100">
      <p className="flex-1 min-w-36">{message}</p>
      <button type="button" className="flex items-center gap-2 min-h-11 rounded-xl bg-emerald-800 text-white px-4 font-semibold" onClick={() => retry()}>
        <RefreshCw size={17} /> {action}
      </button>
    </div>
  );
}
