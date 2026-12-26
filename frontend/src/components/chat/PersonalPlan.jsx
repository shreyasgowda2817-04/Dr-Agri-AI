import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../services/api';

const button = 'min-h-11 rounded-xl px-3 py-2 font-semibold border border-emerald-700/30 disabled:opacity-50';
const date = raw => {
  const d = new Date(raw);
  return raw && Number.isFinite(d.getTime()) ? d.toLocaleString('en-IN', {timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short'}) + ' IST' : '—';
};

export default function PersonalPlan({ personal, plan, active, lang, member, close }) {
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const [reviewed, review] = useState(false);
  const lock = useRef(false);
  const expired = !plan?.expires_at || !Number.isFinite(Date.parse(plan.expires_at)) || Date.parse(plan.expires_at) <= Date.now();

  async function confirm() {
    if (!member || !active || !reviewed || expired || !plan || lock.current || answer?.complete) return;
    lock.current = true;
    setBusy(true);
    fail('');
    try {
      const {data} = await api.post('/chat/plans/' + encodeURIComponent(plan.id) + '/confirm', {confirmed: true});
      if (!Array.isArray(data?.steps)) throw Error('unknown result');
      setAnswer(data);
    } catch {
      fail(lang('Not confirmed. Check Calendar, then retry this same plan if it has not expired. If memory or crop changed, request a new preview.|ಖಚಿತವಾಗಿಲ್ಲ. ಕ್ಯಾಲೆಂಡರ್ ನೋಡಿ; ಅವಧಿ ಇದ್ದರೆ ಇದೇ ಯೋಜನೆ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.|पुष्टि नहीं हुई। कैलेंडर देखें, फिर समय बाकी हो तो इसी योजना को दोबारा आज़माएँ।'));
    } finally { lock.current = false; setBusy(false); }
  }
  if (!personal) return null;
  return (
    <section className="rounded-xl border border-emerald-700/20 bg-emerald-50/70 dark:bg-white/5 p-3 space-y-3 min-w-0 break-words">
      <div>
        <p className="text-sm opacity-80">{lang('Your saved crop|ನಿಮ್ಮ ಉಳಿಸಿದ ಬೆಳೆ|आपकी सहेजी फसल')}</p>
        <strong className="text-base">{personal.crop?.crop_name || '—'}</strong>
        <p className="text-sm">{lang('Recorded stage|ದಾಖಲಿಸಿದ ಹಂತ|दर्ज अवस्था')}: {personal.crop?.crop_stage || '—'}</p>
      </div>
      <div className="border-t border-emerald-700/20 pt-2">
        <strong>{lang('Pending calendar work|ಬಾಕಿ ಕ್ಯಾಲೆಂಡರ್ ಕೆಲಸ|बाकी कैलेंडर काम')}</strong>
        {personal.pending_tasks?.length ? personal.pending_tasks.map((t, i) => <p key={i} className="text-sm mt-1">{t.title} · {date(t.scheduled_date)}</p>) : <p className="text-sm">{lang('No pending records found for this crop.|ಈ ಬೆಳೆಗೆ ಬಾಕಿ ಕೆಲಸ ಸಿಗಲಿಲ್ಲ.|इस फसल का कोई बाकी रिकॉर्ड नहीं मिला।')}</p>}
      </div>
      {!plan && <div>
        <strong>{lang('Suggested checks|ಸೂಚಿಸಿದ ಪರಿಶೀಲನೆಗಳು|सुझाई गई जाँचें')}</strong>
        <ul className="list-disc pl-5">{(personal.ideas || []).map((idea, i) => <li key={i}>{idea}</li>)}</ul>
      </div>}
      {plan && <div className="border-t border-emerald-700/20 pt-3 space-y-2">
        <strong>{lang('Tomorrow’s plan — review before saving|ನಾಳೆಯ ಯೋಜನೆ — ಉಳಿಸುವ ಮುನ್ನ ಪರಿಶೀಲಿಸಿ|कल की योजना — सहेजने से पहले जाँचें')}</strong>
        {(plan.steps || []).map((s, i) => <div key={i} className="rounded-lg bg-white dark:bg-slate-800 border p-2">
          <p className="font-medium">{s.label}</p>
          {s.label !== s.title && <p className="text-xs opacity-80">{s.title}</p>}
          <p className="text-sm">{date(s.scheduled_date)}</p>
        </div>)}
        <p className="text-sm">{lang('These are observation tasks only, not an instruction to water, spray or apply fertilizer. Avoid overlapping existing tasks.|ಇವು ಪರಿಶೀಲನೆಗಳು ಮಾತ್ರ; ನೀರು, ಸಿಂಪಡಣೆ ಅಥವಾ ಗೊಬ್ಬರ ಸೂಚನೆ ಅಲ್ಲ.|ये केवल निरीक्षण हैं, सिंचाई, छिड़काव या खाद डालने के निर्देश नहीं।')}</p>
        {answer?.steps?.map((s, i) => <p key={i} className="text-sm">{s.title}: {s.status === 'confirmed' ? lang('Confirmed in Calendar|ಕ್ಯಾಲೆಂಡರ್‌ನಲ್ಲಿ ಖಚಿತ|कैलेंडर में पुष्ट') : s.status === 'not_attempted' ? lang('Not attempted|ಪ್ರಯತ್ನಿಸಿಲ್ಲ|प्रयास नहीं हुआ') : lang('Not confirmed|ಖಚಿತವಾಗಿಲ್ಲ|पुष्टि नहीं हुई')}</p>)}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {answer?.complete ? <p role="status" className="font-semibold text-emerald-700 dark:text-emerald-300">{lang('Both calendar tasks confirmed.|ಎರಡೂ ಕೆಲಸ ಖಚಿತವಾಗಿವೆ.|दोनों कैलेंडर काम पुष्ट हैं।')}</p> :
          member && active && !expired ? <>
            <label className="flex gap-2 items-start text-sm">
              <input type="checkbox" className="size-5 shrink-0 accent-emerald-700" checked={reviewed} onChange={e => review(e.target.checked)} disabled={busy}/>
              {lang('I reviewed the crop and both suggested tasks.|ಬೆಳೆ ಮತ್ತು ಎರಡೂ ಕೆಲಸ ಪರಿಶೀಲಿಸಿದ್ದೇನೆ.|मैंने फसल और दोनों सुझाए काम जाँच लिए हैं।')}
            </label>
            <button type="button" className={button + ' w-full bg-emerald-700 text-white'} disabled={!reviewed || busy} onClick={confirm}>
              {busy ? lang('Checking…|ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ…|जाँच जारी…') : answer || error ? lang('Retry same plan|ಇದೇ ಯೋಜನೆ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ|इसी योजना को फिर आज़माएँ') : lang('Confirm and add both tasks|ದೃಢೀಕರಿಸಿ ಎರಡೂ ಕೆಲಸ ಸೇರಿಸಿ|पुष्टि करके दोनों काम जोड़ें')}
            </button>
          </> : <p className="text-sm">{lang('Plan is no longer available for confirmation. Request a new preview.|ಯೋಜನೆ ದೃಢೀಕರಣಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ. ಹೊಸ ಯೋಜನೆ ಕೇಳಿ.|योजना पुष्टि के लिए उपलब्ध नहीं है। नई योजना माँगें।')}</p>}
      </div>}
      <Link className={button + ' inline-flex items-center'} to="/calendar" onClick={close}>{lang('Open Calendar|ಕ್ಯಾಲೆಂಡರ್ ತೆರೆಯಿರಿ|कैलेंडर खोलें')}</Link>
    </section>
  );
}
