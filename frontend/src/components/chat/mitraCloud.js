// Consent is independent of local-record permissions. One-answer permission
// and photo submissions remain strictly local in Mitra.
export function cloudConsentForMessage({ member, consent, once = false, photo = false }) {
  return Boolean(member && consent && !once && !photo);
}

export function answerSource(message) {
  if (message.source === 'gemini' && message.cloud_state === 'success') return 'gemini';
  if (message.source === 'agronomy_knowledge_engine' && message.cloud_state) return 'local';
  return null;
}
