import {useState,useEffect,useRef} from 'react';
import {FileDown, Sprout} from 'lucide-react';
import api from '../../services/api';
import {Media,preparePhoto} from './MessageMedia';
import {downloadPlan,reportDate} from './treatmentPdf';

const action='min-h-11 px-3 py-2 rounded-xl font-semibold text-sm bg-emerald-800 text-white disabled:opacity-50';
const outline='min-h-11 px-3 py-2 rounded-xl font-semibold text-sm border border-emerald-700 text-emerald-900 bg-white disabled:opacity-50';
const endpoint=id=>'/consultations/follow-ups/'+encodeURIComponent(id);
const scanText=scan=>[scan.crop_name,scan.disease_name,scan.severity,scan.created_at && reportDate(scan.created_at)].filter(Boolean).join(' · ');

function Timeline({events,callId}) {
  if (!events?.length) return null;
  return <details className="my-3 text-sm text-slate-800">
    <summary className="font-bold cursor-pointer text-emerald-800 py-2">Recovery timeline ({events.length})</summary>
    <ol className="border-l-2 border-emerald-200 ml-1 space-y-4 pl-3">
      {[...events].reverse().map(event=><li key={event.id} className="break-words space-y-1">
        <strong className="capitalize">{event.condition}</strong>
        <small className="block text-slate-600">{reportDate(event.created_at)}</small>
        {event.note && <p className="whitespace-pre-wrap">{event.note}</p>}
        {event.scan && <p className="p-2 bg-slate-100 rounded-lg">Shared scan · {scanText(event.scan)}</p>}
        {event.photo && <Media message={{kind:'photo',id:event.id}}
          photoPath={endpoint(callId)+'/photos/'+encodeURIComponent(event.id)}/>}
      </li>)}
    </ol>
  </details>;
}

function UpdateForm({plan,onSave,close}) {
  const [condition,setCondition]=useState('');
  const [note,setNote]=useState('');
  const [scans,setScans]=useState(null);
  const [scan,setScan]=useState('');
  const [photo,setPhoto]=useState('');
  const [consent,setConsent]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const token=useRef(null);
  function edit() {
    setConsent(false);
    setError('');
    token.current=null;
  }
  async function attach(file) {
    edit();
    setPhoto('');
    if (!file) return;
    setBusy(true);
    try {
      const blob=await preparePhoto(file);
      const result=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=reject;
        reader.readAsDataURL(blob);
      });
      setPhoto(result);
    } catch { setError('Choose a valid crop photo under 12 MB.'); }
    finally {setBusy(false);}
  }
  async function listScans() {
    setBusy(true);
    setError('');
    try {
      const {data}=await api.get('/consultations/follow-ups/scans');
      if (!Array.isArray(data)) throw Error();
      setScans(data);
    } catch {setError('Could not load scans. Please try again.');}
    finally {setBusy(false);}
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || !consent || !condition) return;
    setBusy(true);
    setError('');
    try {
      token.current ||= crypto.randomUUID();
      const {data}=await api.post(endpoint(plan.call_id),{
        request_id:token.current, condition, note, share_with_expert:true,
        scan_id:scan || null, photo:photo ? photo.split(',')[1] : null,
      });
      if (!data?.progress?.some(item=>item.id===token.current)) throw Error();
      onSave(data.progress);
    } catch (err) {
      const detail=err.response?.data?.detail;
      setError(typeof detail==='string'?detail:'Update not confirmed. Retry without changing the form.');
    } finally {setBusy(false);}
  }
  return <form onSubmit={submit} className="rounded-2xl p-3 bg-emerald-50 text-slate-900 text-sm my-3">
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      <legend className="font-bold mb-2">How is your crop doing?</legend>
      <select aria-label="Crop condition" required className="w-full rounded-lg bg-white border p-3"
        value={condition} onChange={e=>{edit();setCondition(e.target.value);}}>
        <option value="">Choose condition</option>
        <option value="improving">Improving</option><option value="unchanged">No change</option>
        <option value="worse">Getting worse</option><option value="recovered">Recovered</option>
      </select>
      <textarea aria-label="Recovery notes" maxLength={700} value={note}
        placeholder="What changed? Leave out private details." className="w-full rounded-lg bg-white border p-3"
        onChange={e=>{edit();setNote(e.target.value);}}/>
      <label className="block">Crop photo (optional)
        <input type="file" accept="image/*" className="block w-full my-2 text-xs file:p-2 file:bg-white file:rounded-lg"
          onChange={e=>{attach(e.target.files[0]);e.target.value='';}}/>
      </label>
      {photo && <div><img src={photo} alt="Photo to share" className="rounded-xl max-h-36"/>
        <button type="button" className="underline p-2" onClick={()=>{edit();setPhoto('');}}>Remove photo</button></div>}
      {!scans ? <button type="button" onClick={listScans} className={outline}>Select a recent scan</button> :
        scans.length ? <><select aria-label="Select scan" className="w-full bg-white p-2 border rounded-lg" value={scan}
          onChange={e=>{edit();setScan(e.target.value);}}>
          <option value="">No scan</option>
          {scans.map(s=><option key={s.id} value={s.id}>{scanText(s)}</option>)}
        </select>{scan && <p>Scan summary · {scanText(scans.find(s=>s.id===scan))}</p>}</> : <p>No recent scans.</p>}
      <p className="text-xs">Notes and the selected scan summary stay in this case. Photos expire after 30 days. Keep people and personal details out of photos.</p>
      <label className="flex items-start gap-2"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} className="mt-1"/>
        Share this update and selected attachments with {plan.expert_name || 'the assigned expert'}.</label>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      <div className="flex gap-2 flex-wrap">
        <button className={action} disabled={busy || !condition || !consent}>Share update</button>
        <button className={outline} type="button" onClick={close}>Cancel</button>
      </div>
    </fieldset>
  </form>;
}

export function PlanActions({plan,supplies,refresh}) {
  const [open,setOpen]=useState(false);
  const [saved,setSaved]=useState(null);
  const [exporting,setExporting]=useState(false);
  const [error,setError]=useState('');
  const events=saved && saved.length>(plan.progress?.length||0)?saved:plan.progress;
  async function download() {
    setExporting(true);setError('');
    try {await downloadPlan(plan,supplies);}
    catch {setError('Could not download the plan. Please retry.');}
    finally {setExporting(false);}
  }
  return <div className="text-sm mb-4">
    {plan.expert_name && <p className="mb-2">Issued by {plan.expert_name}</p>}
    {plan.follow_up_at && <p className="bg-amber-50 rounded-xl p-3 mb-3 text-amber-950">
      <strong>{Date.parse(plan.follow_up_at)<=Date.now()?'Follow-up due':'Follow-up'}</strong> · {reportDate(plan.follow_up_at)}
      <small className="block">Book an appointment separately if needed.</small>
    </p>}
    <div className="flex gap-2 flex-wrap">
      <button className={outline+' flex items-center gap-2'} onClick={download} disabled={exporting}>
        <FileDown size={16}/>{exporting?'Preparing…':'Download PDF'}</button>
      {plan.call_id && !open && <button className={action} onClick={()=>setOpen(true)}>Update recovery</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {open && <UpdateForm plan={plan} close={()=>setOpen(false)} onSave={progress=>{
      setSaved(progress);setOpen(false);refresh();
    }}/>}
    {!!events?.length && <p role="status" className="mt-3 text-emerald-900">
      {plan.reviewed_at && !plan.needs_review && events===plan.progress?'Reviewed by expert':'Shared · Awaiting expert review'}
    </p>}
    <Timeline events={events} callId={plan.call_id}/>
  </div>;
}

export function FollowUps() {
  const [plans,setPlans]=useState([]);
  const [status,setStatus]=useState('loading');
  const [filter,setFilter]=useState('pending');
  const generation=useRef(0);
  async function load() {
    const current=++generation.current;
    setStatus('loading');
    try {
      const {data}=await api.get('/consultations/expert/follow-ups');
      if (!Array.isArray(data)) throw Error();
      if (current===generation.current) {setPlans(data);setStatus('ready');}
    } catch {if (current===generation.current) setStatus('error');}
  }
  useEffect(()=>{load();return ()=>{generation.current++;};},[]);
  async function review(plan) {
    setStatus('loading');
    try {
      const {data}=await api.post('/consultations/expert/follow-ups/'+encodeURIComponent(plan.call_id)+'/reviewed',null,
        {params:{version:plan.progress.length}});
      if (!data?.reviewed) throw Error();
      await load();
    } catch {setStatus('error');}
  }
  const shown=plans.filter(p=>filter==='all'||p.needs_review||(!p.reviewed_at && p.follow_up_at))
    .sort((a,b)=>Number(!!b.needs_review)-Number(!!a.needs_review)||Date.parse(a.follow_up_at)-Date.parse(b.follow_up_at));
  return <section className="bg-white rounded-2xl border p-4 mb-4 space-y-3 text-slate-900">
    <h2 className="flex items-center gap-2 text-lg font-bold"><Sprout size={20}/> Crop follow-ups</h2>
    <div className="flex flex-wrap gap-2">
      <button className={filter==='pending'?action:outline} onClick={()=>setFilter('pending')}>Pending</button>
      <button className={filter==='all'?action:outline} onClick={()=>setFilter('all')}>All follow-ups</button>
      <button className={outline} disabled={status==='loading'} onClick={load}>Refresh follow-ups</button>
    </div>
    {status==='loading'?<p>Loading follow-ups…</p>:status==='error'?<p role="alert">Could not confirm follow-ups. Refresh to retry.</p>:
      !shown.length?<p>No follow-ups in this view.</p>:shown.map(p=>
        <article key={p.call_id} className="rounded-xl border p-3 text-sm space-y-2">
          <strong>{p.farmer_name || 'Farmer'} · {p.diagnosis}</strong>
          <p>Issued {reportDate(p.created_at)} {p.follow_up_at && ' · Follow-up '+reportDate(p.follow_up_at)}</p>
          <details><summary className="cursor-pointer">Treatment notes</summary><p>{p.notes}</p><p>{p.precautions}</p></details>
          <Timeline events={p.progress} callId={p.call_id}/>
          {p.needs_review && p.progress?.length ? <button className={action} onClick={()=>review(p)}>Mark updates reviewed</button> :
            p.reviewed_at && <p>Reviewed {reportDate(p.reviewed_at)}</p>}
        </article>)}
  </section>;
}
