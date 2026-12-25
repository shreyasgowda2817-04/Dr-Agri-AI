import { useTranslation } from "react-i18next";
import { useState, useRef, useEffect } from "react";
import api from "../../services/api";
import { fetchWithCache } from "../../hooks/useFetchWithCache";
import useSpeechRecognition from "../../hooks/useSpeechRecognition";
import { normalizeLangCode, speakText, stopSpeaking } from "../../utils/languageUtils";
import { motion, AnimatePresence } from "framer-motion";
import {
  MessageCircle,
  X,
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
  Sparkles,
  RotateCcw
} from "lucide-react";
import { useSelector } from "react-redux";
import { useLocation } from "react-router-dom";

const toWidgetLocale = (raw) => {
  const code = normalizeLangCode(raw);
  if (code === "kn") return "kn-IN";
  if (code === "hi") return "hi-IN";
  if (code === "te") return "te-IN";
  if (code === "ta") return "ta-IN";
  return "en-US";
};

const GREETING_TEMPLATES = {
  en: {
    morning: "Good morning",
    afternoon: "Good afternoon",
    evening: "Good evening",
    night: "Good night",
    defaultBot: "Hello! I am your AI Agriculture Expert. Ask me anything.",
    alertPrefix: "Your last scan detected",
    alertSuffix: "Please review the recommended treatment.",
    helpLine: "How can I assist you with your farm today?",
  },
  kn: {
    morning: "ಶುಭೋದಯ",
    afternoon: "ಶುಭ ಮಧ್ಯಾಹ್ನ",
    evening: "ಶುಭ ಸಂಜೆ",
    night: "ಶುಭ ರಾತ್ರಿ",
    defaultBot: "ನಮಸ್ಕಾರ! ನಾನು ನಿಮ್ಮ AI ಕೃಷಿ ಸಹಾಯಕ. ಬೆಳೆಗಳ ಬಗ್ಗೆ ಏನು ಬೇಕಾದರೂ ಕೇಳಿ.",
    alertPrefix: "ನಿಮ್ಮ ಕೊನೆಯ ಸ್ಕ್ಯಾನ್‌ನಲ್ಲಿ ಪತ್ತೆಯಾಗಿದೆ:",
    alertSuffix: "ದಯವಿಟ್ಟು ಸೂಚಿಸಿದ ಆರೈಕೆ ಕ್ರಮಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.",
    helpLine: "ಇಂದು ನಿಮ್ಮ ತೋಟಕ್ಕೆ ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?",
  },
  hi: {
    morning: "सुप्रभात",
    afternoon: "नमस्कार",
    evening: "शुभ संध्या",
    night: "शुभ रात्रि",
    defaultBot: "नमस्ते! मैं आपका AI कृषि विशेषज्ञ हूँ। फसल से जुड़ा कोई भी सवाल पूछें।",
    alertPrefix: "आपके पिछले स्कैन में पाया गया:",
    alertSuffix: "कृपया सुझाए गए उपचार की जांच करें।",
    helpLine: "आज मैं आपके खेत की क्या मदद कर सकता हूँ?",
  },
};

const ChatbotWidget = () => {
  const { t, i18n } = useTranslation();
  const { user } = useSelector((state) => state.auth);
  const location = useLocation();

  const isHiddenWorkspace =
    location.pathname.startsWith("/login") ||
    location.pathname.startsWith("/register") ||
    location.pathname.startsWith("/forgot-password") ||
    location.pathname.startsWith("/reset-password") ||
    location.pathname.startsWith("/agronomy") ||
    location.pathname.startsWith("/admin") ||
    location.pathname.startsWith("/deliveries") ||
    location.pathname.startsWith("/seller") ||
    location.pathname.startsWith("/marketplace") ||
    location.pathname.startsWith("/onboarding");

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState(() => {
    try {
      if (sessionStorage.getItem("chat_session_active") === "true") {
        return JSON.parse(
          sessionStorage.getItem("chatbot_widget_messages") || "[]"
        );
      }
    } catch (error) {
      console.error("Could not restore chat history:", error);
    }
    return [];
  });

  const [input, setInput] = useState("");
  const [language, setLanguage] = useState(() =>
    toWidgetLocale(i18n?.language || user?.preferred_language || "en")
  );
  const [answerMode, setAnswerMode] = useState("short");
  const [voiceTranscriptReady, setVoiceTranscriptReady] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [speakingIdx, setSpeakingIdx] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showProactiveBubble, setShowProactiveBubble] = useState(false);
  const [proactiveGreeting, setProactiveGreeting] = useState("");

  const messagesEndRef = useRef(null);
  const loadingRef = useRef(false);
  const requestIdRef = useRef(0);
  const greetedKeyRef = useRef(null);

  const {
    isListening,
    transcript,
    interimTranscript,
    resetTranscript,
    toggleListening,
    stopListening,
    error: speechError,
    hasSupport,
  } = useSpeechRecognition(language, { continuous: false });

  // Sync widget voice language with global UI language changes
  useEffect(() => {
    setLanguage(toWidgetLocale(i18n?.language || user?.preferred_language || "en"));
  }, [i18n?.language, user?.preferred_language]);

  // Populate editable input as voice recognition captures speech
  useEffect(() => {
    if (transcript) {
      setInput(transcript);
      if (!isListening) {
        setVoiceTranscriptReady(true);
      }
    }
  }, [transcript, isListening]);

  useEffect(() => {
    if (sessionStorage.getItem("chat_session_active") === "true") {
      sessionStorage.setItem("chatbot_widget_messages", JSON.stringify(messages));
    }
  }, [messages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    return () => {
      stopListening?.();
      stopSpeaking();
    };
  }, [stopListening]);

  useEffect(() => {
    const generateGreeting = async () => {
      if (isHiddenWorkspace) return;
      const saved = sessionStorage.getItem("chatbot_widget_messages");
      if (
        sessionStorage.getItem("chat_session_active") === "true" &&
        saved &&
        JSON.parse(saved).length > 0
      ) {
        return;
      }

      const uiCode = normalizeLangCode(i18n?.language || language);
      const dict = GREETING_TEMPLATES[uiCode] || GREETING_TEMPLATES.en;

      const isDismissed = sessionStorage.getItem("chatbot_greeting_dismissed") === "true";

      if (!user) {
        greetedKeyRef.current = null;
        setProactiveGreeting(dict.defaultBot);
        setMessages((prev) => (prev.length ? prev : [{ text: dict.defaultBot, sender: "bot" }]));
        if (!isDismissed) {
          setTimeout(() => setShowProactiveBubble(true), 2000);
          setTimeout(() => setShowProactiveBubble(false), 8000);
        }
        return;
      }

      const greetKey = `${user.id || user._id || user.email}:${uiCode}`;
      if (greetedKeyRef.current === greetKey) return;
      greetedKeyRef.current = greetKey;

      try {
        const histRes = await fetchWithCache("/reports/history").catch(() => ({ data: [] }));
        const hour = new Date().getHours();
        let timeGreeting = dict.morning;
        if (hour >= 12 && hour < 17) timeGreeting = dict.afternoon;
        else if (hour >= 17 && hour < 20) timeGreeting = dict.evening;
        else if (hour >= 20) timeGreeting = dict.night;

        let greeting = `${timeGreeting}, ${user.name || "Farmer"}!\n`;
        let hasAlert = false;

        if (histRes.data?.length > 0) {
          const latest = histRes.data[0];
          if (latest.severity === "High") {
            const diseaseLabel = (latest.disease_name || "a crop issue").replace(/___/g, " ");
            greeting += `\n${dict.alertPrefix} ${diseaseLabel}. ${dict.alertSuffix}`;
            hasAlert = true;
          }
        }
        if (!hasAlert) {
          greeting += `\n${dict.helpLine}`;
        }

        setProactiveGreeting(greeting);
        setMessages((prev) =>
          prev.some((m) => m.sender === "user") || prev.length > 1
            ? prev
            : [{ text: greeting, sender: "bot" }]
        );
        if (!isDismissed) {
          setTimeout(() => setShowProactiveBubble(true), 2000);
          setTimeout(() => setShowProactiveBubble(false), 8000);
        }
      } catch (error) {
        console.error("Greeting error:", error);
      }
    };

    generateGreeting();
  }, [user, isHiddenWorkspace, i18n?.language, language]);

  const handleToggleMessageSpeak = async (idx, text) => {
    if (speakingIdx === idx) {
      stopSpeaking();
      setSpeakingIdx(null);
      return;
    }
    setSpeakingIdx(idx);
    await speakText(text, language, {
      onEnd: () => setSpeakingIdx(null),
      onError: () => setSpeakingIdx(null),
    });
  };

  const handleSend = async (text = input) => {
    const trimmedText = String(text || "").trim();
    if (!trimmedText || loadingRef.current) return;

    if (isListening) stopListening?.();
    loadingRef.current = true;
    setIsLoading(true);

    const requestId = ++requestIdRef.current;

    const historyPayload = messages
      .filter((m) => !m.isTyping && m.text && m.text !== "..." && !m.isError)
      .slice(-8)
      .map((m) => ({
        role: m.sender === "user" ? "user" : "model",
        content: m.text,
      }));

    setMessages((prev) => [
      ...prev,
      { text: trimmedText, sender: "user" },
      { text: "...", sender: "bot", isTyping: true },
    ]);

    setInput("");
    setVoiceTranscriptReady(false);
    resetTranscript?.();

    try {
      const payload = {
        message: trimmedText,
        language,
        history: historyPayload,
      };
      if (answerMode !== "short") {
        payload.answer_mode = answerMode;
      }
      const res = await api.post("/chat/message", payload);
      if (requestId !== requestIdRef.current) return;

      const reply = res.data?.reply;
      if (!reply) {
        throw new Error("The chatbot returned an empty response.");
      }

      setMessages((prev) => {
        const withoutTyping = prev.filter((m) => !m.isTyping);
        return [
          ...withoutTyping,
          { text: reply, sender: "bot", source: res.data?.source },
        ];
      });

      if (voiceEnabled) {
        await speakText(reply, language, {
          onEnd: () => setSpeakingIdx(null),
        });
      }
    } catch (error) {
      console.error("Chat API error:", error);
      if (requestId !== requestIdRef.current) return;

      setMessages((prev) => [
        ...prev.filter((m) => !m.isTyping),
        {
          text:
            "I'm sorry, I'm having trouble connecting to my AI brain right now. Please tap Retry to try again.",
          sender: "bot",
          isError: true,
          failedText: trimmedText,
        },
      ]);
    } finally {
      if (requestId === requestIdRef.current) {
        loadingRef.current = false;
        setIsLoading(false);
      }
    }
  };

  const handleClose = () => {
    setIsOpen(false);
    setInput("");
    stopListening?.();
    stopSpeaking();
    setSpeakingIdx(null);

    try {
      sessionStorage.setItem("chat_session_active", "false");
      sessionStorage.setItem("chatbot_greeting_dismissed", "true");
      sessionStorage.removeItem("chatbot_widget_messages");
    } catch {}

    setTimeout(() => {
      setMessages(
        proactiveGreeting
          ? [{ text: proactiveGreeting, sender: "bot" }]
          : []
      );
    }, 300);
  };

  if (isHiddenWorkspace) {
    return null;
  }

  return (
    <div className={`fixed bottom-20 mb-4 md:mb-0 pb-[env(safe-area-inset-bottom,0px)] md:bottom-6 md:pb-0 right-3 sm:right-6 ${isOpen ? 'z-50' : 'z-30'} max-w-[calc(100vw-1.5rem)] sm:max-w-[calc(100vw-2rem)]`}>
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 50, scale: 0.9 }}
            className="bg-white dark:bg-[#13261F] w-[calc(100vw-1.5rem)] max-w-sm sm:w-96 rounded-2xl shadow-2xl border border-gray-200 dark:border-[#1E3B2F] overflow-hidden mb-2 sm:mb-4 flex flex-col h-[75vh] max-h-[520px]"
          >
            <div className="bg-gradient-to-r from-[#047857] to-[#096B50] p-3.5 sm:p-4 text-white flex justify-between items-center shadow-md">
              <div>
                <h3 className="font-bold text-lg flex items-center gap-2">
                  <Sparkles size={18} className="text-yellow-300" />
                  {t("ai_assistant", "AI Assistant")}
                </h3>
                <p className="text-xs text-emerald-100 font-medium">
                  {t("proactive_farm_intel", "Dr Agri Assistant")}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const nextValue = !voiceEnabled;
                    setVoiceEnabled(nextValue);
                    if (!nextValue) {
                      stopSpeaking();
                      setSpeakingIdx(null);
                    }
                  }}
                  className="text-emerald-100 hover:text-white transition cursor-pointer"
                  title={voiceEnabled ? t("voice_auto_read_on", "Voice replies on") : t("voice_auto_read_off", "Voice replies off")}
                  aria-label={voiceEnabled ? "Mute voice replies" : "Enable voice replies"}
                >
                  {voiceEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
                </button>

                <button
                  type="button"
                  onClick={handleClose}
                  className="text-emerald-100 hover:text-white transition cursor-pointer"
                  aria-label="Close chatbot"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="bg-emerald-50 dark:bg-[#0D1A15] p-2 border-b border-emerald-100 dark:border-[#1E3B2F] flex items-center justify-between gap-2 px-3">
              <select
                className="bg-transparent text-xs sm:text-sm font-medium text-emerald-950 dark:text-emerald-200 outline-none cursor-pointer"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                aria-label="Select voice language"
              >
                <option value="en-US">English</option>
                <option value="hi-IN">हिंदी (Hindi)</option>
                <option value="kn-IN">ಕನ್ನಡ (Kannada)</option>
                <option value="te-IN">తెలుగు (Telugu)</option>
                <option value="ta-IN">தமிழ் (Tamil)</option>
              </select>
              <button
                type="button"
                onClick={() => setAnswerMode((m) => (m === "short" ? "detailed" : "short"))}
                className="text-xs font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-[#13261F] text-[#047857] dark:text-[#D3F881] border border-[#047857]/20 hover:bg-[#047857]/10 cursor-pointer"
              >
                {answerMode === "short" ? t("short_mode", "Short") : t("detailed_mode", "Detailed")}
              </button>
            </div>

            {speechError && (
              <div className="px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                <span>{speechError}</span>
                <button type="button" onClick={resetTranscript} aria-label="Dismiss speech notice" className="p-0.5">
                  <X size={13} />
                </button>
              </div>
            )}

            <div className="flex-1 p-4 overflow-y-auto bg-gray-50 dark:bg-[#0D1A15] flex flex-col gap-3">
              {messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`max-w-[86%] flex flex-col gap-1 ${
                    msg.sender === "user" ? "self-end items-end" : "self-start items-start"
                  }`}
                >
                  <div
                    className={`p-3 rounded-2xl text-sm shadow-xs whitespace-pre-wrap ${
                      msg.sender === "user"
                        ? "bg-[#047857] text-white rounded-br-none"
                        : msg.isError
                        ? "bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 border border-red-200 dark:border-red-800 rounded-bl-none"
                        : "bg-white dark:bg-[#13261F] text-gray-800 dark:text-gray-100 border border-gray-100 dark:border-[#1E3B2F] rounded-bl-none"
                    }`}
                  >
                    {msg.text}

                    {msg.isError && msg.failedText && (
                      <button
                        type="button"
                        onClick={() => handleSend(msg.failedText)}
                        className="mt-2 text-xs font-semibold text-[#047857] bg-white hover:bg-emerald-50 border border-emerald-300 px-2.5 py-1 rounded-lg flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <RotateCcw size={12} /> {t("retry", "Retry")}
                      </button>
                    )}
                  </div>

                  {msg.sender === "bot" && !msg.isError && !msg.isTyping && (
                    <button
                      type="button"
                      onClick={() => handleToggleMessageSpeak(idx, msg.text)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium text-gray-500 dark:text-gray-400 hover:text-[#047857] dark:hover:text-[#D3F881] cursor-pointer"
                    >
                      {speakingIdx === idx ? (
                        <>
                          <VolumeX size={12} className="text-rose-500" />
                          <span>{t("voice_stop", "Stop")}</span>
                        </>
                      ) : (
                        <>
                          <Volume2 size={12} />
                          <span>{t("voice_listen", "Listen")}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {isListening && interimTranscript && (
              <div className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 border-t border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 truncate">
                {t("hearing_voice", "Hearing")}: <em>"{interimTranscript}"</em>
              </div>
            )}

            {voiceTranscriptReady && input.trim() && !isListening && (
              <div className="px-3 py-1.5 bg-amber-50 dark:bg-amber-950/30 border-t border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                <span>{t("voice_captured_review", "Voice transcript captured — review or edit below before sending.")}</span>
                <button
                  type="button"
                  onClick={() => {
                    setInput("");
                    setVoiceTranscriptReady(false);
                  }}
                  className="underline shrink-0 cursor-pointer"
                >
                  {t("clear_text", "Clear")}
                </button>
              </div>
            )}

            <div className="p-3 bg-white dark:bg-[#13261F] border-t border-gray-100 dark:border-[#1E3B2F] flex items-center gap-2">
              {hasSupport && (
                <button
                  type="button"
                  onClick={toggleListening}
                  disabled={isLoading}
                  className={`p-2.5 rounded-full transition cursor-pointer ${
                    isListening
                      ? "bg-rose-500 text-white animate-pulse"
                      : "bg-emerald-50 dark:bg-emerald-950/40 text-[#047857] dark:text-[#D3F881] hover:bg-emerald-100"
                  } disabled:opacity-50`}
                  title={isListening ? t("stop_listening", "Stop listening") : t("speak_symptoms", "Speak")}
                  aria-label={isListening ? "Stop voice recognition" : "Start voice recognition"}
                >
                  {isListening ? <MicOff size={19} /> : <Mic size={19} />}
                </button>
              )}

              <input
                type="text"
                className="flex-1 min-w-0 bg-gray-100 dark:bg-[#0D1A15] text-gray-900 dark:text-white border-none rounded-full px-4 py-2 text-sm focus:ring-2 focus:ring-[#047857] outline-none disabled:opacity-60"
                placeholder={
                  isListening
                    ? t("listening_speak_now", "Listening... Speak now")
                    : isLoading
                    ? t("analyzing_context", "Analyzing...")
                    : t("Type or speak", "Type or speak in English, ಕನ್ನಡ, or हिंदी...")
                }
                value={input}
                disabled={isLoading}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !isLoading && handleSend()}
              />

              <button
                type="button"
                onClick={() => handleSend()}
                disabled={!input.trim() || isLoading}
                className="p-2.5 bg-[#047857] text-white rounded-full hover:bg-[#065f46] transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                aria-label="Send message"
              >
                <Send size={18} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {!isOpen && (
        <div className="relative flex flex-col items-end">
          <AnimatePresence>
            {showProactiveBubble && proactiveGreeting && (
              <motion.div
                initial={{ opacity: 0, y: 20, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="hidden sm:block mb-4 bg-white dark:bg-gray-800 p-4 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 max-w-xs relative cursor-pointer text-left"
                onClick={() => {
                  if (sessionStorage.getItem("chat_session_active") !== "true") {
                    setMessages(
                      proactiveGreeting
                        ? [{ text: proactiveGreeting, sender: "bot" }]
                        : []
                    );
                  }
                  sessionStorage.setItem("chat_session_active", "true");
                  setIsOpen(true);
                  setShowProactiveBubble(false);
                }}
              >
                <button
                  type="button"
                  className="absolute right-2 top-2 p-1"
                  onClick={(e) => {
                    e.stopPropagation();
                    try { sessionStorage.setItem("chatbot_greeting_dismissed", "true"); } catch {}
                    setShowProactiveBubble(false);
                  }}
                  aria-label="Dismiss greeting"
                >
                  <X size={14} className="text-gray-400" />
                </button>

                <div className="flex items-start gap-3">
                  <div className="bg-green-100 dark:bg-green-900/50 p-2 rounded-full text-green-600 shrink-0">
                    <Sparkles size={16} />
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-gray-800 dark:text-gray-100 pr-4">
                    {proactiveGreeting.split("\n")[0]}
                    <br />
                    <span className="text-xs text-gray-500">
                      {t("click_to_chat___", "Click to open AI assistant")}
                    </span>
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <motion.button
            type="button"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => {
              if (sessionStorage.getItem("chat_session_active") !== "true") {
                setMessages(
                  proactiveGreeting
                    ? [{ text: proactiveGreeting, sender: "bot" }]
                    : []
                );
              }
              sessionStorage.setItem("chat_session_active", "true");
              setIsOpen(true);
              setShowProactiveBubble(false);
            }}
            className="bg-gradient-to-r from-[#047857] to-[#096B50] text-white p-3 sm:p-4 rounded-full shadow-2xl hover:shadow-green-500/50 transition flex items-center justify-center border-2 sm:border-4 border-green-50 dark:border-gray-800 cursor-pointer"
            aria-label="Open AI Assistant"
          >
            <MessageCircle className="w-6 h-6 sm:w-7 sm:h-7" />
          </motion.button>
        </div>
      )}
    </div>
  );
};

export default ChatbotWidget;
