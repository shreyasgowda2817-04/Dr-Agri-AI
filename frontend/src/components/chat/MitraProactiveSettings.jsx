import { useEffect, useState } from 'react';
import api from '../../services/api';
import { translate } from './actions';

export default function MitraProactiveSettings({ language }) {
  const t = translate(language || 'en');
  const [enabled, setEnabled] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.get('/notifications/preferences', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setEnabled(data?.preferences?.mitra_proactive === true); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);
  async function change(value) {
    if (saving || enabled == null) return;
    setSaving(true); setError(false);
    try {
      const { data } = await api.put('/notifications/preferences', { mitra_proactive: value });
      if (data?.preferences?.mitra_proactive !== value) throw Error('Preference not confirmed');
      setEnabled(value);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }
  return <div className="rounded-xl border border-emerald-700/20 p-3 space-y-2">
    <label className="flex items-start gap-3 min-h-11">
      <input type="checkbox" className="size-5 shrink-0 accent-emerald-700" checked={enabled === true}
        disabled={enabled == null || saving} onChange={e => change(e.target.checked)}/>
      <span className="font-semibold">{t('Proactive farm reminders|ಕೃಷಿ ಜ್ಞಾಪನೆಗಳು|खेती के सक्रिय रिमाइंडर')}</span>
    </label>
    <p className="text-sm">{t('Receive in-app daily task summaries and verified price-watch alerts while the service is running. Background weather checks require server enablement. This is optional and does not use Gemini.|ಸೇವೆ ಚಾಲನೆಯಲ್ಲಿರುವಾಗ ದೈನಂದಿನ ಕೆಲಸದ ಸಾರಾಂಶ ಮತ್ತು ದೃಢೀಕೃತ ಬೆಲೆ ಎಚ್ಚರಿಕೆ ಪಡೆಯಿರಿ. ಲಭ್ಯವಿದ್ದಾಗ ಹವಾಮಾನ ಸೇವೆ ಬಳಸುತ್ತದೆ. Gemini ಬಳಸುವುದಿಲ್ಲ.|सेवा चालू होने पर दैनिक कार्य सारांश और सत्यापित भाव अलर्ट पाएँ। मौसम के लिए मौजूदा सेवा का उपयोग होता है। Gemini का उपयोग नहीं होता।')}</p>
    {saving && <p role="status" className="text-sm">{t('Saving…|ಉಳಿಸಲಾಗುತ್ತಿದೆ…|सहेज रहे हैं…')}</p>}
    {error && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">{t('Preference could not be confirmed. Reopen settings to retry.|ಆಯ್ಕೆ ದೃಢವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಸೆಟ್ಟಿಂಗ್ ತೆರೆಯಿರಿ.|पसंद की पुष्टि नहीं हुई। फिर सेटिंग खोलें।')}</p>}
  </div>;
}
