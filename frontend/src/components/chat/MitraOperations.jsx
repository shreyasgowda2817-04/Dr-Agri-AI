import { useEffect, useState } from 'react';
import api from '../../services/api';
import { pill } from './Cards';

const fields = [
  ['user_rpm', 'AI attempts per farmer / minute'],
  ['global_rpm', 'AI attempts per minute'],
  ['global_rpd', 'AI attempts per Pacific day'],
];

export default function MitraOperations() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [period, setPeriod] = useState('today');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  async function refresh() {
    setBusy(true);
    try {
      const { data: next } = await api.get('/chat/admin/runtime');
      setData(next);
      setForm(next.limits);
      setStatus('');
    } catch {
      setStatus('Could not retrieve Mitra operations. No live figures are available.');
      setData(null);
    } finally { setBusy(false); }
  }
  useEffect(() => { refresh(); }, []);
  async function save(e) {
    e.preventDefault();
    if (busy || !form) return;
    setBusy(true);
    try {
      await api.put('/chat/admin/runtime', form);
      await refresh();
      setStatus('Limits saved.');
    } catch { setStatus('Limits could not be confirmed. Refresh before retrying.'); }
    finally { setBusy(false); }
  }
  const metric = data?.[period] || {};
  const ratings = data?.ratings || {};
  return (
    <section className="space-y-4 rounded-2xl border p-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-lg">Mitra AI operations</h2>
        <button className={pill} disabled={busy} onClick={refresh}>Refresh</button>
      </div>
      {status && <p role="status">{status}</p>}
      {data && <>
        <p className="text-sm">Measured command records (India time). Budget reservations reset by Pacific day; they may include unused reservations. Actual Google quotas are not available here.</p>
        <label className="block">Period <select value={period} onChange={e => setPeriod(e.target.value)} className="border rounded-lg p-2">
          <option value="today">Today</option><option value="month">This month</option>
        </select></label>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Object.entries({
            'Retained signed-in users': data.retained_users,
            Commands: metric.commands,
            'Local replies': metric.local,
            'Gemini replies': metric.ai,
            'Provider attempts': metric.requests,
            'Provider errors': metric.provider_errors,
            'Unsuccessful / degraded': metric.failed,
            'Mean latency (ms)': metric.average_ms == null ? null : Math.round(metric.average_ms),
            'Reported tokens': metric.tokens,
            'FAQ cache hits': metric.cache_hits,
            'FAQ hit rate': metric.faq_lookups ? Math.round(100 * metric.cache_hits / metric.faq_lookups) + '%' : null,
            'Helpful ratings': ratings.up,
            'Unhelpful ratings': ratings.down,
          }).map(([label, val]) => <article key={label} className="border rounded-xl p-3 min-w-0">
            <p className="text-sm break-words">{label}</p><strong className="text-xl">{val ?? '—'}</strong>
          </article>)}
        </div>
        <div className="space-y-2">
          {[['Minute reservations', data.minute_reserved, data.limits.global_rpm], ['Day reservations', data.day_reserved, data.limits.global_rpd]].map(([name, used, cap]) => (
            <div key={name}>
              <p className="text-sm">{name}: {used} / {cap}</p>
              <progress className="w-full" value={Math.min(used, cap)} max={cap} aria-label={name}/>
            </div>
          ))}
          <a href="https://aistudio.google.com/rate-limit" target="_blank" rel="noreferrer" className="underline text-sm">Verify actual Gemini quotas in AI Studio</a>
        </div>
        {form && <form onSubmit={save} className="space-y-3">
          <h3 className="font-semibold">Free-tier controls</h3>
          <label className="flex gap-2 items-center">
            <input type="checkbox" checked={form.enabled} disabled={!data.ceilings.enabled} onChange={e => setForm({...form, enabled: e.target.checked})}/>
            Allow advanced cloud AI
          </label>
          {!data.ceilings.enabled && <p className="text-sm">Cloud AI is disabled by the server environment. Local commands remain available.</p>}
          <div className="grid sm:grid-cols-3 gap-3">
            {fields.map(([k, title]) => <label key={k} className="text-sm">
              {title}
              <input required type="number" min="1" max={data.ceilings[k]} value={form[k]} className="block w-full border rounded-lg p-2"
                onChange={e => setForm({...form, [k]: e.target.value === '' ? '' : Number(e.target.value)})}/>
            </label>)}
          </div>
          <button disabled={busy} className={pill}>Save limits</button>
        </form>}
      </>}
    </section>
  );
}
