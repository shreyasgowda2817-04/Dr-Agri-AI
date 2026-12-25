import { useTranslation } from "react-i18next";
import { useState, useRef, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import useFetchWithCache from '../hooks/useFetchWithCache';
import useSpeechRecognition from '../hooks/useSpeechRecognition';
import { compressCropImage } from '../utils/imageUtils';
import { normalizeLangCode, speakText, stopSpeaking } from '../utils/languageUtils';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Send, Bot, User, Sparkles, Sprout, CloudRain, Tractor, ChevronDown,
  Plus, MessageSquare, Trash2, Menu, Edit2, Check, X, ChartArea,
  RadioTower, Thermometer, Wind, Droplets, Umbrella, MapPin, Clock,
  Mic, MicOff, RotateCcw, Copy, Volume2, VolumeX, AlertTriangle, ShieldCheck,
  ThumbsUp, ThumbsDown, ImagePlus, PhoneCall
} from 'lucide-react';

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
    en: "Hello! I am Dr Agri AI, your elite AI Agronomist.\n\nI have access to your saved farm profile, crops, and live local weather data. How can I help you optimize your yield today?",
    kn: "ನಮಸ್ಕಾರ! ನಾನು ಡಾ. ಅಗ್ರಿ AI, ನಿಮ್ಮ ಕೃಷಿ ತಜ್ಞ ಸಹಾಯಕ.\n\nನಿಮ್ಮ ತೋಟದ ಬೆಳೆಗಳು ಮತ್ತು ಸ್ಥಳೀಯ ಹವಾಮಾನದ ಮಾಹಿತಿಯ ಆಧಾರದ ಮೇಲೆ ಇಂದು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?",
    hi: "नमस्ते! मैं डॉ. एग्री AI हूँ, आपका कृषि विशेषज्ञ सहायक।\n\nमैं आपकी फसलों और स्थानीय मौसम की जानकारी के साथ आज आपकी उपज बढ़ाने में कैसे मदद कर सकता हूँ?"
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
const MarkdownMessage = ({ content }) => {
  if (!content) return null;

  const lines = content.split('\n');
  const elements = [];
  let currentList = [];
  let listType = null; // 'ul' or 'ol'

  const flushList = () => {
    if (currentList.length > 0) {
      if (listType === 'ol') {
        elements.push(
          <ol key={`ol-${elements.length}`} className="list-decimal pl-5 space-y-1.5 my-2">
            {currentList.map((item, idx) => (
              <li key={idx} className="text-gray-800 dark:text-gray-200 leading-relaxed">{renderInline(item)}</li>
            ))}
          </ol>
        );
      } else {
        elements.push(
          <ul key={`ul-${elements.length}`} className="space-y-1.5 my-2">
            {currentList.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2 text-gray-800 dark:text-gray-200 leading-relaxed">
                <span className="text-emerald-500 font-bold shrink-0 mt-0.5">•</span>
                <span className="flex-1">{renderInline(item)}</span>
              </li>
            ))}
          </ul>
        );
      }
      currentList = [];
      listType = null;
    }
  };

  const renderInline = (str) => {
    if (!str) return null;
    // Replace bold **text**
    const parts = str.split(/(\*\*.*?\*\*|`.*?`)/g);
    return parts.map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={index} className="font-bold text-gray-900 dark:text-white">{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return <code key={index} className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-mono text-xs border border-emerald-200/50 dark:border-emerald-800/40">{part.slice(1, -1)}</code>;
      }
      return <span key={index}>{part}</span>;
    });
  };

  lines.forEach((rawLine, lineIdx) => {
    const line = rawLine.trim();

    if (!line) {
      flushList();
      elements.push(<div key={`blank-${lineIdx}`} className="h-2" />);
      return;
    }

    // Headers
    if (line.startsWith('### ')) {
      flushList();
      elements.push(
        <h4 key={`h4-${lineIdx}`} className="text-base font-bold text-gray-900 dark:text-white mt-3 mb-1.5 flex items-center gap-1.5">
          {renderInline(line.slice(4))}
        </h4>
      );
      return;
    }
    if (line.startsWith('## ')) {
      flushList();
      elements.push(
        <h3 key={`h3-${lineIdx}`} className="text-lg font-bold text-gray-900 dark:text-white mt-4 mb-2">
          {renderInline(line.slice(3))}
        </h3>
      );
      return;
    }
    if (line.startsWith('# ')) {
      flushList();
      elements.push(
        <h2 key={`h2-${lineIdx}`} className="text-xl font-black text-gray-900 dark:text-white mt-4 mb-2">
          {renderInline(line.slice(2))}
        </h2>
      );
      return;
    }

    // Numbered lists (e.g. "1. ", "2. ")
    const numMatch = line.match(/^(\d+)\.\s+(.*)/);
    if (numMatch) {
      if (listType !== 'ol') flushList();
      listType = 'ol';
      currentList.push(numMatch[2]);
      return;
    }

    // Bullet points (e.g. "• ", "- ", "* ")
    if (line.startsWith('• ') || line.startsWith('- ') || line.startsWith('* ')) {
      if (listType !== 'ul') flushList();
      listType = 'ul';
      currentList.push(line.slice(2));
      return;
    }

    // Callout/Alert lines (starting with 🌱, ⚠️, ✅, 🌦️)
    if (line.startsWith('🌱') || line.startsWith('⚠️') || line.startsWith('✅') || line.startsWith('🌦️')) {
      flushList();
      elements.push(
        <div key={`callout-${lineIdx}`} className="p-3 my-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-800/40 text-emerald-950 dark:text-emerald-100 text-sm font-medium leading-relaxed">
          {renderInline(line)}
        </div>
      );
      return;
    }

    // Regular paragraph
    flushList();
    elements.push(
      <p key={`p-${lineIdx}`} className="text-gray-800 dark:text-gray-200 leading-relaxed my-1">
        {renderInline(line)}
      </p>
    );
  });

  flushList();
  return <div className="space-y-1 text-[15px]">{elements}</div>;
};

// ─── MAIN AGRONOMY COMPONENT ─────────────────────────────────────────
const Agronomy = ({ embedded = false }) => {
  const { t, i18n } = useTranslation();

  // State for History
  const [sessions, setSessions] = useState(() => {
    const initialWelcome = makeWelcomeMsg(i18n?.language || 'en');
    try {
      const saved = localStorage.getItem('agrivision_chat_history');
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
  const [loading, setLoading] = useState(false);
  const [language, setLanguage] = useState(() => toAgronomySpeechLocale(i18n?.language || 'en'));
  const [editingChatId, setEditingChatId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState(null);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const [answerMode, setAnswerMode] = useState('short');
  const [useFarmContext, setUseFarmContext] = useState(true);
  const [attachedImage, setAttachedImage] = useState(null); // { dataUrl, name }
  const [feedbackByMsg, setFeedbackByMsg] = useState({});
  const [voiceDraftReady, setVoiceDraftReady] = useState(false);

  const imageInputRef = useRef(null);

  const activeSession = sessions.find(s => s.id === activeSessionId) || sessions[0];
  const messages = activeSession?.messages || [];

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
  } = useSpeechRecognition(language);

  // Sync speech transcript with input for explicit farmer review before sending
  useEffect(() => {
    if (transcript) {
      setInput(transcript);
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
      localStorage.setItem('agrivision_chat_history', JSON.stringify(sessions));
    } catch {}
  }, [sessions]);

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

    speakText(msg.text, language || i18n?.language || 'en', {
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

  const handleFeedback = async (msg, rating, prevUserQuery = '') => {
    setFeedbackByMsg((prev) => ({ ...prev, [msg.id]: rating }));
    try {
      await api.post('/chat/feedback', {
        message_id: msg.id,
        rating,
        query: prevUserQuery,
        reply: msg.text,
      });
    } catch {
      // non-blocking
    }
  };

  const handleSend = async (textOverride = null) => {
    // If speech recognition is running, stop it cleanly
    if (isListening && typeof stopListening === 'function') stopListening();
    stopSpeaking();
    setSpeakingMsgId(null);

    const textToSend = typeof textOverride === 'string' ? textOverride : input;
    if ((!textToSend || !textToSend.trim()) && !attachedImage) return;
    if (loading) return;

    const trimmedText = (textToSend || 'Please inspect this crop leaf image.').trim();
    const imageToSubmit = attachedImage?.dataUrl || null;

    // Prepare multi-turn history from current session messages
    const historyPayload = messages
      .filter(m => m.id !== 'welcome' && m.text && !m.isError)
      .slice(-8)
      .map(m => ({
        role: m.sender === 'user' ? 'user' : 'model',
        content: m.text
      }));

    const userMsg = {
      id: Date.now().toString(),
      sender: 'user',
      text: trimmedText,
      imageDataUrl: imageToSubmit,
      timestamp: Date.now()
    };
    const newMessages = [...messages, userMsg];
    updateActiveSession(newMessages);
    setInput('');
    setAttachedImage(null);
    setVoiceDraftReady(false);
    if (typeof resetTranscript === 'function') resetTranscript();
    setLoading(true);

    try {
      const response = await api.post('/chat/message', {
        message: trimmedText,
        language: language,
        history: historyPayload,
        answer_mode: answerMode,
        use_farm_context: useFarmContext,
        ...(imageToSubmit ? { image_base64: imageToSubmit } : {}),
      });

      const aiMsg = {
        id: (Date.now() + 1).toString(),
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
    } catch (error) {
      console.error("Agronomy chat error:", error);
      const errorMsg = {
        id: (Date.now() + 1).toString(),
        sender: 'ai',
        text: "I'm sorry, I'm having trouble connecting to the agronomy intelligence engine right now. Please tap Retry to try again.",
        isError: true,
        failedText: trimmedText,
        timestamp: Date.now()
      };
      updateActiveSession([...newMessages, errorMsg]);
    } finally {
      setLoading(false);
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className={`flex ${embedded ? 'h-[76vh] min-h-[540px] rounded-2xl border border-gray-200 dark:border-gray-800 shadow-sm' : 'h-[calc(100vh-4rem)] sm:h-[calc(100vh-5rem)]'} w-full bg-gray-50 dark:bg-gray-950 transition-colors overflow-hidden relative`}>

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
              
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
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
        
        {/* Header */}
        <div className="bg-white/80 dark:bg-gray-900/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 p-3 sm:p-4 px-3 sm:px-6 flex justify-between items-center z-10 shrink-0 gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="p-1.5 sm:p-2 -ml-1 text-gray-500 hover:text-gray-900 dark:hover:text-white transition rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 bg-white dark:bg-gray-800 shadow-sm border border-gray-200 dark:border-gray-700 md:border-transparent md:shadow-none shrink-0 cursor-pointer"
              title="Show Chat History & New Chat"
            >
              <Menu size={18} className="sm:w-5 sm:h-5" />
            </button>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-emerald-400 to-green-600 flex items-center justify-center text-white shadow-lg shadow-emerald-500/20 shrink-0">
              <Sparkles size={16} className="sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-xl font-bold text-gray-900 dark:text-white leading-tight truncate">{t("dr agri ai")}</h1>
              <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest hidden sm:block truncate">{t("context_aware_agrono")}</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            <label className="hidden md:inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 px-2.5 py-1.5 rounded-xl cursor-pointer">
              <input
                type="checkbox"
                checked={useFarmContext}
                onChange={(e) => setUseFarmContext(e.target.checked)}
                className="accent-[#096B50]"
              />
              <span>{t('farm_context', 'Farm Context')}</span>
            </label>

            <div className="inline-flex bg-gray-100 dark:bg-gray-800 rounded-xl p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setAnswerMode('short')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  answerMode === 'short' ? 'bg-[#096B50] text-white' : 'text-gray-600 dark:text-gray-300'
                }`}
              >
                {t('short_mode', 'Short')}
              </button>
              <button
                type="button"
                onClick={() => setAnswerMode('detailed')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  answerMode === 'detailed' ? 'bg-[#096B50] text-white' : 'text-gray-600 dark:text-gray-300'
                }`}
              >
                {t('detailed_mode', 'Detailed')}
              </button>
            </div>

            <div className="relative group shrink-0">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                aria-label="Select assistant language"
                className="appearance-none bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 text-xs sm:text-sm font-bold py-1.5 sm:py-2 pl-2.5 sm:pl-4 pr-7 sm:pr-10 rounded-xl border border-gray-200 dark:border-gray-700 outline-none cursor-pointer focus:ring-2 focus:ring-[#096B50] transition"
              >
                <option value="en-US">English</option>
                <option value="hi-IN">हिंदी (Hindi)</option>
                <option value="kn-IN">ಕನ್ನಡ (Kannada)</option>
                <option value="te-IN">తెలుగు (Telugu)</option>
                <option value="ta-IN">தமிழ் (Tamil)</option>
              </select>
              <ChevronDown size={14} className="absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
            </div>

            <Link
              to="/consult"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-[#096B50]/10 text-[#096B50] dark:text-[#D3F881] hover:bg-[#096B50]/20 transition"
            >
              <PhoneCall size={14} /> {t('human_expert', 'Human Expert')}
            </Link>
          </div>
        </div>
        
        {/* Weather Banner */}
        {!weatherLoading && weatherData ? (
          <div className="max-w-full bg-emerald-50/50 dark:bg-emerald-900/10 border-b border-emerald-100 dark:border-emerald-900/30 px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between text-xs font-medium text-emerald-800 dark:text-emerald-300 overflow-x-auto whitespace-nowrap shrink-0 scrollbar-none">
            <div className="flex items-center gap-6">
              <div className="flex items-center gap-1.5"><MapPin size={14} className="text-emerald-500" /> <span>{weatherData.location_name}</span></div>
              <div className="flex items-center gap-1.5"><Thermometer size={14} className="text-orange-500" /> <span>{weatherData.temperature}{t("_c__feels")}{weatherData.feels_like}{t("_c_")}</span></div>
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
        <div ref={chatContainerRef} className="flex-1 overflow-y-scroll p-4 md:p-8 space-y-6 overflow-x-hidden">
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
                  <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
                    msg.sender === 'user' 
                      ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900' 
                      : 'bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-emerald-500/20'
                  }`}>
                    {msg.sender === 'user' ? <User size={18} /> : <Bot size={20} />}
                  </div>

                  {/* Message Bubble Container */}
                  <div className="max-w-[88%] md:max-w-[80%] flex flex-col gap-1.5">
                    <div className={`rounded-2xl p-4 sm:p-5 ${
                      msg.sender === 'user'
                        ? 'bg-gray-900 dark:bg-gray-800 text-white rounded-tr-sm shadow-md'
                        : msg.isError
                        ? 'bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-900 dark:text-red-200 rounded-tl-sm shadow-sm'
                        : 'bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 text-gray-900 dark:text-gray-100 rounded-tl-sm shadow-xs'
                    }`}>
                      {msg.sender === 'user' ? (
                        <div className="space-y-2">
                          {msg.imageDataUrl && (
                            <img src={msg.imageDataUrl} alt="Attached crop" className="w-40 h-28 object-cover rounded-xl border border-white/20" />
                          )}
                          <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{msg.text}</p>
                        </div>
                      ) : (
                        <MarkdownMessage content={msg.text} />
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
                      <div className="flex items-center gap-2 px-1 text-xs text-gray-400 dark:text-gray-500">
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
                              <span className="text-xs hidden sm:inline">Copy</span>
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
                              <span className="text-xs hidden sm:inline">{t('voice_listen', 'Listen')}</span>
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

                        {/* Intelligence Source Badge */}
                        <span className="ml-auto text-xs uppercase tracking-wider font-bold text-gray-400 dark:text-gray-600 flex items-center gap-1">
                          <ShieldCheck size={11} className="text-emerald-500/70" />
                          {msg.source === 'gemini' ? (msg.model_used || t('dr agri ai', 'Dr Agri AI')) : t('dr agri ai', 'Dr Agri AI')}
                        </span>
                      </div>
                    )}

                    {/* Citations, Quick Actions & Follow-Up Questions */}
                    {msg.sender === 'ai' && !msg.isError && (msg.citations?.length > 0 || msg.follow_up_suggestions?.length > 0) && (
                      <div className="space-y-2 pt-1 px-1">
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
                        {msg.follow_up_suggestions?.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {msg.follow_up_suggestions.map((sug, si) => (
                              <button
                                key={si}
                                type="button"
                                onClick={() => handleSend(sug)}
                                className="text-xs font-bold px-2.5 py-1 rounded-xl bg-[#096B50]/10 text-[#096B50] dark:text-[#D3F881] hover:bg-[#096B50]/20 transition cursor-pointer"
                              >
                                + {sug}
                              </button>
                            ))}
                          </div>
                        )}
                        {msg.quick_actions?.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {msg.quick_actions.map((qa, qi) => (
                              <Link
                                key={qi}
                                to={qa.path}
                                className="text-xs font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:border-[#096B50]"
                              >
                                {qa.label} →
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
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
            
            {/* Quick Suggestions (Shown when conversation is short) */}
            {messages.length <= 2 && (
              <div className="flex flex-wrap gap-2 mb-3">
                {(SUGGESTIONS_BY_LANG[normalizeLangCode(language)] || SUGGESTIONS_BY_LANG.en).map((sugText, idx) => {
                  const IconComp = SUGGESTION_ICONS[idx % SUGGESTION_ICONS.length];
                  return (
                    <button
                      key={idx}
                      onClick={() => handleSend(sugText)}
                      className="flex items-center gap-2 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 text-xs font-semibold px-3.5 py-1.5 rounded-full hover:bg-emerald-50 dark:hover:bg-emerald-900/30 hover:text-emerald-700 dark:hover:text-emerald-400 hover:border-emerald-300 transition cursor-pointer"
                    >
                      <IconComp size={13} className="text-emerald-500" /> {sugText}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Live Interim Speech Preview */}
            {isListening && interimTranscript && (
              <div className="mb-2 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2 animate-pulse">
                <Mic size={13} className="text-red-500 shrink-0" />
                <span className="truncate">{t('hearing_voice', 'Hearing')}: <em>"{interimTranscript}"</em></span>
              </div>
            )}

            {/* Editable Transcript Review Banner */}
            {voiceDraftReady && input.trim() && !isListening && (
              <div className="mb-2 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                <span>{t('voice_captured_review', 'Voice transcript captured — review or edit below before sending.')}</span>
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
            <div className="relative flex items-center gap-2 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-2xl p-1.5 focus-within:ring-2 focus-within:ring-emerald-500 focus-within:border-transparent transition shadow-xs">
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
                      toggleListening();
                    }
                  }}
                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 transition shadow-xs cursor-pointer ${
                    isListening 
                      ? 'bg-red-500 text-white animate-pulse shadow-red-500/40' 
                      : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700'
                  }`}
                  title={isListening ? "Stop listening" : "Start speaking"}
                >
                  {isListening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
              )}

              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={isListening ? t('listening_speak_now', 'Listening... Speak now') : t('Ask Agri AI', 'Ask Agri AI about crops, fertilizers, pest diseases...', { lng: normalizeLangCode(language) })}
                disabled={loading}
                className="w-full bg-transparent text-gray-900 dark:text-white placeholder-gray-400 text-[15px] outline-none py-2 px-2 disabled:opacity-50"
              />

              <button
                type="button"
                onClick={() => handleSend()}
                disabled={!input.trim() || loading}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-600 text-white flex items-center justify-center shrink-0 disabled:opacity-40 disabled:bg-gray-300 dark:disabled:bg-gray-700 transition shadow-md cursor-pointer"
                title="Send message"
              >
                <Send size={18} className={input.trim() ? "translate-x-0.5 -translate-y-0.5" : ""} />
              </button>
            </div>

            {/* Disclaimer */}
            <p className="text-center text-xs font-bold text-gray-400 dark:text-gray-600 mt-2.5 uppercase tracking-wider">{t("dr agri ai can make mistake")}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Agronomy;
