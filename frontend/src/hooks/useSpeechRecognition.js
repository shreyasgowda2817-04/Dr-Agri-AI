import { useState, useCallback, useRef, useEffect } from 'react';
import { normalizeLangCode, toSpeechLocale } from '../utils/languageUtils';

const SPEECH_ERROR_TEXT = {
  en: {
    unsupported: 'Voice typing is not supported in this browser. Please use Chrome, Edge, or Safari.',
    denied: 'Microphone permission was denied. Please allow mic access in browser settings.',
    noSpeech: 'No speech detected. Speak closer to the microphone and try again.',
    network: 'Network connection error during voice recognition.',
    langUnsupported: 'Voice input for this language is not available on this device.',
    startFailed: 'Could not start microphone. Please try again.',
  },
  kn: {
    unsupported: 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಟೈಪಿಂಗ್ ಬೆಂಬಲಿತವಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು Chrome, Edge ಅಥವಾ Safari ಬಳಸಿ.',
    denied: 'ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಅನುಮತಿ ನೀಡಿ.',
    noSpeech: 'ಮಾತು ಕೇಳಿಸಲಿಲ್ಲ. ಮೈಕ್ ಹತ್ತಿರ ಸ್ಪಷ್ಟವಾಗಿ ಮಾತನಾಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    network: 'ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆಗೆ ನೆಟ್‌ವರ್ಕ್ ಸಮಸ್ಯೆ ಉಂಟಾಗಿದೆ.',
    langUnsupported: 'ಈ ಸಾಧನದಲ್ಲಿ ಈ ಭಾಷೆಗೆ ಧ್ವನಿ ಇನ್‌ಪುಟ್ ಲಭ್ಯವಿಲ್ಲ.',
    startFailed: 'ಮೈಕ್ರೊಫೋನ್ ಪ್ರಾರಂಭಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  hi: {
    unsupported: 'इस ब्राउज़र में वॉइस टाइपिंग समर्थित नहीं है। कृपया Chrome, Edge या Safari का उपयोग करें।',
    denied: 'माइक्रोफ़ोन की अनुमति नहीं मिली। कृपया ब्राउज़र सेटिंग्स में अनुमति दें।',
    noSpeech: 'कोई आवाज़ नहीं सुनाई दी। माइक के पास स्पष्ट बोलें और फिर प्रयास करें।',
    network: 'वॉइस पहचान के दौरान नेटवर्क समस्या आई।',
    langUnsupported: 'इस डिवाइस पर इस भाषा के लिए वॉइस इनपुट उपलब्ध नहीं है।',
    startFailed: 'माइक्रोफ़ोन शुरू नहीं हो सका। कृपया फिर प्रयास करें।',
  },
};

const useSpeechRecognition = (language = 'en-IN', { continuous = true } = {}) => {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [finalTranscript, setFinalTranscript] = useState('');
  const [error, setError] = useState(null);

  const recognitionRef = useRef(null);
  const isOperatingRef = useRef(false);
  const isListeningRef = useRef(false);
  const languageRef = useRef(language);

  useEffect(() => {
    languageRef.current = language;
    if (recognitionRef.current && isListeningRef.current) {
      try {
        recognitionRef.current.lang = toSpeechLocale(language);
      } catch {
        // ignore dynamic lang change failure
      }
    }
  }, [language]);

  const hasSupport =
    typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const stopListening = useCallback(() => {
    if (recognitionRef.current && isListeningRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop failure
      }
    }
    isListeningRef.current = false;
    setIsListening(false);
    isOperatingRef.current = false;
  }, []);

  const resetTranscript = useCallback(() => {
    setTranscript('');
    setInterimTranscript('');
    setFinalTranscript('');
    setError(null);
  }, []);

  const startListening = useCallback(() => {
    if (typeof window === 'undefined') return;
    setError(null);
    const uiLang = normalizeLangCode(languageRef.current);
    const errDict = SPEECH_ERROR_TEXT[uiLang] || SPEECH_ERROR_TEXT.en;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError(errDict.unsupported);
      return;
    }

    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    if (isOperatingRef.current) return;
    isOperatingRef.current = true;

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
    }

    const targetLang = toSpeechLocale(languageRef.current);

    try {
      const rec = new SpeechRecognition();
      rec.continuous = continuous;
      rec.interimResults = true;
      rec.lang = targetLang;
      rec.maxAlternatives = 2;

      rec.onstart = () => {
        isListeningRef.current = true;
        setIsListening(true);
        setError(null);
        isOperatingRef.current = false;
      };

      rec.onresult = (event) => {
        let finalStr = '';
        let interimStr = '';

        for (let i = 0; i < event.results.length; ++i) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalStr += text + ' ';
          } else {
            interimStr += text;
          }
        }

        const trimmedFinal = finalStr.trim();
        const trimmedInterim = interimStr.trim();
        const combined =
          trimmedFinal && trimmedInterim
            ? `${trimmedFinal} ${trimmedInterim}`
            : trimmedFinal || trimmedInterim;

        setFinalTranscript(trimmedFinal);
        setInterimTranscript(trimmedInterim);
        setTranscript(combined);
      };

      rec.onerror = (event) => {
        isOperatingRef.current = false;
        const code = event?.error;

        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setError(errDict.denied);
          isListeningRef.current = false;
          setIsListening(false);
        } else if (code === 'no-speech') {
          setError(errDict.noSpeech);
        } else if (code === 'network') {
          setError(errDict.network);
          isListeningRef.current = false;
          setIsListening(false);
        } else if (code === 'language-not-supported') {
          setError(errDict.langUnsupported);
          isListeningRef.current = false;
          setIsListening(false);
        } else if (code !== 'aborted') {
          setError(`${errDict.startFailed} (${code})`);
          isListeningRef.current = false;
          setIsListening(false);
        }
      };

      rec.onend = () => {
        isListeningRef.current = false;
        setIsListening(false);
        isOperatingRef.current = false;
      };

      recognitionRef.current = rec;
      resetTranscript();
      rec.start();
    } catch {
      setError(errDict.startFailed);
      isListeningRef.current = false;
      setIsListening(false);
      isOperatingRef.current = false;
    }
  }, [continuous, resetTranscript]);

  const toggleListening = useCallback(() => {
    if (isListeningRef.current) {
      stopListening();
    } else {
      startListening();
    }
  }, [startListening, stopListening]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  return {
    isListening,
    transcript,
    interimTranscript,
    finalTranscript,
    setTranscript,
    resetTranscript,
    toggleListening,
    startListening,
    stopListening,
    error,
    hasSupport,
  };
};

export default useSpeechRecognition;
