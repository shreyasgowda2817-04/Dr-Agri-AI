import { translate } from './actions';
import { answerSource } from './mitraCloud';

export default function MitraAnswerStatus({ msg, language, openPrivacy }) {
  const text = translate(language || 'en');
  const source = answerSource(msg);
  const intentionallyLocal = ['private_local', 'general_only'].includes(msg.cloud_state);
  return (
    <>
      {source && <p className="mt-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
        {source === 'gemini'
          ? text('Advanced AI · Gemini|ಸುಧಾರಿತ AI · Gemini|उन्नत AI · Gemini')
          : text('Local agricultural guidance|ಸ್ಥಳೀಯ ಕೃಷಿ ಸಲಹೆ|स्थानीय कृषि मार्गदर्शन')}
      </p>}
      {msg.warning && <p role="status" className={'text-sm mt-2 ' + (intentionallyLocal ? 'text-slate-600 dark:text-slate-300' : 'text-amber-700 dark:text-amber-300')}>{msg.warning}</p>}
      {openPrivacy && msg.cloud_state === 'not_requested' && (
        <button type="button" onClick={openPrivacy} className="mt-2 min-h-11 text-sm font-semibold text-emerald-700 dark:text-emerald-300 underline">
          {text('Mitra AI privacy settings|ಮಿತ್ರ AI ಗೌಪ್ಯತೆ ಸೆಟ್ಟಿಂಗ್|मित्रा AI गोपनीयता सेटिंग')}
        </button>
      )}
    </>
  );
}
