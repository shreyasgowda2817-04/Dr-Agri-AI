import {useRef, useState} from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Media } from './MessageMedia';
import { useMessageCopy } from './messageCopy';

export function Avatar({name, src}) {
  const [error,setError] = useState(false);
  return src && !error ? <img src={src} alt="" referrerPolicy="no-referrer" onError={()=>setError(true)} className="w-10 h-10 rounded-full object-cover"/> :
    <span className="bg-emerald-100 text-emerald-900 rounded-full grid place-items-center w-10 h-10 font-semibold shrink-0">{name.slice(0,2).toUpperCase()}</span>;
}

export function summary(row,t) {
  if (!row) return t('Unavailable');
  return row.text || t(({photo:'Photo',voice:'Voice note',pdf:'PDF',deleted:'Deleted'})[row.kind] || 'Unavailable');
}

export function Bubble({row, original, mine, receipt, saved, run, thread, selected, toggle}) {
  const t=useMessageCopy();
  const start=useRef(null);
  const deleted=row.kind==='deleted';
  const reaction=row.reactions?.[row.role === 'expert' ? (mine?'expert':'farmer') : (mine?'farmer':'expert')];
  const button='min-h-10 px-2 text-sm font-semibold rounded-lg hover:bg-emerald-50';
  return <div className={'flex flex-col mb-3 '+(mine?'items-end':'items-start')}>
    <div className={'flex items-center gap-1 max-w-[94%] '+(mine?'flex-row-reverse':'')}
      onTouchStart={event=>{start.current=event.touches.length===1?event.touches[0]:null;}}
      onTouchEnd={event=>{
        const end=event.changedTouches[0], from=start.current;
        start.current=null;
        if (!deleted && from && end && end.clientX-from.clientX>65 && Math.abs(end.clientY-from.clientY)<35) run('reply',row);
      }}>
      <div className={'min-w-0 px-4 py-2 shadow-sm rounded-2xl '+(mine?'bg-emerald-800 text-white rounded-br-sm':'bg-white rounded-bl-sm')}>
        {row.forwarded && <small>{t('Forwarded')}</small>}
        {row.reply_to && <blockquote className="border-l-2 pl-2 mb-1 opacity-80 text-sm line-clamp-2 break-all">{summary(original,t)}</blockquote>}
        {['photo','voice','pdf'].includes(row.kind) ? <Media callId={thread.id} message={row}/> :
          <p dir="auto" className="whitespace-pre-wrap [overflow-wrap:anywhere]">{summary(row,t)}</p>}
        <small className="block text-right text-xs mt-1 opacity-90">
          {saved && !deleted && '★ '}{row.edited && t('Edited')+' · '}
          {new Date(row.time).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}
          {mine && !deleted && (row.seq<=receipt.read?' · ✓✓ '+t('Read'):row.seq<=receipt.received?' · ✓✓ '+t('Delivered'):' · ✓ '+t('Sent'))}
        </small>
        {Object.values(row.reactions||{}).filter(Boolean).join(' ')}
      </div>
      {!deleted && <button className="p-2 text-slate-600" aria-label="Message actions" aria-expanded={selected} onClick={()=>toggle(selected?null:row.id)}><MoreHorizontal size={18}/></button>}
    </div>
    {selected && !deleted && <div className="mt-1 flex flex-wrap justify-center rounded-xl shadow bg-white text-emerald-900 p-1 max-w-sm">
      {['👍','❤️','🙏','✅'].map(icon=><button className={button} key={icon} aria-pressed={reaction===icon} onClick={()=>run('react',row,reaction===icon?'':icon)}>{icon}</button>)}
      <div className="basis-full"/>
      <button className={button} onClick={()=>run('reply',row)}>{t('Reply')}</button>
      <button className={button} onClick={()=>run(saved?'unsave':'save',row)}>{t(saved?'Unsave':'Save')}</button>
      {mine && row.text && <>
        <button className={button} onClick={()=>run('edit',row)}>{t('Edit')}</button>
        <button className={button} onClick={()=>run('forward',row)}>{t('Forward')}</button></>}
      {mine && <button className={button+' text-red-700'} onClick={()=>run('delete',row)}>{t('Delete')}</button>}
    </div>}
  </div>;
}
