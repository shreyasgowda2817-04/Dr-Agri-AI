import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, MessageCircle, Send } from 'lucide-react';
import api from '../../services/api';

const path = '/consultations/conversations';

export function useInbox(owner, visible) {
  const [state, setState] = useState({});
  const [selection, select] = useState(null);
  const thread = selection?.owner === owner ? selection?.row : null;
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!owner || thread) return;
    let stopped = false, timer;
    async function load() {
      if (!document.hidden) {
        try {
          const { data } = await api.get(path, { timeout: 10000 });
          if (!Array.isArray(data)) throw new Error();
          if (!stopped) setState({ owner, rows: data });
        } catch {
          if (!stopped) setState({ owner, error: true });
        }
      }
      if (!stopped) timer = setTimeout(load, visible ? 7000 : 30000);
    }
    // Delay background checks so the dashboard can finish its initial requests.
    timer = setTimeout(load, visible ? 0 : 5000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [owner, thread, visible, refresh]);
  const rows = state.owner === owner ? state.rows : undefined;
  return { rows, thread, error: state.owner === owner && state.error,
    count: rows?.filter(row => row.unread).length || 0,
    open: row => select({ owner, row }), retry: () => setRefresh(x => x + 1) };
}

export default function ExpertMessages({ inbox, role }) {
  if (inbox.thread) return <Conversation key={inbox.thread.id} thread={inbox.thread} role={role} close={() => inbox.open(null)} />;
  return <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-4 text-slate-900">
    <h2 className="flex items-center gap-2 font-bold text-xl mb-3"><MessageCircle size={21}/>Messages</h2>
    {inbox.error ? <button onClick={inbox.retry}>Inbox unavailable. Try again</button>
      : !inbox.rows ? 'Loading messages…' : !inbox.rows.length ?
        (role === 'expert' ? 'New farmer messages will appear here.' : 'Select a free expert to start a conversation.')
        : inbox.rows.map(row => <button key={row.id} onClick={() => inbox.open(row)}
          className="w-full flex items-center gap-3 text-left py-4 border-t border-slate-100">
          <span className="bg-emerald-100 text-emerald-800 rounded-full p-3">{row.name.slice(0,2).toUpperCase()}</span>
          <span className="flex-1 truncate font-semibold">{row.name}</span>
          {row.unread && <strong className="text-emerald-700">New</strong>}
          <small>{new Date(row.updated).toLocaleDateString()}</small>
        </button>)}
  </section>;
}

function Conversation({ thread, role, close }) {
  const url = path + '/' + thread.id;
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState(thread.draft || '');
  const [sending, setSending] = useState(false);
  const [offline, setOffline] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(null);
  const log = useRef(null);
  const version = useRef(-1);
  const posted = useRef(0);
  useEffect(() => {
    let stopped = false, timer, delay = 2000;
    async function sync() {
      if (!document.hidden) {
        try {
          const before = posted.current;
          const { data } = await api.get(url, { params: { since: version.current }, timeout: 10000 });
          if (stopped) return;
          if (!Number.isInteger(data.version)) throw new Error();
          if (before === posted.current && data.version > version.current && Array.isArray(data.messages)) {
            version.current = data.version;
            setRows(data.messages);
          }
          setOffline(false);
          delay = 2000;
        } catch {
          if (stopped) return;
          setOffline(true);
          delay = Math.min(delay * 2, 30000);
        }
      }
      if (!stopped) timer = setTimeout(sync, delay);
    }
    sync();
    return () => { stopped = true; clearTimeout(timer); };
  }, [url]);
  useEffect(() => { log.current.scrollTop = log.current.scrollHeight; }, [rows.at(-1)?.id]);

  async function send(event) {
    event.preventDefault();
    const text = draft.trim();
    if (sending || !text) return;
    setSending(true);
    try {
      if (pending.current?.text !== text) pending.current = { id: crypto.randomUUID(), text };
      const { data } = await api.post(url, pending.current, { timeout: 12000 });
      if (data?.id !== role + ':' + pending.current.id) throw new Error();
      posted.current += 1;
      setRows(old => old.some(row => row.id === data.id) ? old : [...old, data]);
      pending.current = null;
      setDraft('');
      setFailed(false);
    } catch { setFailed(true); }
    finally { setSending(false); }
  }

  return createPortal(<div role="dialog" aria-label="Direct messages" className="fixed inset-0 z-[100000] bg-slate-950/60 grid place-items-center">
    <section className="w-full max-w-2xl flex flex-col bg-[#f2f7f4] text-slate-900 h-[100dvh] sm:h-[85dvh] sm:rounded-3xl overflow-hidden">
      <header className="bg-emerald-800 text-white flex items-center gap-3 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
        <button onClick={close} aria-label="Back to messages" className="p-2"><ArrowLeft/></button>
        <div className="min-w-0"><h2 className="truncate font-bold text-lg">{thread.name}</h2>
          <small>{offline ? 'Cannot refresh • Retrying…' : 'Dr Agri AI · Direct messages'}</small></div>
      </header>
      <div ref={log} role="log" className="flex-1 overflow-y-auto overscroll-contain p-4">
        <p className="text-center text-xs text-slate-600 mb-5">No call or crop reports shared. Latest 200 messages kept until 30 days of inactivity.</p>
        {rows.map(row => <div key={row.id} className={'w-fit max-w-[85%] mb-3 px-4 py-2 shadow-sm rounded-2xl ' +
          (row.role === role ? 'ml-auto bg-emerald-800 text-white rounded-br-sm' : 'bg-white rounded-bl-sm')}>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">{row.text}</p>
          <small className="block text-right text-xs mt-1 opacity-80">{new Date(row.time).toLocaleString([], {month:'short', day:'numeric', hour:'2-digit',minute:'2-digit'})}</small>
        </div>)}
      </div>
      {failed && <p role="alert" className="px-4 text-red-800">Send unconfirmed. Retry with the same message.</p>}
      <form onSubmit={send} className="flex gap-2 bg-white p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <input aria-label="Message" placeholder="Type a message…" maxLength={1500} value={draft} readOnly={sending}
          onChange={e => setDraft(e.target.value)} className="min-w-0 flex-1 rounded-full bg-slate-100 px-4 text-base"/>
        <button disabled={!draft.trim() || sending} aria-label="Send message" className="rounded-full bg-emerald-700 disabled:opacity-50 text-white p-3"><Send size={21}/></button>
      </form>
    </section>
  </div>, document.body);
}
