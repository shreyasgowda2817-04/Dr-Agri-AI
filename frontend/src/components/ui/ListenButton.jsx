import { useEffect, useRef, useState } from 'react';
import { Volume2, Square } from 'lucide-react';
import { speakText, stopSpeaking } from '../../utils/languageUtils';

export default function ListenButton({ text, language }) {
  const active = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [listen, stop, error] = {
    kn: ['ಆಲಿಸಿ', 'ನಿಲ್ಲಿಸಿ', 'ಧ್ವನಿ ಲಭ್ಯವಿಲ್ಲ. ಮೇಲಿನ ಸಲಹೆ ಓದಿ.'],
    hi: ['सुनें', 'रोकें', 'आवाज़ उपलब्ध नहीं है। ऊपर दी गई सलाह पढ़ें।'],
  }[language?.slice(0, 2)] || ['Listen', 'Stop', 'Audio unavailable. Read the advice above.'];

  useEffect(() => {
    setPlaying(false);
    setFailed(false);
    return () => {
      if (active.current) stopSpeaking();
      active.current = false;
    };
  }, [text, language]);

  function toggle() {
    if (active.current) {
      active.current = false;
      stopSpeaking();
      setPlaying(false);
      return;
    }
    setFailed(false);
    active.current = true;
    setPlaying(true);
    const fail = () => setFailed(true);
    speakText(text, language, {
      onUnsupported: fail, onError: fail,
      onEnd: () => { active.current = false; setPlaying(false); },
    });
  }
  return <>
    <button type="button" onClick={toggle} className="inline-flex min-h-11 items-center gap-2 font-bold text-emerald-800 dark:text-emerald-200">
      {playing ? <Square size={17}/> : <Volume2 size={19}/>}
      {playing ? stop : listen}
    </button>
    {failed && <p role="status">{error}</p>}
  </>;
}
