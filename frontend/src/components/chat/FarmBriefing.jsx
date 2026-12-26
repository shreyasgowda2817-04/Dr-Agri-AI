import { translate } from './actions';

export const BRIEFING_QUESTIONS = [
  ['Daily farm briefing', 'ಇಂದಿನ ಕೃಷಿ ಸಾರಾಂಶ', 'आज की खेती का सारांश'],
  ['Weekly farm report', 'ವಾರದ ಕೃಷಿ ವರದಿ', 'साप्ताहिक खेती की रिपोर्ट'],
  ['My market watch', 'ನನ್ನ ಮಾರುಕಟ್ಟೆ ಎಚ್ಚರಿಕೆಗಳು', 'मेरे मंडी भाव अलर्ट'],
];

export function BriefingButtons({ language, onAsk, disabled }) {
  const t = translate(language || 'en');
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {BRIEFING_QUESTIONS.map((q) => (
        <button key={q[0]} type="button" disabled={disabled}
          className="min-h-11 rounded-xl border border-emerald-700/30 px-3 py-2 text-left font-semibold text-emerald-800 dark:text-emerald-200 disabled:opacity-50"
          onClick={() => onAsk(t(q.join('|')))}>{t(q.join('|'))}</button>
      ))}
    </div>
  );
}

const dateTime = (value, timezone, locale) => {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat(locale, { timeZone: timezone || 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  } catch {
    return '—';
  }
};
const money = (value) => typeof value === 'number' && Number.isFinite(value)
  ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value) : '—';

function Metric({ label, value }) {
  return <div className="min-w-0 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 p-2">
    <div className="text-xs text-slate-600 dark:text-slate-300">{label}</div>
    <strong className="text-base break-words tabular-nums">{value ?? '—'}</strong>
  </div>;
}

export default function FarmBriefing({ data, lang }) {
  const t = lang;
  const { records, weather, kind, timezone } = data;
  const riskText = {
    rain: t('Rain possible. Check drainage and postpone spraying if rain is expected.|ಮಳೆ ಸಾಧ್ಯತೆ ಇದೆ. ನೀರು ಹರಿಯುವ ವ್ಯವಸ್ಥೆ ಪರಿಶೀಲಿಸಿ; ಮಳೆ ನಿರೀಕ್ಷೆಯಿದ್ದರೆ ಸಿಂಪಡಣೆ ಮುಂದೂಡಿ.|बारिश संभव है। जल निकासी जाँचें और बारिश की आशंका में छिड़काव टालें।'),
    heat: t('High temperature: check soil moisture and crop stress.|ಹೆಚ್ಚಿನ ತಾಪಮಾನ: ಮಣ್ಣಿನ ತೇವಾಂಶ ಮತ್ತು ಬೆಳೆಯ ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ.|तेज गर्मी: मिट्टी की नमी और फसल की स्थिति जाँचें।'),
    humidity: t('High humidity: inspect leaves for disease symptoms. This is not a diagnosis.|ಹೆಚ್ಚಿನ ಆರ್ದ್ರತೆ: ಎಲೆಗಳ ಲಕ್ಷಣ ಪರಿಶೀಲಿಸಿ. ಇದು ರೋಗನಿರ್ಣಯವಲ್ಲ.|अधिक नमी: पत्तियों में रोग के लक्षण जाँचें। यह निदान नहीं है।'),
    wind: t('Wind may cause spray drift. Check local conditions and the product label.|ಗಾಳಿಯಿಂದ ಸಿಂಪಡಣೆ ಹರಡಬಹುದು. ಸ್ಥಳೀಯ ಪರಿಸ್ಥಿತಿ ಮತ್ತು ಲೇಬಲ್ ಪರಿಶೀಲಿಸಿ.|हवा से छिड़काव बह सकता है। स्थानीय स्थिति और लेबल जाँचें।'),
  };
  return <section className="rounded-xl border border-emerald-700/20 p-3 space-y-3 min-w-0">
    <h3 className="font-bold text-lg">{t(BRIEFING_QUESTIONS[{ daily: 0, weekly: 1, market: 2 }[kind] ?? 0].join('|'))}</h3>
    <p className="text-xs text-slate-600 dark:text-slate-300">{t('Snapshot|ಸಾರಾಂಶ ಸಮಯ|सारांश समय')}: {dateTime(data.as_of, timezone)}</p>
    {records == null && <p role="status">{t('Records unavailable. Try again later.|ದಾಖಲೆ ಲಭ್ಯವಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.|रिकॉर्ड उपलब्ध नहीं हैं। बाद में कोशिश करें।')}</p>}
    {kind === 'daily' && <>
      {records && <>
        <div className="grid grid-cols-3 gap-2">
          <Metric label={t('Active crops|ಸಕ್ರಿಯ ಬೆಳೆ|सक्रिय फसलें')} value={records.active_crops} />
          <Metric label={t('Due today|ಇಂದಿನ ಕೆಲಸ|आज के कार्य')} value={records.due} />
          <Metric label={t('Overdue|ಬಾಕಿ|बकाया')} value={records.overdue} />
        </div>
        {records.tasks?.length > 0 && <div>
          <h4 className="font-semibold">{t('Priority tasks|ಆದ್ಯತೆಯ ಕೆಲಸ|प्राथमिक कार्य')}</h4>
          <ul className="space-y-1 mt-1">{records.tasks.map((task, i) =>
            <li key={i} className="border-l-2 border-emerald-600 pl-2 break-words">{task.title}<span className="block text-xs">{dateTime(task.scheduled_date, timezone)}</span></li>)}</ul>
        </div>}
        {records.crops?.length > 0 && <div>
          <h4 className="font-semibold">{t('Crop stages|ಬೆಳೆ ಹಂತಗಳು|फसल चरण')}</h4>
          <ul className="space-y-1 mt-1">{records.crops.map((crop, i) =>
            <li key={i} className="break-words">{crop.name}{crop.stage ? ' · ' + crop.stage : ''}</li>)}</ul>
          <p className="text-sm mt-2">{t('Review scheduled tasks and inspect the registered crops before taking action.|ಕ್ರಮ ಕೈಗೊಳ್ಳುವ ಮೊದಲು ನಿಗದಿತ ಕೆಲಸ ಹಾಗೂ ಬೆಳೆ ಪರಿಶೀಲಿಸಿ.|कार्रवाई से पहले निर्धारित काम और पंजीकृत फसलें जाँचें।')}</p>
        </div>}
      </>}
      <div>
        <h4 className="font-semibold">{t('Farm weather|ಜಮೀನಿನ ಹವಾಮಾನ|खेत का मौसम')}</h4>
        {weather ? <>
          <p className="text-xs">{weather.source} · {dateTime(weather.fetched_at, timezone)}</p>
          <div className="grid grid-cols-2 gap-2 mt-2">
            <Metric label={t('Temperature|ತಾಪಮಾನ|तापमान')} value={weather.temperature == null ? null : weather.temperature + ' °C'} />
            <Metric label={t('Near-term rain chance|ಮಳೆ ಸಾಧ್ಯತೆ|बारिश की संभावना')} value={weather.rain_probability == null ? null : weather.rain_probability + '%'} />
            <Metric label={t('Humidity|ಆರ್ದ್ರತೆ|नमी')} value={weather.humidity == null ? null : weather.humidity + '%'} />
            <Metric label={t('Wind|ಗಾಳಿ|हवा')} value={weather.wind_mps == null ? null : weather.wind_mps + ' m/s'} />
          </div>
          {weather.risks?.map((risk) => riskText[risk] && <p key={risk} className="text-sm mt-2 text-amber-800 dark:text-amber-300">{riskText[risk]}</p>)}
          <p className="text-xs mt-2">{t('Conditions can change; no automatic task changes or spray approval.|ಪರಿಸ್ಥಿತಿ ಬದಲಾಗಬಹುದು; ಸ್ವಯಂ ಕೆಲಸ ಬದಲಾವಣೆ ಅಥವಾ ಸಿಂಪಡಣೆ ಅನುಮತಿ ಇಲ್ಲ.|स्थिति बदल सकती है; कार्य स्वतः नहीं बदलते, छिड़काव की मंजूरी नहीं है।')}</p>
        </> : <p className="text-sm mt-1">{t('Fresh weather is not available. Check Weather before field work.|ತಾಜಾ ಹವಾಮಾನ ಲಭ್ಯವಿಲ್ಲ. ಕೆಲಸದ ಮೊದಲು ಹವಾಮಾನ ಪರಿಶೀಲಿಸಿ.|ताज़ा मौसम उपलब्ध नहीं है। खेत के काम से पहले मौसम जाँचें।')}</p>}
      </div>
    </>}
    {kind === 'weekly' && records && <>
      <p className="text-sm">{records.from} – {records.to} · {t('Last seven completed days|ಕಳೆದ ಏಳು ಪೂರ್ಣ ದಿನ|पिछले सात पूरे दिन')}</p>
      <div className="grid grid-cols-2 gap-2">
        <Metric label={t('Completed tasks|ಪೂರ್ಣ ಕೆಲಸ|पूरे कार्य')} value={records.completed}/>
        <Metric label={t('Currently pending|ಈಗಿನ ಬಾಕಿ|अभी लंबित')} value={records.pending}/>
        <Metric label={t('Scans|ಸ್ಕ್ಯಾನ್|स्कैन')} value={records.scans}/>
        <Metric label={t('Recorded expenses|ದಾಖಲಿಸಿದ ವೆಚ್ಚ|दर्ज खर्च')} value={money(records.expenses)}/>
        <Metric label={t('Recorded income|ದಾಖಲಿಸಿದ ಆದಾಯ|दर्ज आय')} value={money(records.revenues)}/>
      </div>
    </>}
    {kind === 'market' && Array.isArray(records) && <>
      {!records.length && <p>{t('No active price watches. Set a target in Market Prices.|ಸಕ್ರಿಯ ಬೆಲೆ ವೀಕ್ಷಣೆ ಇಲ್ಲ. ಮಾರುಕಟ್ಟೆ ಬೆಲೆಗಳಲ್ಲಿ ಗುರಿ ಹೊಂದಿಸಿ.|कोई सक्रिय भाव अलर्ट नहीं है। मंडी भाव में लक्ष्य तय करें।')}</p>}
      {records.length > 0 && <p className="text-xs">{t('Latest five active watches|ಇತ್ತೀಚಿನ ಐದು ವೀಕ್ಷಣೆಗಳು|नवीनतम पाँच सक्रिय अलर्ट')}</p>}
      {records.map((watch) => <div key={watch.id} className="border-t border-slate-200 dark:border-slate-700 pt-2 space-y-1">
        <strong>{watch.crop} · {watch.market}</strong>
        <p className="text-sm">{t('Target|ಗುರಿ|लक्ष्य')}: {money(watch.target)}/qtl</p>
        {watch.quote ? <>
          <p className="font-semibold">{money(watch.quote.price)}/qtl · {watch.quote.date}</p>
          <p className="text-xs">{watch.quote.source}</p>
          {watch.quote.change_pct != null && <p className="text-sm">{watch.quote.change_pct > 0 ? '+' : ''}{watch.quote.change_pct}% · {t('Compared with|ಹೋಲಿಕೆ|तुलना')}: {watch.quote.previous_date}</p>}
          {watch.triggered && <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">{t('Target reached in the reported record|ದಾಖಲಿತ ಬೆಲೆ ಗುರಿ ತಲುಪಿದೆ|दर्ज भाव में लक्ष्य पूरा')}</p>}
        </> : <p className="text-sm">{t('No verified rate reported today.|ಇಂದಿನ ದೃಢೀಕೃತ ಬೆಲೆ ಲಭ್ಯವಿಲ್ಲ.|आज का सत्यापित भाव उपलब्ध नहीं है।')}</p>}
      </div>)}
    </>}
  </section>;
}
