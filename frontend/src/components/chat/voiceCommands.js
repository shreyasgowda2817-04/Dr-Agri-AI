// Exact phrases only. A transcript never supplies a URL or a server action.
export const commands = {
  dashboard: 'Open dashboard|ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ತೆರೆಯಿರಿ|डैशबोर्ड खोलो',
  profile: 'Open profile|ಪ್ರೊಫೈಲ್ ತೆರೆಯಿರಿ|प्रोफ़ाइल खोलो|open my profile',
  calendar: 'Open tasks|ಕ್ಯಾಲೆಂಡರ್ ತೆರೆಯಿರಿ|कैलेंडर खोलो|open calendar',
  notifications: 'Open notifications|ಸೂಚನೆ ತೆರೆಯಿರಿ|सूचनाएँ खोलो',
  settings: 'Open settings|ಸೆಟ್ಟಿಂಗ್‌ಗಳು ತೆರೆಯಿರಿ|सेटिंग्स खोलो',

  scan: 'Scan my crop|ಬೆಳೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ|फसल स्कैन करो|open scan|bele scan madi',
  orders: 'Track my order|ನನ್ನ ಆರ್ಡರ್ ತೋರಿಸಿ|मेरा ऑर्डर दिखाओ|open my orders|nanna order torisi|mera order dikhao',
  shop: 'Open marketplace|ಮಾರುಕಟ್ಟೆ ತೆರೆಯಿರಿ|बाज़ार खोलो|open shop',
  weather: 'Check weather|ಹವಾಮಾನ ತೋರಿಸಿ|मौसम बताओ|show weather|havaamana torisi|mausam batao',
  prices: 'Show market prices|ಮಾರುಕಟ್ಟೆ ಬೆಲೆ ತೋರಿಸಿ|मंडी भाव दिखाओ',
  crops: 'Show my crops|ನನ್ನ ಬೆಳೆ ತೋರಿಸಿ|मेरी फसलें दिखाओ',
  expert: 'Talk to expert|ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ|विशेषज्ञ से बात करो',
  finance: 'Open finance|ಹಣಕಾಸು ತೆರೆಯಿರಿ|खाता खोलो',
  read: 'Read aloud|ಓದಿ ಹೇಳಿ|पढ़कर सुनाओ|read last answer|read the last answer',
  newChat: 'New chat|ಹೊಸ ಚಾಟ್|नई चैट|start a new chat',
  historyPanel: 'Show chats|ಚಾಟ್ ತೋರಿಸಿ|चैट दिखाओ|open chat history',
};
const normalize = text => text.normalize('NFC').toLowerCase().trim().replace(/[.!?।]+$/u, '').replace(/\s+/g, ' ');
const phrases = new Map(Object.entries(commands).flatMap(([key, text]) =>
  text.split('|').map(phrase => [normalize(phrase), key])));
export const recognizeCommand = text => phrases.get(normalize(text));
