import { useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';

export default function CallAlerts({ callId, showCall }) {
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState('');
  const audio = useRef(null);
  const open = useRef(showCall);
  open.current = showCall;
  useEffect(() => () => { audio.current?.close(); }, []);
  async function toggle() {
    if (enabled) { setEnabled(false); return; }
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!audio.current) audio.current = new Audio();
      await audio.current.resume();
      setEnabled(true);
      setError('');
      if (window.Notification?.permission === 'default') {
        await window.Notification.requestPermission().catch(() => {});
      }
    } catch { setError('Audio unavailable. Keep the dashboard open for incoming calls.'); }
  }
  useEffect(() => {
    if (!enabled || !callId) return;
    let notice;
    if (document.hidden && window.Notification?.permission === 'granted') {
      try {
        notice = new Notification('Incoming Dr Agri AI consultation', {tag:'dr-agri-incoming'});
        notice.onclick = () => { window.focus(); open.current(); notice.close(); };
      } catch { /* Browser requires a service worker for system alerts. */ }
    }
    const ctx = audio.current;
    let oscillator;
    function ring() {
      if (ctx.state !== 'running') return;
      oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      const t = ctx.currentTime;
      oscillator.frequency.setValueAtTime(587, t);
      oscillator.frequency.setValueAtTime(880, t + 0.15);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      oscillator.start(t);
      oscillator.stop(t + 0.5);
    }
    ring();
    const interval = setInterval(ring, 3000);
    const timeout = setTimeout(() => { clearInterval(interval); notice?.close(); }, 30000);
    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
      oscillator?.stop();
      notice?.close();
    };
  }, [callId, enabled]);
  return <div>
    <button className="flex items-center gap-2 min-h-11 text-emerald-800 dark:text-emerald-200" onClick={toggle} aria-pressed={enabled}>
      <Bell size={17}/>{enabled ? 'Mute call alerts' : 'Enable call alerts'}
    </button>
    {error && <small role="alert">{error}</small>}
  </div>;
}
