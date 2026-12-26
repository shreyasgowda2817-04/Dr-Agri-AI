import { BriefingButtons } from '../components/chat/FarmBriefing';
import MitraProactiveSettings from '../components/chat/MitraProactiveSettings';
import MitraMemory from '../components/chat/MitraMemory';
import CloudConsent from '../components/chat/CloudConsent';
import MitraAnswerStatus from '../components/chat/MitraAnswerStatus';
import { cloudConsentForMessage } from '../components/chat/mitraCloud';
import { followUpHistory, recentDialogueHistory, voiceSummary } from '../components/chat/mitraRecords';
import Mitra, { MitraStart } from '../components/chat/Mitra';
import ChatOptions from '../components/chat/ChatOptions';
import { commands, recognizeCommand } from '../components/chat/voiceCommands';
import { useSelector } from 'react-redux';
import { routes, translate, hydrate, plainText } from '../components/chat/actions';
import { Cards } from '../components/chat/Cards';
import { MarkdownRenderer as MarkdownMessage } from '../components/chat/MarkdownRenderer';
import { useTranslation } from "react-i18next";
import { useState, useRef, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../services/api';
import useFetchWithCache from '../hooks/useFetchWithCache';
import useSpeechRecognition from '../hooks/useSpeechRecognition';
import { compressCropImage } from '../utils/imageUtils';
import { normalizeLangCode, speakText, stopSpeaking } from '../utils/languageUtils';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Send, Bot, User, Sprout, CloudRain, Tractor, ChevronDown,
  Plus, MessageSquare, Trash2, Edit2, Check, X, ChartArea,
  RadioTower, Thermometer, Wind, Droplets, Umbrella, MapPin, Clock,
  Mic, MicOff, RotateCcw, Copy, Volume2, VolumeX, AlertTriangle,
  ThumbsUp, ThumbsDown, ImagePlus, PhoneCall
} from 'lucide-react';

const EMPTY_MESSAGES = [];
const SUGGESTION_ICONS = [Sprout, CloudRain, Tractor, ChartArea, RadioTower];

const SUGGESTIONS_BY_LANG = {
  en: [
    "What fertilizer is best for my crops?",
    "Should I spray pesticide today given the weather?",
    "How can I improve my farm's yield this season?",
    "Can you help me analyze crop prices?",
    "What's the weather like for my farm today?"
  ],
  kn: [
    "ನನ್ನ ಬೆಳೆಗಳಿಗೆ ಯಾವ ಗೊಬ್ಬರ ಉತ್ತಮವಾಗಿದೆ?",
    "ಇಂದಿನ ಹವಾಮಾನದಲ್ಲಿ ಕೀಟನಾಶಕ ಸಿಂಪಡಿಸಬಹುದೇ?",
    "ಈ ಹಂಗಾಮಿನಲ್ಲಿ ನನ್ನ ತೋಟದ ಇಳುವರಿಯನ್ನು ಹೇಗೆ ಹೆಚ್ಚಿಸುವುದು?",
    "ಬೆಳೆಗಳ ಮಾರುಕಟ್ಟೆ ಬೆಲೆಗಳನ್ನು ವಿಶ್ಲೇಷಿಸಲು ಸಹಾಯ ಮಾಡುವಿರಾ?",
    "ಇಂದು ನನ್ನ ತೋಟದ ಹವಾಮಾನ ಹೇಗಿದೆ?"
  ],
  hi: [
    "मेरी फसलों के लिए कौन सी खाद सबसे अच्छी है?",
    "क्या आज के मौसम में कीटनाशक छिड़काव करना चाहिए?",
    "इस सीज़न में मैं अपनी फसल की उपज कैसे बढ़ा सकता हूँ?",
    "क्या आप फसल के मंडी भाव का विश्लेषण करने में मदद कर सकते हैं?",
    "आज मेरे खेत के लिए मौसम कैसा है?"
  ]
};

const toAgronomySpeechLocale = (rawLang) => {
  const norm = normalizeLangCode(rawLang);
  if (norm === 'kn') return 'kn-IN';
  if (norm === 'hi') return 'hi-IN';
  if (norm === 'te') return 'te-IN';
  if (norm === 'ta') return 'ta-IN';
  return 'en-US';
};

const makeWelcomeMsg = (rawLang = 'en') => {
  const norm = normalizeLangCode(rawLang);
  const copy = {
    en: "Namaste! I'm your Dr Agri AI Assistant. How can I help you today?",
    kn: "ನಮಸ್ಕಾರ! ನಾನು ಡಾ. ಅಗ್ರಿ AI ಸಹಾಯಕ. ಇಂದು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?",
    hi: "नमस्ते! मैं आपका डॉ. एग्री AI सहायक हूँ। आज मैं आपकी कैसे मदद करूँ?"
  };
  return {
    id: 'welcome',
    sender: 'ai',
    text: copy[norm] || copy.en,
    source: 'agronomy_knowledge_engine',
    model_used: norm === 'kn' ? 'ಡಾ. ಅಗ್ರಿ AI' : norm === 'hi' ? 'डॉ. एग्री AI' : 'Dr Agri AI'
  };
};

// ─── RICH MARKDOWN RENDERER ──────────────────────────────────────────
const Agronomy = ({ embedded = false, owner, farmer }) => {
  const { t, i18n } = useTranslation();

  // State for History
  const [sessions, setSessions] = useState(() => {
    const initialWelcome = makeWelcomeMsg(i18n?.language || 'en');
    try {
      const saved = localStorage.getItem('agrivision_chat_history:' + owner);
      let parsed = saved ? JSON.parse(saved) : [];
      parsed = parsed.filter(s => !(s.title === 'New Chat' && s.messages.length <= 1));
      return [{ id: Date.now().toString(), title: 'New Chat', messages: [initialWelcome] }, ...parsed];
    } catch {
      return [{ id: Date.now().toString(), title: 'New Chat', messages: [initialWelcome] }];
    }
  });

  const [activeSessionId, setActiveSessionId] = useState(() => sessions[0].id);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [input, setInput] = useState('');
  const [mitra, setMitra] = useState(false);
  const [loading, setLoading] = useState(false);
  const [language, setLanguage] = useState(() => toAgronomySpeechLocale(i18n?.language || 'en'));
  const [editingChatId, setEditingChatId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState(null);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const [answerMode, setAnswerMode] = useState('short');
  const [useFarmContext, setUseFarmContext] = useState(false);
  const [cloud, allowCloud] = useState(false);
  const [useMemory, setUseMemory] = useState(false);
  useEffect(() => setUseMemory(false), [activeSessionId]);
  const sendLock = useRef(false);
  const [attachedImage, setAttachedImage] = useState(null); // { dataUrl, name }
  const [feedbackByMsg, setFeedbackByMsg] = useState({});
  const [voiceDraftReady, setVoiceDraftReady] = useState(false);

  const navigate = useNavigate();
  const label = translate(language);
  const draftBeforeSpeech = useRef('');
  const imageInputRef = useRef(null);

  const activeSession = sessions.find(s => s.id === activeSessionId) || sessions[0];
  const messages = activeSession?.messages || EMPTY_MESSAGES;

  // Speech Recognition Hook
  const { 
    isListening, 
    transcript, 
    interimTranscript,
    resetTranscript, 
    toggleListening, 
    stopListening,
    error: speechError, 
    hasSupport 
  } = useSpeechRecognition(language, { continuous: false });

  // Sync speech transcript with input for explicit farmer review before sending
  useEffect(() => {
    if (transcript) {
      setInput([draftBeforeSpeech.current, transcript].filter(Boolean).join(' '));
      setVoiceDraftReady(true);
    }
  }, [transcript]);

  // Weather State using global cache
  const { data: weatherData, loading: weatherLoading } = useFetchWithCache('/weather');

  const chatContainerRef = useRef(null);
  const inputRef = useRef(null);

  // Sync sessions to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('agrivision_chat_history:' + owner, JSON.stringify(sessions, (key, value) => ['rows','imageDataUrl','params'].includes(key) ? undefined : value));
    } catch {}
  }, [sessions, owner]);

  // Auto scroll to bottom
  const scrollToBottom = useCallback(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTo({
        top: chatContainerRef.current.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading, activeSessionId, scrollToBottom]);

  // Keep assistant language in sync with global app language
  useEffect(() => {
    setLanguage(toAgronomySpeechLocale(i18n?.language || 'en'));
  }, [i18n?.language]);

  // Refresh welcome greeting for fresh sessions when language changes
  useEffect(() => {
    const welcome = makeWelcomeMsg(language);
    setSessions((prev) =>
      prev.map((s) =>
        s.messages?.length === 1 && s.messages[0]?.id === 'welcome'
          ? { ...s, messages: [welcome] }
          : s
      )
    );
  }, [language]);

  // Handle Speech Synthesis (TTS) with async Chrome voice loading
  const handleToggleSpeak = useCallback((msg) => {
    if (speakingMsgId === msg.id) {
      stopSpeaking();
      setSpeakingMsgId(null);
      return;
    }

    speakText(plainText(msg.text), language || i18n?.language || 'en', {
      rate: 0.95,
      onStart: () => setSpeakingMsgId(msg.id),
      onEnd: () => setSpeakingMsgId(null),
      onError: () => setSpeakingMsgId(null),
      onUnsupported: () => setSpeakingMsgId(null),
    });
  }, [speakingMsgId, language, i18n?.language]);

  // Stop speech synthesis on unmount
  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  // Copy to clipboard
  const handleCopyMessage = async (text, id) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId(null), 2000);
    } catch (err) {
      console.warn("Copy failed:", err);
    }
  };

  const handleNewChat = () => {
    if (isListening && typeof stopListening === 'function') stopListening();
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
    setSpeakingMsgId(null);

    const emptyChat = sessions.find(s => s.title === 'New Chat' && s.messages.length <= 1);
    if (emptyChat) {
      setActiveSessionId(emptyChat.id);
    } else {
      const newSession = {
        id: Date.now().toString(),
        title: 'New Chat',
        messages: [makeWelcomeMsg(language)]
      };
      setSessions(prev => [newSession, ...prev]);
      setActiveSessionId(newSession.id);
    }

    setInput('');
    setAttachedImage(null);
    resetTranscript?.();
    setVoiceDraftReady(false);
    if (window.innerWidth < 768) setIsSidebarOpen(false);
  };

  const handleDeleteChat = (id, e) => {
    e.stopPropagation();
    const updated = sessions.filter(s => s.id !== id);
    if (updated.length === 0) {
      const newSession = { id: Date.now().toString(), title: 'New Chat', messages: [makeWelcomeMsg(language)] };
      setSessions([newSession]);
      setActiveSessionId(newSession.id);
    } else {
      setSessions(updated);
      if (activeSessionId === id) setActiveSessionId(updated[0].id);
    }
  };

  const handleSaveEdit = (id, e) => {
    e.stopPropagation();
    if (editTitle.trim()) {
      setSessions(prev => prev.map(s => s.id === id ? { ...s, title: editTitle.trim() } : s));
    }
    setEditingChatId(null);
  };

  const updateActiveSession = (newMessages) => {
    setSessions(prev => prev.map(s => {
      if (s.id === activeSessionId) {
        let title = s.title;
        if (title === 'New Chat' && newMessages.length > 1) {
          const firstUserMsg = newMessages.find(m => m.sender === 'user');
          if (firstUserMsg) {
            title = firstUserMsg.text.substring(0, 30) + (firstUserMsg.text.length > 30 ? '...' : '');
          }
        }
        return { ...s, title, messages: newMessages };
      }
      return s;
    }));
  };

  const handleImagePick = async (e) => {
    const raw = e.target.files?.[0];
    if (!raw || !raw.type?.startsWith('image/')) return;
    const compressed = await compressCropImage(raw);
    const reader = new FileReader();
    reader.onload = () => {
      setAttachedImage({ dataUrl: String(reader.result || ''), name: compressed.file.name });
    };
    reader.readAsDataURL(compressed.file);
    e.target.value = '';
  };

  const handleFeedback = async (msg, rating) => {
    setFeedbackByMsg((prev) => ({ ...prev, [msg.id]: rating }));
    try {
      await api.post('/chat/feedback', {
        message_id: msg.id,
        rating,
      });
    } catch {
      // non-blocking
    }
  };

  const handleSend = async (textOverride = null, once = false) => {
    // If speech recognition is running, stop it cleanly
    if (isListening && typeof stopListening === 'function') stopListening();
    stopSpeaking();
    setSpeakingMsgId(null);

    const textToSend = typeof textOverride === 'string' ? textOverride : input;
    if ((!textToSend || !textToSend.trim()) && !attachedImage) return;
    if (loading || sendLock.current) return;

    const trimmedText = (textToSend || 'Please inspect this crop leaf image.').trim();
    const direct = recognizeCommand(trimmedText);
    if (!attachedImage && direct && routes[direct] && navigator.onLine === false) {
      navigate(routes[direct][0]);
      return { reviewInChat: false, text: label('Opening page. Records may need internet.|ಪುಟ ತೆರೆಯುತ್ತಿದೆ. ದಾಖಲೆಗಳಿಗೆ ಇಂಟರ್ನೆಟ್ ಬೇಕಾಗಬಹುದು.|पेज खोल रहे हैं। रिकॉर्ड के लिए इंटरनेट चाहिए।'), language };
    }
    const imageToSubmit = attachedImage?.dataUrl || null;

    // Prepare multi-turn history from current session messages
    const previous = once ? messages.slice(0,-2) : messages;
    const historyPayload = recentDialogueHistory(previous);

    const userMsg = {
      id: Date.now().toString(),
      sender: 'user',
      text: trimmedText,
      imageDataUrl: imageToSubmit,
      timestamp: Date.now()
    };
    const newMessages = [...previous, userMsg];
    updateActiveSession(newMessages);
    setInput('');
    setAttachedImage(null);
    setVoiceDraftReady(false);
    if (typeof resetTranscript === 'function') resetTranscript();
    sendLock.current = true;
    setLoading(true);

    try {
      const response = await api.post('/chat/message', {
        message: trimmedText,
        language: language,
        history: followUpHistory(previous, trimmedText, historyPayload),
        thread: activeSessionId,
        answer_mode: answerMode,
        use_farm_context: useFarmContext || once,
        use_memory: owner !== "guest" && useMemory,
        allow_cloud: cloudConsentForMessage({ member: owner !== "guest", consent: cloud, once, photo: Boolean(imageToSubmit) }),
        ...(imageToSubmit ? { image_base64: imageToSubmit } : {}),
      });

      const result = await hydrate(response.data);
      const aiMsg = {
        ...result,
        query: trimmedText,
        id: crypto.randomUUID(),
        sender: 'ai',
        text: response.data.reply,
        source: response.data?.source,
        model_used: response.data?.model_used,
        warning: response.data?.warning,
        citations: response.data?.citations || [],
        follow_up_suggestions: response.data?.follow_up_suggestions || [],
        quick_actions: response.data?.quick_actions || [],
        timestamp: Date.now()
      };
      updateActiveSession([...newMessages, aiMsg]);
      return { reviewInChat: result.needs_permission || result.params?.entry_review || Boolean(result.params?.plan), text: voiceSummary(result, label), language };
    } catch (error) {
      console.error("Agronomy chat error:", error);
      const errorMsg = {
        id: (Date.now() + 1).toString(),
        sender: 'ai',
        text: label("Could not connect. Try again when your internet or server is available.|ಸಂಪರ್ಕ ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.|कनेक्शन नहीं हुआ। फिर कोशिश करें।"),
        isError: true,
        failedText: trimmedText,
        timestamp: Date.now()
      };
      updateActiveSession([...newMessages, errorMsg]);
    } finally {
      sendLock.current = false;
      setLoading(false);
      if (!mitra) setTimeout(() => inputRef.current?.focus(), 100);
    }
  };

  const command = voiceDraftReady && !isListening && !attachedImage ? recognizeCommand(input) : null;
  const runCommand = (commandOverride) => {
    const command = commandOverride || recognizeCommand(input);
    if (!command) return;
    setInput('');
    setVoiceDraftReady(false);
    resetTranscript();
    if (command === 'newChat') handleNewChat();
    else if (command === 'historyPanel') setIsSidebarOpen(true);
    else if (command === 'read') {
      const last = messages.findLast(m => m.sender === 'ai' && !m.isError);
      if (last && speakingMsgId !== last.id) handleToggleSpeak(last);
    } else if (routes[command]) navigate(routes[command][0]);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing && !isListening) {
      e.preventDefault();
      if (command) runCommand();
      else handleSend();
    }
  };

  return (
    <div className={`flex ${embedded ? 'h-[76vh] min-h-[540px] rounded-2xl border border-gray-200 dark:border-gray-800 shadow-sm' : 'h-full'} w-full bg-gray-50 dark:bg-gray-950 transition-colors overflow-hidden relative`}>

      {/* Overlay to close sidebar when clicking outside */}
      {isSidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/40 backdrop-blur-xs z-20"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* ─── LEFT SIDEBAR (History Drawer) ─── */}
      <div className={`${isSidebarOpen ? 'w-72 max-w-[85vw] md:w-80 border-r translate-x-0' : 'w-0 border-r-0 -translate-x-full'} absolute left-0 top-0 z-30 h-full transition-all duration-300 shrink-0 bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-800 flex flex-col overflow-hidden shadow-2xl`}>
        <div className="p-3 sm:p-4 border-b border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/50 flex items-center gap-2">
          <button 
            onClick={handleNewChat}
            className="flex-1 flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-600 text-white py-2 sm:py-2.5 rounded-xl font-bold text-sm transition shadow-md cursor-pointer"
          >
            <Plus size={18} />{t("new_chat")}
          </button>
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="md:hidden p-2 text-gray-500 hover:text-gray-900 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition"
          >
            <X size={18} />
          </button>
        </div>
        
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <p className="text-xs font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest px-2 mb-3 mt-2">{t("chat_history")}</p>
          {sessions.map(session => (
            <div 
              key={session.id}
              onClick={() => {
                setActiveSessionId(session.id);
                setIsSidebarOpen(false);
              }}
              className={`flex items-center justify-between p-3 rounded-xl cursor-pointer transition group min-w-[14rem] ${
                activeSessionId === session.id 
                  ? 'bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-800' 
                  : 'hover:bg-gray-100 dark:hover:bg-gray-800 border border-transparent'
              }`}
            >
              <div className="flex items-center gap-3 overflow-hidden flex-1">
                <MessageSquare size={16} className={activeSessionId === session.id ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'} />
                
                {editingChatId === session.id ? (
                  <input 
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveEdit(session.id, e);
                      if (e.key === 'Escape') setEditingChatId(null);
                    }}
                    autoFocus
                    className="w-full bg-white dark:bg-gray-900 border border-emerald-300 dark:border-emerald-600 text-sm font-medium px-2 py-0.5 rounded outline-none"
                  />
                ) : (
                  <span className={`text-sm truncate font-medium ${activeSessionId === session.id ? 'text-emerald-800 dark:text-emerald-300' : 'text-gray-600 dark:text-gray-400'}`}>
                    {session.title}
                  </span>
                )}
              </div>
              
              <div className="flex items-center gap-1 md:opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition">
                {editingChatId === session.id ? (
                  <>
                    <button onClick={(e) => handleSaveEdit(session.id, e)} className="p-1 text-emerald-500 hover:text-emerald-600"><Check size={14} /></button>
                    <button onClick={(e) => { e.stopPropagation(); setEditingChatId(null); }} className="p-1 text-gray-400 hover:text-red-500"><X size={14} /></button>
                  </>
                ) : (
                  <>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingChatId(session.id);
                        setEditTitle(session.title);
                      }}
                      className="p-1 text-gray-400 hover:text-emerald-500 transition"
                      title="Rename Chat"
                    >
                      <Edit2 size={14} />
                    </button>
                    <button 
                      onClick={(e) => handleDeleteChat(session.id, e)}
                      className="p-1 text-gray-400 hover:text-red-500 transition"
                      title="Delete Chat"
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ─── MAIN CHAT AREA ─── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden max-w-full">
        
        <div className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 px-4 py-1.5 flex items-center gap-3 shrink-0">
          <span className="rounded-xl bg-emerald-700 p-2 text-white"><Sprout size={20}/></span>
          <h1 className="flex-1 text-base font-bold truncate">Dr Agri AI Assistant</h1>
          {speakingMsgId && <button className="p-3" aria-label="Stop reading" onClick={() => { stopSpeaking(); setSpeakingMsgId(null); }}><VolumeX size={20}/></button>}
          {mitra && <Mitra language={language} onSend={handleSend} onCommand={runCommand} onExit={() => setMitra(false)}/>}
          <ChatOptions title={label('Chat options|ಚಾಟ್ ಆಯ್ಕೆಗಳು|चैट विकल्प')} closeLabel={label('Close|ಮುಚ್ಚಿ|बंद करें')}>
            {close => <>
              <MitraStart lang={label} disabled={loading || isListening || Boolean(attachedImage || input.trim())}
                start={() => { close(); stopSpeaking(); setSpeakingMsgId(null); setMitra(true); }}/>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={loading} onClick={() => { close(); handleNewChat(); }} className="inline-flex items-center gap-2 bg-emerald-700 text-white px-4 rounded-xl">
                  <Plus size={18}/>{label('New chat|ಹೊಸ ಚಾಟ್|नई चैट')}
                </button>
            <button
              type="button"
              onClick={() => { close(); setIsSidebarOpen(true); }}
              className="inline-flex items-center gap-1.5 px-3 min-h-[44px] text-base font-bold text-gray-700 dark:text-gray-200 hover:text-emerald-700 dark:hover:text-[#D3F881] transition rounded-xl bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shrink-0 cursor-pointer"
              title="Show Chat History & New Chat"
              aria-label="Toggle Chat History"
            >
              <MessageSquare size={15} />
              <span>{t('history', 'Chats')}</span>
            </button>
              </div>
              <fieldset>
                <legend className="mb-2 font-semibold">{label('Answer length|ಉತ್ತರದ ಉದ್ದ|जवाब की लंबाई')}</legend>
                <div className="flex rounded-xl bg-gray-100 dark:bg-gray-800 p-1">
                  {['short','normal','detailed'].map((mode,i) => (
                    <button key={mode} type="button" aria-pressed={answerMode === mode} onClick={() => setAnswerMode(mode)}
                      className="flex-1 rounded-lg text-sm aria-pressed:bg-emerald-700 aria-pressed:text-white">
                      {label(['Short|ಸಂಕ್ಷಿಪ್ತ|छोटा','Normal|ಸಾಮಾನ್ಯ|सामान्य','Detailed|ವಿವರವಾಗಿ|विस्तृत'][i])}
                    </button>
                  ))}
                </div>
              </fieldset>
            <div className="relative group shrink-0">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                aria-label="Select assistant language"
                className="w-full min-h-11 appearance-none bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 text-base font-medium py-1.5 sm:py-2 pl-2.5 sm:pl-4 pr-7 sm:pr-10 rounded-xl border border-gray-200 dark:border-gray-700 outline-none cursor-pointer focus:ring-2 focus:ring-[#096B50] transition"
              >
                <option value="en-US">English</option>
                <option value="hi-IN">हिंदी (Hindi)</option>
                <option value="kn-IN">ಕನ್ನಡ (Kannada)</option>
                <option value="te-IN">తెలుగు (Telugu)</option>
                <option value="ta-IN">தமிழ் (Tamil)</option>
              </select>
              <ChevronDown size={14} className="absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
            </div>

              <label className="flex items-center gap-3 min-h-11">
                <input type="checkbox" checked={useFarmContext} onChange={e => setUseFarmContext(e.target.checked)} className="size-5 accent-emerald-700"/>
                {label("Use farm records locally|ದಾಖಲೆಗಳನ್ನು ಸ್ಥಳೀಯವಾಗಿ ಬಳಸಿ|रिकॉर्ड स्थानीय रूप से उपयोग करें")}
              </label>
              {owner !== "guest" && <MitraMemory language={language} enabledForChat={useMemory}
                onUse={setUseMemory}
                onClear={() => setSessions(old => old.map(s => ({...s, messages: s.messages.map(m => m.params?.personal ? {...m, params: undefined} : m)})))}
                draftDisabled={loading || isListening || Boolean(attachedImage || input.trim())}
                onDraft={query => { close(); setInput(query); }}
              />}
              {farmer && <MitraProactiveSettings language={language} />}
              {farmer && <BriefingButtons language={language} disabled={loading || isListening || Boolean(attachedImage || input.trim())}
                onAsk={q => { close(); handleSend(q); }} />}
              {owner !== "guest" && <CloudConsent language={language} checked={cloud} onChange={allowCloud} />}
              <Link to={routes.expert[0]} onClick={close} className="gap-3 text-emerald-700 dark:text-emerald-300"><PhoneCall size={18}/>{label(routes.expert[1])}</Link>
              <details>
                <summary className="py-3 cursor-pointer font-semibold">{label('Voice commands|ಧ್ವನಿ ಆಜ್ಞೆಗಳು|आवाज़ से निर्देश')}</summary>
                <p className="text-sm mb-2">{hasSupport ? label('Tap the mic, speak, then tap the command to confirm.|ಮೈಕ್ ಒತ್ತಿ, ಮಾತನಾಡಿ, ನಂತರ ಆಜ್ಞೆಯನ್ನು ಒತ್ತಿ.|माइक दबाकर बोलें, फिर पुष्टि के लिए निर्देश दबाएँ।') : label('Voice input is unavailable in this browser. Type your question instead.|ಧ್ವನಿ ಲಭ್ಯವಿಲ್ಲ. ಪ್ರಶ್ನೆ ಟೈಪ್ ಮಾಡಿ.|आवाज़ उपलब्ध नहीं है। अपना सवाल लिखें।')}</p>
                <ul className="list-disc pl-6">{Object.values(commands).map(c => <li key={c}>{label(c)}</li>)}</ul>
              </details>
              <details><summary className="py-3 cursor-pointer font-semibold">{label(routes.weather[1])}</summary>
        {/* Weather Banner */}
        {!weatherLoading && weatherData ? (
          <div className="max-w-full bg-emerald-50/50 dark:bg-emerald-900/10 border-b border-emerald-100 dark:border-emerald-900/30 px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between text-xs font-medium text-emerald-800 dark:text-emerald-300 flex-wrap gap-3 shrink-0 scrollbar-none">
            <div className="grid gap-3">
              <div className="flex items-center gap-1.5"><MapPin size={14} className="text-emerald-500" /> <span>{weatherData.location_name}</span></div>
              <div className="flex items-center gap-1.5"><Thermometer size={14} className="text-orange-500" /> <span>{weatherData.temperature}°C · {label("Feels like|ಅನುಭವ|महसूस")} {weatherData.feels_like}°C</span></div>
              <div className="flex items-center gap-1.5"><CloudRain size={14} className="text-blue-500" /> <span>{weatherData.weather_condition}</span></div>
              <div className="flex items-center gap-1.5"><Droplets size={14} className="text-cyan-500" /> <span>{t("humidity_")}{weatherData.humidity}%</span></div>
              <div className="flex items-center gap-1.5"><Umbrella size={14} className="text-indigo-500" /> <span>{t("rain_")}{weatherData.rainfall}{t("mm__")}{weatherData.rain_probability}{t("__prob_")}</span></div>
              <div className="flex items-center gap-1.5"><Wind size={14} className="text-teal-500" /> <span>{t("wind_")}{weatherData.wind_speed}{t("m_s")}</span></div>
            </div>
            
            <div className="flex items-center gap-1.5">
              <Clock size={12} /> 
              <span>{new Date(weatherData.retrieved_at * 1000).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
            </div>
          </div>
        ) : weatherLoading ? (
          <div className="max-w-full bg-gray-50 dark:bg-gray-900/50 border-b border-gray-100 dark:border-gray-800 px-6 py-3 flex items-center justify-center shrink-0">
             <div className="flex items-center gap-2 text-xs font-medium text-gray-500 animate-pulse">
               <CloudRain size={14} /> <span>{t("fetching_real_time_w")}</span>
             </div>
          </div>
        ) : (
          <div className="max-w-full bg-red-50/50 dark:bg-red-900/10 border-b border-red-100 dark:border-red-900/30 px-6 py-2.5 flex items-center justify-center text-xs font-medium text-red-800 dark:text-red-300 shrink-0">
             <div className="flex items-center gap-2">
               <MapPin size={14} className="text-red-500" /> 
               <span>{t("weather_data_unavail")}</span>
             </div>
          </div>
        )}

              </details>
            {/* Quick Suggestions (Shown when conversation is short) */}
            {messages.length <= 2 && (
              <div className="flex flex-wrap gap-2 mb-3">
                {(SUGGESTIONS_BY_LANG[normalizeLangCode(language)] || SUGGESTIONS_BY_LANG.en).map((sugText, idx) => {
                  const IconComp = SUGGESTION_ICONS[idx % SUGGESTION_ICONS.length];
                  return (
                    <button
                      key={idx}
                      onClick={() => { close(); handleSend(sugText); }}
                      className="flex items-center gap-2 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 text-xs font-semibold px-3.5 py-1.5 rounded-full hover:bg-emerald-50 dark:hover:bg-emerald-900/30 hover:text-emerald-700 dark:hover:text-emerald-400 hover:border-emerald-300 transition cursor-pointer"
                    >
                      <IconComp size={13} className="text-emerald-500" /> {sugText}
                    </button>
                  );
                })}
              </div>
            )}

            </>}
          </ChatOptions>
        </div>

        {/* Speech Recognition Error Banner */}
        {speechError && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 px-4 py-2 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
              <span>{speechError}</span>
            </div>
            <button onClick={resetTranscript} className="text-amber-700 hover:text-amber-900 dark:hover:text-amber-100 p-1">
              <X size={13} />
            </button>
          </div>
        )}

        {/* Chat Messages Area */}
        <div ref={chatContainerRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 md:p-8 space-y-6 overflow-x-hidden">
          <div className="max-w-4xl mx-auto space-y-6">
            <AnimatePresence initial={false}>
              {messages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className={`flex gap-3 sm:gap-4 ${msg.sender === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
                >
                  {/* Avatar */}
                  <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-2xl hidden sm:flex items-center justify-center shrink-0 shadow-sm ${
                    msg.sender === 'user' 
                      ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900' 
                      : 'bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-emerald-500/20'
                  }`}>
                    {msg.sender === 'user' ? <User size={18} /> : <Bot size={20} />}
                  </div>

                  {/* Message Bubble Container */}
                  <div className="relative min-w-0 max-w-[96%] md:max-w-[80%] flex flex-col gap-1.5">
                    <div className={`rounded-2xl p-4 sm:p-5 ${
                      msg.sender === 'user'
                        ? 'bg-emerald-800 text-white rounded-tr-sm'
                        : msg.isError
                        ? 'bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-900 dark:text-red-200 rounded-tl-sm shadow-sm'
                        : 'bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 text-gray-900 dark:text-gray-100 rounded-tl-sm shadow-xs !pr-11'
                    }`}>
                      {msg.sender === 'user' ? (
                        <div className="space-y-2">
                          {msg.imageDataUrl && (
                            <img src={msg.imageDataUrl} alt="Attached crop" className="w-40 h-28 object-cover rounded-xl border border-white/20" />
                          )}
                          <p className="whitespace-pre-wrap break-words text-base leading-relaxed">{msg.text}</p>
                        </div>
                      ) : (
                        <>
                          <MarkdownMessage content={msg.text} />
                          <MitraAnswerStatus msg={msg} language={language} />
                          {msg.intent && msg.intent !== 'agronomy' && <Cards msg={msg} lang={translate(language)} member={owner !== 'guest'} active={!loading && msg === messages.at(-1) && Boolean(msg.query) && !attachedImage && !input.trim()}
                            allow={() => handleSend(msg.query, true)} />}
                        </>
                      )}

                      {/* Error State with Retry Button */}
                      {msg.isError && msg.failedText && (
                        <button
                          onClick={() => handleSend(msg.failedText)}
                          disabled={loading}
                          className="mt-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-white dark:bg-gray-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition shadow-xs disabled:opacity-50 cursor-pointer"
                        >
                          <RotateCcw size={13} /> Retry
                        </button>
                      )}
                    </div>

                    {/* Action Bar for AI Messages */}
                    {msg.sender === 'ai' && !msg.isError && (
                      <ChatOptions answer title={label('Answer options|ಉತ್ತರದ ಆಯ್ಕೆಗಳು|उत्तर के विकल्प')} closeLabel={label('Close|ಮುಚ್ಚಿ|बंद करें')}>
                        {close => <>
                        <div className="flex flex-wrap gap-2 text-gray-700 dark:text-gray-200 [&_button]:min-w-11 [&_button]:justify-center [&_button]:border [&_button]:rounded-xl [&_button]:px-3">
                        {/* Copy button */}
                        <button
                          onClick={() => handleCopyMessage(msg.text, msg.id)}
                          className="flex items-center gap-1 hover:text-emerald-600 dark:hover:text-emerald-400 transition p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                          title="Copy advice"
                        >
                          {copiedMsgId === msg.id ? (
                            <>
                              <Check size={13} className="text-emerald-500" />
                              <span className="text-xs text-emerald-500 font-semibold">Copied!</span>
                            </>
                          ) : (
                            <>
                              <Copy size={13} />
                              <span className="text-sm">Copy</span>
                            </>
                          )}
                        </button>

                        {/* Read Aloud / TTS button */}
                        <button
                          onClick={() => handleToggleSpeak(msg)}
                          className={`flex items-center gap-1 transition p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer ${
                            speakingMsgId === msg.id 
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold' 
                              : 'hover:text-emerald-600 dark:hover:text-emerald-400'
                          }`}
                          title={speakingMsgId === msg.id ? "Stop voice reading" : "Read aloud"}
                        >
                          {speakingMsgId === msg.id ? (
                            <>
                              <VolumeX size={13} className="text-red-500 animate-pulse" />
                              <span className="text-xs text-emerald-600 dark:text-emerald-400">{t('voice_stop', 'Stop')}</span>
                            </>
                          ) : (
                            <>
                              <Volume2 size={13} />
                              <span className="text-sm">{t('voice_listen', 'Listen')}</span>
                            </>
                          )}
                        </button>

                        {/* Feedback (Helpful / Not Helpful) */}
                        <button
                          type="button"
                          onClick={() => handleFeedback(msg, 'up')}
                          aria-label="Mark response helpful"
                          className={`p-1 rounded transition cursor-pointer ${
                            feedbackByMsg[msg.id] === 'up' ? 'text-[#096B50] dark:text-[#D3F881]' : 'hover:text-[#096B50]'
                          }`}
                        >
                          <ThumbsUp size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(msg, 'down')}
                          aria-label="Mark response not helpful"
                          className={`p-1 rounded transition cursor-pointer ${
                            feedbackByMsg[msg.id] === 'down' ? 'text-rose-500' : 'hover:text-rose-500'
                          }`}
                        >
                          <ThumbsDown size={13} />
                        </button>

                        </div>
                        {msg.model_used && <p className="text-sm break-all">{msg.model_used}</p>}
                        {msg.citations?.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400">
                            <span>Sources:</span>
                            {msg.citations.map((c, ci) => (
                              <span key={ci} className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
                                {c}
                              </span>
                            ))}
                          </div>
                        )}
                        {msg.id === messages.at(-1)?.id && !msg.needs_permission && Array.isArray(msg.follow_up_suggestions) && msg.follow_up_suggestions.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {msg.follow_up_suggestions.filter(sug => typeof sug === 'string' && sug.trim() && sug.length <= 160).slice(0, 4).map((sug, si) => (
                              <button
                                key={si}
                                type="button"
                                disabled={loading || isListening || Boolean(attachedImage || input.trim())}
                                onClick={() => { close(); handleSend(sug); }}
                                className="text-xs font-bold px-2.5 py-1 rounded-xl bg-[#096B50]/10 text-[#096B50] dark:text-[#D3F881] hover:bg-[#096B50]/20 transition cursor-pointer"
                              >
                                + {sug}
                              </button>
                            ))}
                          </div>
                        )}
                        {msg.quick_actions?.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {msg.quick_actions.filter(qa => Object.values(routes).some(([path]) => path === qa.path)).map((qa, qi) => (
                              <Link
                                key={qi}
                                to={qa.path} onClick={close}
                                className="text-xs font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:border-[#096B50]"
                              >
                                {qa.label} →
                              </Link>
                            ))}
                          </div>
                        )}
                        </>}
                      </ChatOptions>
                    )}
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>

            {/* Thinking / Typing Indicator */}
            {loading && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex gap-3 sm:gap-4">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-gradient-to-br from-emerald-500 to-green-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Bot size={20} />
                </div>
                <div className="bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 rounded-2xl rounded-tl-sm p-4 shadow-xs flex items-center gap-3">
                  <div className="flex gap-1.5 items-center">
                    <span className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></span>
                    <span className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></span>
                    <span className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></span>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{t("analyzing farm conter")}...</span>
                </div>
              </motion.div>
            )}
          </div>
        </div>

        {/* Input Area */}
        <div className="bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-t border-gray-200 dark:border-gray-800 p-3 sm:p-4 shrink-0">
          <div className="max-w-4xl mx-auto">
            
            {/* Live Interim Speech Preview */}
            {isListening && interimTranscript && (
              <div className="mb-2 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2 animate-pulse">
                <Mic size={13} className="text-red-500 shrink-0" />
                <span className="truncate">{t('hearing_voice', 'Hearing')}: <em>"{interimTranscript}"</em></span>
              </div>
            )}

            {/* Editable Transcript Review Banner */}
            {voiceDraftReady && input.trim() && !isListening && (
              <div className="mb-1 px-2 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
                {command ? <button type="button" className="rounded-xl bg-emerald-700 text-white font-semibold min-h-11 px-4" onClick={() => runCommand()}>{label(commands[command])} →</button> : <span>{translate(language)('Ready to send|ಕಳುಹಿಸಲು ಸಿದ್ಧ|भेजने के लिए तैयार')}</span>}
                <button
                  type="button"
                  onClick={() => { setInput(''); setVoiceDraftReady(false); }}
                  className="font-bold underline shrink-0"
                >
                  {t('clear_text', 'Clear')}
                </button>
              </div>
            )}

            {/* Attached Image Preview */}
            {attachedImage && (
              <div className="mb-2 flex items-center gap-2.5 bg-[#F7F9F4] dark:bg-gray-800 p-2 rounded-xl border border-gray-200 dark:border-gray-700 w-fit">
                <img src={attachedImage.dataUrl} alt="Selected leaf" className="w-10 h-10 rounded-lg object-cover" />
                <span className="text-xs font-bold text-gray-700 dark:text-gray-200 max-w-[140px] truncate">{attachedImage.name}</span>
                <button type="button" onClick={() => setAttachedImage(null)} className="text-gray-400 hover:text-red-500 p-1">
                  <X size={14} />
                </button>
              </div>
            )}

            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImagePick}
            />

            {/* Input Box */}
            <div className="relative flex items-center gap-1 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-2xl p-1.5 focus-within:ring-2 focus-within:ring-emerald-500 focus-within:border-transparent transition shadow-xs">
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 cursor-pointer"
                title="Attach crop image"
                aria-label="Attach crop image"
              >
                <ImagePlus size={18} />
              </button>

              {hasSupport && (
                <button
                  type="button"
                  onClick={() => {
                    if (isListening) {
                      stopListening();
                    } else {
                      resetTranscript();
                      stopSpeaking();
                      setSpeakingMsgId(null);
                      draftBeforeSpeech.current = input.trim();
                      toggleListening();
                    }
                  }}
                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 transition shadow-xs cursor-pointer ${
                    isListening 
                      ? 'bg-red-500 text-white animate-pulse shadow-red-500/40' 
                      : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700'
                  }`}
                  disabled={loading}
                  title={isListening ? "Stop listening" : "Start speaking"}
                >
                  {isListening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
              )}

              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => { setInput(e.target.value); if (!e.target.value) setVoiceDraftReady(false); }}
                onKeyDown={handleKeyDown}
                aria-label={label('Message|ಸಂದೇಶ|संदेश')}
                placeholder={isListening ? t('listening_speak_now', 'Listening…') : label('Ask Agri AI…|ಪ್ರಶ್ನೆ ಕೇಳಿ…|सवाल पूछें…')}
                disabled={loading}
                className="min-w-0 flex-1 focus:!outline-none focus:!ring-0 border-0 bg-transparent text-gray-900 dark:text-white placeholder-gray-400 text-base outline-none py-2 px-2 disabled:opacity-50"
              />

              <button
                type="button"
                onClick={() => command ? runCommand() : handleSend()}
                disabled={(!input.trim() && !attachedImage) || loading || isListening}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-600 text-white flex items-center justify-center shrink-0 disabled:opacity-40 disabled:bg-gray-300 dark:disabled:bg-gray-700 transition shadow-md cursor-pointer"
                title={command ? label(commands[command]) : "Send message"}
              >
                <Send size={18} className={input.trim() ? "translate-x-0.5 -translate-y-0.5" : ""} />
              </button>
            </div>

            {/* Disclaimer */}
            <p className="text-center text-xs text-gray-500 dark:text-gray-400 mt-2 [@media(max-height:480px)]:hidden">{t("dr agri ai can make mistake")}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default function ScopedAgronomy(props) {
  const user = useSelector(state => state.auth?.user);
  const owner = user?.id && !user.is_guest ? user.id : 'guest';
  const farmer = owner !== 'guest' && String(user?.role || '').toUpperCase() === 'FARMER';
  return <Agronomy key={owner} {...props} owner={owner} farmer={farmer}/>;
}
