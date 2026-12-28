import {useEffect, useState} from 'react';
import {BadgeCheck, CalendarDays} from 'lucide-react';

// Rank locally without transmitting the farmer's keystrokes. The server supplies
// the same aliases it uses for dispatch and still rechecks availability and fees.
export function rankDirectory(experts, language, topic) {
  const words = ' ' + topic.toLowerCase().replace(/[^a-z0-9\u0900-\u097f\u0c80-\u0cff]+/gu,' ').trim() + ' ';
  return experts.filter(expert => language==='all' || expert.language_keys?.includes(language) ||
    String(expert.lang || '').toLowerCase().split(/[,;/]/).some(x=>x.trim()===language))
    .map(expert=>({
      expert,
      matches:Object.entries(expert.match_groups || {}).filter(([,aliases])=>
        aliases.some(term=>words.includes(' '+term+' '))).map(([key])=>key)
    }))
    .sort((a,b)=>Number(!!b.expert.is_available)-Number(!!a.expert.is_available) || b.matches.length-a.matches.length);
}

export function Expertise({expert,matches}) {
  return <>
    {matches.length>0 && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900 font-semibold">
      Matches your topic · {matches.join(' · ')}
    </p>}
    {expert.verified===true && <p className="flex items-center gap-1 text-emerald-800">
      <BadgeCheck size={17}/> Verified expert
    </p>}
    {!!expert.crops?.length && <p><strong>Crops</strong> · {expert.crops.join(', ')}</p>}
    {!!expert.specializations?.length && <p><strong>Specialties</strong> · {expert.specializations.join(', ')}</p>}
    {expert.experience_years!=null && <p>{expert.experience_years} years of experience</p>}
    {expert.public_qualifications && <p className="break-words"><strong>Qualifications shared by expert</strong> · {expert.public_qualifications}</p>}
    {!!expert.review_count && <p>{expert.review_count} farmer {expert.review_count===1?'review':'reviews'}</p>}
  </>;
}

const buttonStyle = active => 'min-h-11 px-3 py-2 text-sm rounded-xl border font-semibold '+
  (active?'bg-emerald-800 text-white border-emerald-800':'border-emerald-200 bg-white text-emerald-950');

export function SlotCalendar({slots, value, select, loading, error, retry}) {
  const [day,setDay] = useState('');
  const date = slot => new Date(slot).toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'});
  const groups = new Map();
  for (const slot of slots) {
    const key = date(slot);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(slot);
  }
  const current = value ? date(value) : groups.has(day) ? day : groups.keys().next().value;
  if (loading) return <p role="status">Checking available times…</p>;
  if (!slots.length) return <div className="space-y-2">
    <p role="status">{error || 'No open times in the next 14 days.'}</p>
    <button type="button" className={buttonStyle(false)} onClick={retry}>Refresh times</button>
  </div>;
  return <fieldset className="min-w-0 space-y-2">
    <legend className="text-sm font-bold flex gap-2 items-center"><CalendarDays size={18}/> Available appointments</legend>
    <p className="text-xs text-gray-600">30 minutes · Your time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone})</p>
    <div className="flex gap-2 overflow-x-auto py-1" aria-label="Available dates">
      {[...groups.keys()].map(key=><button key={key} type="button" aria-pressed={current===key}
        className={buttonStyle(current===key)+' shrink-0'} onClick={()=>{setDay(key);select('');}}>{key}</button>)}
    </div>
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-40 overflow-auto">
      {groups.get(current)?.map(slot=><button type="button" key={slot} className={buttonStyle(value===slot)}
        aria-pressed={value===slot} onClick={()=>select(slot)}>
        {new Date(slot).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}
      </button>)}
    </div>
    <select aria-label="All available times" required value={value} onChange={e=>select(e.target.value)}
      className="w-full min-h-11 border rounded-xl px-3 text-sm">
      <option value="">Choose from all available times</option>
      {slots.map(slot=><option key={slot} value={slot}>{new Date(slot).toLocaleString()}</option>)}
    </select>
  </fieldset>;
}

export function InvitationProgress({invite}) {
  const [now,setNow] = useState(Date.now);
  useEffect(()=>{
    const timer = setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[]);
  const {queue_position:index,queue_total:total,invite_seconds:windowSeconds} = invite;
  const remaining = Date.parse(invite.invitation_expires_at)-Date.parse(invite.server_time);
  if (!Number.isInteger(index) || !Number.isInteger(total) || index<1 || total<index || !Number.isFinite(remaining)) return null;
  const elapsed = Math.max(0,now-invite.receivedAt);
  const seconds = Math.ceil((remaining-elapsed)/1000);
  const estimate = seconds+(total-index)*windowSeconds;
  return <div className="mt-3 text-sm text-emerald-100">
    <strong>Expert {index} of {total}</strong>
    {seconds<=0 || elapsed>14000 ? <p role="status">Checking invitation status…</p> :
      <><p>Invitation expires in {seconds}s</p>
        {total>1 && Number.isFinite(estimate) && <p>Estimated search time left · up to {estimate}s</p>}</>}
  </div>;
}
