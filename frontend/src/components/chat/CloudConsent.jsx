import { translate } from './actions';

export default function CloudConsent({ language, checked, onChange }) {
  const text = translate(language || 'en');
  return (
    <label className="flex items-start gap-3 py-2 text-sm">
      <input type="checkbox" className="size-5 shrink-0 accent-emerald-700"
        checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>
        <strong>{text('Use advanced cloud AI for general questions|ಸಾಮಾನ್ಯ ಪ್ರಶ್ನೆಗಳಿಗೆ ಕ್ಲೌಡ್ AI ಬಳಸಿ|सामान्य प्रश्नों के लिए क्लाउड AI उपयोग करें')}</strong>
        <span className="block mt-1">{text('Google may use free API questions and answers to improve its services. Do not include names, private details or photos. Your farm records stay local.|Google ಉಚಿತ AI ಪ್ರಶ್ನೆ ಮತ್ತು ಉತ್ತರಗಳನ್ನು ಸೇವೆ ಸುಧಾರಿಸಲು ಬಳಸಬಹುದು. ಹೆಸರು, ಖಾಸಗಿ ವಿವರ ಅಥವಾ ಫೋಟೋ ಕಳುಹಿಸಬೇಡಿ. ನಿಮ್ಮ ದಾಖಲೆಗಳು ಸ್ಥಳೀಯವಾಗಿರುತ್ತವೆ.|Google मुफ्त API के प्रश्न और उत्तर सेवाओं को बेहतर बनाने के लिए उपयोग कर सकता है। नाम, निजी विवरण या फोटो न भेजें। आपके रिकॉर्ड स्थानीय रहते हैं।')}</span>
        <span className="block mt-1">{text('General questions can use cloud AI even when local records or memory are enabled. Personal or contextual questions stay local.|ಸ್ಥಳೀಯ ದಾಖಲೆಗಳು ಅಥವಾ ನೆನಪು ಸಕ್ರಿಯವಾಗಿದ್ದರೂ ಸಾಮಾನ್ಯ ಪ್ರಶ್ನೆಗಳಿಗೆ ಕ್ಲೌಡ್ AI ಬಳಸಬಹುದು. ವೈಯಕ್ತಿಕ ಪ್ರಶ್ನೆಗಳು ಸ್ಥಳೀಯವಾಗಿರುತ್ತವೆ.|स्थानीय रिकॉर्ड या स्मृति चालू होने पर भी सामान्य सवाल क्लाउड AI उपयोग कर सकते हैं। निजी या संदर्भ वाले सवाल स्थानीय रहते हैं।')}</span>
        <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer" className="underline">Google AI terms</a>
      </span>
    </label>
  );
}
