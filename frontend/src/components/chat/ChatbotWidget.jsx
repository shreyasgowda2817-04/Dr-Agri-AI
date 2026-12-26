import { followUpHistory, voiceSummary } from './mitraRecords';
import useLauncherPosition from '../../hooks/useLauncherPosition';
import Mitra, { MitraStart } from './Mitra';
import ChatOptions from './ChatOptions';
import { commands, recognizeCommand } from './voiceCommands';
import { Component, useEffect, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  Camera,
  ImagePlus,
  MessageCircle,
  Mic,
  Square,
  Send,
  Copy,
  ThumbsUp,
  ThumbsDown,
  Volume2,
  X,
  History,
  Plus,
  ArrowDown,
  Expand,
  Shrink,
  Trash2,
  CloudSun,
  Store,
  Package,
  ChartColumn,
  Sprout,
  Wallet,
  Headphones,
  Ticket,
  ScanLine,
  UserRound,
  RotateCcw,
  Settings2,
} from 'lucide-react';
import api from '../../services/api';
import { compressCropImage } from '../../utils/imageUtils';
import { speakText, stopSpeaking } from '../../utils/languageUtils';
import useSpeechRecognition from '../../hooks/useSpeechRecognition';
import { Cards, pill } from './Cards';
import {
  locale,
  translate,
  readReply,
  hydrate,
  plainText,
  routes,
} from './actions';
import { MarkdownRenderer, ExpandableResponse } from './MarkdownRenderer';

const uid = () => crypto.randomUUID();
const icon =
  'inline-grid place-items-center min-w-11 min-h-11 rounded-full hover:bg-black/10 disabled:opacity-40';
const quick = [
  ['scan', ScanLine, 'Scan my crop'],
  ['shop', Store, 'Explore marketplace'],
  ['orders', Package, 'Track my order', 'Track My Order|ಆರ್ಡರ್ ಸ್ಥಿತಿ|ऑर्डर ट्रैक करें'],
  ['weather', CloudSun, 'Weather'],
  ['prices', ChartColumn, 'Market prices'],
  ['crops', Sprout, 'My crops'],
  ['finance', Wallet, 'Farm finance'],
  ['expert', UserRound, 'Talk to expert'],
  ['support', Headphones, 'App support', 'App Support|ಆ್ಯಪ್ ಸಹಾಯ|ऐप सहायता'],
  [
    'complaint',
    Ticket,
    'Raise a complaint',
    'Raise a Complaint|ದೂರು ನೀಡಿ|शिकायत करें',
  ],
];
function read(key, fallback) {
  try {
    return JSON.parse(sessionStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage may be disabled */
  }
}
function TypingIndicator() {
  return (
    <p
      className="motion-safe:animate-pulse font-bold text-emerald-700 dark:text-emerald-200"
      role="status"
    >
      •••
    </p>
  );
}
function ChatMessage({
  msg,
  send,
  active,
  close,
  member,
  transcript,
  speak,
  speaking,
  busy,
}) {
  const [rated, rate] = useState(null),
    [status, set] = useState('');
  const lang = translate(msg.language || 'en');
  const mine = msg.sender === 'user';
  const text = plainText(msg.text);
  async function feedback(value) {
    rate(value);
    try {
      await api.post('/chat/feedback', { rating: value, message_id: msg.id });
      set('Thank you');
    } catch {
      rate(null);
      set('Please retry');
    }
  }
  return (
    <article
      className={
        'mb-4 min-w-0 [overflow-wrap:anywhere] ' +
        (mine ? 'ml-auto w-fit max-w-[88%]' : 'w-full')
      }
    >
      <div
        className={
          'p-4 rounded-2xl shadow-sm text-base leading-relaxed ' +
          (mine
            ? 'rounded-br-sm bg-emerald-800 text-white'
            : 'rounded-bl-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700')
        }
      >
        {mine ? (
          <p className="whitespace-pre-wrap">{msg.text}</p>
        ) : (
          <>
            <ExpandableResponse content={msg.text} lang={lang} />
            <Cards
              {...{ msg, lang, close, member, transcript, active }}
              allow={() => send(msg.query, true, true)}
            />
          </>
        )}
        {msg.error && (
          <button
            className={pill}
            disabled={busy}
            onClick={() => send(msg.query, false, true)}
          >
            Retry
          </button>
        )}
      </div>
      <div className="flex items-center flex-wrap text-slate-600 dark:text-slate-300">
        {msg.time && (
          <time className="text-xs px-1">
            {new Date(msg.time).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time>
        )}
        {!mine && !msg.error && (
          <>
            <button
              className={icon}
              aria-label={speaking ? 'Stop speaking' : 'Listen'}
              onClick={() => speak(msg, text)}
            >
              {speaking ? <Square size={17} /> : <Volume2 size={18} />}
            </button>
            <button
              className={icon}
              aria-label="Copy answer"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text);
                  set('Copied');
                } catch {
                  set('Select the text to copy');
                }
              }}
            >
              <Copy size={16} />
            </button>
            {active && msg.query && (
              <button
                className={icon}
                disabled={busy}
                aria-label="Regenerate"
                onClick={() => send(msg.query, false, true)}
              >
                <RotateCcw size={16} />
              </button>
            )}
            {['up', 'down'].map((r, i) => (
              <button
                key={r}
                aria-label={i ? 'Not helpful' : 'Helpful'}
                className={icon}
                disabled={!!rated}
                aria-pressed={rated === r}
                onClick={() => feedback(r)}
              >
                {i ? <ThumbsDown size={16} /> : <ThumbsUp size={16} />}
              </button>
            ))}
            <small role="status">{status}</small>
          </>
        )}
      </div>
    </article>
  );
}
function Widget({ owner, hidden, preferred }) {
  const key = 'dr-assistant:' + owner,
    member = owner !== 'guest';
  const [threads, save] = useState(() => read(key, []));
  const [thread, select] = useState(() => threads[0]?.id || uid());
  const messages = threads.find((x) => x.id === thread)?.messages || [];
  const [mitra, setMitra] = useState(false);
  const [open, show] = useState(false),
    [big, expand] = useState(false),
    [menu, panel] = useState('');
  const [mode, modeSet] = useState(() => read(key + ':mode', 'short'));
  const [language, choose] = useState(() => read(key + ':language', 'auto'));
  const [context, permit] = useState(false),
    [hint, greet] = useState(false);
  const [input, type] = useState(''),
    [busy, wait] = useState(false),
    [partial, stream] = useState('');
  const [photo, attach] = useState(null),
    [warning, warn] = useState(''),
    [speaking, talking] = useState('');
  const [scrollDown, down] = useState(false),
    [ready, review] = useState(false);
  const lock = useRef(false),
    area = useRef(null),
    picker = useRef(null),
    camera = useRef(null),
    launcher = useRef(null),
    dialog = useRef(null);
  const navigate = useNavigate();
  const draftBeforeSpeech = useRef('');
  const base = language === 'auto' ? preferred : language;
  const lang = translate(base);
  const {
    isListening,
    transcript,
    interimTranscript,
    toggleListening,
    stopListening,
    resetTranscript,
    hasSupport,
    error,
  } = useSpeechRecognition(base, { continuous: false });
  useEffect(() => {
    if (transcript) {
      type([draftBeforeSpeech.current, transcript].filter(Boolean).join(' '));
      review(!isListening);
    }
  }, [transcript, isListening]);
  useEffect(() => {
    if (!read('chatbot_greeting_dismissed', false)) {
      const timer = setTimeout(() => greet(true), 1600),
        end = setTimeout(() => greet(false), 7500);
      return () => {
        clearTimeout(timer);
        clearTimeout(end);
      };
    }
  }, []);
  useEffect(() => {
    write(
      key,
      threads.map((t) => ({
        ...t,
        messages: t.messages.map((m) => ({
          ...m,
          rows: undefined,
          params: undefined,
          state: undefined,
        })),
      })),
    );
  }, [threads, key]);
  useEffect(() => {
    write(key + ':language', language);
    write(key + ':mode', mode);
  }, [language, mode, key]);
  useEffect(
    () => () => {
      stopSpeaking();
    },
    [],
  );
  useEffect(() => {
    if (!photo) return;
    return () => URL.revokeObjectURL(photo.url);
  }, [photo]);
  useEffect(() => {
    if (open && !hidden) {
      const el = dialog.current;
      const resize = () => {
        el.style.setProperty(
          '--vh',
          (window.visualViewport?.height || window.innerHeight) + 'px',
        );
        el.style.setProperty(
          '--top',
          (window.visualViewport?.offsetTop || 0) + 'px',
        );
      };
      resize();
      el.focus();
      window.visualViewport?.addEventListener('resize', resize);
      const old = document.body.style.overflow;
      if (innerWidth < 640) document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = old;
        window.visualViewport?.removeEventListener('resize', resize);
      };
    }
  }, [open, hidden]);
  function bottom() {
    if (area.current) area.current.scrollTop = area.current.scrollHeight;
    down(false);
  }
  useEffect(() => {
    bottom();
  }, [thread, open, messages.length, menu, busy]);
  useEffect(() => {
    if (!scrollDown && partial) bottom();
  }, [partial, scrollDown]);
  function dismiss() {
    greet(false);
    write('chatbot_greeting_dismissed', true);
  }
  function close() {
    setMitra(false);
    show(false);
    panel('');
    stopSpeaking();
    talking('');
    stopListening?.();
    setTimeout(() => launcher.current?.focus(), 0);
  }
  function speak(m, text) {
    stopSpeaking();
    talking('');
    if (speaking === m.id) return;
    talking(m.id);
    speakText(text, m.language || base, {
      onEnd: () => talking(''),
      onError: () => talking(''),
    });
  }
  function switchTo(id) {
    select(id);
    panel('');
    type('');
    attach(null);
    warn('');
    resetTranscript?.();
    review(false);
    stopSpeaking();
    talking('');
  }
  const command = ready && !isListening && !photo ? recognizeCommand(input) : null;
  function submitDraft() {
    if (busy || isListening || photo) return;
    if (!command) return send(input);
    runCommand(command);
  }
  function runCommand(command) {
    type('');
    review(false);
    resetTranscript?.();
    if (command === 'newChat') switchTo(uid());
    else if (command === 'historyPanel') panel('history');
    else if (command === 'read') {
      const last = messages.findLast(m => m.sender === 'bot' && m.text);
      if (last) speak(last, plainText(last.text));
      else warn(lang('No answer yet|ಇನ್ನೂ ಉತ್ತರವಿಲ್ಲ|अभी जवाब नहीं है'));
    } else if (routes[command]) {
      close();
      navigate(routes[command][0]);
    }
  }
  function update(list) {
    save((old) =>
      [
        { id: thread, messages: list.slice(-60) },
        ...old.filter((t) => t.id !== thread),
      ].slice(0, 12),
    );
  }
  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (
        !/^(image\/jpeg|image\/webp|image\/png)$/.test(file.type) ||
        file.size > 10 * 1024 * 1024
      )
        throw Error();
      const result = await compressCropImage(file);
      if (!result.width || !result.height || result.file.size > 4 * 1024 * 1024)
        throw Error();
      attach({
        file: result.file,
        url: URL.createObjectURL(result.file),
        key: uid(),
      });
      warn('');
    } catch {
      warn('Choose a clear JPEG, PNG or WebP photo under 10 MB.');
    }
  }
  async function send(
    raw,
    once = false,
    redo = false,
    scan = false,
    fixed = false,
  ) {
    const query = raw.trim();
    if (lock.current || (!query && !scan) || isListening || raw.length > 2400)
      return;
    if (
      /(?:otp|pin|password|passcode|secret|token)\s*(?:is|:|=)?\s*[\w-]*\d{3,}|(?:password|secret|token)\s*(?:is |:|=)\s*\S+|\b\d{6}\b|(?:\d[ -]?){13,19}|xkeysib-/i.test(
        query,
      )
    ) {
      warn('Remove private codes, card details or passwords.');
      return;
    }
    const languageCode =
      language === 'auto' && redo
        ? messages.at(-1)?.language || base
        : language === 'auto' && !fixed
          ? locale(query, base)
          : base;
    const t = translate(languageCode);
    const prev = redo ? messages.slice(0, -2) : messages;
    const list = [
      ...prev,
      {
        sender: 'user',
        text: query || t('Crop photo|ಬೆಳೆ ಫೋಟೋ|फसल की तस्वीर'),
        time: Date.now(),
        id: uid(),
        language: languageCode,
      },
    ];
    lock.current = true;
    wait(true);
    warn('');
    update(list);
    panel('');
    stream('');
    review(false);
    resetTranscript?.();
    type('');
    try {
      let result;
      if (scan) {
        const body = new FormData();
        body.append('file', photo.file);
        body.append('language', languageCode.slice(0, 2));
        body.append('symptoms', query);
        body.append('idempotency_key', photo.key);
        const { data } = await api.post('/ml/predict', body);
        result = {
          intent: 'history',
          reply: t(
            'Scan saved. Review the report for symptoms and next steps.|ವರದಿ ಉಳಿಸಲಾಗಿದೆ.|रिपोर्ट सहेजी गई।',
          ),
          rows: [data],
          actions: ['history', 'expert'],
        };
        attach(null);
      } else {
        const history = prev
          .filter(
            (m, i) =>
              !m.error &&
              (m.sender === 'user'
                ? !prev[i + 1]?.intent ||
                  ['agronomy', 'weather', 'products', 'prices'].includes(
                    prev[i + 1]?.intent,
                  )
                : m.intent === 'agronomy'),
          )
          .slice(-8)
          .map((m) => ({
            role: m.sender === 'user' ? 'user' : 'model',
            content: m.text.slice(0, 4000),
          }));
        const { data } = await api.post('/chat/message', {
          message: query,
          language: languageCode,
          history: followUpHistory(prev, query, history),
          answer_mode: mode,
          use_farm_context: context || once,
          thread,
          stream: typeof ReadableStream !== 'undefined',
        });
        const answer = await readReply(data, stream);
        if (!answer?.reply) throw Error();
        result = await hydrate(answer);
      }
      update([
        ...list,
        {
          ...result,
          id: uid(),
          text: result.reply,
          query: scan ? null : query,
          sender: 'bot',
          time: Date.now(),
          language: languageCode,
        },
      ]);
      return { reviewInChat: result.needs_permission || result.params?.entry_review, text: voiceSummary(result, t), language: languageCode };
    } catch (e) {
      if (scan) {
        update(prev);
        type(query);
        warn(
          'Scan could not be confirmed. Check Scan History before retrying.',
        );
      } else
        update([
          ...list,
          {
            id: uid(),
            error: true,
            query,
            sender: 'bot',
            language: languageCode,
            text:
              e.response?.status === 429
                ? 'Too many requests. Wait a minute and try again.'
                : t(
                    'I couldn’t connect. Check your connection and try again.|ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.|कनेक्शन जाँचें और फिर कोशिश करें।',
                  ),
            actions: ['support'],
          },
        ]);
    } finally {
      lock.current = false;
      wait(false);
      stream('');
    }
  }
  useEffect(() => { if (hidden) setMitra(false); }, [hidden]);
  useLauncherPosition(launcher, !hidden && !open);
  if (hidden) return null;
  return (
    <div
      className={
        'fixed bottom-20 mb-[calc(1rem+env(safe-area-inset-bottom))] md:mb-0 md:bottom-6 right-3 sm:right-6 ' +
        (open ? 'z-[200]' : 'z-30')
      }
    >
      {!open ? (
        <>
          {hint && (
            <div className="absolute right-0 bottom-16 shadow-lg bg-white dark:bg-slate-900 dark:text-white rounded-2xl hidden md:flex items-center pl-4 w-max max-w-[80vw]">
              <button
                onClick={() => {
                  dismiss();
                  show(true);
                }}
              >
                {lang('Need help?|ಸಹಾಯ ಬೇಕೇ?|सहायता चाहिए?')}
              </button>
              <button
                className={icon}
                aria-label="Dismiss greeting"
                onClick={dismiss}
              >
                <X size={16} />
              </button>
            </div>
          )}
          <button
            ref={launcher}
            aria-label="Open AI Assistant"
            className="size-14 rounded-full bg-emerald-700 text-white grid place-items-center shadow-lg ring-2 ring-white"
            onClick={() => {
              dismiss();
              show(true);
            }}
          >
            <MessageCircle />
          </button>
        </>
      ) : (
        <section
          role="dialog"
          ref={dialog}
          tabIndex={-1}
          aria-label="Dr Agri AI Assistant"
          onKeyDown={(e) => {
            if (e.key === 'Escape') close();
            if (e.key === 'Tab' && window.innerWidth < 640) {
              const controls = [
                ...dialog.current.querySelectorAll(
                  'button:not(:disabled),select,a[href],textarea:not(:disabled),input:not([hidden])',
                ),
              ].filter((el) => el.offsetWidth);
              const first = controls[0],
                last = controls.at(-1);
              if (
                e.shiftKey &&
                (document.activeElement === first ||
                  document.activeElement === dialog.current)
              ) {
                e.preventDefault();
                last?.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first?.focus();
              }
            }
          }}
          className={
            'fixed overflow-hidden flex flex-col bg-[#f4f8f6] dark:bg-slate-950 dark:text-slate-100 text-slate-900 inset-x-0 top-[var(--top)] h-[var(--vh)] shadow-2xl outline-none sm:top-auto sm:left-auto sm:right-6 sm:bottom-6 sm:rounded-3xl sm:max-h-[calc(var(--vh)-3rem)] ' +
            (big
              ? 'sm:w-[min(760px,94vw)] sm:h-[92dvh]'
              : 'sm:h-[740px] sm:w-[460px]')
          }
        >
          <header className="bg-emerald-800 text-white pt-[env(safe-area-inset-top)] shrink-0">
            <div className="flex items-center py-2 px-2">
              <Sprout className="mx-2 shrink-0" />
              <strong className="flex-1 leading-tight">
                Dr Agri AI Assistant
              </strong>
              {mitra && <Mitra language={base} onSend={send} onCommand={runCommand} onExit={() => setMitra(false)}/>}
              <ChatOptions title={lang('Chat options|ಚಾಟ್ ಆಯ್ಕೆಗಳು|चैट विकल्प')} closeLabel={lang('Close|ಮುಚ್ಚಿ|बंद करें')}>
                {done => <div className="grid gap-2">
                  <MitraStart lang={lang} disabled={busy || isListening || Boolean(photo || input.trim())}
                    start={() => { done(); stopSpeaking(); talking(''); setMitra(true); }}/>
              <button
                className="flex gap-2 items-center"
                disabled={busy}
                aria-label="New conversation"
                onClick={() => { done(); switchTo(uid()); }}
              >
                <Plus size={20} /> {lang(commands.newChat)}
              </button>
              <button
                className="flex gap-2 items-center"
                disabled={busy}
                aria-label="Chat history"
                onClick={() => { done(); panel('history'); }}
              >
                <History size={19} /> {lang(commands.historyPanel)}
              </button>
              <button
                className="hidden sm:flex gap-2 items-center min-w-11 min-h-11"
                aria-label="Resize"
                onClick={() => { done(); expand(!big); }}
              >
                {big ? <Shrink size={18} /> : <Expand size={18} />} Resize
              </button>
          <div className="grid gap-2 border-b border-emerald-800/10 bg-white dark:bg-slate-900 shrink-0">
            <select
              className="min-h-11 w-full bg-transparent"
              aria-label="Language"
              value={language}
              onChange={(e) => choose(e.target.value)}
            >
              {['Auto', 'English', 'ಕನ್ನಡ', 'हिंदी', 'తెలుగు', 'தமிழ்'].map(
                (l, i) => (
                  <option
                    className="dark:bg-slate-900"
                    key={l}
                    value={
                      ['auto', 'en-US', 'kn-IN', 'hi-IN', 'te-IN', 'ta-IN'][i]
                    }
                  >
                    {l}
                  </option>
                ),
              )}
            </select>
            <select
              className="min-h-11 bg-transparent"
              aria-label="Answer length"
              value={mode}
              onChange={(e) => modeSet(e.target.value)}
            >
              {['Short', 'Normal', 'Detailed'].map((l) => (
                <option
                  className="dark:bg-slate-900"
                  key={l}
                  value={l.toLowerCase()}
                >
                  {l}
                </option>
              ))}
            </select>
            <button
              className="flex items-center gap-2"
              aria-label="Privacy settings"
              onClick={() => { done(); panel('privacy'); }}
            >
              <Settings2 size={19} /> {lang("Privacy|ಗೌಪ್ಯತೆ|गोपनीयता")}
            </button>
          </div>
                  <details>
                    <summary className="py-3 cursor-pointer">{lang('Voice commands|ಧ್ವನಿ ಆಜ್ಞೆಗಳು|आवाज़ से निर्देश')}</summary>
                    <ul className="list-disc pl-6">{Object.values(commands).map(c => <li key={c}>{lang(c)}</li>)}</ul>
                  </details>
                </div>}
              </ChatOptions>
              <button className={icon} aria-label="Minimize" onClick={close}>
                <X />
              </button>
            </div>
          </header>
          <div
            className="overflow-y-auto overscroll-contain min-h-0 flex-1 p-3 sm:p-4"
            ref={area}
            onScroll={(e) => {
              const el = e.currentTarget;
              down(el.scrollHeight - el.scrollTop - el.clientHeight > 120);
            }}
          >
            {menu === 'history' ? (
              <>
                <h3 className="font-bold mb-4">Recent chats in this tab</h3>
                {threads.map((t) => (
                  <div className="flex items-center" key={t.id}>
                    <button
                      className="flex-1 text-left truncate min-h-11"
                      onClick={() => switchTo(t.id)}
                    >
                      {t.messages[0]?.text}
                    </button>
                    <button
                      aria-label="Delete conversation"
                      className={icon}
                      onClick={() => {
                        save(threads.filter((x) => x.id !== t.id));
                        if (t.id === thread) switchTo(uid());
                      }}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                ))}
                <button className={pill} onClick={() => panel('')}>
                  Back to chat
                </button>
              </>
            ) : menu === 'privacy' ? (
              <div className="space-y-4 leading-relaxed">
                <p>
                  Your chats stay in this tab for this account. Delete them in
                  History. Live cards are not stored.
                </p>
                {member && (
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={context}
                      onChange={(e) => permit(e.target.checked)}
                    />{' '}
                    Use my records for answers and include farm details and
                    local weather in AI advice for this session.
                  </label>
                )}
                <button className={pill} onClick={() => panel('')}>
                  Done
                </button>
              </div>
            ) : (
              <>
                {!messages.length && (
                  <div className="pt-3">
                    <p className="text-emerald-800 dark:text-emerald-300 font-medium">
                      {lang(
                        "Namaste! I'm your Dr Agri AI Assistant.|ನಮಸ್ಕಾರ! ನಾನು ನಿಮ್ಮ Dr Agri AI ಸಹಾಯಕ.|नमस्ते! मैं आपका Dr Agri AI सहायक हूँ।",
                      )}
                    </p>
                    <h2 className="text-xl font-bold mt-1 mb-5">
                      {lang(
                        'How can I help you today?|ಇಂದು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?|आज मैं आपकी कैसे मदद करूँ?',
                      )}
                    </h2>
                    <div className="grid grid-cols-2 gap-2">
                      {quick.map(([id, Icon, q, label]) => (
                        <button
                          key={id}
                          className="flex items-center gap-2 text-left p-3 min-h-16 rounded-2xl border border-emerald-800/10 bg-white dark:bg-slate-800 hover:border-emerald-600 font-medium leading-tight [overflow-wrap:anywhere]"
                          onClick={() => send(q, false, false, false, true)}
                        >
                          <Icon
                            className="shrink-0 text-emerald-700 dark:text-emerald-300"
                            size={19}
                          />
                          {lang(label || routes[id][1])}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((msg, i) => (
                  <ChatMessage
                    key={msg.id}
                    {...{ msg, member, send, speak, busy, close }}
                    speaking={speaking === msg.id}
                    active={!busy && i === messages.length - 1}
                    transcript={messages
                      .slice(0, i)
                      .map((m) => m.sender + ' · ' + m.text)
                      .join('\n')
                      .slice(-1800)}
                  />
                ))}
                {busy && (
                  <div className="p-4">
                    <MarkdownRenderer content={partial} pending />
                    <TypingIndicator />
                  </div>
                )}
              </>
            )}
          </div>
          {scrollDown && (
            <button
              className="absolute right-6 bottom-24 p-3 rounded-full shadow-lg bg-emerald-700 text-white"
              aria-label="Latest messages"
              onClick={bottom}
            >
              <ArrowDown size={18} />
            </button>
          )}
          {!menu && (
            <footer className="shrink-0 bg-white dark:bg-slate-900 border-t border-emerald-800/10 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              {photo && (
                <div className="flex gap-2 items-center p-2">
                  <img
                    alt="Crop preview"
                    className="size-14 object-cover rounded-xl"
                    src={photo.url}
                  />
                  <button
                    disabled={busy}
                    className={pill}
                    onClick={() => send(input, false, false, true)}
                  >
                    {lang('Upload, scan & save|ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಉಳಿಸಿ|स्कैन और सेव करें')}
                  </button>
                  <button
                    className={icon}
                    disabled={busy}
                    aria-label="Remove image"
                    onClick={() => attach(null)}
                  >
                    <X />
                  </button>
                </div>
              )}
              {command && <button className={pill} onClick={submitDraft}>{lang(commands[command])} →</button>}
              <p role="status" className="px-2 text-sm">
                {warning ||
                  error ||
                  (isListening
                    ? interimTranscript || 'Listening…'
                    : ready && !command
                      ? 'Ready to send'
                      : '')}
              </p>
              <div className="flex items-center">
                {[picker, camera].map((r, i) => (
                  <input
                    hidden
                    key={i}
                    ref={r}
                    type="file"
                    accept="image/jpeg,image/webp,image/png"
                    capture={i ? 'environment' : undefined}
                    onChange={pick}
                  />
                ))}
                {member && (
                  <>
                    <button
                      aria-label="Attach photo"
                      disabled={busy}
                      className={icon}
                      onClick={() => picker.current.click()}
                    >
                      <ImagePlus size={19} />
                    </button>
                    <button
                      aria-label="Camera"
                      disabled={busy}
                      className={icon}
                      onClick={() => camera.current.click()}
                    >
                      <Camera size={19} />
                    </button>
                  </>
                )}
                <textarea
                  rows={1}
                  aria-label="Message"
                  maxLength={2400}
                  disabled={busy}
                  value={input}
                  onChange={(e) => {
                    type(e.target.value);
                    review(false);
                  }}
                  placeholder={lang(
                    'Type or speak…|ಬರೆಯಿರಿ ಅಥವಾ ಮಾತನಾಡಿ|लिखें या बोलें',
                  )}
                  className="min-w-0 flex-1 resize-none py-3 px-3 rounded-2xl bg-slate-100 dark:bg-slate-800 leading-6 text-[16px]"
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      submitDraft();
                    }
                  }}
                />
                {hasSupport && (
                  <button
                    className={icon}
                    disabled={busy}
                    aria-label="Voice input"
                    onClick={() => {
                      if (!isListening) {
                        stopSpeaking();
                        talking('');
                        draftBeforeSpeech.current = input.trim();
                      }
                      toggleListening();
                    }}
                  >
                    {isListening ? <Square size={17} /> : <Mic size={19} />}
                  </button>
                )}
                {!photo && (
                  <button
                    className={
                      icon +
                      ' bg-emerald-700 text-white hover:bg-emerald-800 ml-1'
                    }
                    disabled={busy || !input.trim() || isListening}
                    aria-label={command ? lang(commands[command]) : 'Send'}
                    onClick={submitDraft}
                  >
                    <Send size={18} />
                  </button>
                )}
              </div>
            </footer>
          )}
        </section>
      )}
    </div>
  );
}
export default class ChatbotWidget extends Component {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <a
        className="fixed bottom-24 right-4 bg-white p-3 rounded-xl"
        href="/support"
      >
        Support
      </a>
    ) : (
      <Entry />
    );
  }
}
function Entry() {
  const { i18n } = useTranslation();
  const user = useSelector((s) => s.auth.user);
  const { pathname } = useLocation();
  const owner = user?.id && !user.is_guest ? user.id : 'guest';
  const hidden =
    /^\/(login|register|forgot-password|reset-password|agronomy|admin|deliveries|seller|onboarding|marketplace\/checkout)(\/|$)/.test(
      pathname,
    );
  const preferred =
    { kn: 'kn-IN', hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN' }[
      (i18n.language || user?.preferred_language || '').slice(0, 2)
    ] || 'en-US';
  return <Widget key={owner} {...{ owner, hidden, preferred }} />;
}
