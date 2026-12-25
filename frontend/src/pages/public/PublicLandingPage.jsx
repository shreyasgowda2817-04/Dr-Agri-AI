import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Camera, ArrowRight, CheckCircle2, HelpCircle, BookOpen, ShieldCheck } from 'lucide-react';
import PublicPageLayout from '../../components/layout/PublicPageLayout.jsx';
import SEO from '../../seo/SEO.jsx';
import { getRouteMetadata } from '../../seo/routeMetadata.js';
import {
  buildWebPageSchema,
  buildBreadcrumbSchema,
  buildFAQSchema,
} from '../../seo/structuredData.js';
import { SEO_SITE_URL } from '../../seo/seoConfig.js';
import { buildLocalizedPath } from '../../seo/canonical.js';
import { normalizeAppUiLang } from '../../utils/languageUtils.js';

const PAGE_COPY = {
  'crop-disease-detection': {
    badge: { en: 'AI Leaf Screening', kn: 'AI ಎಲೆ ರೋಗ ಪತ್ತೆ', hi: 'एआई पत्ती रोग जांच' },
    targetAuth: '/scan',
    cta: { en: 'Scan a Leaf Photo Now', kn: 'ಎಲೆಯ ಫೋಟೋ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ', hi: 'अभी पत्ते की फोटो स्कैन करें' },
    steps: {
      en: [
        'Clean the camera lens and hold the leaf against plain shaded daylight.',
        'Include 1–2 leaves showing early spots, curling, or yellowing cleanly in focus.',
        'Upload in Dr Agri AI for preliminary screening—ambiguous results always invite agronomist consultation rather than guessing.',
      ],
      kn: [
        'ಕ್ಯಾಮೆರಾ ಲೆನ್ಸ್ ಸ್ವಚ್ಛಗೊಳಿಸಿ ಮತ್ತು ಹಗಲು ಬೆಳಕಿನಲ್ಲಿ ಎಲೆಯ ಸ್ಪಷ್ಟ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
        'ಹಳದಿ ಬಣ್ಣ, ಎಲೆ ಮುದುಡುವಿಕೆ ಅಥವಾ ಚುಕ್ಕೆಗಳು ಕಾಣುವ 1-2 ಎಲೆಗಳನ್ನು ಫೋಕಸ್ ಮಾಡಿ.',
        'ಪ್ರಾಥಮಿಕ ತಪಾಸಣೆಗಾಗಿ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ—ಸಂದೇಹವಿದ್ದರೆ ಊಹಿಸುವ ಬದಲು ಕೃಷಿ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಲು ಸೂಚಿಸಲಾಗುತ್ತದೆ.',
      ],
      hi: [
        'कैमरा लेंस साफ करें और दिन की हल्की छाया में पत्ते की साफ फोटो लें।',
        'पीलेपन, पत्ती मुड़ने या धब्बों वाले 1-2 पत्तों को स्पष्ट फोकस में रखें।',
        'प्रारंभिक जांच के लिए अपलोड करें—अस्पष्ट फोटो पर अंदाज़ा लगाने के बजाय विशेषज्ञ परामर्श की सलाह दी जाती है।',
      ],
    },
    faqs: {
      en: [
        {
          question: 'Can leaf photo screening replace a laboratory or field agronomist?',
          answer: 'No. AI leaf analysis provides preliminary screening based on visual leaf symptoms. Always confirm soil, root, or viral symptoms with a qualified agronomist before applying regulated chemicals.',
        },
        {
          question: 'Which crops are commonly checked in Karnataka?',
          answer: 'Farmers frequently screen Tomato, Paddy (Rice), Ragi (Finger Millet), Chilli, Arecanut, Coconut, Potato, Onion, Maize, and Cotton.',
        },
      ],
      kn: [
        {
          question: 'ಎಲೆಯ ಫೋಟೋ ಸ್ಕ್ಯಾನ್ ಕೃಷಿ ತಜ್ಞರ ಸಲಹೆಗೆ ಬದಲಾಗುತ್ತದೆಯೇ?',
          answer: 'ಇಲ್ಲ. AI ಎಲೆ ಪರೀಕ್ಷೆಯು ಪ್ರಾಥಮಿಕ ಮಾಹಿತಿ ಮಾತ್ರ ನೀಡುತ್ತದೆ. ರಾಸಾಯನಿಕ ಸಿಂಪಡಣೆ ಮಾಡುವ ಮೊದಲು ಪರಿಶೀಲಿತ ಕೃಷಿ ತಜ್ಞರಿಂದ ದೃಢಪಡಿಸಿಕೊಳ್ಳಿ.',
        },
        {
          question: 'ಕರ್ನಾಟಕದ ಯಾವ ಬೆಳೆಗಳನ್ನು ಸಾಮಾನ್ಯವಾಗಿ ಪರೀಕ್ಷಿಸಲಾಗುತ್ತದೆ?',
          answer: 'ಟೊಮೆಟೊ, ಭತ್ತ, ರಾಗಿ, ಮೆಣಸಿನಕಾಯಿ, ಅಡಿಕೆ, ತೆಂಗು, ಆಲೂಗಡ್ಡೆ, ಈರುಳ್ಳಿ, ಮೆಕ್ಕೆಜೋಳ ಮತ್ತು ಹತ್ತಿ ಬೆಳೆಗಳನ್ನು ಹೆಚ್ಚಾಗಿ ಪರೀಕ್ಷಿಸಲಾಗುತ್ತದೆ.',
        },
      ],
      hi: [
        {
          question: 'क्या एआई पत्ती जांच कृषि विशेषज्ञ की जगह ले सकती है?',
          answer: 'नहीं। एआई विश्लेषण केवल प्रारंभिक लक्षणों की पहचान के लिए है। किसी भी कीटनाशक के उपयोग से पहले सत्यापित कृषि विशेषज्ञ से पुष्टि करें।',
        },
        {
          question: 'कर्नाटक और भारत की कौन सी फसलें प्रमुख रूप से जांची जाती हैं?',
          answer: 'टमाटर, धान, रागी, मिर्च, सुपारी, नारियल, आलू, प्याज, मक्का और कपास प्रमुख फसलें हैं।',
        },
      ],
    },
  },
  'plant-disease-identification': {
    badge: { en: 'Leaf Symptom Field Guide', kn: 'ಎಲೆ ರೋಗ ಲಕ್ಷಣ ಮಾರ್ಗದರ್ಶಿ', hi: 'पत्ती लक्षण मार्गदर्शिका' },
    targetAuth: '/scan',
    cta: { en: 'Check Your Leaf Photo', kn: 'ನಿಮ್ಮ ಎಲೆ ಫೋಟೋ ಪರಿಶೀಲಿಸಿ', hi: 'अपनी पत्ती की फोटो जांचें' },
    steps: {
      en: [
        'Yellowing leaves (Chlorosis): Compare nitrogen deficiency (uniform pale lower leaves) vs viral mosaic or over-watering.',
        'Curling leaves (Leaf Curl): Check undersides for whiteflies or thrips before attributing solely to temperature.',
        'Concentric brown or water-soaked spots: Separate lower fungal blights from bacterial spot and spray drift.',
      ],
      kn: [
        'ಎಲೆ ಹಳದಿಯಾಗುವುದು: ಸಾರಜನಕ ಕೊರತೆ (ಕೆಳಗಿನ ಎಲೆಗಳು) ಮತ್ತು ವೈರಸ್ ಅಥವಾ ಹೆಚ್ಚಿನ ನೀರಿನ ಸಮಸ್ಯೆಯನ್ನು ಪ್ರತ್ಯೇಕಿಸಿ.',
        'ಎಲೆ ಮುದುಡುವಿಕೆ: ಎಲೆಯ ಕೆಳಭಾಗದಲ್ಲಿ ಬಿಳಿ ನೊಣ ಅಥವಾ ಥ್ರಿಪ್ಸ್ ಕೀಟಗಳಿವೆಯೇ ಎಂದು ಪರಿಶೀಲಿಸಿ.',
        'ಕಂದು ಚುಕ್ಕೆಗಳು: ಶಿಲೀಂಧ್ರ ಬ್ಲೈಟ್ ಮತ್ತು ಬ್ಯಾಕ್ಟೀರಿಯಾ ಚುಕ್ಕೆಗಳ ನಡುವಿನ ವ್ಯತ್ಯಾಸ ಗುರುತಿಸಿ.',
      ],
      hi: [
        'पत्ते पीले पड़ना: निचले पत्तों में नाइट्रोजन की कमी और वायरस या अधिक सिंचाई में अंतर पहचानें।',
        'पत्ते मुड़ना (लीफ कर्ल): तापमान दोष से पहले पत्ते के नीचे सफेद मक्खी या थ्रिप्स जांचें।',
        'भूरे या काले धब्बे: कवक झुलसा और बैक्टीरियल धब्बों की प्रारंभिक तुलना करें।',
      ],
    },
    faqs: {
      en: [
        {
          question: 'Why are my tomato or chilli leaves curling upward?',
          answer: 'Upward leaf curling frequently links to sap-sucking vectors like whiteflies or thrips transmitting leaf curl viruses, or severe moisture stress. Inspect the leaf underside and review our Leaf Curl guides.',
        },
        {
          question: 'Can Dr Agri AI help when symptoms look similar?',
          answer: 'Yes. Open our Crop Knowledge Centre for side-by-side lookalike comparisons or forward your scan directly to an agronomist.',
        },
      ],
      kn: [
        {
          question: 'ಟೊಮೆಟೊ ಅಥವಾ ಮೆಣಸಿನ ಎಲೆಗಳು ಮೇಲ್ಮುಖವಾಗಿ ಏಕೆ ಮುದುಡುತ್ತವೆ?',
          answer: 'ಬಿಳಿ ನೊಣ ಅಥವಾ ಥ್ರಿಪ್ಸ್ ಹರಡುವ ಎಲೆ ಮುದುಡು ವೈರಸ್ ಅಥವಾ ನೀರಿನ ಕೊರತೆಯಿಂದ ಇದು ಕಾಣಿಸಿಕೊಳ್ಳಬಹುದು. ಎಲೆಯ ಕೆಳಭಾಗವನ್ನು ಗಮನಿಸಿ.',
        },
        {
          question: 'ಲಕ್ಷಣಗಳು ಒಂದೇ ರೀತಿ ಕಂಡರೆ ಏನು ಮಾಡಬೇಕು?',
          answer: 'ನಮ್ಮ ಬೆಳೆ ರೋಗ ಜ್ಞಾನ ಕೇಂದ್ರದಲ್ಲಿ ಹೋಲಿಕೆಗಳನ್ನು ಓದಿ ಅಥವಾ ಫೋಟೋವನ್ನು ಕೃಷಿ ತಜ್ಞರಿಗೆ ಕಳುಹಿಸಿ.',
        },
      ],
      hi: [
        {
          question: 'टमाटर या मिर्च के पत्ते ऊपर की ओर क्यों मुड़ते हैं?',
          answer: 'सफेद मक्खी या थ्रिप्स से फैलने वाले लीफ कर्ल वायरस या नमी के तनाव से पत्ते मुड़ सकते हैं। पत्ते के नीचे की जांच अवश्य करें।',
        },
        {
          question: 'यदि लक्षण एक जैसे दिखें तो क्या करें?',
          answer: 'हमारे फसल रोग ज्ञान केंद्र में समान दिखने वाले लक्षणों की तुलना देखें या विशेषज्ञ से परामर्श लें।',
        },
      ],
    },
  },
  'ask-an-agronomist': {
    badge: { en: 'Verified Agronomists', kn: 'ಪರಿಶೀಲಿತ ಕೃಷಿ ತಜ್ಞರು', hi: 'सत्यापित कृषि विशेषज्ञ' },
    targetAuth: '/consult',
    cta: { en: 'Book Expert Consultation', kn: 'ತಜ್ಞರ ಸಮಾಲೋಚನೆ ಬುಕ್ ಮಾಡಿ', hi: 'विशेषज्ञ परामर्श बुक करें' },
    steps: {
      en: [
        'Choose a verified agricultural specialist by language (Kannada, Hindi, or English) and crop focus.',
        'Attach your saved leaf scan report, plot history, or photo only when you consent to share.',
        'Join via audio/video consultation or receive a documented digital advisory note.',
      ],
      kn: [
        'ಕನ್ನಡ, ಹಿಂದಿ ಅಥವಾ ಇಂಗ್ಲಿಷ್ ಮಾತನಾಡುವ ಪರಿಶೀಲಿತ ಕೃಷಿ ತಜ್ಞರನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
        'ನಿಮ್ಮ ಅನುಮತಿಯೊಂದಿಗೆ ಮಾತ್ರ ಬೆಳೆ ಸ್ಕ್ಯಾನ್ ವರದಿ ಮತ್ತು ಜಮೀನಿನ ವಿವರ ಹಂಚಿಕೊಳ್ಳಿ.',
        'ಆಡಿಯೋ ಅಥವಾ ವಿಡಿಯೋ ಕರೆ ಮೂಲಕ ನೇರವಾಗಿ ಸಲಹೆ ಮತ್ತು ಡಿಜಿಟಲ್ ವರದಿ ಪಡೆಯಿರಿ.',
      ],
      hi: [
        'कन्नड़, हिंदी या अंग्रेजी बोलने वाले सत्यापित कृषि विशेषज्ञ का चयन करें।',
        'अपनी सहमति से ही फसल स्कैन रिपोर्ट और खेत का विवरण साझा करें।',
        'ऑडियो/वीडियो कॉल से परामर्श लें और लिखित डिजिटल सलाह प्राप्त करें।',
      ],
    },
    faqs: {
      en: [
        {
          question: 'Are consultation fees shown upfront before booking?',
          answer: 'Yes. Verified experts list transparent session fees and available slots inside your account before any payment confirmation.',
        },
        {
          question: 'Are my crop scans automatically public?',
          answer: 'No. Reports remain private to your account unless you explicitly choose to share a link or send it to a booked specialist.',
        },
      ],
      kn: [
        {
          question: 'ಸಮಾಲೋಚನೆ ಶುಲ್ಕ ಮುಂಚಿತವಾಗಿ ಕಾಣುತ್ತದೆಯೇ?',
          answer: 'ಹೌದು. ಬುಕಿಂಗ್ ಮಾಡುವ ಮೊದಲೇ ತಜ್ಞರ ಶುಲ್ಕ ಮತ್ತು ಲಭ್ಯವಿರುವ ಸಮಯ ಸ್ಪಷ್ಟವಾಗಿ ಕಾಣುತ್ತದೆ.',
        },
        {
          question: 'ನನ್ನ ಬೆಳೆ ಸ್ಕ್ಯಾನ್ ವರದಿಗಳು ಸಾರ್ವಜನಿಕವಾಗಿ ಕಾಣುತ್ತವೆಯೇ?',
          answer: 'ಇಲ್ಲ. ನೀವು ಹಂಚಿಕೊಳ್ಳಲು ಒಪ್ಪಿದರೆ ಮಾತ್ರ ವರದಿಯನ್ನು ತಜ್ಞರಿಗೆ ತೋರಿಸಲಾಗುತ್ತದೆ.',
        },
      ],
      hi: [
        {
          question: 'क्या परामर्श शुल्क बुकिंग से पहले दिखाई देता है?',
          answer: 'हाँ, भुगतान से पहले विशेषज्ञ का शुल्क और उपलब्ध समय स्पष्ट रूप से दिखाया जाता है।',
        },
        {
          question: 'क्या मेरी फसल रिपोर्ट स्वतः सार्वजनिक होती है?',
          answer: 'नहीं, आपकी सहमति के बिना कोई रिपोर्ट साझा नहीं की जाती है।',
        },
      ],
    },
  },
  'farm-management': {
    badge: { en: 'Plot, Calendar & Ledger', kn: 'ತಾಕು, ಕ್ಯಾಲೆಂಡರ್ ಮತ್ತು ಲೆಕ್ಕ', hi: 'खेत, कैलेंडर और खाता' },
    targetAuth: '/crops',
    cta: { en: 'Open My Farm Workspace', kn: 'ನನ್ನ ಕೃಷಿ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ತೆರೆಯಿರಿ', hi: 'मेरा खेत कार्यक्षेत्र खोलें' },
    steps: {
      en: [
        'Register crop plots with planting dates, soil notes, and seasonal irrigation goals.',
        'Keep daily field tasks—weeding, scouting, drip checks—organized on a unified crop calendar.',
        'Log real input costs and harvest income cleanly without losing receipts across seasons.',
      ],
      kn: [
        'ಬಿತ್ತನೆ ದಿನಾಂಕ ಮತ್ತು ಮಣ್ಣಿನ ವಿವರಗಳೊಂದಿಗೆ ಜಮೀನಿನ ತಾಕುಗಳನ್ನು ದಾಖಲಿಸಿ.',
        'ನೀರಾವರಿ, ಕಳೆ ತೆಗೆಯುವುದು ಮತ್ತು ಬೆಳೆ ತಪಾಸಣೆ ಕೆಲಸಗಳನ್ನು ದೈನಂದಿನ ಕ್ಯಾಲೆಂಡರ್‌ನಲ್ಲಿ ನಿರ್ವಹಿಸಿ.',
        'ಪ್ರತಿ ಋತುವಿನ ಖರ್ಚು ಮತ್ತು ಕೊಯ್ಲು ಆದಾಯವನ್ನು ಡಿಜಿಟಲ್ ಲೆಡ್ಜರ್‌ನಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿಡಿ.',
      ],
      hi: [
        'बुवाई तिथि और मिट्टी विवरण के साथ अपने खेत के प्लॉट दर्ज करें।',
        'सिंचाई, निराई और फसल निरीक्षण के दैनिक कार्य एक कैलेंडर में व्यवस्थित रखें।',
        'हर सीजन की खाद, बीज लागत और उपज बिक्री आय का सटीक हिसाब रखें।',
      ],
    },
    faqs: {
      en: [
        {
          question: 'Can I calculate per-acre expenses before creating an account?',
          answer: 'Yes. Try our free Cost per Acre, Yield, and Break-Even calculators anytime without logging in.',
        },
        {
          question: 'Do saved farm plots stay private to my account?',
          answer: 'Yes. Farm plot records and expense ledgers are authenticated and isolated per farmer account.',
        },
      ],
      kn: [
        {
          question: 'ಖಾತೆ ತೆರೆಯದೆ ಪ್ರತಿ ಎಕರೆ ವೆಚ್ಚ ಲೆಕ್ಕಹಾಕಬಹುದೇ?',
          answer: 'ಹೌದು. ನಮ್ಮ ಉಚಿತ ಕೃಷಿ ಕ್ಯಾಲ್ಕುಲೇಟರ್ ಪುಟದಲ್ಲಿ ಲಾಗಿನ್ ಇಲ್ಲದೆಯೇ ಲೆಕ್ಕಾಚಾರ ಮಾಡಬಹುದು.',
        },
        {
          question: 'ನನ್ನ ಜಮೀನಿನ ವಿವರಗಳು ಸುರಕ್ಷಿತವಾಗಿರುತ್ತವೆಯೇ?',
          answer: 'ಹೌದು. ತಾಕು ಮತ್ತು ಹಣಕಾಸಿನ ದಾಖಲೆಗಳು ನಿಮ್ಮ ಖಾತೆಗೆ ಮಾತ್ರ ಸೀಮಿತವಾಗಿರುತ್ತವೆ.',
        },
      ],
      hi: [
        {
          question: 'क्या लॉगिन के बिना प्रति एकड़ खर्च की गणना की जा सकती है?',
          answer: 'हाँ, आप हमारे मुफ्त कृषि कैलकुलेटर पेज पर बिना खाते के सभी गणनाएं कर सकते हैं।',
        },
        {
          question: 'क्या मेरा खेत और खर्च डेटा निजी रहता है?',
          answer: 'हाँ, प्लॉट और आय-व्यय के रिकॉर्ड केवल आपके प्रमाणित खाते में सुरक्षित रहते हैं।',
        },
      ],
    },
  },
  'agriculture-ai-assistant': {
    badge: { en: 'Voice & Text Agronomic Helper', kn: 'ಧ್ವನಿ ಮತ್ತು ಚಾಟ್ ಕೃಷಿ ಸಹಾಯಕ', hi: 'आवाज व चैट कृषि सहायक' },
    targetAuth: '/agronomy',
    cta: { en: 'Ask Agriculture AI', kn: 'ಕೃಷಿ AI ಗೆ ಪ್ರಶ್ನೆ ಕೇಳಿ', hi: 'कृषि एआई से पूछें' },
    steps: {
      en: [
        'Ask farming questions naturally in Kannada, Hindi, or English—typing or speaking into the mic.',
        'Pair visual leaf symptoms from your scan with local weather and spray-window timing.',
        'Escalation controls remind you when specialist confirmation is required for high-risk decisions.',
      ],
      kn: [
        'ಕನ್ನಡ, ಹಿಂದಿ ಅಥವಾ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಧ್ವನಿ ಮೂಲಕ ಕೃಷಿ ಪ್ರಶ್ನೆ ಕೇಳಿ.',
        'ನಿಮ್ಮ ಬೆಳೆ ಸ್ಕ್ಯಾನ್ ವರದಿ ಹಾಗೂ ಸ್ಥಳೀಯ ಹವಾಮಾನದೊಂದಿಗೆ ಸಲಹೆ ಪಡೆಯಿರಿ.',
        'ಹೆಚ್ಚಿನ ಅಪಾಯದ ಸಂದರ್ಭದಲ್ಲಿ ಕೃಷಿ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಲು ಮಾರ್ಗದರ್ಶನ ಪಡೆಯಿರಿ.',
      ],
      hi: [
        'कन्नड़, हिंदी या अंग्रेजी में बोलकर या लिखकर खेती से जुड़े सवाल पूछें।',
        'अपने फसल स्कैन और स्थानीय मौसम के साथ सिंचाई व देखभाल के सुझाव समझें।',
        'जटिल समस्या होने पर सत्यापित विशेषज्ञ परामर्श की स्पष्ट सलाह पाएं।',
      ],
    },
    faqs: {
      en: [
        {
          question: 'Does the assistant support Kannada voice queries?',
          answer: 'Yes. Farmers can use Kannada, Hindi, or English speech recognition in supported browsers and listen to spoken guidance via text-to-speech.',
        },
        {
          question: 'Does Dr Agri AI prescribe unverified pesticide dosages?',
          answer: 'No. We avoid inventing chemical dosages and advise farmers to verify regulated inputs with registered agronomists and official product labels.',
        },
      ],
      kn: [
        {
          question: 'ಕನ್ನಡದಲ್ಲಿ ಧ್ವನಿ ಮೂಲಕ ಪ್ರಶ್ನೆ ಕೇಳಬಹುದೇ?',
          answer: 'ಹೌದು. ಬೆಂಬಲಿತ ಬ್ರೌಸರ್‌ಗಳಲ್ಲಿ ಕನ್ನಡ, ಹಿಂದಿ ಮತ್ತು ಇಂಗ್ಲಿಷ್ ಧ್ವನಿ ಇನ್‌ಪುಟ್ ಹಾಗೂ ಓದುವ ಸೌಲಭ್ಯ ಲಭ್ಯವಿದೆ.',
        },
        {
          question: 'ಅನುಮೋದಿತವಲ್ಲದ ಕೀಟನಾಶಕ ಪ್ರಮಾಣವನ್ನು AI ನೀಡುತ್ತದೆಯೇ?',
          answer: 'ಇಲ್ಲ. ಸುರಕ್ಷತೆಗಾಗಿ ಪರಿಶೀಲಿತ ಕೃಷಿ ತಜ್ಞರು ಮತ್ತು ಅಧಿಕೃತ ಲೇಬಲ್‌ಗಳನ್ನೇ ಅನುಸರಿಸಲು ಸೂಚಿಸಲಾಗುತ್ತದೆ.',
        },
      ],
      hi: [
        {
          question: 'क्या सहायक हिंदी और कन्नड़ आवाज पहचानता है?',
          answer: 'हाँ, समर्थित ब्राउज़रों में हिंदी, कन्नड़ और अंग्रेजी वॉयस इनपुट और टेक्स्ट-टू-स्पीच सुविधा उपलब्ध है।',
        },
        {
          question: 'क्या एआई बिना सत्यापन के कीटनाशक की मात्रा बताता है?',
          answer: 'नहीं। सुरक्षा के लिए हम अनियंत्रित खुराक नहीं बताते और कृषि विशेषज्ञ व लेबल सत्यापन की सलाह देते हैं।',
        },
      ],
    },
  },
};

const PublicLandingPage = ({ slug, forcedLang = 'en' }) => {
  const navigate = useNavigate();
  const lang = normalizeAppUiLang(forcedLang);
  const cfg = PAGE_COPY[slug] || PAGE_COPY['crop-disease-detection'];
  const meta = getRouteMetadata(slug, lang);
  const path = buildLocalizedPath(lang, `/${slug}`);
  const faqs = cfg.faqs[lang] || cfg.faqs.en;
  const steps = cfg.steps[lang] || cfg.steps.en;

  const breadcrumbs = [
    { name: lang === 'kn' ? 'ಮುಖಪುಟ' : lang === 'hi' ? 'होम' : 'Home', url: `/${lang}` },
    { name: cfg.badge[lang] || cfg.badge.en, url: path },
  ];

  const schemas = [
    buildWebPageSchema({
      title: meta.title,
      description: meta.description,
      url: `${SEO_SITE_URL}${path}`,
      lang,
      image: meta.ogImage,
      dateModified: '2026-12-20',
    }),
    buildBreadcrumbSchema(breadcrumbs),
    buildFAQSchema(faqs),
  ];

  const handleGoAuthFeature = () => {
    try {
      sessionStorage.setItem('post_auth_redirect', cfg.targetAuth);
    } catch {}
    navigate(cfg.targetAuth);
  };

  return (
    <PublicPageLayout lang={lang} breadcrumbs={breadcrumbs} preserveAuthTarget={cfg.targetAuth}>
      <SEO
        title={meta.title}
        description={meta.description}
        pathname={path}
        lang={lang}
        ogImage={meta.ogImage}
        jsonLd={schemas}
      />

      <section className="bg-white dark:bg-[#0F2920] border border-[#096B50]/15 rounded-2xl p-4 sm:p-6 space-y-3">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#047857] dark:text-[#D3F881] text-xs font-bold">
          <Camera size={13} /> {cfg.badge[lang] || cfg.badge.en}
        </span>
        <h1 className="text-[20px] sm:text-2xl font-bold text-[#103D32] dark:text-white tracking-tight max-w-3xl leading-tight">{meta.h1}</h1>
        <p className="text-sm text-gray-600 dark:text-emerald-100/85 max-w-3xl leading-snug">{meta.description}</p>
        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleGoAuthFeature}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white font-bold text-sm inline-flex items-center gap-2 transition cursor-pointer"
          >
            <span>{cfg.cta[lang] || cfg.cta.en}</span>
            <ArrowRight size={16} />
          </button>
          <Link
            to={buildLocalizedPath(lang, '/crop-library')}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#096B50]/25 text-[#103D32] dark:text-white font-bold text-sm inline-flex items-center gap-2 hover:bg-[#F7F9F4] dark:hover:bg-[#103D32] transition"
          >
            <BookOpen size={16} /> Explore Crop Library
          </Link>
        </div>
      </section>

      <section className="bg-white dark:bg-[#0F2920] rounded-2xl p-4 sm:p-6 border border-[#096B50]/15 space-y-4">
        <h2 className="text-xl font-black flex items-center gap-2">
          <ShieldCheck size={20} className="text-[#096B50] dark:text-[#D3F881]" />
          <span>{lang === 'kn' ? 'ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ' : lang === 'hi' ? 'कदम-दर-कदम मार्गदर्शन' : 'How This Works for Farmers'}</span>
        </h2>
        <div className="grid md:grid-cols-3 gap-4">
          {steps.map((text, idx) => (
            <div key={idx} className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50 border border-[#096B50]/10 space-y-2">
              <span className="inline-flex w-7 h-7 rounded-full bg-[#096B50] text-white text-xs font-black items-center justify-center">
                {idx + 1}
              </span>
              <p className="text-sm text-[#103D32] dark:text-emerald-50 leading-relaxed font-medium">{text}</p>
            </div>
          ))}
        </div>
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs sm:text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <CheckCircle2 size={18} className="shrink-0 mt-0.5 text-amber-600" />
          <span>
            Dr Agri AI provides preliminary screening and verified information only. Always consult a qualified local agronomist or Krishi Vigyan Kendra (KVK) before applying crop protection chemicals.
          </span>
        </div>
      </section>

      <section className="bg-white dark:bg-[#0F2920] rounded-3xl p-6 sm:p-8 border border-[#096B50]/15 space-y-4">
        <h2 className="text-xl font-black flex items-center gap-2">
          <HelpCircle size={20} className="text-[#096B50] dark:text-[#D3F881]" />
          <span>Frequently Asked Questions</span>
        </h2>
        <div className="grid md:grid-cols-2 gap-4">
          {faqs.map((faq) => (
            <div key={faq.question} className="p-4 rounded-2xl bg-[#F7F9F4] dark:bg-[#103D32]/50 border border-[#096B50]/10 space-y-1.5">
              <h3 className="font-bold text-sm">{faq.question}</h3>
              <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{faq.answer}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid sm:grid-cols-3 gap-4">
        <Link to={buildLocalizedPath(lang, '/mandi-prices')} className="p-4 rounded-2xl bg-white dark:bg-[#0F2920] border border-[#096B50]/15 hover:border-[#096B50] transition">
          <span className="text-xs font-bold text-[#096B50] dark:text-[#D3F881]">Market Rates</span>
          <p className="font-black text-sm mt-1">Today Mandi &amp; APMC Prices</p>
        </Link>
        <Link to={buildLocalizedPath(lang, '/farm-weather')} className="p-4 rounded-2xl bg-white dark:bg-[#0F2920] border border-[#096B50]/15 hover:border-[#096B50] transition">
          <span className="text-xs font-bold text-[#096B50] dark:text-[#D3F881]">Spray Windows</span>
          <p className="font-black text-sm mt-1">7-Day Farm Weather Forecast</p>
        </Link>
        <Link to={buildLocalizedPath(lang, '/farm-calculators')} className="p-4 rounded-2xl bg-white dark:bg-[#0F2920] border border-[#096B50]/15 hover:border-[#096B50] transition">
          <span className="text-xs font-bold text-[#096B50] dark:text-[#D3F881]">Free Tools</span>
          <p className="font-black text-sm mt-1">Acre, Gunta &amp; Yield Calculators</p>
        </Link>
      </section>
    </PublicPageLayout>
  );
};

export default PublicLandingPage;
