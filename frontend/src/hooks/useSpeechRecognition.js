import { useState, useCallback, useRef, useEffect } from 'react';

const LANGUAGE_MAP = {
  'en': 'en-US',
  'en-US': 'en-US',
  'en-IN': 'en-IN',
  'hi': 'hi-IN',
  'hi-IN': 'hi-IN',
  'kn': 'kn-IN',
  'kn-IN': 'kn-IN',
  'te': 'te-IN',
  'te-IN': 'te-IN',
  'ta': 'ta-IN',
  'ta-IN': 'ta-IN'
};

const useSpeechRecognition = (language = 'en-US') => {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [finalTranscript, setFinalTranscript] = useState('');
  const [error, setError] = useState(null);

  const recognitionRef = useRef(null);
  const isOperatingRef = useRef(false);
  const languageRef = useRef(language);

  // Keep languageRef updated
  useEffect(() => {
    languageRef.current = language;
    if (recognitionRef.current && isListening) {
      const mappedLang = LANGUAGE_MAP[language] || language;
      try {
        recognitionRef.current.lang = mappedLang;
      } catch (e) {
        console.warn("Could not update speech recognition language on the fly:", e);
      }
    }
  }, [language, isListening]);

  const hasSupport = typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);

  const stopListening = useCallback(() => {
    if (recognitionRef.current && isListening) {
      try {
        recognitionRef.current.stop();
      } catch (err) {
        console.warn("Speech recognition stop error:", err);
      }
    }
    setIsListening(false);
    isOperatingRef.current = false;
  }, [isListening]);

  const resetTranscript = useCallback(() => {
    setTranscript('');
    setInterimTranscript('');
    setFinalTranscript('');
    setError(null);
  }, []);

  const startListening = useCallback(() => {
    if (typeof window === 'undefined') return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError("Speech recognition is not supported in this browser. Please use Chrome, Edge, or Safari.");
      return;
    }

    // Silence any ongoing speech synthesis (TTS) so mic does not transcribe assistant's voice
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }

    // Guard against rapid duplicate clicks while starting
    if (isOperatingRef.current) return;
    isOperatingRef.current = true;

    // Clean up previous instance
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch (e) {}
    }

    const targetLang = LANGUAGE_MAP[languageRef.current] || languageRef.current || 'en-US';

    try {
      const rec = new SpeechRecognition();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = targetLang;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        setIsListening(true);
        setError(null);
        isOperatingRef.current = false;
      };

      rec.onresult = (event) => {
        let finalStr = '';
        let interimStr = '';

        for (let i = 0; i < event.results.length; ++i) {
          const res = event.results[i];
          if (res.isFinal) {
            finalStr += res[0].transcript + ' ';
          } else {
            interimStr += res[0].transcript;
          }
        }

        const trimmedFinal = finalStr.trim();
        const trimmedInterim = interimStr.trim();
        const combined = trimmedFinal && trimmedInterim 
          ? `${trimmedFinal} ${trimmedInterim}` 
          : (trimmedFinal || trimmedInterim);

        setFinalTranscript(trimmedFinal);
        setInterimTranscript(trimmedInterim);
        setTranscript(combined);
      };

      rec.onerror = (event) => {
        console.warn("Speech recognition error:", event.error);
        isOperatingRef.current = false;

        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setError("Microphone access denied. Please enable microphone permissions in your browser settings.");
          setIsListening(false);
        } else if (event.error === 'no-speech') {
          // Do not treat transient no-speech as fatal in continuous mode
          setError("No speech detected. Please speak clearly into your microphone.");
        } else if (event.error === 'network') {
          setError("Network connection issue with speech recognition service.");
          setIsListening(false);
        } else if (event.error === 'language-not-supported') {
          setError(`Voice input is not supported for ${targetLang} by your browser.`);
          setIsListening(false);
        } else if (event.error !== 'aborted') {
          setError(`Speech recognition notice: ${event.error}`);
        }
      };

      rec.onend = () => {
        setIsListening(false);
        isOperatingRef.current = false;
      };

      recognitionRef.current = rec;
      resetTranscript();
      rec.start();
    } catch (err) {
      console.error("Failed to start speech recognition:", err);
      setError("Failed to start voice input. Please try again.");
      setIsListening(false);
      isOperatingRef.current = false;
    }
  }, [resetTranscript]);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  // Clean up on component unmount
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        try {
          recognitionRef.current.abort();
        } catch (e) {}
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
    hasSupport
  };
};

export default useSpeechRecognition;
