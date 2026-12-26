import MitraOperations from './MitraOperations';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../services/api';
import { pill } from './Cards';
const empty = { question: '', answer: '', lang: 'en' };
export default function AssistantManagement() {
  const [data, set] = useState(),
    [draft, edit] = useState(empty),
    [error, fail] = useState('');
  async function refresh() {
    try {
      set((await api.get('/chat/admin/overview')).data);
      fail('');
    } catch {
      fail('Could not load assistant activity.');
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  async function change(id) {
    try {
      if (id) await api.delete('/chat/admin/faq/' + encodeURIComponent(id));
      else await api.put('/chat/admin/faq', draft);
      edit(empty);
      await refresh();
    } catch {
      fail('Unable to save changes. Check permissions and field lengths.');
    }
  }
  return (
    <section className="space-y-5 dark:text-slate-100">
      <MitraOperations />
      <div className="flex flex-wrap gap-3 items-center">
        <p>
          Last 5,000 events within 30 days. Ratings and ticket totals cover all
          records.
        </p>
        <button className={pill} onClick={refresh}>
          Refresh
        </button>
        <Link className={pill} to="/admin/tickets">
          Manage tickets
        </Link>
      </div>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Object.entries({
              Conversations: data.conversations,
              'Signed-in users': data.users,
              Messages: data.messages,
              'Average ms': data.average_ms,
              'Failed or fallback calls': data.failed,
              'Gemini tokens': data.tokens,
              'Estimated USD': data.estimated_usd,
            }).map(([k, v]) => (
              <article key={k} className="border p-4 rounded-2xl">
                <p>{k}</p>
                <strong className="text-xl">{v ?? 'Unavailable'}</strong>
              </article>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              'topics',
              'languages',
              'sources',
              'unanswered',
              'ratings',
              'interactions',
              'tickets',
            ].map((k) => (
              <section key={k} className="rounded-xl p-4 border">
                <h3 className="font-bold capitalize">{k}</h3>
                {Object.entries(data[k] || {})
                  .sort((a, b) => b[1] - a[1])
                  .map(([title, value]) => (
                    <div key={title} className="flex justify-between">
                      <span>{title}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                {!Object.keys(data[k] || {}).length && 'No events'}
              </section>
            ))}
          </div>
          <form
            className="space-y-3 [&_textarea]:w-full [&_textarea]:rounded-xl [&_textarea]:border [&_textarea]:p-3"
            onSubmit={(e) => {
              e.preventDefault();
              change();
            }}
          >
            <h3 className="font-bold text-lg">Knowledge base</h3>
            <p>
              Use approved answers only. Reuse the same question and language to
              update an answer. Never enter personal data.
            </p>
            <select
              aria-label="FAQ language"
              value={draft.lang}
              onChange={(e) => edit({ ...draft, lang: e.target.value })}
            >
              <option value="en">English</option>
              <option value="kn">ಕನ್ನಡ</option>
              <option value="hi">हिंदी</option>
            </select>
            {['question', 'answer'].map((k) => (
              <textarea
                key={k}
                required
                aria-label={k}
                placeholder={k}
                minLength={k === 'question' ? 4 : 2}
                maxLength={k === 'question' ? 160 : 1200}
                value={draft[k]}
                onChange={(e) => edit({ ...draft, [k]: e.target.value })}
              />
            ))}
            <button className={pill}>Save FAQ</button>
          </form>
          {data.faq?.map((f) => (
            <article key={f._id} className="border p-3 rounded-xl">
              <strong>
                {f.lang} · {f.question}
              </strong>
              <p>{f.answer}</p>
              <button className={pill} onClick={() => edit(f)}>
                Edit
              </button>{' '}
              <button
                className={pill}
                onClick={() => {
                  if (window.confirm('Delete this FAQ?')) change(f._id);
                }}
              >
                Delete
              </button>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
