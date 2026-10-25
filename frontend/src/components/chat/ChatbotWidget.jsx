
import { useTranslation } from "react-i18next";
import { useState, useRef, useEffect } from "react";
import api from "../../services/api";
import { motion, AnimatePresence } from "framer-motion";
import {
  MessageCircle,
  X,
  Mic,
  Send,
  Volume2,
  VolumeX,
  Sparkles,
  RotateCcw,
} from "lucide-react";
import { useSelector } from "react-redux";
import { useLocation } from "react-router-dom";

const ChatbotWidget = () => {
  const { t } = useTranslation();
  const { user } = useSelector((state) => state.auth);
  const location = useLocation();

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
  const [language, setLanguage] = useState("en-US");
  const [isListening, setIsListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [showProactiveBubble, setShowProactiveBubble] = useState(false);
  const [proactiveGreeting, setProactiveGreeting] = useState("");

  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const listeningRef = useRef(false);
  const loadingRef = useRef(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (sessionStorage.getItem("chat_session_active") === "true") {
      sessionStorage.setItem(
        "chatbot_widget_messages",
        JSON.stringify(messages)
      );
    }
  }, [messages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        try {
          recognitionRef.current.abort();
        } catch (error) {
          console.warn("Recognition cleanup:", error);
        }
      }
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    const generateGreeting = async () => {
      const saved = sessionStorage.getItem("chatbot_widget_messages");

      if (
        sessionStorage.getItem("chat_session_active") === "true" &&
        saved &&
        JSON.parse(saved).length > 0
      ) {
        return;
      }

      if (!user) {
        const greeting =
          "Hello! I am your AI Agriculture Expert. Ask me anything.";
        setProactiveGreeting(greeting);
        setMessages((prev) => (prev.length ? prev : [
          { text: greeting, sender: "bot" },
        ]));
        setTimeout(() => setShowProactiveBubble(true), 2000);
        return;
      }

      try {
        const histRes = await api
          .get("/reports/history")
          .catch(() => ({ data: [] }));

        const hour = new Date().getHours();
        let timeGreeting = "Good morning";

        if (hour >= 12 && hour < 17) timeGreeting = "Good afternoon";
        else if (hour >= 17 && hour < 20) timeGreeting = "Good evening";
        else if (hour >= 20) timeGreeting = "Good night";

        let greeting = `${timeGreeting}, ${user.name || "Farmer"}! 👋\n`;
        let hasAlert = false;

        if (histRes.data?.length > 0) {
          const latest = histRes.data[0];

          if (latest.severity === "High") {
            greeting += `\nYour last scan detected ${
              (latest.disease_name || "a possible disease").replace(
                /___/g,
                " "
              )
            }. Please review the recommended treatment.`;
            hasAlert = true;
          }
        }

        if (!hasAlert) {
          greeting += "\nHow can I assist you with your farm today?";
        }

        setProactiveGreeting(greeting);
        setMessages((prev) =>
          prev.some((m) => m.sender === "user") || prev.length > 1
            ? prev
            : [{ text: greeting, sender: "bot" }]
        );

        setTimeout(() => setShowProactiveBubble(true), 2000);
      } catch (error) {
        console.error("Greeting error:", error);
      }
    };

    generateGreeting();
  }, [user]);

  const handleSend = async (text = input) => {
    const trimmedText = String(text || "").trim();

    if (!trimmedText || loadingRef.current) return;

    loadingRef.current = true;
    setIsLoading(true);

    const requestId = ++requestIdRef.current;

    const historyPayload = messages
      .filter(
        (m) => !m.isTyping && m.text && m.text !== "..." && !m.isError
      )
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

    try {
      const res = await api.post("/chat/message", {
        message: trimmedText,
        language,
        history: historyPayload,
      });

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
        speak(reply, language);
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

  const startListening = () => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setMessages((prev) => [
        ...prev,
        {
          text: "Voice recognition is not supported in this browser. Please use an updated version of Google Chrome or type your question.",
          sender: "bot",
          isError: true,
        },
      ]);
      return;
    }

    if (listeningRef.current || loadingRef.current) return;

    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;

      recognition.lang = language;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 3;

      let finalTranscript = "";
      let sent = false;

      listeningRef.current = true;
      setIsListening(true);

      recognition.onstart = () => {
        setMessages((prev) => {
          const last = prev[prev.length - 1];

          if (last?.isListeningNotice) {
            return prev.slice(0, -1);
          }

          return prev;
        });
      };

      recognition.onresult = (event) => {
        let interimTranscript = "";

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result[0]?.transcript || "";

          if (result.isFinal) {
            finalTranscript += transcript + " ";
          } else {
            interimTranscript += transcript;
          }
        }

        const visibleTranscript =
          (finalTranscript + " " + interimTranscript).trim();

        if (visibleTranscript) {
          setInput(visibleTranscript);
        }

        const completedTranscript = finalTranscript.trim();

        if (completedTranscript && !sent) {
          sent = true;
          recognition.onresult = null;
          try {
            recognition.stop();
          } catch (error) {
            console.warn("Recognition stop:", error);
          }
          handleSend(completedTranscript);
        }
      };

      recognition.onerror = (event) => {
        console.error("Speech recognition error:", event.error);

        const errorMessages = {
          "not-allowed":
            "Microphone access is blocked. Allow microphone permission in your browser settings.",
          "service-not-allowed":
            "The speech recognition service is blocked. Try Google Chrome and check your permissions.",
          "no-speech":
            "I couldn't hear you. Please speak clearly and try again.",
          "audio-capture":
            "No microphone was detected. Check your microphone connection.",
          network:
            "Speech recognition needs an internet connection. Check your connection and retry.",
          "language-not-supported":
            `The browser may not support ${language}. Try another language.`,
          aborted: "Voice recognition was stopped. Tap the microphone to try again.",
        };

        if (event.error !== "aborted") {
          setMessages((prev) => [
            ...prev,
            {
              text:
                errorMessages[event.error] ||
                `Voice recognition failed: ${event.error}. Please try again.`,
              sender: "bot",
              isError: true,
            },
          ]);
        }
      };

      recognition.onend = () => {
        listeningRef.current = false;
        setIsListening(false);

        if (!sent && !finalTranscript.trim()) {
          setMessages((prev) => [
            ...prev,
            {
              text: "I couldn't recognize any words. Please try speaking closer to the microphone, select the correct language, or type your question.",
              sender: "bot",
              isError: true,
            },
          ]);
        }

        recognitionRef.current = null;
      };

      recognition.start();
    } catch (error) {
      console.error("Could not start speech recognition:", error);
      listeningRef.current = false;
      setIsListening(false);

      setMessages((prev) => [
        ...prev,
        {
          text: "I couldn't start the microphone. Check your browser permissions and try again.",
          sender: "bot",
          isError: true,
        },
      ]);
    }
  };

  const speak = (text, lang) => {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;

    try {
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;

      const voices = window.speechSynthesis.getVoices();
      const prefix = lang.split("-")[0];

      const voice = voices.find(
        (v) => v.lang.toLowerCase() === lang.toLowerCase()
      ) || voices.find(
        (v) => v.lang.toLowerCase().startsWith(prefix.toLowerCase())
      );

      if (voice) utterance.voice = voice;

      window.speechSynthesis.speak(utterance);
    } catch (error) {
      console.warn("Speech synthesis error:", error);
    }
  };

  const handleClose = () => {
    setIsOpen(false);
    setInput("");

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch (error) {
        console.warn(error);
      }
    }

    sessionStorage.setItem("chat_session_active", "false");
    sessionStorage.removeItem("chatbot_widget_messages");

    setTimeout(() => {
      setMessages(
        proactiveGreeting
          ? [{ text: proactiveGreeting, sender: "bot" }]
          : []
      );
    }, 300);
  };

  if (location.pathname.startsWith("/agronomy")) {
    return null;
  }

  return (
    <div className="fixed bottom-20 md:bottom-6 right-3 sm:right-6 z-50 max-w-[calc(100vw-1.5rem)] sm:max-w-[calc(100vw-2rem)]">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 50, scale: 0.9 }}
            className="bg-white w-[calc(100vw-1.5rem)] max-w-sm sm:w-96 rounded-2xl shadow-2xl border border-gray-200 overflow-hidden mb-2 sm:mb-4 flex flex-col h-[75vh] max-h-[500px]"
          >
            <div className="bg-gradient-to-r from-emerald-600 to-green-700 p-3.5 sm:p-4 text-white flex justify-between items-center shadow-md">
              <div>
                <h3 className="font-bold text-lg flex items-center gap-2">
                  <Sparkles size={18} className="text-yellow-300" />
                  {t("agriversion_ai")}
                </h3>
                <p className="text-xs text-green-100 font-medium">
                  {t("proactive_farm_intel")}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => {
                    const nextValue = !voiceEnabled;
                    setVoiceEnabled(nextValue);

                    if (!nextValue && window.speechSynthesis) {
                      window.speechSynthesis.cancel();
                    }
                  }}
                  className="text-green-100 hover:text-white transition"
                  title={voiceEnabled ? "Mute Voice" : "Enable Voice"}
                >
                  {voiceEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
                </button>

                <button
                  onClick={handleClose}
                  className="text-green-100 hover:text-white transition"
                  aria-label="Close chatbot"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="bg-green-50 p-2 border-b border-green-100 flex justify-center">
              <select
                className="bg-transparent text-sm font-medium text-green-800 outline-none cursor-pointer"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                aria-label="Select voice language"
              >
                <option value="en-US">{t("english")}</option>
                <option value="hi-IN">{t("_______hindi_")}</option>
                <option value="kn-IN">{t("_______kannada_")}</option>
                <option value="te-IN">{t("telugu")}</option>
                <option value="ta-IN">{t("tamil")}</option>
              </select>
            </div>

            <div className="flex-1 p-4 overflow-y-auto bg-gray-50 flex flex-col gap-4">
              {messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`max-w-[85%] p-3 rounded-2xl text-sm shadow-sm whitespace-pre-wrap ${
                    msg.sender === "user"
                      ? "bg-gradient-to-r from-emerald-600 to-green-600 text-white self-end rounded-br-none"
                      : msg.isError
                      ? "bg-red-50 text-red-800 border border-red-200 self-start rounded-bl-none"
                      : "bg-white text-gray-800 border border-gray-100 self-start rounded-bl-none"
                  }`}
                >
                  {msg.text}

                  {msg.isError && msg.failedText && (
                    <button
                      onClick={() => handleSend(msg.failedText)}
                      className="mt-2 text-xs font-semibold text-emerald-700 bg-white hover:bg-emerald-50 border border-emerald-300 px-2.5 py-1 rounded-lg flex items-center gap-1.5 transition"
                    >
                      <RotateCcw size={12} /> Retry
                    </button>
                  )}
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            <div className="p-3 bg-white border-t border-gray-100 flex items-center gap-2">
              <button
                onClick={startListening}
                disabled={isLoading}
                className={`p-3 rounded-full transition ${
                  isListening
                    ? "bg-red-100 text-red-600 animate-pulse"
                    : "bg-green-50 text-green-600 hover:bg-green-100"
                } disabled:opacity-50`}
                title={isListening ? "Listening..." : "Speak"}
                aria-label="Start voice recognition"
              >
                <Mic size={20} />
              </button>

              <input
                type="text"
                className="flex-1 min-w-0 bg-gray-100 border-none rounded-full px-4 py-2 text-sm focus:ring-2 focus:ring-green-500 outline-none disabled:opacity-60"
                placeholder={
                  isListening
                    ? "Listening... speak now"
                    : isLoading
                    ? "AI is thinking..."
                    : "Type or speak..."
                }
                value={input}
                disabled={isLoading}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" && !isLoading && handleSend()
                }
              />

              <button
                onClick={() => handleSend()}
                disabled={!input.trim() || isLoading}
                className="p-3 bg-green-600 text-white rounded-full hover:bg-green-700 transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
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
                className="mb-2 sm:mb-4 bg-white dark:bg-gray-800 p-3 sm:p-4 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 max-w-[260px] sm:max-w-xs relative cursor-pointer text-left"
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
                  className="absolute right-2 top-2 p-1"
                  onClick={(e) => {
                    e.stopPropagation();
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
                      {t("click_to_chat___")}
                    </span>
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <motion.button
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
            className="bg-gradient-to-r from-emerald-600 to-green-600 text-white p-3 sm:p-4 rounded-full shadow-2xl hover:shadow-green-500/50 transition flex items-center justify-center border-2 sm:border-4 border-green-50 dark:border-gray-800"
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
