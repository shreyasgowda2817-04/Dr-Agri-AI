import api from '../../services/api';
export const routes = {
  dashboard: ["/dashboard", "Dashboard|ಡ್ಯಾಶ್‌ಬೋರ್ಡ್|डैशबोर्ड"],
  appointments: ['/consult?tab=appointments', 'Appointments|ಭೇಟಿಗಳು|अपॉइंटमेंट'],
  scan: ['/scan', 'Scan My Crop|ಬೆಳೆ ಸ್ಕ್ಯಾನ್|फसल स्कैन'],
  shop: ['/marketplace', 'Explore Marketplace|ಮಾರುಕಟ್ಟೆ|बाज़ार'],
  orders: ['/marketplace/orders', 'My Orders|ನನ್ನ ಆರ್ಡರ್‌ಗಳು|मेरे ऑर्डर'],
  weather: ['/weather', 'Check Weather|ಹವಾಮಾನ|मौसम'],
  prices: ['/prices', 'Market Prices|ಮಾರುಕಟ್ಟೆ ಬೆಲೆ|मंडी भाव'],
  crops: ['/crops', 'My Crops|ನನ್ನ ಬೆಳೆಗಳು|मेरी फसलें'],
  finance: ['/finance', 'Farm Finance|ಹಣಕಾಸು|खेत का हिसाब'],
  expert: ['/consult', 'Talk to Expert|ತಜ್ಞರ ಸಲಹೆ|विशेषज्ञ से बात करें'],
  support: ['/support', 'Contact Support|ಸಹಾಯ|सहायता'],
  history: ['/history', 'Scan History|ಹಿಂದಿನ ಸ್ಕ್ಯಾನ್|पिछले स्कैन'],
  calendar: ['/calendar', 'Calendar|ಕ್ಯಾಲೆಂಡರ್|कैलेंडर'],
  farm: ['/farm', 'My farm|ನನ್ನ ಜಮೀನು|मेरा खेत'],
  cart: ['/marketplace/cart', 'View cart|ಕಾರ್ಟ್|कार्ट'],
  profile: ['/profile', 'Profile|ಪ್ರೊಫೈಲ್|प्रोफ़ाइल'],
  settings: ['/settings', 'Settings|ಸೆಟ್ಟಿಂಗ್‌ಗಳು|सेटिंग्स'],
  notifications: ['/notifications', 'Alerts|ಸೂಚನೆ|सूचनाएँ'],
  privacy: ['/privacy', 'Privacy|ಗೌಪ್ಯತೆ|गोपनीयता'],
  schemes: ['/schemes', 'Schemes|ಯೋಜನೆಗಳು|योजनाएँ'],
  plans: ['/subscription/plans', 'Plans|ಯೋಜನೆಗಳು|प्लान'],
  manage: ['/subscription/manage', 'Manage subscription|ಚಂದಾ|सदस्यता'],
  login: ['/login', 'Sign in|ಲಾಗಿನ್|साइन इन'],
  register: ['/register', 'Create account|ಖಾತೆ ತೆರೆಯಿರಿ|खाता बनाएँ'],
  reset: ['/forgot-password', 'Forgot password|ಪಾಸ್‌ವರ್ಡ್ ಮರೆತಿರಾ|पासवर्ड भूल गए'],
};
export function locale(text, fallback) {
  if (
    /[\u0c80-\u0cff]|\b(nanna|nanage|agide|elli|gida|beka|beku|hege|ideya|maadi|yavaga|nange)\b/i.test(
      text,
    )
  )
    return 'kn-IN';
  if (
    /[\u0900-\u097f]|\b(mera|meri|kya|kaise|kahan|hai|batao|chahiye|fasal)\b/i.test(
      text,
    )
  )
    return 'hi-IN';
  return /[a-z]/i.test(text) ? 'en-US' : fallback;
}
export const translate = (lang) => (s) =>
  s.split('|')[{ kn: 1, hi: 2 }[lang.slice(0, 2)] || 0] || s.split('|')[0];
export const record = (kind) =>
  api.post('/chat/interaction/' + kind).catch(() => {});
export async function readReply(data, onText) {
  if (!data?.getReader) return data;
  const reader = data.getReader(),
    decoder = new TextDecoder();
  let pending = '',
    answer,
    value = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      pending += decoder.decode(chunk.value, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const event = JSON.parse(line);
        if (event.answer) answer = event.answer;
        else if (typeof event.delta === 'string') {
          value = event.delta === '' ? '' : value + event.delta;
          onText(value);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  return answer;
}
export async function hydrate(data) {
  const { intent, params = {} } = data;
  const url = {
    weather: '/weather/forecast',
    products: '/marketplace/supplies',
    prices: '/commodity/rates',
  }[intent];
  if (!url || !['weather', 'products', 'prices'].includes(intent)) return data;
  if (intent === 'weather' && !params.city)
    return { ...data, state: 'location' };
  try {
    const { data: res } = await api.get(url, { params, timeout: 14000 });
    const rows =
      intent === 'products'
        ? res.items
        : intent === 'prices'
          ? res.rates?.filter(
              (r) =>
                !r.is_demo_seed &&
                !/demo|seed|simulat|mock|sample/i.test(r.source || ''),
            )
          : [res];
    return {
      ...data,
      rows: rows || [],
      state: rows?.length ? 'ready' : 'empty',
    };
  } catch {
    return { ...data, state: 'unavailable' };
  }
}

export const plainText = (s) =>
  s
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s*(?:#{1,6} |[-*•] |---+$)/gm, '')
    .replace(/(\*{1,3}|__|~~|'+|\x60+)(.+?)\1/g, '$2');
