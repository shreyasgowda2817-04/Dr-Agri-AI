import { useEffect, useRef, useState } from 'react';
import { AudioLines, Mic, Square, X } from 'lucide-react';
import {
  speakText,
  stopSpeaking,
  toSpeechLocale,
} from '../../utils/languageUtils';
import { plainText, translate } from './actions';
import { commands, recognizeCommand } from './voiceCommands';

const wake =
  /^(?:hey|hi|hello|ಹೇ|ಹಾಯ್|हे|हेलो)[,\s]+(?:mitra|mithra|ಮಿತ್ರಾ?|मित्रा?)(?=$|[\s,.!?।:])/iu;
const clean = (s) =>
  s
    .trim()
    .replace(/[.!?।]+$/u, '')
    .trim()
    .toLowerCase();
const isSend = (s) =>
  [
    'send',
    'send it',
    'ಕಳುಹಿಸಿ',
    'ಕಳಿಸಿ',
    'भेजो',
    'भेजें',
    'bhejo',
    'kaluhisi',
  ].includes(clean(s));
const isStop = (s) =>
  ['stop', 'stop mitra', 'ನಿಲ್ಲಿಸಿ', 'रुको', 'बंद करो'].includes(clean(s));
const isCancel = (s) =>
  ['cancel', 'try again', 'ರದ್ದು ಮಾಡಿ', 'रद्द करो'].includes(clean(s));
function parseWake(text) {
  const value = text.trim();
  return wake.test(value)
    ? value.replace(wake, '').replace(/^[\s,.!?।:]+/u, '')
    : null;
}

export function MitraStart({ lang, disabled, start }) {
  const supported = Boolean(
    window.SpeechRecognition || window.webkitSpeechRecognition,
  );
  return (
    <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950 p-3">
      <button
        type="button"
        disabled={disabled || !supported}
        onClick={start}
        className="flex w-full items-center gap-2 text-emerald-800 dark:text-emerald-200 font-bold disabled:opacity-60"
      >
        <AudioLines size={20} />
        {lang('Start Hey Mitra|ಹೇ ಮಿತ್ರ ಆರಂಭಿಸಿ|हे मित्र शुरू करें')}
      </button>
      <p className="text-sm leading-relaxed">
        {!supported
          ? lang(
              'Voice unavailable here. Type instead.|ಧ್ವನಿ ಲಭ್ಯವಿಲ್ಲ. ಟೈಪ್ ಮಾಡಿ.|आवाज़ उपलब्ध नहीं है। टाइप करें।',
            )
          : disabled
            ? lang(
                'Finish your current message first.|ಮೊದಲು ಸಂದೇಶ ಪೂರ್ಣಗೊಳಿಸಿ.|पहले अपना संदेश पूरा करें।',
              )
            : lang(
                'Uses your microphone while open. Your browser may send audio for recognition. Replies play aloud.|ತೆರೆದಾಗ ಮೈಕ್ ಬಳಸುತ್ತದೆ. ಬ್ರೌಸರ್ ಧ್ವನಿ ಗುರುತಿಸಲು ಆಡಿಯೊ ಕಳುಹಿಸಬಹುದು. ಉತ್ತರ ಕೇಳಿಸುತ್ತದೆ.|खुला रहने पर माइक चालू रहेगा। ब्राउज़र आवाज़ पहचानने के लिए ऑडियो भेज सकता है। जवाब सुनाई देंगे।',
              )}
      </p>
    </div>
  );
}

// Each recognition session is single-use. Only a separate confirmation can submit a draft.
export default function Mitra({ language, onExit, onSend, onCommand }) {
  const lang = translate(language);
  const dialog = useRef(null);
  const [phase, setPhase] = useState('wake');
  const [draft, setDraft] = useState('');
  const [reply, setReply] = useState('');
  const [reviewInChat, setReviewInChat] = useState(false);
  const [hint, setHint] = useState('');
  const [interim, setInterim] = useState('');
  const pending = useRef(false);
  const alive = useRef(false);
  const current = useRef(null);
  const command = recognizeCommand(draft);
  const listening = ['wake', 'question', 'review'].includes(phase);
  const exit = () => {
    alive.current = false;
    stopSpeaking();
    onExit();
  };
  const askAgain = () => {
    stopSpeaking();
    setHint('');
    setDraft('');
    setPhase('question');
  };
  async function confirm() {
    if (pending.current || !draft.trim() || !alive.current) return;
    if (command) {
      pending.current = true;
      exit();
      onCommand(command);
      return;
    }
    if (
      /\b(?:otp|password|pin|passcode|token)\b\s*(?:is|:|=|\d)|\d{6}|(?:\d[ -]?){13,19}|xkeysib-/iu.test(
        draft,
      )
    ) {
      setHint(
        lang(
          'Remove sensitive information before sending.|ಖಾಸಗಿ ಮಾಹಿತಿ ತೆಗೆದುಹಾಕಿ.|निजी जानकारी हटाएँ।',
        ),
      );
      setPhase('edit');
      return;
    }
    pending.current = true;
    setPhase('waiting');
    setHint('');
    setReply('');
    setReviewInChat(false);
    try {
      const result = await onSend(draft.trim());
      if (!alive.current) return;
      if (!result?.text) throw Error();
      const text = plainText(result.text);
      setReply(text);
      setReviewInChat(Boolean(result.reviewInChat));
      setDraft('');
      setPhase('speaking');
      let failed = false;
      const fail = () => {
        failed = true;
        if (alive.current) {
          setPhase('paused');
          setHint(
            lang(
              'Read the answer below. Audio is unavailable.|ಉತ್ತರ ಓದಿ. ಧ್ವನಿ ಲಭ್ಯವಿಲ್ಲ.|जवाब पढ़ें। आवाज़ उपलब्ध नहीं है।',
            ),
          );
        }
      };
      await speakText(text, result.language || language, {
        onError: fail,
        onUnsupported: fail,
        onEnd: () => {
          if (!failed && alive.current) setPhase(result.reviewInChat ? 'paused' : 'question');
        },
      });
    } catch {
      if (alive.current) {
        setPhase('edit');
        setHint(
          lang(
            'Could not get a reply. Review and retry.|ಉತ್ತರ ಸಿಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.|जवाब नहीं मिला। फिर प्रयास करें।',
          ),
        );
      }
    } finally {
      pending.current = false;
    }
  }
  useEffect(() => {
    current.current = { exit, confirm, askAgain };
  });
  useEffect(() => {
    alive.current = true;
    const node = dialog.current;
    if (node.showModal) node.showModal();
    else node.open = true;
    const hide = () => {
      if (document.hidden) current.current.exit();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', current.current.exit);
    const initialExit = current.current.exit;
    return () => {
      if (alive.current) stopSpeaking();
      alive.current = false;
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', initialExit);
      if (node.close) node.close();
      else node.open = false;
    };
  }, []);
  useEffect(() => {
    if (!listening) return;
    const Recognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec,
      timer,
      active = true,
      retries = 0;
    const pause = () => {
      if (!active) return;
      setInterim('');
      setPhase(phase === 'review' ? 'edit' : 'paused');
    };
    const idle = setTimeout(pause, 45000);
    function start() {
      if (!active || !alive.current || document.hidden) return;
      try {
        rec = new Recognition();
        rec.lang = toSpeechLocale(language);
        rec.continuous = false;
        rec.interimResults = true;
        let final = '';
        rec.onresult = (event) => {
          const all = Array.from(event.results);
          final = all
            .filter((r) => r.isFinal)
            .map((r) => r[0].transcript)
            .join(' ')
            .trim();
          setInterim(
            all
              .map((r) => r[0].transcript)
              .join(' ')
              .slice(0, 180),
          );
        };
        rec.onerror = (event) => {
          if (event.error === 'no-speech') return;
          rec.onend = null;
          pause();
          const denied = event.error === 'not-allowed' || event.error === 'service-not-allowed';
          setHint(
            translate(language)(
              denied
                ? 'Microphone permission was denied. Allow mic access in browser settings or type in chat.|ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಅನುಮತಿ ನೀಡಿ.|माइक्रोफ़ोन की अनुमति नहीं मिली। ब्राउज़र सेटिंग्स में अनुमति दें।'
                : 'Check microphone permission and connection, or type in chat.|ಮೈಕ್ ಅನುಮತಿ ಮತ್ತು ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ.|माइक की अनुमति और कनेक्शन जाँचें।',
            ),
          );
        };
        rec.onend = () => {
          if (!active || !alive.current) return;
          rec.onend = null;
          setInterim('');
          const spoken = parseWake(final);
          const text = spoken ?? final;
          if (isStop(text)) return current.current.exit();
          if (phase === 'review') {
            if (isSend(text)) return current.current.confirm();
            if (isCancel(text)) return current.current.askAgain();
          } else if (spoken !== null || phase === 'question') {
            if (text) {
              setDraft(text.slice(0, 2400));
              setPhase(text.length > 2400 ? 'edit' : 'review');
              return;
            }
            if (phase === 'wake') {
              setPhase('question');
              return;
            }
          }
          if (++retries > 4) return pause();
          timer = setTimeout(start, 450);
        };
        rec.start();
      } catch {
        pause();
      }
    }
    start();
    return () => {
      active = false;
      clearTimeout(idle);
      clearTimeout(timer);
      if (rec) {
        rec.onend = rec.onresult = rec.onerror = null;
        try {
          rec.abort();
        } catch {
          rec.stop?.();
        }
      }
    };
  }, [phase, language, listening]);
  const status = {
    wake: 'Say “Hey Mitra” and ask a question|“ಹೇ ಮಿತ್ರ” ಎಂದು ಪ್ರಶ್ನೆ ಕೇಳಿ|“हे मित्र” कहकर सवाल पूछें',
    question: 'Listening for your question…|ಪ್ರಶ್ನೆ ಕೇಳಿ…|अपना सवाल पूछें…',
    review:
      'Say “Send” to confirm or “Cancel” to retry|“ಕಳುಹಿಸಿ” ಅಥವಾ “ರದ್ದು ಮಾಡಿ” ಎಂದು ಹೇಳಿ|“भेजो” या “रद्द करो” कहें',
    edit: 'Review your words|ಪರಿಶೀಲಿಸಿ|जाँचें',
    waiting: 'Getting your answer…|ಉತ್ತರ ಪಡೆಯುತ್ತಿದ್ದೇನೆ…|जवाब आ रहा है…',
    speaking: 'Speaking…|ಮಾತನಾಡುತ್ತಿದ್ದೇನೆ…|बोल रहा हूँ…',
    paused: 'Microphone off|ಮೈಕ್ ಆಫ್|माइक बंद',
  };
  return (
    <dialog
      ref={dialog}
      aria-label="Hey Mitra"
      onCancel={exit}
      onKeyDown={(e) => e.stopPropagation()}
      className="m-auto w-[92vw] max-w-sm max-h-[85dvh] overflow-y-auto overscroll-contain rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] bg-white text-slate-900 dark:bg-slate-900 dark:text-white backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between">
        <strong className="text-lg">Mitra</strong>
        <button
          type="button"
          onClick={exit}
          aria-label={lang('Exit Mitra|ಮುಚ್ಚಿ|बंद करें')}
          className="min-w-11 min-h-11 grid place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
        >
          <X size={20} />
        </button>
      </div>
      <div className="grid place-items-center gap-4 text-center py-3">
        <div
          className={
            'grid size-16 place-items-center rounded-full bg-emerald-700 text-white ring-8 ring-emerald-500/15 ' +
            (listening ? 'motion-safe:animate-pulse' : '')
          }
        >
          {listening ? <Mic /> : <AudioLines />}
        </div>
        <p role="status" className="font-semibold">
          {lang(status[phase])}
        </p>
        {hint && <p role="alert">{hint}</p>}
        {interim && <p className="break-all text-sm">{interim}</p>}
      </div>
      {reviewInChat && <button type="button" className="w-full rounded-xl min-h-12 bg-emerald-800 text-white font-bold" onClick={exit}>{lang('Review in chat|ಚಾಟ್‌ನಲ್ಲಿ ಪರಿಶೀಲಿಸಿ|चैट में जाँचें')}</button>}
      {reply && (
        <p className="max-h-40 overflow-auto whitespace-pre-line break-words leading-relaxed my-3">
          {reply}
        </p>
      )}
      {['review', 'edit'].includes(phase) && (
        <>
          <textarea
            aria-label={lang('Voice draft|ಕರಡು|ड्राफ़्ट')}
            rows={3}
            className="w-full rounded-xl p-3 bg-slate-100 dark:bg-slate-800 text-base"
            value={draft}
            maxLength={2400}
            onFocus={() => setPhase('edit')}
            onChange={(e) => {
              setPhase('edit');
              setDraft(e.target.value);
              setHint('');
            }}
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onClick={confirm}
            className="my-2 w-full rounded-xl p-3 font-bold text-white bg-emerald-700 disabled:opacity-50"
          >
            {command ? lang(commands[command]) : lang('Send|ಕಳುಹಿಸಿ|भेजें')}
          </button>
        </>
      )}
      {['speaking', 'paused', 'review', 'edit'].includes(phase) && (
        <button
          type="button"
          onClick={askAgain}
          className="w-full rounded-xl p-3 bg-emerald-100 text-emerald-900 font-semibold"
        >
          {phase === 'speaking'
            ? lang('Interrupt and ask|ನಿಲ್ಲಿಸಿ ಕೇಳಿ|रोककर पूछें')
            : lang('Ask again|ಮತ್ತೆ ಕೇಳಿ|फिर पूछें')}
        </button>
      )}
      <button
        type="button"
        onClick={exit}
        className="flex items-center justify-center gap-2 w-full min-h-11 p-3"
      >
        <Square size={14} />
        {lang('Stop Mitra|ಮಿತ್ರ ನಿಲ್ಲಿಸಿ|मित्र बंद करें')}
      </button>
    </dialog>
  );
}
