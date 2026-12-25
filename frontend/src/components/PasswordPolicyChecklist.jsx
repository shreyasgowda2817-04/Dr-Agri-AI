import { useTranslation } from 'react-i18next';
import { Check, AlertCircle } from 'lucide-react';
import { evaluatePasswordPolicy } from '../utils/passwordPolicy';

const PasswordPolicyChecklist = ({ password = '', email = '', name = '' }) => {
  const { t } = useTranslation();
  if (!password) return null;

  const result = evaluatePasswordPolicy(password, { email, name });
  const { score, strengthLabel, checks } = result;

  const barColor =
    score < 45
      ? 'bg-red-500'
      : score < 65
        ? 'bg-amber-500'
        : score < 85
          ? 'bg-emerald-500'
          : 'bg-[#096B50]';

  const labelColor =
    score < 45
      ? 'text-red-600'
      : score < 65
        ? 'text-amber-600'
        : 'text-[#096B50]';

  const rules = [
    { ok: checks.minLength, text: '8+ characters' },
    { ok: checks.hasEnoughClasses, text: '3 of: A-Z, a-z, 0-9, !@#' },
    { ok: checks.noPersonalInfo, text: 'No name/email' },
    { ok: checks.notCommon, text: 'Not common' },
  ];

  return (
    <div className="mt-2.5 space-y-2" aria-live="polite">
      <div className="flex justify-between items-center text-xs font-bold text-gray-500">
        <span>{t('password_strength') || 'Password Strength'}</span>
        <span className={labelColor}>{strengthLabel}</span>
      </div>
      <div className="w-full bg-gray-200 rounded-full h-1.5 overflow-hidden">
        <div
          className={`h-1.5 rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${Math.max(score, 12)}%` }}
        />
      </div>
      <div className="grid grid-cols-2 gap-1.5 pt-0.5">
        {rules.map((rule) => (
          <div
            key={rule.text}
            className={`flex items-center gap-1.5 text-[11px] font-medium ${
              rule.ok ? 'text-[#096B50]' : 'text-gray-500'
            }`}
          >
            {rule.ok ? (
              <Check size={12} className="shrink-0 text-[#096B50]" />
            ) : (
              <AlertCircle size={12} className="shrink-0 text-amber-500" />
            )}
            <span>{rule.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default PasswordPolicyChecklist;
