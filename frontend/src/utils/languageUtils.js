/**
 * Shared language normalization, persistence, and voice (TTS) helpers
 * for English (en), Kannada (kn), and Hindi (hi).
 */

export const SUPPORTED_LANGUAGES = [
  { code: 'en', speechLocale: 'en-IN', label: 'English', nativeLabel: 'English' },
  { code: 'kn', speechLocale: 'kn-IN', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ (Kannada)' },
  { code: 'hi', speechLocale: 'hi-IN', label: 'Hindi', nativeLabel: 'हिंदी (Hindi)' },
];

export function normalizeLangCode(rawLang) {
  const s = String(rawLang || 'en').trim().toLowerCase();
  if (s.startsWith('kn') || s.includes('kannada')) return 'kn';
  if (s.startsWith('hi') || s.includes('hindi')) return 'hi';
  if (s.startsWith('te') || s.includes('telugu')) return 'te';
  if (s.startsWith('ta') || s.includes('tamil')) return 'ta';
  return 'en';
}

export function normalizeAppUiLang(rawLang) {
  const code = normalizeLangCode(rawLang);
  return code === 'kn' || code === 'hi' ? code : 'en';
}

export function toSpeechLocale(rawLang) {
  const code = normalizeLangCode(rawLang);
  if (code === 'kn') return 'kn-IN';
  if (code === 'hi') return 'hi-IN';
  if (code === 'te') return 'te-IN';
  if (code === 'ta') return 'ta-IN';
  return 'en-IN';
}

export function applyDocumentLanguage(rawLang) {
  const uiCode = normalizeAppUiLang(rawLang);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('selectedLanguage', uiCode);
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = uiCode;
    }
  } catch {
    // ignore storage failures in restricted contexts
  }
  return uiCode;
}

export async function setAppLanguage(i18nInstance, rawLang, { syncProfile = false, api = null } = {}) {
  const uiCode = applyDocumentLanguage(rawLang);
  if (i18nInstance && typeof i18nInstance.changeLanguage === 'function') {
    await i18nInstance.changeLanguage(uiCode);
  }
  if (syncProfile && api && typeof api.put === 'function') {
    try {
      await api.put('/auth/profile', { preferred_language: toSpeechLocale(uiCode) });
    } catch {
      // non-blocking
    }
  }
  return uiCode;
}

export function cleanTextForSpeech(text) {
  if (!text) return '';
  return String(text)
    .replace(/[*#_`~>|]/g, ' ')
    .replace(/(?:[\u{1F300}-\u{1FAFF}\u2600-\u27BF]|\uFE0F)/gu, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function findMatchingVoice(voices, locale) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const target = String(locale || 'en-IN').toLowerCase();
  const prefix = target.split('-')[0];
  const nameHints = {
    kn: ['kannada', 'ಕನ್ನಡ'],
    hi: ['hindi', 'हिंदी', 'हिन्दी'],
    en: ['india', 'english'],
  };

  return (
    voices.find((v) => String(v.lang || '').toLowerCase() === target) ||
    voices.find((v) => String(v.lang || '').toLowerCase().startsWith(`${prefix}-`) || String(v.lang || '').toLowerCase() === prefix) ||
    voices.find((v) => {
      const name = String(v.name || '').toLowerCase();
      return (nameHints[prefix] || []).some((h) => name.includes(h));
    }) ||
    null
  );
}

function loadVoicesAsync(timeoutMs = 350) {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    return Promise.resolve([]);
  }
  const existing = window.speechSynthesis.getVoices?.() || [];
  if (existing.length > 0) return Promise.resolve(existing);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        window.speechSynthesis.removeEventListener?.('voiceschanged', finish);
      } catch {
        // ignore
      }
      resolve(window.speechSynthesis.getVoices?.() || []);
    };
    try {
      window.speechSynthesis.addEventListener?.('voiceschanged', finish);
    } catch {
      // ignore
    }
    setTimeout(finish, timeoutMs);
  });
}

let activeSpeechRequestId = 0;

export function stopSpeaking() {
  activeSpeechRequestId += 1;
  if (typeof window === 'undefined' || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export async function speakText(
  text,
  rawLang = 'en',
  { rate = 0.94, pitch = 1.0, onStart, onEnd, onError, onUnsupported } = {}
) {
  const requestId = ++activeSpeechRequestId;
  const cleaned = cleanTextForSpeech(text);
  if (!cleaned) {
    onEnd?.();
    return false;
  }
  if (
    typeof window === 'undefined' ||
    !window.speechSynthesis ||
    typeof window.SpeechSynthesisUtterance === 'undefined'
  ) {
    onUnsupported?.();
    onEnd?.();
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const locale = toSpeechLocale(rawLang);
    const voices = await loadVoicesAsync();
    if (requestId !== activeSpeechRequestId) {
      return false;
    }
    const matchedVoice = findMatchingVoice(voices, locale);

    const utterance = new window.SpeechSynthesisUtterance(cleaned);
    utterance.lang = locale;
    utterance.rate = rate;
    utterance.pitch = pitch;
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onend = () => {
      if (requestId === activeSpeechRequestId) onEnd?.();
    };
    utterance.onerror = (err) => {
      if (requestId === activeSpeechRequestId) {
        onError?.(err);
        onEnd?.();
      }
    };

    onStart?.();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch (err) {
    onError?.(err);
    onEnd?.();
    return false;
  }
}
