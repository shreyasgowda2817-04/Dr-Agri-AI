import { useRef, useState } from 'react';
import api from '../../services/api';
import { translate } from './actions';

const button = 'min-h-11 rounded-xl border border-emerald-700/30 px-3 py-2 text-sm font-semibold disabled:opacity-50';
const field = 'w-full rounded-lg bg-white dark:bg-slate-900 border border-slate-400 p-2 min-h-11';
const focuses = [
  ['general', 'General crop care|ಸಾಮಾನ್ಯ ಬೆಳೆ ಆರೈಕೆ|सामान्य फसल देखभाल'],
  ['crop_health', 'Crop health checks|ಬೆಳೆ ಆರೋಗ್ಯ ಪರಿಶೀಲನೆ|फसल स्वास्थ्य जाँच'],
  ['water_review', 'Moisture and drainage|ತೇವಾಂಶ ಮತ್ತು ನೀರು ಹರಿಯುವಿಕೆ|नमी और जल निकासी'],
  ['market_review', 'Market price review|ಮಾರುಕಟ್ಟೆ ಬೆಲೆ ಪರಿಶೀಲನೆ|मंडी भाव की समीक्षा'],
];

export default function MitraMemory({ language, enabledForChat, onUse, onClear, onDraft, draftDisabled }) {
  const lang = translate(language || 'en');
  const [data, setData] = useState(null);
  const [crop, setCrop] = useState('');
  const [focus, setFocus] = useState('general');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const lock = useRef(false);

  function start() {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setMessage('');
    return true;
  }
  function end() { lock.current = false; setBusy(false); }
  async function load() {
    if (!start()) return;
    try {
      const { data: next } = await api.get('/chat/memory');
      setData(next);
      setCrop(next.crop_id || '');
      setFocus(next.focus || 'general');
      setConsent(false);
      if (!next.enabled) onUse(false);
    } catch {
      setData(null);
      onUse(false);
      setMessage(lang('Memory unavailable. Try again.|ಮಾಹಿತಿ ಲಭ್ಯವಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.|मेमोरी उपलब्ध नहीं है। फिर कोशिश करें।'));
    } finally { end(); }
  }
  async function save(e) {
    e.preventDefault();
    if (!consent || !crop || !start()) return;
    try {
      const { data: saved } = await api.put('/chat/memory', { crop_id: crop, focus, consent: true });
      if (!saved.enabled) throw Error('not saved');
      setData(current => ({...current, ...saved}));
      onUse(true);
      setMessage(lang('Saved and enabled for this chat.|ಉಳಿಸಲಾಗಿದೆ. ಈ ಚಾಟ್‌ಗೆ ಸಕ್ರಿಯವಾಗಿದೆ.|सहेजा गया और इस चैट के लिए चालू है।'));
      setConsent(false);
    } catch {
      onUse(false);
      setMessage(lang('Could not confirm the save. Refresh before trying again.|ಉಳಿಸುವಿಕೆ ಖಚಿತವಾಗಿಲ್ಲ. ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ.|सहेजना पुष्ट नहीं हुआ। फिर जाँचें।'));
    } finally { end(); }
  }
  async function forget() {
    if (!start()) return;
    // Stop using local memory immediately even if the network delete fails.
    onUse(false);
    onClear?.();
    try {
      const { data: removed } = await api.delete('/chat/memory');
      if (!removed.deleted) throw Error('not deleted');
      setData(current => ({...current, enabled: false, crop_id: null, focus: 'general'}));
      setCrop('');
      setFocus('general');
      setConsent(false);
      setMessage(lang('Saved preferences erased. Calendar tasks remain.|ಉಳಿಸಿದ ಆಯ್ಕೆಗಳನ್ನು ಅಳಿಸಲಾಗಿದೆ. ಕ್ಯಾಲೆಂಡರ್ ಕೆಲಸ ಉಳಿದಿವೆ.|सहेजी पसंद मिटा दी गई है। कैलेंडर काम बने रहेंगे।'));
    } catch {
      setMessage(lang('Memory is off in this chat, but server deletion was not confirmed. Refresh and retry.|ಈ ಚಾಟ್‌ನಲ್ಲಿ ಮೆಮೊರಿ ಆಫ್. ಸರ್ವರ್ ಅಳಿಸುವಿಕೆ ಖಚಿತವಾಗಿಲ್ಲ.|इस चैट में मेमोरी बंद है, लेकिन सर्वर से मिटाना पुष्ट नहीं हुआ।'));
    } finally { end(); }
  }
  const currentCrop = data?.crops?.some(c => c.id === data.crop_id);
  return (
    <section className="border rounded-xl p-3 space-y-3 min-w-0" aria-label={lang('Personal memory|ವೈಯಕ್ತಿಕ ನೆನಪು|व्यक्तिगत मेमोरी')}>
      <h3 className="font-bold">{lang('Personal memory|ವೈಯಕ್ತಿಕ ನೆನಪು|व्यक्तिगत मेमोरी')}</h3>
      <p className="text-sm">{lang('Choose a crop and focus. Mitra saves only these preferences on your Dr Agri AI account, not your conversations. Personalized answers stay local to Dr Agri AI.|ಬೆಳೆ ಮತ್ತು ಆದ್ಯತೆ ಆಯ್ಕೆ ಮಾಡಿ. ಮಿತ್ರ ಈ ಆಯ್ಕೆಗಳನ್ನು ಮಾತ್ರ ಖಾತೆಯಲ್ಲಿ ಉಳಿಸುತ್ತದೆ; ಚಾಟ್ ಅಲ್ಲ. ವೈಯಕ್ತಿಕ ಉತ್ತರಗಳು Dr Agri AI ಯಲ್ಲೇ ಇರುತ್ತವೆ.|फसल और प्राथमिकता चुनें। मित्रा केवल ये पसंद खाते में सहेजता है, बातचीत नहीं। व्यक्तिगत उत्तर Dr Agri AI तक सीमित रहते हैं।')}</p>
      {!data ? <button type="button" className={button} onClick={load} disabled={busy}>
        {lang('Manage saved preferences|ಉಳಿಸಿದ ಆಯ್ಕೆ ನಿರ್ವಹಿಸಿ|सहेजी पसंद प्रबंधित करें')}
      </button> : <>
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-sm font-semibold">{data.enabled ? lang('Memory saved|ನೆನಪು ಉಳಿಸಲಾಗಿದೆ|मेमोरी सहेजी गई') : lang('Memory off|ನೆನಪು ಆಫ್|मेमोरी बंद')}</span>
          <button type="button" className={button} disabled={busy} onClick={load}>{lang('Refresh|ಮತ್ತೆ ನೋಡಿ|रीफ्रेश')}</button>
        </div>
        <form className="space-y-3" onSubmit={save}>
          <label className="block text-sm">{lang('Focus crop|ಆದ್ಯತೆಯ ಬೆಳೆ|मुख्य फसल')}
            <select className={field} value={crop} onChange={e => setCrop(e.target.value)} disabled={busy} required>
              <option value="">{lang('Choose your crop|ಬೆಳೆ ಆಯ್ಕೆ ಮಾಡಿ|फसल चुनें')}</option>
              {(data.crops || []).map(c => <option key={c.id} value={c.id}>{c.crop_name || c.id} {c.crop_stage ? '· ' + c.crop_stage : ''}</option>)}
            </select>
          </label>
          <label className="block text-sm">{lang('What matters most?|ಯಾವುದು ಮುಖ್ಯ?|सबसे ज़रूरी क्या है?')}
            <select className={field} value={focus} onChange={e => setFocus(e.target.value)} disabled={busy}>
              {focuses.map(([value, title]) => <option key={value} value={value}>{lang(title)}</option>)}
            </select>
          </label>
          <label className="flex gap-2 items-start text-sm">
            <input className="size-5 shrink-0 accent-emerald-700" type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} disabled={busy}/>
            {lang('I allow Mitra to save these preferences and read this crop for personalized plans.|ಈ ಆಯ್ಕೆ ಉಳಿಸಲು ಮತ್ತು ಯೋಜನೆಗೆ ಬೆಳೆ ವಿವರ ಬಳಸಲು ಅನುಮತಿ ನೀಡುತ್ತೇನೆ.|मैं मित्रा को ये पसंद सहेजने और योजना के लिए फसल का रिकॉर्ड पढ़ने की अनुमति देता हूँ।')}
          </label>
          <button type="submit" className={button + ' w-full'} disabled={!consent || !crop || busy}>
            {lang('Save and use in this chat|ಉಳಿಸಿ ಈ ಚಾಟ್‌ನಲ್ಲಿ ಬಳಸಿ|सहेजें और इस चैट में उपयोग करें')}
          </button>
        </form>
        {data.enabled && <>
          <label className="flex gap-2 items-center text-sm">
            <input type="checkbox" className="size-5 accent-emerald-700" checked={enabledForChat} onChange={e => onUse(e.target.checked)} disabled={busy || !currentCrop} />
            {lang('Use saved preferences in this chat|ಈ ಚಾಟ್‌ನಲ್ಲಿ ಉಳಿಸಿದ ಆಯ್ಕೆ ಬಳಸಿ|इस चैट में सहेजी पसंद उपयोग करें')}
          </label>
          {enabledForChat && currentCrop && <button type="button" className={button + ' w-full bg-emerald-700 text-white'} disabled={busy || draftDisabled} onClick={() => onDraft(lang('My crop plan|ನನ್ನ ಬೆಳೆ ಯೋಜನೆ|मेरी फसल की योजना'))}>
            {lang('Prepare a crop plan|ಬೆಳೆ ಯೋಜನೆ ಸಿದ್ಧಪಡಿಸಿ|फसल योजना तैयार करें')}
          </button>}
          <button type="button" className={button + ' text-red-700 dark:text-red-300'} disabled={busy} onClick={forget}>
            {lang('Forget saved preferences|ಉಳಿಸಿದ ಆಯ್ಕೆ ಅಳಿಸಿ|सहेजी पसंद मिटाएँ')}
          </button>
        </>}
      </>}
      {message && <p role="status" className="text-sm break-words">{message}</p>}
    </section>
  );
}
