import { useConversationCovered } from './ConsultationOutlet';
import { Avatar, Bubble, summary } from './ConversationTools';
import { useMessageCopy } from './messageCopy';
import { Phone, Video, Search, Plus } from 'lucide-react';
import { ChatAttachments } from './MessageMedia';
import { messageEvents } from './messageEvents';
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
    count: rows?.reduce((total,row) => total + (row.unread_count ?? Number(row.unread)),0) || 0,
    open: row => select({ owner, row }), retry: () => setRefresh(x => x + 1) };
}

export default function ExpertMessages({ inbox, role, onCall }) {
  const t = useMessageCopy();
  const [query,setQuery]=useState('');
  if (inbox.thread) return <Conversation key={inbox.thread.id} thread={inbox.thread} role={role} onCall={onCall} close={() => inbox.open(null)} />;
  const list=inbox.rows?.filter(row => (row.name+' '+(row.preview||'')).toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-4 text-slate-900">
    <h2 className="flex items-center gap-2 font-bold text-xl mb-3"><MessageCircle size={21}/>{t('Messages')}</h2>
    <input type="search" className="w-full bg-slate-100 p-3 rounded-xl mb-2" value={query} placeholder={t('Search conversations')}
      aria-label={t('Search conversations')} onChange={e=>setQuery(e.target.value)}/>
    {inbox.error ? <button onClick={inbox.retry}>{t('Try again')}</button>
      : !list ? t('Loading…') : !list.length ? t(query?'No results':role==='expert'?'Farmer messages will appear here.':'Start a chat with a free expert.')
      : list.map(row => <button key={row.id} onClick={() => inbox.open(row)}
        className="w-full flex items-center gap-3 text-left py-4 border-t border-slate-100">
        <Avatar name={row.name}/>
        <span className="flex-1 min-w-0"><strong className="block truncate">{row.name}</strong>
          <span className="block text-sm truncate text-slate-600">{row.preview}</span></span>
        {row.unread && <strong className="text-emerald-700"><span>{t('New')}</span> {row.unread_count || 1}</strong>}
        <small>{new Date(row.updated).toLocaleDateString()}</small>
      </button>)}
  </section>;
}

function Conversation({ thread, role, close, onCall }) {
  const covered = useConversationCovered();
  const t=useMessageCopy();
  const [presence,setPresence]=useState({});
  const [contact,setContact]=useState({});
  const [saved,setSaved]=useState([]);
  const [panel,setPanel]=useState('');
  const [menu,setMenu]=useState(null);
  const [reply,setReply]=useState(null);
  const [edit,setEdit]=useState(null);
  const [query,setQuery]=useState('');
  const [options,setOptions]=useState([]);
  const [forward,setForward]=useState(null);
  const [notice,setNotice]=useState('');
  const input=useRef(null);
  const syncNow=useRef(()=>{});
  const url = path + '/' + thread.id;
  useEffect(()=>{
    const controller = new AbortController();
    api.get(url+'/details',{signal:controller.signal}).then(({data})=>{
      if (!controller.signal.aborted && data?.name) setContact(data);
    }).catch(()=>{});
    return ()=>controller.abort();
  },[url]);
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState(thread.draft || '');
  const [sending, setSending] = useState(false);
  const [offline, setOffline] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(null);
  const log = useRef(null);
  const version = useRef(-1);
  const posted = useRef(0);
  const channel = useRef(null);
  const [typing, setTyping] = useState(false);
  const [receipt, setReceipt] = useState({});
  const [loaded, setLoaded] = useState(0);
  const [focused, setFocused] = useState(!document.hidden && document.hasFocus());
  const [atEnd, setAtEnd] = useState(true);
  const follow = useRef(true);
  const [refresh, bump] = useState(0);
  useEffect(() => {
    let stopped = false, timer, silence, busy = false, again = false, delay = 2000;
    function visibility() {
      setFocused(!document.hidden && document.hasFocus());
      if (!document.hidden) sync();
    }
    async function sync() {
      if (stopped) return;
      if (busy) { again = true; return; }
      busy = true;
      clearTimeout(timer);
      try {
        const before = posted.current;
        const { data } = await api.get(url, { params: { since: version.current }, timeout: 10000 });
        if (stopped) return;
        if (!Number.isInteger(data.version)) throw new Error();
        if (before === posted.current && data.version > version.current && Array.isArray(data.messages)) {
          version.current = data.version;
          setRows(data.messages);
          setLoaded(data.version);
          setTyping(false);
        }
        setPresence({online:data.online,last:data.last_seen});
        if (Array.isArray(data.saved)) setSaved(data.saved);
        setReceipt({read:data.read || 0, received:data.received || 0});
        setOffline(false);
        delay = channel.current?.ready ? 15000 : 2500;
      } catch {
        if (stopped) return;
        setOffline(true);
        delay = Math.min(delay * 2, 30000);
      }
      busy = false;
      if (!stopped) timer = setTimeout(sync, again ? 0 : delay);
      again = false;
    }
    syncNow.current = sync;
    channel.current = messageEvents(thread.id, sync, () => {
      setTyping(true);
      clearTimeout(silence);
      silence = setTimeout(() => setTyping(false), 3200);
    });
    window.addEventListener('focus', visibility);
    window.addEventListener('blur', visibility);
    window.addEventListener('online', sync);
    document.addEventListener('visibilitychange', visibility);
    sync();
    return () => {
      stopped = true;
      channel.current.stop();
      clearTimeout(timer);
      clearTimeout(silence);
      window.removeEventListener('focus', visibility);
      window.removeEventListener('blur', visibility);
      window.removeEventListener('online', sync);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [url, thread.id, refresh]);
  useEffect(() => {
    if (follow.current) log.current.scrollTop = log.current.scrollHeight;
  }, [rows]);
  useEffect(() => {
    if (!loaded || panel || query) return;
    let stopped = false, timer;
    async function acknowledge() {
      try {
        await api.post(url + '/receipt', {version:loaded, opened:!covered && focused && atEnd});
      } catch (error) {
        if (!stopped && (!error.response || error.response.status >= 500))
          timer = setTimeout(acknowledge, 10000);
      }
    }
    acknowledge();
    return () => { stopped = true; clearTimeout(timer); };
  }, [loaded, focused, atEnd, url, panel, query, covered]);
  function append(data) {
    posted.current += 1;
    follow.current = true;
    setRows(old => old.some(row => row.id === data.id) ? old : [...old.slice(-199), data]);
  }

  async function mutate(action,row,reaction,text) {
    const {data} = await api.post(url+'/actions',{action,message_id:row.id,reaction,text});
    posted.current += 1;
    if (data.saved) setSaved(data.saved);
    if (data.message) setRows(old=>old.map(m=>m.id===data.message.id?data.message:m));
    syncNow.current();
  }
  async function run(action,row,reaction) {
    setMenu(null);
    setNotice('');
    if (sending) return;
    if (action==='reply') {setReply(row);setEdit(null);input.current.focus();return;}
    if (action==='edit') {setReply(null);setEdit(row);input.current.focus();return;}
    if (action==='delete' && !window.confirm(t('Delete for both people?'))) return;
    setSending(true);
    try {
      if (action==='forward' || action==='records') {
        const {data}=await api.get(action==='forward'?path:url+'/share-options');
        setOptions(action==='forward'?data.filter(item=>item.id!==thread.id):data);
        setForward(row);
        setPanel(action);
      } else await mutate(action,row,reaction);
    } catch {setNotice(t('Try again'));}
    finally {setSending(false);}
  }

  async function deliver(target,text,replyId,forwarded=false) {
    const signature=JSON.stringify([target,text,replyId,forwarded]);
    if (pending.current?.signature!==signature) pending.current={signature,id:crypto.randomUUID()};
    const {id}=pending.current;
    const {data}=await api.post(target,{id,text,reply_to:replyId,forwarded},{timeout:12000});
    if (data?.id!==role+':'+id) throw new Error();
    pending.current=null;
    if (target===url) append(data);
    else setNotice(t('Sent'));
    setPanel('');
    setQuery('');
  }

  async function share(item) {
    const forwarding=panel==='forward';
    const date=item.date?new Date(item.date).toLocaleDateString():'';
    const text=forwarding?forward.text:[recordLabel(item),date,item.text].filter(Boolean).join(' · ');
    const recipient=forwarding?item.name:thread.name;
    if (sending || !window.confirm(t('Send to')+' '+recipient+'?\n'+t('Only the text shown will be shared.')+'\n\n'+text)) return;
    setSending(true);
    try {await deliver(forwarding?path+'/'+item.id:url,text,null,forwarding);}
    catch {setNotice(t('Try again'));}
    finally {setSending(false);}
  }
  function recordLabel(item) {
    return t(({scan:'Scan summary',stage:'Crop stage',prescription:'Prescription summary'})[item.kind]);
  }
  async function send(event) {
    event.preventDefault();
    const text=(edit?.text??draft).trim();
    if (sending || !text) return;
    setSending(true);
    setNotice('');
    try {
      if (edit) {await mutate('edit',edit,undefined,text);setEdit(null);}
      else {await deliver(url,text,reply?.id);setDraft('');setReply(null);}
      setFailed(false);
    } catch {setFailed(true);}
    finally {setSending(false);}
  }
  const visible=rows.filter(row=>(panel!=='saved'||(saved.includes(row.id)&&row.kind!=='deleted')) &&
    (!query || summary(row,t).toLowerCase().includes(query.toLowerCase())));
  const byId=new Map(rows.map(m=>[m.id,m]));
  const today=new Date(), yesterday=new Date();
  yesterday.setDate(today.getDate()-1);
  const day=date=>new Date(date).toDateString();
  const stamp=date=>day(date)===day(today)?t('Today'):day(date)===day(yesterday)?t('Yesterday'):new Date(date).toLocaleDateString();
  const small='min-h-10 px-3 py-1 rounded-xl text-sm font-medium bg-emerald-50 text-emerald-900';
  const switchPanel=name=>{setQuery('');setMenu(null);setPanel(panel===name?'':name);};
  return createPortal(<div hidden={covered} style={covered?{display:"none"}:undefined} role="dialog" aria-label={t('Direct messages')} className="fixed inset-0 z-[100000] bg-slate-950/60 grid place-items-center">
    <section className="w-full max-w-2xl flex flex-col bg-[#f2f7f4] text-slate-900 h-[100dvh] sm:h-[87dvh] sm:rounded-3xl overflow-hidden">
      <header className="bg-emerald-800 text-white flex items-center gap-1 px-2 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
        <button onClick={close} aria-label="Back to messages" className="p-2"><ArrowLeft size={20}/></button>
        <button className="flex items-center min-w-0 flex-1 gap-2 text-left" onClick={()=>switchPanel('contact')}>
          <Avatar name={thread.name} src={contact.avatar}/>
          <span className="min-w-0"><strong className="block truncate">{thread.name}</strong>
            <small className="block truncate">{offline?t('Check your connection'):typing?t('Typing…'):presence.online?t('Online'):
              presence.last?t('Last seen')+' '+new Date(presence.last).toLocaleString():t('Direct messages')}</small></span>
        </button>
        {onCall && ['audio','video'].map(type=>{
          const label=t(type==='audio'?'Voice call':'Video call');
          return <button className="p-2" key={type} aria-label={label} onClick={()=>{
            if (window.confirm(label+' · '+thread.name+'?')) onCall(thread,type);
          }}>{type==='audio'?<Phone size={19}/>:<Video size={20}/>}</button>;
        })}
        <button className="p-2" aria-label={t('Search messages')} onClick={()=>switchPanel('search')}><Search size={20}/></button>
      </header>
      {panel && <div className="p-2 bg-white max-h-[35dvh] overflow-y-auto flex flex-wrap items-center gap-2 border-b">
        <button className={small} onClick={()=>switchPanel('')}>{t('Cancel')}</button>
        {panel==='contact' && <div className="break-words">{contact.title||t(role==='expert'?'Farmer':'Expert')} · {thread.name}
          <p>{Array.isArray(contact.languages)?contact.languages.join(', '):contact.languages}</p></div>}
        {panel==='search' && <input autoFocus className="min-w-0 flex-1 p-2 border rounded-xl" placeholder={t('Search messages')} type="search" value={query} onChange={e=>setQuery(e.target.value)}/>}
        {panel==='saved' && <strong>★ {t('Saved')}</strong>}
        {panel==='tools' && <>
          <button className={small} onClick={()=>switchPanel('saved')}>★ {t('Saved')}</button>
          <button className={small} onClick={()=>run('records')}>{t('Share a record')}</button>
          {role==='farmer' && <button className={small} onClick={()=>{setDraft(t('Could we arrange a follow-up?'));setEdit(null);setPanel('');input.current.focus();}}>{t('Follow-up')}</button>}
        </>}
        {['forward','records'].includes(panel) && <>
          <strong>{panel==='forward'?t('Choose a conversation'):t('Share a record')}</strong>
          {!options.length && t(panel==='forward'?'No other conversations':'No records available')}
          {options.map((item,i)=><button key={i} disabled={sending} className={small+' w-full text-left break-words'} onClick={()=>share(item)}>
            {panel==='forward'?item.name:<>{recordLabel(item)} · {item.date && new Date(item.date).toLocaleDateString()}<br/>{item.text}</>}
          </button>)}
        </>}
      </div>}
      <div ref={log} role="log" onScroll={({currentTarget:el})=>{
        follow.current=el.scrollHeight-el.clientHeight-el.scrollTop<45;
        setAtEnd(follow.current);
      }} className="flex-1 overflow-y-auto overscroll-contain p-3">
        <p className="text-center text-xs text-slate-600 mb-4">{t('Latest 200 messages · 30 days of inactivity · Files expire after 30 days')}</p>
        {!visible.length && (query||panel==='saved') && t('No results')}
        {visible.map((row,i)=><div key={row.id}>
          {(!i||day(row.time)!==day(visible[i-1].time)) && <div className="text-center mb-4 text-xs"><span className="bg-slate-200 rounded-full px-3 py-1">{stamp(row.time)}</span></div>}
          <Bubble row={row} original={byId.get(row.reply_to)} mine={row.role===role} saved={saved.includes(row.id)}
            receipt={receipt} thread={thread} run={run} selected={menu===row.id} toggle={setMenu}/>
        </div>)}
      </div>
      {!atEnd && <button className="bg-white text-emerald-800 p-2" onClick={()=>{log.current.scrollTop=log.current.scrollHeight;follow.current=true;setAtEnd(true);}}>{t('Latest messages')} ↓</button>}
      {offline && <button onClick={()=>bump(n=>n+1)}>{t('Try again')}</button>}
      {(failed || notice) && <button role="alert" className="px-4 text-amber-900" onClick={()=>{setFailed(false);setNotice('');}}>{notice||t('Try again')} ×</button>}
      {edit||reply?<div className="bg-white flex gap-3 items-center px-3 py-2 border-t"><strong>{t(edit?'Edit':'Reply')}</strong>
        <span className="truncate flex-1">{summary(byId.get((reply||edit).id),t)}</span>
        <button className={small} onClick={()=>{setEdit(null);setReply(null);}}>{t('Cancel')}</button>
      </div>:<ChatAttachments callId={thread.id} ready={!sending} onSent={append}/>}
      <form onSubmit={send} className="flex gap-2 bg-white p-2 pb-[max(12px,env(safe-area-inset-bottom))]">
        <button type="button" aria-label="Chat tools" onClick={()=>switchPanel('tools')} className="p-2 text-emerald-800"><Plus/></button>
        <input ref={input} aria-label="Message" placeholder={t('Type a message…')} maxLength={1500} value={edit?.text??draft} readOnly={sending}
          onChange={e=>{if(edit)setEdit({...edit,text:e.target.value});else setDraft(e.target.value);if(e.target.value.trim())channel.current?.notify();}}
          className="min-w-0 flex-1 rounded-full bg-slate-100 px-4 text-base"/>
        <button disabled={!(edit?.text??draft).trim()||sending} aria-label="Send message" className="rounded-full bg-emerald-700 disabled:opacity-50 text-white p-3"><Send size={21}/></button>
      </form>
    </section>
  </div>, document.body);
}
