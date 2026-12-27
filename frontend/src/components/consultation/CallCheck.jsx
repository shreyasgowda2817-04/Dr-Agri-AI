import { useEffect, useRef, useState } from 'react';
import { Camera, Mic, Wifi, X } from 'lucide-react';
import api from '../../services/api';
import { normalizeIceConfig, parseMediaError } from './webrtcHelpers';
import { useTranslation } from 'react-i18next';

// Gather only relay candidates. A successful allocation does not prove peer connectivity.
export async function checkRelay(signal) {
  const { data } = await api.get('/consultations/ice-servers', { signal, timeout: 10000 });
  const { rtcConfig } = normalizeIceConfig(data);
  const servers = rtcConfig.iceServers.filter(s => [s.urls].flat().some(u => /^turns?:/i.test(u)));
  if (!servers.length) return 'No relay configured. Direct calls may fail across networks.';
  if (signal.aborted) return;
  const pc = new RTCPeerConnection({iceServers: servers, iceTransportPolicy:'relay', iceCandidatePoolSize:0});
  let timer, cancel;
  try {
    const result = new Promise(resolve => {
      cancel = () => resolve(null);
      signal.addEventListener('abort', cancel, {once:true});
      timer = setTimeout(() => resolve('Relay timed out. Try another network.'), 10000);
      pc.onicecandidate = ({candidate}) => {
        if (!candidate) resolve('No relay reached. Try another network.');
        else if (candidate.type === 'relay' || / typ relay\b/.test(candidate.candidate))
          resolve('Relay reached. A two-device call is still needed to confirm audio and video.');
      };
    });
    pc.createDataChannel('test');
    const gather = async () => {
      const offer = await pc.createOffer();
      if (!signal.aborted) await pc.setLocalDescription(offer);
      return result;
    };
    return await Promise.race([result, gather()]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    pc.close();
  }
}

export default function CallCheck() {
  const [open, setOpen] = useState(false);
  return <div className="my-3">
    {!open ? <button type="button" onClick={() => setOpen(true)}
      className="flex items-center gap-2 min-h-11 px-4 rounded-xl border border-emerald-700 text-emerald-800 dark:text-emerald-200 font-semibold">
      <Wifi size={18}/> Check devices & network
    </button> : <Preview close={() => setOpen(false)}/>}
  </div>;
}

function Preview({close}) {
  const {i18n} = useTranslation();
  const video = useRef(null);
  const meter = useRef(null);
  const [relay, setRelay] = useState('Checking relay…');
  const [mode, setMode] = useState('');
  const [status, setStatus] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    checkRelay(controller.signal).then(result => {
      if (!controller.signal.aborted) setRelay(result);
    }).catch(() => {
      if (!controller.signal.aborted) setRelay('Relay check unavailable. You can still try a call.');
    });
    function hide() { if (document.hidden) close(); }
    document.addEventListener('visibilitychange', hide);
    const timer = setTimeout(close, 60000);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', hide);
      controller.abort();
    };
  }, []);
  useEffect(() => {
    if (!mode) return;
    let stopped = false, stream, ctx, timer;
    const element = video.current;
    async function test() {
      setStatus('Allow access in your browser to continue.');
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('Use a supported browser over HTTPS.');
        return;
      }
      try {
        const media = await navigator.mediaDevices.getUserMedia({audio: mode === 'mic', video: mode === 'camera'});
        if (stopped) { media.getTracks().forEach(track => track.stop()); return; }
        stream = media;
        if (mode === 'camera') {
          element.srcObject = media;
          await element.play();
          if (!stopped) setStatus('Can you see yourself clearly?');
        } else {
          const Audio = window.AudioContext || window.webkitAudioContext;
          ctx = new Audio();
          await ctx.resume();
          if (stopped) return;
          const analyser = ctx.createAnalyser();
          ctx.createMediaStreamSource(media).connect(analyser);
          const samples = new Uint8Array(analyser.fftSize);
          setStatus('Speak and check that the green bar moves.');
          timer = setInterval(() => {
            analyser.getByteTimeDomainData(samples);
            let peak = 0;
            for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128));
            if (meter.current) meter.current.value = Math.min(100, peak * 3);
          }, 100);
        }
      } catch (error) {
        stream?.getTracks().forEach(track => track.stop());
        if (!stopped) setStatus(parseMediaError(error, i18n?.language || 'en').message);
      }
    }
    test();
    return () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach(track => track.stop());
      ctx?.close();
      element.srcObject = null;
    };
  }, [mode, i18n?.language]);
  return <section className="max-w-xl rounded-2xl border border-emerald-200 p-4 bg-white text-slate-900 space-y-3">
    <div className="flex items-center justify-between"><strong>Before your call</strong>
      <button type="button" className="p-2" onClick={close} aria-label="Close device check"><X/></button></div>
    <p role="status">{relay}</p>
    <p className="text-sm text-slate-600">Preview stays on this device. The check closes after one minute.</p>
    <div className="flex flex-wrap gap-2">{['mic','camera'].map(key =>
      <button key={key} type="button" aria-pressed={mode===key} onClick={() => setMode(mode===key?'':key)}
        className="flex items-center gap-2 p-3 rounded-xl bg-emerald-800 text-white">
        {key==='mic'?<Mic size={18}/>:<Camera size={18}/>}
        {mode===key?'Stop':'Test'} {key}
      </button>)}</div>
    <video ref={video} hidden={mode!=='camera'} muted playsInline className="max-h-52 rounded-xl"/>
    {mode==='mic' && <meter aria-label="Microphone level" className="w-full" min="0" max="100" ref={meter}/>}
    {mode && <p aria-live="polite">{status}</p>}
  </section>;
}
