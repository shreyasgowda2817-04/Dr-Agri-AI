/**
 * Centralized EN/KN/HI notification templates, category styling,
 * date grouping (Today / Yesterday / Earlier), and safe deep-link resolution.
 */

export const CATEGORY_LABELS = {
  all: { en: 'All', kn: 'ಎಲ್ಲಾ', hi: 'सभी' },
  security: { en: 'Account', kn: 'ಖಾತೆ', hi: 'खाता' },
  crop: { en: 'Crops', kn: 'ಬೆಳೆಗಳು', hi: 'फसलें' },
  weather: { en: 'Weather', kn: 'ಹವಾಮಾನ', hi: 'मौसम' },
  scan: { en: 'AI Scan', kn: 'AI ಸ್ಕ್ಯಾನ್', hi: 'AI स्कैन' },
  market: { en: 'Market', kn: 'ಮಾರುಕಟ್ಟೆ', hi: 'मंडी' },
  order: { en: 'Orders', kn: 'ಆರ್ಡರ್‌ಗಳು', hi: 'ऑर्डर' },
  delivery: { en: 'Delivery', kn: 'ವಿತರಣೆ', hi: 'डिलीवरी' },
  consultation: { en: 'Consult', kn: 'ಸಲಹೆ', hi: 'परामर्श' },
  scheme: { en: 'Schemes', kn: 'ಯೋಜನೆಗಳು', hi: 'योजनाएं' },
  subscription: { en: 'Plans', kn: 'ಯೋಜನೆ', hi: 'प्लान' },
  support: { en: 'Support', kn: 'ಬೆಂಬಲ', hi: 'सहायता' },
  inventory: { en: 'Inventory', kn: 'ದಾಸ್ತಾನು', hi: 'इन्वेंटरी' },
  ads: { en: 'Ads', kn: 'ಜಾಹೀರಾತು', hi: 'विज्ञापन' },
  system: { en: 'System', kn: 'ಸಿಸ್ಟಮ್', hi: 'सिस्टम' },
  announcement: { en: 'Updates', kn: 'ಮಾಹಿತಿ', hi: 'अपडेट' },
};

export const GROUP_LABELS = {
  Today: { en: 'Today', kn: 'ಇಂದು', hi: 'आज' },
  Yesterday: { en: 'Yesterday', kn: 'ನಿನ್ನೆ', hi: 'कल' },
  Earlier: { en: 'Earlier', kn: 'ಹಿಂದಿನದು', hi: 'पहले' },
};

export const UI_LABELS = {
  notifications: { en: 'Notifications', kn: 'ಅಧಿಸೂಚನೆಗಳು', hi: 'सूचनाएं' },
  all: { en: 'All', kn: 'ಎಲ್ಲಾ', hi: 'सभी' },
  unread: { en: 'Unread', kn: 'ಓದದವು', hi: 'अपठित' },
  important: { en: 'Important', kn: 'ಪ್ರಮುಖ', hi: 'महत्वपूर्ण' },
  mark_all_read: { en: 'Mark all read', kn: 'ಎಲ್ಲಾ ಓದಿದಂತೆ ಗುರುತಿಸಿ', hi: 'सभी को पढ़ा मानें' },
  clear_read: { en: 'Clear read', kn: 'ಓದಿದವು ಅಳಿಸಿ', hi: 'पढ़ी हुई हटाएं' },
  view_all: { en: 'View all history', kn: 'ಎಲ್ಲಾ ಇತಿಹಾಸ ನೋಡಿ', hi: 'सारा इतिहास देखें' },
  settings: { en: 'Settings', kn: 'ಸೆಟ್ಟಿಂಗ್ಸ್', hi: 'सेटिंग्स' },
  caught_up: { en: "You're all caught up", kn: 'ಎಲ್ಲವನ್ನೂ ನೋಡಲಾಗಿದೆ', hi: 'सब कुछ देख लिया गया' },
  empty_sub: { en: 'Real-time alerts from your farms, orders, and consultations appear here.', kn: 'ನಿಮ್ಮ ಕೃಷಿ, ಆರ್ಡರ್ ಮತ್ತು ಸಲಹೆಗಳ ಎಚ್ಚರಿಕೆಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.', hi: 'आपके खेत, ऑर्डर और परामर्श के अलर्ट यहां दिखाई देंगे।' },
  load_more: { en: 'Load more', kn: 'ಇನ್ನಷ್ಟು ಲೋಡ್ ಮಾಡಿ', hi: 'और लोड करें' },
};

const TEMPLATES = {
  'welcome.title': { en: 'Welcome to Dr Agri AI', kn: 'Dr Agri AI ಗೆ ಸುಸ್ವಾಗತ', hi: 'Dr Agri AI में आपका स्वागत है' },
  'crop.registered.title': { en: 'Crop Registered: {crop_name}', kn: 'ಬೆಳೆ ನೋಂದಣಿಯಾಗಿದೆ: {crop_name}', hi: 'फसल पंजीकृत: {crop_name}' },
  'task.created.title': { en: 'Task Scheduled: {task_type}', kn: 'ಕಾರ್ಯ ನಿಗದಿಪಡಿಸಲಾಗಿದೆ: {task_type}', hi: 'कार्य निर्धारित: {task_type}' },
  'task.due.title': { en: 'Reminder: {task_type} Due', kn: 'ಜ್ಞಾಪನೆ: {task_type} ಸಮಯವಾಗಿದೆ', hi: 'रिमाइंडर: {task_type} का समय' },
  'scan.completed.title': { en: 'AI Scan Complete: {disease}', kn: 'AI ಸ್ಕ್ಯಾನ್ ಪೂರ್ಣಗೊಂಡಿದೆ: {disease}', hi: 'AI स्कैन पूरा हुआ: {disease}' },
  'weather.rain.title': { en: 'Rain chance ({prob}%)', kn: 'ಮಳೆಯ ಸಾಧ್ಯತೆ ({prob}%)', hi: 'बारिश की संभावना ({prob}%)' },
  'weather.heat.title': { en: 'High Heat Irrigation Alert ({temp}°C)', kn: 'ಹೆಚ್ಚಿನ ತಾಪಮಾನ ನೀರಾವರಿ ಎಚ್ಚರಿಕೆ ({temp}°C)', hi: 'तेज गर्मी सिंचाई अलर्ट ({temp}°C)' },
  'weather.disease_risk.title': { en: 'High humidity: inspect crop leaves', kn: 'ಹೆಚ್ಚಿನ ಆರ್ದ್ರತೆ: ಎಲೆ ಪರಿಶೀಲಿಸಿ', hi: 'अधिक नमी: पत्तियाँ जाँचें' },
  'order.paid.title': { en: 'Payment Confirmed: {order_ref}', kn: 'ಪಾವತಿ ದೃಢೀಕರಿಸಲಾಗಿದೆ: {order_ref}', hi: 'भुगतान सफल: {order_ref}' },
  'order.refund.title': { en: 'Refund Update: {order_ref}', kn: 'ಮರುಪಾವತಿ ನವೀಕರಣ: {order_ref}', hi: 'रिफंड अपडेट: {order_ref}' },
  'delivery.otp_notice.title': { en: 'Out for Delivery: {order_ref}', kn: 'ವಿತರಣೆಗೆ ಹೊರಟಿದೆ: {order_ref}', hi: 'डिलीवरी के लिए निकला: {order_ref}' },
  'delivery.otp_notice.body': {
    en: 'Your order {order_ref} is on the way. Open My Orders to view your secure Delivery OTP.',
    kn: 'ನಿಮ್ಮ ಆರ್ಡರ್ {order_ref} ದಾರಿಯಲ್ಲಿದೆ. ಸುರಕ್ಷಿತ ವಿತರಣಾ OTP ನೋಡಲು ನನ್ನ ಆರ್ಡರ್‌ಗಳು ತೆರೆಯಿರಿ.',
    hi: 'आपका ऑर्डर {order_ref} रास्ते में है। सुरक्षित डिलीवरी OTP के लिए मेरे ऑर्डर खोलें।',
  },
  'delivery.offer.title': { en: 'New Delivery Assignment: {order_ref}', kn: 'ಹೊಸ ವಿತರಣಾ ಕಾರ್ಯ: {order_ref}', hi: 'नई डिलीवरी असाइनमेंट: {order_ref}' },
  'delivery.settled.title': { en: 'Settlement Complete: {order_ref}', kn: 'ಪಾವತಿ ಇತ್ಯರ್ಥಗೊಂಡಿದೆ: {order_ref}', hi: 'भुगतान निपटान पूरा: {order_ref}' },
  'consultation.request.title': { en: 'New Consultation Request', kn: 'ಹೊಸ ಸಲಹಾ ವಿನಂತಿ', hi: 'नया परामर्श अनुरोध' },
  'consultation.report.title': { en: 'Consultation report ready', kn: 'ಸಮಾಲೋಚನೆ ವರದಿ ಸಿದ್ಧ', hi: 'परामर्श रिपोर्ट तैयार' },
  'consultation.report.body': { en: 'Your expert has saved a consultation report.', kn: 'ನಿಮ್ಮ ತಜ್ಞರು ವರದಿ ಉಳಿಸಿದ್ದಾರೆ.', hi: 'आपके विशेषज्ञ ने रिपोर्ट सहेजी है।' },
  'consultation.reminder.title': { en: 'Upcoming Consultation Reminder', kn: 'ಮುಂಬರುವ ಸಲಹಾ ಜ್ಞಾಪನೆ', hi: 'आगामी परामर्श रिमाइंडर' },
  'subscription.expiry.title': { en: 'Subscription Expiring Soon', kn: 'ಚಂದಾದಾರಿಕೆ ಶೀಘ್ರದಲ್ಲೇ ಮುಕ್ತಾಯ', hi: 'सदस्यता जल्द समाप्त होगी' },
  'support.new.title': { en: 'New Support Ticket', kn: 'ಹೊಸ ಬೆಂಬಲ ಟಿಕೆಟ್', hi: 'नया सहायता टिकट' },
  'support.reply.title': { en: 'Support Reply: {subject}', kn: 'ಬೆಂಬಲ ಪ್ರತಿಕ್ರಿಯೆ: {subject}', hi: 'सहायता उत्तर: {subject}' },
  'inventory.low.title': { en: 'Low Stock Alert: {product}', kn: 'ಕಡಿಮೆ ದಾಸ್ತಾನು ಎಚ್ಚರಿಕೆ: {product}', hi: 'कम स्टॉक अलर्ट: {product}' },
  'ads.approval.title': { en: 'Ad Campaign Pending Approval', kn: 'ಜಾಹೀರಾತು ಅನುಮೋದನೆಗೆ ಬಾಕಿಯಿದೆ', hi: 'विज्ञापन स्वीकृति के लिए लंबित' },
  'ads.status.title': { en: 'Ad Campaign Status: {status}', kn: 'ಜಾಹೀರಾತು ಸ್ಥಿತಿ: {status}', hi: 'विज्ञापन स्थिति: {status}' },
  'ads.budget_exhausted.title': { en: 'Campaign Budget Reached', kn: 'ಜಾಹೀರಾತು ಬಜೆಟ್ ಪೂರ್ಣಗೊಂಡಿದೆ', hi: 'अभियान बजट पूरा हो गया' },
  'system.error.title': { en: 'Backend Service Error ({status})', kn: 'ಸರ್ವರ್ ದೋಷ ({status})', hi: 'सर्वर त्रुटि ({status})' },
  'admin.unassigned.title': { en: 'Unassigned Order Needs Dispatch', kn: 'ನಿಯೋಜಿಸದ ಆರ್ಡರ್ ಬಾಕಿಯಿದೆ', hi: 'बिना असाइन किया ऑर्डर लंबित' },
  'admin.partner_new.title': { en: 'New Delivery Partner Added', kn: 'ಹೊಸ ವಿತರಣಾ ಪಾಲುದಾರರು ಸೇರಿದ್ದಾರೆ', hi: 'नया डिलीवरी पार्टनर पंजीकृत' },
};

export function normalizeLangCode(lang) {
  const s = String(lang || 'en').toLowerCase();
  if (s.startsWith('kn')) return 'kn';
  if (s.startsWith('hi')) return 'hi';
  return 'en';
}

export function getUiLabel(key, lang) {
  const l = normalizeLangCode(lang);
  return UI_LABELS[key]?.[l] || UI_LABELS[key]?.en || key;
}

export function getCategoryLabel(cat, lang) {
  const l = normalizeLangCode(lang);
  const k = String(cat || 'system').toLowerCase();
  return CATEGORY_LABELS[k]?.[l] || CATEGORY_LABELS[k]?.en || k;
}

export function localizeNotificationText(notif, lang) {
  const l = normalizeLangCode(lang);
  const params = notif?.params || {};
  const fill = (tpl) =>
    String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined && params[k] !== null ? String(params[k]) : ''));

  const titleTpl = notif?.title_key && TEMPLATES[notif.title_key]?.[l];
  const bodyTpl = notif?.body_key && TEMPLATES[notif.body_key]?.[l];

  return {
    title: titleTpl ? fill(titleTpl) : notif?.title || 'Notification',
    message: bodyTpl ? fill(bodyTpl) : notif?.message || notif?.description || '',
  };
}

export function getCategoryBadgeClass(category) {
  switch (String(category || '').toLowerCase()) {
    case 'weather':
      return 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300';
    case 'crop':
    case 'scan':
      return 'bg-emerald-50 text-[#047857] dark:bg-emerald-950/50 dark:text-emerald-300';
    case 'order':
    case 'delivery':
      return 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300';
    case 'consultation':
      return 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300';
    case 'inventory':
    case 'market':
    case 'ads':
      return 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300';
    case 'support':
    case 'subscription':
      return 'bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300';
    case 'system':
    case 'security':
      return 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300';
    default:
      return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  }
}

export function groupNotificationsByDate(items, lang) {
  const l = normalizeLangCode(lang);
  const now = new Date();
  const todayKey = now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = yesterday.toDateString();

  const buckets = { Today: [], Yesterday: [], Earlier: [] };
  (items || []).forEach((n) => {
    const raw = n?.created_at || n?.timestamp;
    const d = raw ? new Date(raw) : now;
    const key = d.toDateString();
    if (key === todayKey) buckets.Today.push(n);
    else if (key === yesterdayKey) buckets.Yesterday.push(n);
    else buckets.Earlier.push(n);
  });

  return ['Today', 'Yesterday', 'Earlier']
    .filter((k) => buckets[k].length > 0)
    .map((k) => ({
      key: k,
      label: GROUP_LABELS[k]?.[l] || k,
      items: buckets[k],
    }));
}

export function formatRelativeTime(isoString, lang) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return lang === 'kn' ? 'ಈಗ' : lang === 'hi' ? 'अभी' : 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  try {
    return new Intl.DateTimeFormat(lang === 'kn' ? 'kn-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN', {
      day: 'numeric',
      month: 'short',
    }).format(d);
  } catch {
    return d.toLocaleDateString();
  }
}

export function resolveSafeActionUrl(url) {
  if (!url || typeof url !== 'string') return '/notifications';
  if (url.startsWith('/') && !url.startsWith('//')) {
    if (url === '/calendar') return '/crops?tab=tasks';
    if (url === '/farm') return '/crops?tab=plots';
    return url;
  }
  return '/notifications';
}
