import { SEO_BRAND, SEO_SITE_URL } from './seoConfig.js';

/**
 * Multilingual metadata catalog for Dr Agri AI public SEO pages.
 * Keeps English, Kannada, and Hindi titles crisp (30-65 chars) and descriptions clear (110-165 chars).
 */
export const PUBLIC_ROUTE_METADATA = {
  home: {
    root: {
      title: 'Dr Agri AI | Crop Disease Detection & Smart Farming',
      description:
        'Identify possible crop diseases from leaf photos, check agricultural market prices, explore weather forecasts and connect with agricultural experts in Kannada, Hindi and English.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'Identify Crop Diseases from a Leaf Photo',
    },
    en: {
      title: 'Dr Agri AI English Hub | Crop Disease & Smart Farming Guides',
      description:
        'English agricultural hub for Dr Agri AI: screen leaf diseases from crop photos, check Karnataka & Indian mandi prices, view spray weather and use free calculators.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'Identify Crop Diseases from a Leaf Photo',
    },
    kn: {
      title: 'Dr Agri AI | ಬೆಳೆ ರೋಗ ಪತ್ತೆ ಮತ್ತು ಸ್ಮಾರ್ಟ್ ಕೃಷಿ',
      description:
        'ಎಲೆಯ ಫೋಟೋದಿಂದ ಬೆಳೆ ರೋಗ ಗುರುತಿಸಿ, ಇಂದಿನ ಮಾರುಕಟ್ಟೆ ದರ, ಮಳೆ ಮುನ್ಸೂಚನೆ ಮತ್ತು ಕೃಷಿ ತಜ್ಞರ ಸಲಹೆಯನ್ನು ಕನ್ನಡ, ಹಿಂದಿ ಮತ್ತು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಪಡೆಯಿರಿ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'ಎಲೆಯ ಫೋಟೋದಿಂದ ಬೆಳೆ ರೋಗಗಳನ್ನು ಪತ್ತೆಹಚ್ಚಿ',
    },
    hi: {
      title: 'Dr Agri AI | फसल रोग पहचान और स्मार्ट खेती ऐप',
      description:
        'पत्ते की फोटो से संभावित फसल रोग पहचानें, आज का मंडी भाव, खेती मौसम पूर्वानुमान और कृषि विशेषज्ञ सलाह कन्नड़, हिंदी व अंग्रेजी में प्राप्त करें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'पत्ते की फोटो से फसल की बीमारी पहचानें',
    },
  },
  'crop-disease-detection': {
    en: {
      title: 'AI Crop Disease Detection by Leaf Photo | Dr Agri AI',
      description:
        'Screen tomato, paddy, ragi, chilli and horticultural crops for early disease signs using a clear leaf photograph and escalate unclear cases to agronomists.',
      ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
      h1: 'AI Crop Disease Detection from Leaf Photos',
    },
    kn: {
      title: 'ಎಲೆಯ ಫೋಟೋದಿಂದ ಬೆಳೆ ರೋಗ ಪತ್ತೆ | Dr Agri AI',
      description:
        'ಟೊಮೆಟೊ, ಭತ್ತ, ರಾಗಿ, ಮೆಣಸಿನಕಾಯಿ ಮತ್ತು ಇತರ ಬೆಳೆಗಳ ಎಲೆ ರೋಗ ಲಕ್ಷಣಗಳನ್ನು ಫೋಟೋ ಮೂಲಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಅನುಮಾನವಿದ್ದರೆ ಕೃಷಿ ತಜ್ಞರ ಸಲಹೆ ಪಡೆಯಿರಿ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
      h1: 'ಎಲೆಯ ಫೋಟೋದಿಂದ ಬೆಳೆ ರೋಗ ಪತ್ತೆ',
    },
    hi: {
      title: 'पत्ते की फोटो से फसल रोग पहचान | Dr Agri AI',
      description:
        'टमाटर, धान, रागी और मिर्च की फसलों के रोग के शुरुआती लक्षण फोटो से जांचें और संदिग्ध मामलों में कृषि विशेषज्ञ से सलाह लें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
      h1: 'पत्ते की फोटो से एआई फसल रोग पहचान',
    },
  },
  'plant-disease-identification': {
    en: {
      title: 'Plant & Leaf Disease Identification Guide | Dr Agri AI',
      description:
        'Learn why crop leaves turn yellow, curl, or develop brown spots and how Dr Agri AI checks clear daylight leaf photos before recommending expert advice.',
      ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
      h1: 'Plant Disease Identification & Leaf Symptom Guide',
    },
    kn: {
      title: 'ಸಸ್ಯ ಮತ್ತು ಎಲೆ ರೋಗ ಗುರುತಿಸುವ ಮಾರ್ಗದರ್ಶಿ | Dr Agri AI',
      description:
        'ಬೆಳೆಯ ಎಲೆಗಳು ಹಳದಿಯಾಗುವುದು, ಮುದುಡುವುದು ಅಥವಾ ಕಂದು ಚುಕ್ಕೆಗಳು ಏಕೆ ಬರುತ್ತವೆ ಎಂಬುದನ್ನು ತಿಳಿದುಕೊಳ್ಳಿ ಮತ್ತು ಎಲೆಯ ಫೋಟೋ ಮೂಲಕ ಪ್ರಾಥಮಿಕ ತಪಾಸಣೆ ಮಾಡಿ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
      h1: 'ಸಸ್ಯ ರೋಗ ಗುರುತಿಸುವಿಕೆ ಮತ್ತು ಎಲೆ ಲಕ್ಷಣಗಳ ಮಾರ್ಗದರ್ಶಿ',
    },
    hi: {
      title: 'पौधों के रोग पहचानने की मार्गदर्शिका | Dr Agri AI',
      description:
        'पत्ते पीले क्यों पड़ते हैं, क्यों मुड़ते हैं या भूरे धब्बे क्यों दिखते हैं—समझें और स्पष्ट धूप वाली फोटो से प्रारंभिक जांच करें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
      h1: 'पौधों की बीमारी पहचान और लक्षण मार्गदर्शिका',
    },
  },
  'farm-weather': {
    en: {
      title: 'Farm Weather & Spray Window Forecast | Dr Agri AI',
      description:
        'Check 7-day agricultural weather forecasts, rainfall probability, humidity, wind speed, fungal-risk notes and safe foliar spray windows across Karnataka and India.',
      ogImage: `${SEO_SITE_URL}/images/og/og-weather.png`,
      h1: 'Agricultural Weather & Spray-Window Forecast',
    },
    kn: {
      title: 'ರೈತರಿಗೆ ಹವಾಮಾನ ಮತ್ತು ಮಳೆ ಮುನ್ಸೂಚನೆ | Dr Agri AI',
      description:
        'ಕರ್ನಾಟಕ ಮತ್ತು ಭಾರತದ ಕೃಷಿ ಜಿಲ್ಲೆಗಳ 7 ದಿನಗಳ ಮಳೆ ಮುನ್ಸೂಚನೆ, ತೇವಾಂಶ, ಗಾಳಿಯ ವೇಗ ಮತ್ತು ಸಿಂಪಡಣೆಗೆ ಸುರಕ್ಷಿತ ಸಮಯವನ್ನು ಪರಿಶೀಲಿಸಿ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-weather.png`,
      h1: 'ರೈತರಿಗೆ ಕೃಷಿ ಹವಾಮಾನ ಮತ್ತು ಮಳೆ ಮುನ್ಸೂಚನೆ',
    },
    hi: {
      title: 'किसानों के लिए कृषि मौसम और बारिश पूर्वानुमान | Dr Agri AI',
      description:
        '7-दिन का कृषि मौसम पूर्वानुमान, बारिश की संभावना, नमी, हवा की गति और सुरक्षित छिड़काव समय की जानकारी देखें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-weather.png`,
      h1: 'किसानों के लिए मौसम और छिड़काव समय पूर्वानुमान',
    },
  },
  'mandi-prices': {
    en: {
      title: 'Today Mandi Prices & Karnataka APMC Rates | Dr Agri AI',
      description:
        'Explore verified AGMARKNET and APMC commodity rates by state, district, market and variety with transparent arrival dates and IST update timestamps.',
      ogImage: `${SEO_SITE_URL}/images/og/og-market.png`,
      h1: 'Today Mandi Prices & APMC Commodity Rates',
    },
    kn: {
      title: 'ಇಂದಿನ ಮಾರುಕಟ್ಟೆ ದರ ಮತ್ತು ಎಪಿಎಂಸಿ ಬೆಲೆ | Dr Agri AI',
      description:
        'ರಾಜ್ಯ, ಜಿಲ್ಲೆ ಮತ್ತು ಮಾರುಕಟ್ಟೆ ವಾರು ಅಧಿಕೃತ ಎಪಿಎಂಸಿ ಹಾಗೂ ಅಗ್‌ಮಾರ್ಕ್‌ನೆಟ್ ಕೃಷಿ ಬೆಳೆಗಳ ದರಗಳನ್ನು ದಿನಾಂಕ ಮತ್ತು IST ಸಮಯದೊಂದಿಗೆ ಪರಿಶೀಲಿಸಿ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-market.png`,
      h1: 'ಇಂದಿನ ಮಾರುಕಟ್ಟೆ ದರ ಮತ್ತು ಕರ್ನಾಟಕ ಎಪಿಎಂಸಿ ಬೆಲೆಗಳು',
    },
    hi: {
      title: 'आज का मंडी भाव और एपीएमसी कृषि दरें | Dr Agri AI',
      description:
        'राज्य, जिला और मंडी के अनुसार सत्यापित एगमार्कनेट व एपीएमसी फसल भाव, आवक तिथि और अपडेट समय के साथ देखें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-market.png`,
      h1: 'आज का मंडी भाव और एपीएमसी बाजार दरें',
    },
  },
  'ask-an-agronomist': {
    en: {
      title: 'Ask an Agronomist & Crop Expert Advice | Dr Agri AI',
      description:
        'Connect with verified agricultural experts for second-opinion leaf scan reviews, soil nutrition guidance, and crop protection recommendations.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'Consult Verified Agricultural Experts Online',
    },
    kn: {
      title: 'ಕೃಷಿ ತಜ್ಞರ ಸಲಹೆ ಪಡೆಯಿರಿ | Dr Agri AI',
      description:
        'ಬೆಳೆ ರೋಗ ವರದಿಗಳು, ಮಣ್ಣಿನ ಪೋಷಕಾಂಶ ಮತ್ತು ಸುರಕ್ಷಿತ ಬೆಳೆ ರಕ್ಷಣೆಗಾಗಿ ಪರಿಶೀಲಿತ ಕೃಷಿ ತಜ್ಞರೊಂದಿಗೆ ಸಮಾಲೋಚನೆ ನಡೆಸಿ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'ಪರಿಶೀಲಿತ ಕೃಷಿ ತಜ್ಞರಿಂದ ಬೆಳೆ ಸಲಹೆ ಪಡೆಯಿರಿ',
    },
    hi: {
      title: 'कृषि विशेषज्ञ से ऑनलाइन सलाह लें | Dr Agri AI',
      description:
        'फसल रोग रिपोर्ट, मिट्टी पोषण और सुरक्षित फसल प्रबंधन के लिए सत्यापित कृषि विशेषज्ञों से सलाह प्राप्त करें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'सत्यापित कृषि विशेषज्ञ से फसल सलाह लें',
    },
  },
  'farm-calculators': {
    en: {
      title: 'Free Indian Farm Calculators: Acre, Gunta & Profit | Dr Agri AI',
      description:
        'Calculate acre to gunta conversions, crop yield per acre, mandi transport economics, cultivation cost, break-even price, seed rate and drip irrigation volume.',
      ogImage: `${SEO_SITE_URL}/images/og/og-calculators.png`,
      h1: 'Free Agricultural Calculators for Indian Farmers',
    },
    kn: {
      title: 'ಉಚಿತ ಕೃಷಿ ಕ್ಯಾಲ್ಕುಲೇಟರ್‌ಗಳು: ಎಕರೆ, ಗುಂಟೆ ಮತ್ತು ಲಾಭ | Dr Agri AI',
      description:
        'ಎಕರೆ-ಗುಂಟೆ ವಿಸ್ತೀರ್ಣ, ಎಕರೆವಾರು ಇಳುವರಿ, ಮಂಡಿ ಸಾಗಾಣಿಕೆ ವೆಚ್ಚ, ಬೀಜ ಪ್ರಮಾಣ ಮತ್ತು ನಿವ್ವಳ ಆದಾಯವನ್ನು ಕನ್ನಡದಲ್ಲಿ ಸುಲಭವಾಗಿ ಲೆಕ್ಕಹಾಕಿ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-calculators.png`,
      h1: 'ರೈತರಿಗಾಗಿ ಉಚಿತ ಕೃಷಿ ಮತ್ತು ಭೂಮಿ ಲೆಕ್ಕಾಚಾರ ಸಾಧನಗಳು',
    },
    hi: {
      title: 'मुफ्त कृषि कैलकुलेटर: एकड़, गुंठा, उपज और मुनाफा | Dr Agri AI',
      description:
        'एकड़-गुंठा रूपांतरण, प्रति एकड़ उपज, खेती लागत, ब्रेक-ईवन मंडी भाव, बीज दर और सिंचाई पानी की मात्रा की सटीक गणना करें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-calculators.png`,
      h1: 'भारतीय किसानों के लिए मुफ्त कृषि कैलकुलेटर',
    },
  },
  'crop-library': {
    en: {
      title: 'Crop Disease Knowledge Centre for Farmers | Dr Agri AI',
      description:
        'Research-backed symptom guides for tomato, rice, ragi, chilli, arecanut, coconut and maize with photography tips and institutional agricultural references.',
      ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
      h1: 'Crop Disease Knowledge Centre',
    },
    kn: {
      title: 'ಬೆಳೆ ರೋಗ ಜ್ಞಾನ ಕೇಂದ್ರ | Dr Agri AI',
      description:
        'ಟೊಮೆಟೊ, ಭತ್ತ, ರಾಗಿ, ಮೆಣಸಿನಕಾಯಿ, ಅಡಿಕೆ, ತೆಂಗು ಮತ್ತು ಮೆಕ್ಕೆಜೋಳ ರೋಗ ಲಕ್ಷಣಗಳು ಹಾಗೂ ತಡೆಗಟ್ಟುವ ಕ್ರಮಗಳ ಕೃಷಿ ಮಾಹಿತಿ ಕೋಶ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
      h1: 'ಬೆಳೆ ರೋಗ ಮತ್ತು ಕೃಷಿ ಜ್ಞಾನ ಕೇಂದ್ರ',
    },
    hi: {
      title: 'फसल रोग ज्ञान केंद्र | Dr Agri AI',
      description:
        'टमाटर, धान, रागी, मिर्च, सुपारी, नारियल और मक्का की प्रमुख बीमारियों के लक्षण, रोकथाम और प्रमाणित कृषि संदर्भ पढ़ें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
      h1: 'किसानों के लिए फसल रोग ज्ञान केंद्र',
    },
  },
  'government-schemes': {
    en: {
      title: 'Karnataka & Central Farmer Government Schemes | Dr Agri AI',
      description:
        'Discover PM-KISAN, PMFBY crop insurance, Kisan Credit Card and Karnataka agricultural support schemes with eligibility notes and application links.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'Government Schemes & Subsidies for Farmers',
    },
    kn: {
      title: 'ರೈತರಿಗೆ ಸರ್ಕಾರಿ ಯೋಜನೆಗಳು ಮತ್ತು ಸಬ್ಸಿಡಿ ಮಾಹಿತಿ | Dr Agri AI',
      description:
        'ಪಿಎಂ-ಕಿಸಾನ್, ಬೆಳೆ ವಿಮೆ (PMFBY), ಕೃಷಿ ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ ಮತ್ತು ಕರ್ನಾಟಕ ರೈತ ಯೋಜನೆಗಳ ಅರ್ಹತೆ ಹಾಗೂ ಅರ್ಜಿ ಮಾಹಿತಿಯನ್ನು ಓದಿ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'ರೈತರಿಗಾಗಿ ಕೇಂದ್ರ ಮತ್ತು ಕರ್ನಾಟಕ ಸರ್ಕಾರದ ಯೋಜನೆಗಳು',
    },
    hi: {
      title: 'किसानों के लिए सरकारी योजनाएं और सब्सिडी | Dr Agri AI',
      description:
        'पीएम-किसान, फसल बीमा (PMFBY), किसान क्रेडिट कार्ड और राज्य कृषि सहायता योजनाओं की पात्रता और आवेदन जानकारी देखें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'किसानों के लिए सरकारी कृषि योजनाएं',
    },
  },
  'farm-management': {
    en: {
      title: 'Digital Farm Plot, Crop Calendar & Finance Tracker | Dr Agri AI',
      description:
        'Organize farm plots, crop calendars, daily field tasks, input expenses and harvest income records in one organized multilingual farmer workspace.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'Smart Farm Plot, Calendar & Expense Management',
    },
    kn: {
      title: 'ಡಿಜಿಟಲ್ ತೋಟ, ಬೆಳೆ ಕ್ಯಾಲೆಂಡರ್ ಮತ್ತು ವೆಚ್ಚ ನಿರ್ವಹಣೆ | Dr Agri AI',
      description:
        'ನಿಮ್ಮ ಜಮೀನಿನ ತಾಕುಗಳು, ಬೆಳೆ ಕ್ಯಾಲೆಂಡರ್, ದಿನನಿತ್ಯದ ಕೃಷಿ ಕೆಲಸಗಳು, ಖರ್ಚು ಮತ್ತು ಆದಾಯ ದಾಖಲೆಗಳನ್ನು ಒಂದೇ ಕಡೆ ಸುಲಭವಾಗಿ ನಿರ್ವಹಿಸಿ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'ಡಿಜಿಟಲ್ ಕೃಷಿ ನಿರ್ವಹಣೆ, ಕ್ಯಾಲೆಂಡರ್ ಮತ್ತು ವೆಚ್ಚ ಟ್ರ್ಯಾಕರ್',
    },
    hi: {
      title: 'डिजिटल खेत प्लॉट, फसल कैलेंडर और आय-व्यय प्रबंधन | Dr Agri AI',
      description:
        'अपने खेत के प्लॉट, फसल कैलेंडर, दैनिक कृषि कार्य और खेती खर्च व आय रिकॉर्ड को एक ही स्थान पर व्यवस्थित रखें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'स्मार्ट खेत प्रबंधन, फसल कैलेंडर और खाता',
    },
  },
  'agriculture-ai-assistant': {
    en: {
      title: 'Multilingual Agricultural AI Assistant | Dr Agri AI',
      description:
        'Ask farming questions using text or voice in Kannada, Hindi and English for preliminary agronomy guidance integrated with your crop scans and weather.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'Agricultural AI Assistant in Kannada, Hindi & English',
    },
    kn: {
      title: 'ಕನ್ನಡ, ಹಿಂದಿ ಮತ್ತು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಕೃಷಿ AI ಸಹಾಯಕ | Dr Agri AI',
      description:
        'ಬೆಳೆ ನಿರ್ವಹಣೆ, ಮಣ್ಣಿನ ಆರೋಗ್ಯ ಮತ್ತು ರೋಗ ಲಕ್ಷಣಗಳ ಬಗ್ಗೆ ಕನ್ನಡದಲ್ಲಿ ಧ್ವನಿ ಅಥವಾ ಟೈಪ್ ಮೂಲಕ ಕೃಷಿ ಸಹಾಯ ಪಡೆಯಿರಿ.',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'ಕನ್ನಡದಲ್ಲಿ ಧ್ವನಿ ಮತ್ತು ಚಾಟ್ ಕೃಷಿ AI ಸಹಾಯಕ',
    },
    hi: {
      title: 'बहुभाषी कृषि एआई सहायक — हिंदी, कन्नड़ व अंग्रेजी | Dr Agri AI',
      description:
        'अपनी भाषा में बोलकर या लिखकर फसल देखभाल, मिट्टी और मौसमी सलाह से जुड़े प्रारंभिक प्रश्न पूछें।',
      ogImage: `${SEO_SITE_URL}/images/og/og-default.png`,
      h1: 'हिंदी, कन्नड़ और अंग्रेजी में कृषि एआई सहायक',
    },
  },
  demo: {
    en: {
      title: 'Interactive Crop Scan Demo Report | Dr Agri AI',
      description:
        'Explore sample Dr Agri AI crop disease screening reports, blurry-photo safety checks, and farmer-friendly diagnosis tabs without signing in.',
      ogImage: `${SEO_SITE_URL}/images/og/og-disease.png`,
      h1: 'Explore How Dr Agri AI Reports Work',
    },
  },
  privacy: {
    en: {
      title: 'Privacy Policy | Dr Agri AI',
      description:
        'How Dr Agri AI protects farmer crop photos, plot coordinates, account sessions, and consent-based analytics.',
      ogImage: SEO_BRAND.defaultOgImage,
      h1: 'Privacy Policy',
    },
  },
  terms: {
    en: {
      title: 'Terms of Service | Dr Agri AI',
      description:
        'Terms governing advisory leaf screening, marketplace orders, and responsible platform use on Dr Agri AI.',
      ogImage: SEO_BRAND.defaultOgImage,
      h1: 'Terms of Service',
    },
  },
};

export function getRouteMetadata(slug = 'home', lang = 'en') {
  const entry = PUBLIC_ROUTE_METADATA[slug] || PUBLIC_ROUTE_METADATA.home;
  return entry[lang] || entry.en || PUBLIC_ROUTE_METADATA.home.en;
}
