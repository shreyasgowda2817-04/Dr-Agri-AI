import {useMessageCopy} from './messageCopy';
import { useEffect, useRef, useState } from 'react';
import { Camera, Mic, Square } from 'lucide-react';
import api from '../../services/api';

export const chatPath = id => '/consultations/conversations/' + encodeURIComponent(id);

export function Media({callId, message, photoPath}) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const request = useRef(null);
  useEffect(() => () => {
    request.current?.abort();
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  const load = async () => {
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const result = await api.get(photoPath || chatPath(callId) + '/media/' + message.role + '/' + encodeURIComponent(message.id.split(":").at(-1)),
        {responseType:'blob', signal:controller.signal});
      if (!controller.signal.aborted) setUrl(URL.createObjectURL(result.data));
    } catch { setError(true); }
    finally { setLoading(false); }
  };
  const t=useMessageCopy();
  const [zoom,setZoom]=useState(0);
  const audio=useRef(null);
  const photo = message.kind === 'photo', pdf=message.kind==='pdf';
  if (!url) return <button type="button" disabled={loading} className="min-h-11 underline" onClick={load}>
    {t(loading?'Loading…':error?'Try again':photo?'View crop photo':pdf?'PDF':'Load voice note')}
  </button>;
  return <>
    {photo && <button onClick={()=>setZoom(1)}><img className="rounded-xl max-h-72 object-contain" src={url} alt="Shared crop"/></button>}
    {zoom>0 && <div role="dialog" aria-label="Zoom photo" className="fixed inset-0 z-50 bg-black flex flex-col">
      <div className="p-3 text-white flex justify-around">
        <button onClick={()=>setZoom(Math.max(1,zoom-1))} className="p-3">−</button>
        <button onClick={()=>setZoom(Math.min(5,zoom+1))} className="p-3">+ </button>
        <button onClick={()=>setZoom(0)} className="p-3">{t('Cancel')}</button>
      </div>
      <div className="overflow-auto flex-1"><img className="max-w-none object-contain" style={{width:zoom*100+'%'}} src={url} alt="Crop detail"/></div>
    </div>}
    {!photo && !pdf && <>
      <audio ref={audio} controls preload="metadata" className="max-w-full w-60" src={url}/>
      {[1,1.5,2].map(rate=><button key={rate} className="p-2" onClick={()=>{audio.current.playbackRate=rate;}}>{rate}×</button>)}
    </>}
    <a className="block underline py-2" href={url} download={'consultation.'+(photo?'jpg':pdf?'pdf':'wav')}>{t('Download')} {pdf?'PDF':''}</a>
  </>;
}

export async function preparePhoto(file) {
  if (!file.type.startsWith('image/') || file.size > 12000000) throw Error();
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.82, 0.65, 0.48]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= 640000) return blob;
  }
  throw Error();
}

async function pcm(blob) {
  const ctx = new OfflineAudioContext(1, 320000, 16000);
  const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
  const samples = buffer.getChannelData(0).subarray(0, 320000);
  const bytes = new DataView(new ArrayBuffer(samples.length * 2));
  samples.forEach((v,i) => bytes.setInt16(i*2, Math.max(-1, Math.min(1, v))*32767, true));
  return new Blob([bytes.buffer], {type:'application/octet-stream'});
}

export function ChatAttachments({callId, ready, onSent}) {
  const t=useMessageCopy();
  const pdf=useRef(null);
  const input = useRef(null);
  const recorder = useRef(null);
  const connected = useRef(ready);
  const alive = useRef(true);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const stop = () => {
    const r = recorder.current;
    if (r && r.state !== 'inactive') r.stop();
    r?.stream.getTracks().forEach(t => t.stop());
  };
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; stop(); };
  }, []);
  useEffect(() => { connected.current = ready; if (!ready) stop(); }, [ready]);
  useEffect(() => {
    if (!draft) return;
    const local = URL.createObjectURL(draft.preview);
    setUrl(local);
    return () => URL.revokeObjectURL(local);
  }, [draft]);
  const prepare = async (kind, file) => {
    setBusy(true);
    setError('');
    try {
      if (kind === 'pdf' && (file.size>640000 || !file.name.toLowerCase().endsWith('.pdf'))) throw Error();
      const body = kind==='pdf'? file : kind === 'photo' ? await preparePhoto(file) : await pcm(file);
      if (!body || body.size < (kind === 'voice' ? 3200 : 1)) throw Error();
      setDraft({kind, body, preview:kind === 'photo' ? body : file, id:crypto.randomUUID()});
    } catch { setError(kind === 'pdf' ? 'Choose a PDF up to 640 KB.' : kind === 'photo' ? 'Choose a smaller JPEG or PNG (up to 12 MB).' : 'Cannot prepare recording. Please try again.'); }
    finally { setBusy(false); }
  };
  const record = async () => {
    setBusy(true);
    setError('');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:true});
      if (!alive.current || !connected.current) { stream.getTracks().forEach(t => t.stop()); return; }
      const r = new MediaRecorder(stream);
      recorder.current = r;
      const parts = [];
      r.ondataavailable = event => parts.push(event.data);
      r.start();
      setRecording(true);
      const timer = setTimeout(stop, 20000);
      r.onstop = () => {
        clearTimeout(timer);
        stream.getTracks().forEach(t => t.stop());
        recorder.current = null;
        if (!alive.current) return;
        setRecording(false);
        prepare('voice', new Blob(parts, {type:r.mimeType}));
      };
    } catch {
      stream?.getTracks().forEach(t => t.stop());
      setError('Microphone unavailable. Check permission or send text.');
    } finally { setBusy(false); }
  };
  const send = async () => {
    if (busy || !ready || !draft) return;
    setBusy(true);
    setError('');
    try {
      const {data} = await api.post(chatPath(callId) + '/media/' + draft.kind + '/' + draft.id,
        draft.body, {headers:{'Content-Type':draft.body.type}});
      if (data?.id !== data?.role + ':' + draft.id) throw Error();
      onSent({...data, mine:true});
      setDraft(null);
    } catch (err) {
      setError(err.response?.status === 429 ? 'Attachment limit reached.' : 'Send not confirmed. Retry or check history.');
    } finally { setBusy(false); }
  };
  const canRecord = window.MediaRecorder && window.OfflineAudioContext && navigator.mediaDevices?.getUserMedia;
  return <div className="chat-attachments px-4 py-2 bg-white text-sm text-emerald-800 overflow-y-auto shrink-0 max-h-[32dvh]">
    {error && <p role="alert" className="text-amber-800">{error}</p>}
    {draft && (draft.kind==='pdf'?<p className="break-all">{draft.body.name} · {Math.ceil(draft.body.size/1000)} KB</p>:draft.kind === 'photo' ? <img src={url} alt="Crop preview" className="max-h-24 rounded-xl" /> :
      <audio controls src={url} className="w-full"/>)}
    <div className="flex gap-3 items-center">
      {draft ? <>
        <button disabled={busy} onClick={() => {setDraft(null); setError('');}}>{t('Discard')}</button>
        <button disabled={!ready || busy} onClick={send} className="font-bold text-emerald-800">
          {t(busy ? 'Sending…' : draft.kind==='pdf'?'Send PDF':draft.kind === 'photo' ? 'Send photo' : 'Send voice note')}
        </button>
      </> : recording ? <button onClick={stop} className="flex gap-2 items-center text-rose-700">
        <Square size={16}/> {t('Stop recording')} · 20s
      </button> : <>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Choose crop photo"
          onChange={e => { const file = e.target.files[0]; e.target.value = ''; if (file) prepare('photo', file); }}/>
        <button disabled={!ready || busy} className="flex gap-1 items-center min-h-11" onClick={() => input.current.click()}>
          <Camera size={17}/> {t('Photo')}
        </button>
        <input ref={pdf} type="file" accept="application/pdf" hidden aria-label="Choose PDF"
          onChange={e=>{const file=e.target.files[0];e.target.value='';if(file)prepare('pdf',file);}}/>
        <button disabled={!ready || busy} className="min-h-11 px-1" onClick={()=>pdf.current.click()}>PDF</button>
        {canRecord && <button disabled={!ready || busy} className="flex gap-1 items-center min-h-11" onClick={record}>
          <Mic size={17}/> {t('Voice note')}
        </button>}
      </>}
    </div>
  </div>;
}
