/**
 * Verified Crop Disease & Agronomy Knowledge Centre Dataset for Dr Agri AI.
 * Grounded strictly in Indian agricultural extension literature (ICAR, UAS Bengaluru, UAS Dharwad,
 * TNAU Agritech Portal, IRRI, CPCRI, IIRR/RKMP, DOGR, Karnataka Agriculture Dept).
 *
 * AGRICULTURAL CONTENT POLICY:
 * - Zero fabricated chemical dosages or unverified pesticide brand recommendations.
 * - Transparently distinguishes preliminary screening from field agronomy diagnosis.
 * - Real publication & modification dates only.
 */

export const CROP_LIBRARY_ARTICLES = [
  {
    slug: 'tomato',
    category: 'crop-overview',
    cropKey: 'Tomato',
    cropName: { en: 'Tomato', kn: 'ಟೊಮೆಟೊ', hi: 'टमाटर' },
    diseaseName: {
      en: 'Tomato Crop Disease & Leaf Health Guide',
      kn: 'ಟೊಮೆಟೊ ಬೆಳೆ ರೋಗ ಮತ್ತು ಎಲೆ ಆರೋಗ್ಯ ಮಾರ್ಗದರ್ಶಿ',
      hi: 'टमाटर फसल रोग और पत्ती स्वास्थ्य मार्गदर्शिका',
    },
    localNames: 'Tomato • ಟೊಮೆಟೊ • टमाटर • Tomato yele roga',
    pathogenOrCause: 'Solanum lycopersicum (Fungal, Viral & Bacterial Stress Hub)',
    season: 'Kharif, Rabi & Summer irrigated belts (Kolar, Chikkaballapur, Bengaluru Rural, Belagavi)',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Identify common tomato leaf problems in India including early blight, late blight, yellow leaf curl virus, and how to photograph symptoms cleanly.',
      kn: 'ಟೊಮೆಟೊ ಬೆಳೆಯಲ್ಲಿ ಕಂಡುಬರುವ ಮುಂಚಿನ ಅಂಗಮಾರಿ, ತಡ ಅಂಗಮಾರಿ ಮತ್ತು ಎಲೆ ಮುದುಡುವ ರೋಗದ ಲಕ್ಷಣಗಳು ಹಾಗೂ ತಡೆಗಟ್ಟುವ ಮಾಹಿತಿಯನ್ನು ಓದಿ.',
      hi: 'टमाटर में अगेती झुलसा, पछेती झुलसा, पत्ती मरोड़ रोग के लक्षण, कारण और विशेषज्ञ परामर्श कब लें—पूरी जानकारी पढ़ें।',
    },
    symptoms: {
      en: [
        'Brown concentric spots on older lower leaves (Early Blight).',
        'Water-soaked dark greasy lesions during cool wet weather (Late Blight).',
        'Upward cupping, puckering, and yellow margins on young top shoots (Leaf Curl Virus).',
      ],
      kn: [
        'ಕೆಳಗಿನ ಹಳೆಯ ಎಲೆಗಳ ಮೇಲೆ ಕಂದು ಬಣ್ಣದ ಉಂಗುರ ಚುಕ್ಕೆಗಳು (ಮುಂಚಿನ ಅಂಗಮಾರಿ).',
        'ತಂಪು ಮತ್ತು ಮಳೆಯ ವಾತಾವರಣದಲ್ಲಿ ನೀರು ಕುಡಿದಂತಹ ಕಪ್ಪು ಮಚ್ಚೆಗಳು (ತಡ ಅಂಗಮಾರಿ).',
        'ಮೇಲಿನ ಎಳೆಯ ಎಲೆಗಳು ಹಳದಿಯಾಗಿ ಮೇಲ್ಮುಖವಾಗಿ ಮುದುಡುವುದು (ಎಲೆ ಮುದುಡು ವೈರಸ್).',
      ],
      hi: [
        'निचले पुराने पत्तों पर गोल छल्ले जैसे भूरे धब्बे (अगेती झुलसा)।',
        'ठंडे व नमी वाले मौसम में पानी से भीगे गहरे धब्बे (पछेती झुलसा)।',
        'नई ऊपरी पत्तियों का पीला पड़ना और ऊपर की ओर मुड़ना (लीफ कर्ल वायरस)।',
      ],
    },
    earlySigns: {
      en: 'Small pinhead brown specks on bottom foliage touching damp soil or isolated whitefly adults under new flush.',
      kn: 'ತೇವಾಂಶವಿರುವ ಮಣ್ಣಿಗೆ ತಾಗುವ ಕೆಳಗಿನ ಎಲೆಗಳಲ್ಲಿ ಸಣ್ಣ ಚುಕ್ಕೆಗಳು ಅಥವಾ ಎಳೆಯ ಚಿಗುರಿನ ಕೆಳಗೆ ಬಿಳಿ ನೊಣಗಳು.',
      hi: 'गीली मिट्टी को छूती निचली पत्तियों पर छोटे भूरे निशान या नई कोपलों के नीचे सफेद मक्खी का दिखना।',
    },
    causes: {
      en: 'Humid microclimates, splash irrigation, infected volunteer host plants, or insect vectors such as Bemisia tabaci whiteflies.',
      kn: 'ಅತಿಯಾದ ತೇವಾಂಶ, ಮೇಲ್ಭಾಗದ ನೀರಾವರಿ, ಹಳೆಯ ರೋಗಪೀಡಿತ ಗಿಡಗಳ ಅವಶೇಷಗಳು ಹಾಗೂ ಬಿಳಿ ನೊಣದಂತಹ ರಸ ಹೀರುವ ಕೀಟಗಳು.',
      hi: 'अधिक नमी, ऊपर से सिंचाई का छिड़काव, खेत में पुरानी संक्रमित फसल के अवशेष और सफेद मक्खी जैसे कीट।',
    },
    lookalikes: {
      en: 'Magnesium or nitrogen deficiency also turns lower leaves yellow, while herbicide drift or mite feeding can mimic viral curling.',
      kn: 'ಮೆಗ್ನೀಷಿಯಂ ಅಥವಾ ಸಾರಜನಕ ಕೊರತೆಯೂ ಕೆಳಗಿನ ಎಲೆಗಳನ್ನು ಹಳದಿ ಮಾಡುತ್ತದೆ; ನುಸಿ ಬಾಧೆಯೂ ಎಲೆ ಮುದುಡುವಂತೆ ಕಾಣಬಹುದು.',
      hi: 'नाइट्रोजन या मैग्नीशियम की कमी भी निचले पत्तों को पीला कर देती है, और माइट्स का प्रकोप वायरस जैसा मुड़ाव दिखा सकता है।',
    },
    environmentalFactors: {
      en: 'Overhead sprinkler irrigation, stagnant morning dew, 20–28°C mild temperatures with rain.',
      kn: 'ಸ್ಪ್ರಿಂಕ್ಲರ್ ನೀರಾವರಿ, ಬೆಳಗಿನ ಇಬ್ಬನಿ ಹಾಗೂ ಮಳೆಗಾಲದ ಮಧ್ಯಮ ತಾಪಮಾನ (20–28°C).',
      hi: 'स्प्रिंकलर सिंचाई, सुबह की ओस और हल्के तापमान (20–28°C) के साथ बारिश।',
    },
    howToPhotograph: {
      en: 'Hold one lower leaf flat against shaded daylight, wait for sharp focus on spots, and capture the leaf underside if curling is present.',
      kn: 'ನೆರಳಿನ ಹಗಲು ಬೆಳಕಿನಲ್ಲಿ ಒಂದು ಎಲೆಯನ್ನು ನೇರವಾಗಿ ಹಿಡಿದು ಚುಕ್ಕೆಗಳು ಸ್ಪಷ್ಟವಾಗಿ ಕಾಣುವಂತೆ ಮತ್ತು ಮುದುಡಿದ್ದರೆ ಕೆಳಭಾಗವನ್ನೂ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
      hi: 'हल्की छाया में एक पत्ते को सीधा रखकर धब्बों पर साफ फोकस करें, और पत्ती मुड़ने पर निचली सतह की भी फोटो लें।',
    },
    whenToContactExpert: {
      en: 'Contact an agronomist immediately if watery dark blotches spread across multiple stems overnight (suspected Late Blight) or >15% plants show sudden apical stunting.',
      kn: 'ಒಂದು ರಾತ್ರಿಯಲ್ಲಿ ಕಪ್ಪು ನೀರು ತುಂಬಿದ ಮಚ್ಚೆಗಳು ಕಾಂಡದ ಮೇಲೂ ವೇಗವಾಗಿ ಹರಡಿದರೆ ಅಥವಾ ಶೇ.15ಕ್ಕೂ ಹೆಚ್ಚು ಗಿಡಗಳು ಕುಂಠಿತವಾದರೆ ತಕ್ಷಣ ಕೃಷಿ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
      hi: 'यदि रातों-रात काले गीले धब्बे तने पर तेजी से फैलें या 15% से अधिक पौधे अचानक सिकुड़ने लगें तो तुरंत कृषि विशेषज्ञ से सलाह लें।',
    },
    preventiveInfo: {
      en: [
        'Use drip irrigation instead of overhead watering to keep tomato foliage dry.',
        'Stake tomato plants early and prune damaged bottom leaves in dry weather.',
        'Maintain field sanitation by removing volunteer solanaceous weeds and rotating with non-solanaceous crops.',
      ],
      kn: [
        'ಎಲೆಗಳು ಒದ್ದೆಯಾಗದಂತೆ ತಡೆಯಲು ಹನಿ ನೀರಾವರಿ (Drip irrigation) ಬಳಸಿ.',
        'ಗಿಡಗಳಿಗೆ ಸಕಾಲದಲ್ಲಿ ಕಡ್ಡಿ/ತಂತಿ ಆಧಾರ ನೀಡಿ ಕೆಳಗಿನ ಹಾನಿಗೊಳಗಾದ ಎಲೆಗಳನ್ನು ತೆಗೆದುಹಾಕಿ.',
        'ಬೆಳೆ ಪರಿವರ್ತನೆ (Crop rotation) ಅನುಸರಿಸಿ ಮತ್ತು ತೋಟದಲ್ಲಿ ಕಳೆಗಳನ್ನು ಸ್ವಚ್ಛವಾಗಿಡಿ.',
      ],
      hi: [
        'पत्तियों को सूखा रखने के लिए फव्वारे की जगह ड्रिप सिंचाई अपनाएं।',
        'पौधों को समय पर सहारा (स्टेकिंग) दें और नीचे की खराब पत्तियां हटा दें।',
        'खेत से खरपतवार हटाएं और टमाटर/बैंगन के अलावा अन्य फसलों से फसल चक्र अपनाएं।',
      ],
    },
    relatedSlugs: ['tomato-early-blight', 'tomato-late-blight', 'tomato-leaf-curl'],
    faqs: {
      en: [
        { question: 'Which tomato problem spreads fastest in rain?', answer: 'Late Blight (Phytophthora infestans) can defoliate fields rapidly in cool wet spells and requires urgent verified expert guidance.' },
        { question: 'Are yellowing tomato leaves always fungal disease?', answer: 'Not always. Early nitrogen/magnesium deficiency, waterlogging, and root nematodes also cause chlorosis.' },
      ],
      kn: [
        { question: 'ಮಳೆಗಾಲದಲ್ಲಿ ಯಾವ ಟೊಮೆಟೊ ರೋಗ ಅತಿ ವೇಗವಾಗಿ ಹರಡುತ್ತದೆ?', answer: 'ತಡ ಅಂಗಮಾರಿ (Late Blight) ತಂಪು ಮಳೆಯ ಸಮಯದಲ್ಲಿ ವೇಗವಾಗಿ ಹರಡುತ್ತದೆ, ತಕ್ಷಣ ಕೃಷಿ ತಜ್ಞರ ಸಲಹೆ ಪಡೆಯಬೇಕು.' },
        { question: 'ಟೊಮೆಟೊ ಎಲೆ ಹಳದಿಯಾಗಲು ಶಿಲೀಂಧ್ರ ರೋಗವೇ ಕಾರಣವೇ?', answer: 'ಯಾವಾಗಲೂ ಅಲ್ಲ; ಪೋಷಕಾಂಶ ಕೊರತೆ ಮತ್ತು ಜಲಾವೃತ ಮಣ್ಣಿನಿಂದಲೂ ಎಲೆ ಹಳದಿಯಾಗಬಹುದು.' },
      ],
      hi: [
        { question: 'बारिश में टमाटर की कौन सी बीमारी सबसे तेजी से फैलती है?', answer: 'पछेती झुलसा (Late Blight) ठंडे व गीले मौसम में तेजी से फैलती है, जिसके लिए तुरंत विशेषज्ञ सलाह जरूरी है।' },
        { question: 'क्या टमाटर के पत्ते पीले पड़ना हमेशा फफूंद रोग होता है?', answer: 'नहीं, पोषक तत्वों की कमी, अधिक पानी या जड़ की समस्या से भी पत्ते पीले हो सकते हैं।' },
      ],
    },
    references: [
      { title: 'ICAR — Indian Institute of Horticultural Research (IIHR Bengaluru)', url: 'https://www.iihr.res.in' },
      { title: 'TNAU Agritech Portal — Tomato Crop Protection', url: 'https://agritech.tnau.ac.in' },
    ],
  },
  {
    slug: 'tomato-early-blight',
    category: 'disease',
    cropKey: 'Tomato',
    cropName: { en: 'Tomato', kn: 'ಟೊಮೆಟೊ', hi: 'टमाटर' },
    diseaseName: {
      en: 'Tomato Early Blight (Alternaria solani)',
      kn: 'ಟೊಮೆಟೊ ಮುಂಚಿನ ಅಂಗಮಾರಿ ರೋಗ (Early Blight)',
      hi: 'टमाटर का अगेती झुलसा (Early Blight)',
    },
    localNames: 'Tomato Early Blight • ಟೊಮೆಟೊ ಎಲೆ ಚುಕ್ಕೆ / ಅಂಗಮಾರಿ • अगेती झुलसा',
    pathogenOrCause: 'Fungus: Alternaria solani (Soil & crop-residue borne)',
    season: 'Warm humid periods after flowering or heavy dew',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Recognize target-ring brown lesions of Tomato Early Blight, distinguish nutrient deficiencies, photograph clear leaf samples, and follow field sanitation.',
      kn: 'ಟೊಮೆಟೊ ಮುಂಚಿನ ಅಂಗಮಾರಿ ರೋಗದ ಉಂಗುರ ಚುಕ್ಕೆ ಲಕ್ಷಣಗಳು, ಕಾರಣಗಳು ಮತ್ತು ಸಾವಯವ-ಕೃಷಿ ತಡೆಗಟ್ಟುವ ಕ್ರಮಗಳನ್ನು ಕನ್ನಡದಲ್ಲಿ ತಿಳಿಯಿರಿ.',
      hi: 'टमाटर के अगेती झुलसा के गोल छल्ले जैसे भूरे धब्बों की पहचान, कारण, फोटोग्राफी टिप्स और रोकथाम के उपाय पढ़ें।',
    },
    symptoms: {
      en: [
        'Dark brown circular lesions showing concentric target-board rings on mature lower leaves.',
        'A distinct yellow chlorotic halo often surrounds older dark spots.',
        'Severely affected lower leaves dry up prematurely, exposing fruits to sunscald.',
      ],
      kn: [
        'ಕೆಳಗಿನ ಬಲಿತ ಎಲೆಗಳ ಮೇಲೆ ಕಂದು ಬಣ್ಣದ ಗುರಿ-ಬೋರ್ಡ್ ತರಹದ ವೃತ್ತಾಕಾರದ ಉಂಗುರ ಚುಕ್ಕೆಗಳು.',
        'ಚುಕ್ಕೆಗಳ ಸುತ್ತಲೂ ತಿಳಿ ಹಳದಿ ಬಣ್ಣದ ವೃತ್ತ ಕಾಣಿಸುತ್ತದೆ.',
        'ರೋಗ ಹೆಚ್ಚಾದಾಗ ಕೆಳಗಿನ ಎಲೆಗಳು ಒಣಗಿ ಉದುರುತ್ತವೆ.',
      ],
      hi: [
        'नीचे की परिपक्व पत्तियों पर लक्ष्य-चक्र (कंसेंट्रिक रिंग) जैसे गहरे भूरे धब्बे।',
        'पुराने धब्बों के चारों ओर पीला घेरा बन जाता है।',
        'गंभीर संक्रमण में निचली पत्तियां सूखकर झड़ जाती हैं और फल धूप से झुलस सकते हैं।',
      ],
    },
    earlySigns: {
      en: 'Small 1–2 mm dark specks appearing first on the lowest older leaves near damp soil after irrigation splash.',
      kn: 'ನೀರಾವರಿ ಅಥವಾ ಮಳೆಯ ನಂತರ ಮಣ್ಣಿಗೆ ಹತ್ತಿರವಿರುವ ಕೆಳಗಿನ ಎಲೆಗಳ ಮೇಲೆ 1–2 ಮಿಮೀ ಕಪ್ಪು ಚುಕ್ಕೆಗಳು ಕಾಣಿಸುವುದು.',
      hi: 'सिंचाई के छींटों के बाद गीली मिट्टी के पास सबसे निचली पत्तियों पर 1-2 मिमी छोटे काले धब्बे दिखना।',
    },
    causes: {
      en: 'Spores surviving in old tomato/potato debris splash onto lower foliage during rain or high-pressure watering.',
      kn: 'ಹಳೆಯ ಟೊಮೆಟೊ/ಆಲೂಗಡ್ಡೆ ಬೆಳೆ ಅವಶೇಷಗಳಲ್ಲಿ ಉಳಿದ ಶಿಲೀಂಧ್ರ ಬೀಜಾಣುಗಳು ಮಳೆ ಅಥವಾ ನೀರಿನ ಹನಿಗಳಿಂದ ಕೆಳ ಎಲೆಗಳಿಗೆ ತಾಗುತ್ತವೆ.',
      hi: 'पुरानी टमाटर/आलू फसल के अवशेषों में बचे कवक बीजाणु बारिश या तेज पानी के छींटों से निचली पत्तियों तक पहुंचते हैं।',
    },
    lookalikes: {
      en: 'Septoria leaf spot forms tiny white/gray centers without concentric rings; Late Blight shows irregular oily water-soaked blotches.',
      kn: 'ಸೆಪ್ಟೋರಿಯಾ ಚುಕ್ಕೆಗಳಲ್ಲಿ ಬಿಳಿ ಮಧ್ಯಭಾಗವಿದ್ದು ಉಂಗುರ ಇರುವುದಿಲ್ಲ; ತಡ ಅಂಗಮಾರಿಯಲ್ಲಿ ಎಣ್ಣೆಯಂತಹ ನೀರು ತುಂಬಿದ ಮಚ್ಚೆಗಳು ಕಾಣುತ್ತವೆ.',
      hi: 'सेप्टोरिया धब्बों का केंद्र हल्का भूरा-सफेद होता है (छल्ले नहीं), जबकि पछेती झुलसा में पानी से भीगे अनियमित धब्बे दिखते हैं।',
    },
    environmentalFactors: {
      en: 'Warm temperatures (24–29°C) alternating with heavy dew or periodic rainfall.',
      kn: 'ಬೆಚ್ಚಗಿನ ಹವಾಮಾನ (24–29°C) ಜೊತೆಗೆ ರಾತ್ರಿಯ ತೇವಾಂಶ ಮತ್ತು ಆಗಾಗ್ಗೆ ಮಳೆ.',
      hi: 'गर्म तापमान (24–29°C) के साथ रात की भारी ओस या रुक-रुक कर बारिश।',
    },
    howToPhotograph: {
      en: 'Focus clearly on a single leaf showing concentric rings against neutral ground; avoid harsh shadow across lesions.',
      kn: 'ವೃತ್ತಾಕಾರದ ಉಂಗುರ ಚುಕ್ಕೆಗಳು ಸ್ಪಷ್ಟವಾಗಿರುವ ಒಂದು ಎಲೆಯ ಹತ್ತಿರದ ಫೋಟೋವನ್ನು ನೆರಳಿಲ್ಲದೆ ತೆಗೆಯಿರಿ.',
      hi: 'गोल छल्लों वाले एक पत्ते पर नजदीकी साफ फोकस करें ताकि छल्ले स्पष्ट दिखाई दें।',
    },
    whenToContactExpert: {
      en: 'Consult a verified agronomist if spots move upward above mid-canopy before fruit set or stem collars darken near soil line.',
      kn: 'ಕಾಯಿ ಕಟ್ಟುವ ಹಂತದ ಮೊದಲೇ ಚುಕ್ಕೆಗಳು ಮಧ್ಯ ಭಾಗಕ್ಕೂ ಹರಡಿದರೆ ಅಥವಾ ಕಾಂಡದ ಬಳಿ ಕಪ್ಪು ಮಚ್ಚೆ ಕಂಡರೆ ತಕ್ಷಣ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
      hi: 'यदि फल लगने से पहले ही धब्बे मध्य भाग तक बढ़ जाएं या तने के आधार पर काले धब्बे दिखें तो कृषि विशेषज्ञ से सलाह लें।',
    },
    preventiveInfo: {
      en: [
        'Rotate away from tomato, potato, brinjal, and chilli for at least 2 seasons.',
        'Mulch soil beneath stems to block soil-to-leaf spore splash.',
        'Follow KVK or agronomist guidance on copper/biological preventives per official label instructions.',
      ],
      kn: [
        'ಟೊಮೆಟೊ, ಆಲೂಗಡ್ಡೆ, ಬದನೆ ಮತ್ತು ಮೆಣಸಿನಕಾಯಿ ಬಿಟ್ಟು ಕನಿಷ್ಠ 2 ಋತುಗಳ ಬೆಳೆ ಪರಿವರ್ತನೆ ಮಾಡಿ.',
        'ಮಣ್ಣಿನಿಂದ ನೀರಿನ ಹನಿ ಎಲೆಗೆ ಸಿಡಿಯದಂತೆ ಮಲ್ಚಿಂಗ್ (Mulching) ಮಾಡಿ.',
        'ಕೃಷಿ ವಿಜ್ಞಾನ ಕೇಂದ್ರ ಅಥವಾ ತಜ್ಞರ ಸಲಹೆಯಂತೆ ಮಾತ್ರ ಶಿಫಾರಸು ಮಾಡಿದ ಸಿಂಪಡಣೆ ಕ್ರಮ ಅನುಸರಿಸಿ.',
      ],
      hi: [
        'टमाटर, आलू, बैंगन और मिर्च के अलावा अन्य फसलों से कम से कम 2 सीजन का फसल चक्र रखें।',
        'मिट्टी के छींटों से पत्तियों को बचाने के लिए मल्चिंग (पलवार) का उपयोग करें।',
        'केवीके या प्रमाणित कृषि विशेषज्ञ के बताए अनुसार ही अनुशंसित उपचार अपनाएं।',
      ],
    },
    relatedSlugs: ['tomato', 'tomato-late-blight', 'tomato-leaf-curl'],
    faqs: {
      en: [
        { question: 'Why do target rings show mostly on bottom leaves first?', answer: 'Alternaria spores usually splash upward from soil debris onto the oldest bottom foliage.' },
        { question: 'Should I pluck affected lower leaves?', answer: 'Removing heavily spotted lower foliage in dry afternoon air (washing hands/tools afterward) helps improve canopy airflow.' },
      ],
      kn: [
        { question: 'ಉಂಗುರ ಚುಕ್ಕೆಗಳು ಮೊದಲು ಕೆಳಗಿನ ಎಲೆಗಳಲ್ಲಿ ಏಕೆ ಬರುತ್ತವೆ?', answer: 'ಶಿಲೀಂಧ್ರ ಬೀಜಾಣುಗಳು ಮಣ್ಣಿನ ಮೇಲ್ಮೈಯಿಂದ ನೀರಿನ ಹನಿಗಳ ಮೂಲಕ ಮೊದಲು ಕೆಳಗಿನ ಎಲೆಗಳಿಗೆ ತಾಗುತ್ತವೆ.' },
        { question: 'ರೋಗ ಪೀಡಿತ ಕೆಳ ಎಲೆಗಳನ್ನು ಕತ್ತರಿಸಬಹುದೇ?', answer: 'ಹೌದು, ಒಣ ಹವಾಮಾನದಲ್ಲಿ ಕೆಳಗಿನ ಹಾಳಾದ ಎಲೆಗಳನ್ನು ತೆಗೆದು ಗಿಡಗಳ ನಡುವೆ ಗಾಳಿಯಾಡುವಂತೆ ಮಾಡಬಹುದು.' },
      ],
      hi: [
        { question: 'गोल छल्ले वाले धब्बे सबसे पहले निचली पत्तियों पर क्यों आते हैं?', answer: 'इसके बीजाणु मिट्टी के अवशेषों में रहते हैं और पानी के छींटों से निचली पत्तियों पर लगते हैं।' },
        { question: 'क्या संक्रमित निचली पत्तियां तोड़ देनी चाहिए?', answer: 'सूखे मौसम में बुरी तरह प्रभावित निचली पत्तियां हटाकर नष्ट करने से हवा का संचार बेहतर होता है।' },
      ],
    },
    references: [
      { title: 'ICAR-IIHR Tomato Integrated Pest & Disease Advisories', url: 'https://www.iihr.res.in' },
      { title: 'University of Agricultural Sciences (UAS) Bengaluru', url: 'https://uasbangalore.edu.in' },
    ],
  },
  {
    slug: 'tomato-late-blight',
    category: 'disease',
    cropKey: 'Tomato',
    cropName: { en: 'Tomato', kn: 'ಟೊಮೆಟೊ', hi: 'टमाटर' },
    diseaseName: {
      en: 'Tomato Late Blight (Phytophthora infestans)',
      kn: 'ಟೊಮೆಟೊ ತಡ ಅಂಗಮಾರಿ ರೋಗ (Late Blight)',
      hi: 'टमाटर का पछेती झुलसा (Late Blight)',
    },
    localNames: 'Late Blight • ತಡ ಅಂಗಮಾರಿ • पछेती झुलसा',
    pathogenOrCause: 'Oomycete: Phytophthora infestans',
    season: 'Cool misty nights, cloudy overcast skies, continuous rain',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Urgent field identification cues for Tomato Late Blight water-soaked lesions and white underside mold during cool rainy weather.',
      kn: 'ತಂಪು ಮತ್ತು ಮಳೆಯ ವಾತಾವರಣದಲ್ಲಿ ಟೊಮೆಟೊ ತಡ ಅಂಗಮಾರಿ ರೋಗದ ಲಕ್ಷಣಗಳು ಹಾಗೂ ತುರ್ತು ಕೃಷಿ ತಜ್ಞರ ಸಂಪರ್ಕದ ಅಗತ್ಯವನ್ನು ತಿಳಿಯಿರಿ.',
      hi: 'ठंडे व बरसाती मौसम में टमाटर पछेती झुलसा के लक्षण, पत्तियों के नीचे सफेद फफूंद की पहचान और तुरंत विशेषज्ञ सलाह।',
    },
    symptoms: {
      en: [
        'Irregular pale-green to dark water-soaked blotches starting at leaf tips or edges.',
        'Faint white cottony/powdery ring visible around lesion margins on leaf undersides in early morning dampness.',
        'Rapid blackening of petioles and stems alongside firm brownish blotches on green fruit.',
      ],
      kn: [
        'ಎಲೆಗಳ ತುದಿ ಅಥವಾ ಅಂಚುಗಳಲ್ಲಿ ನೀರು ಕುಡಿದಂತಹ ಕಪ್ಪು-ಹಸಿರು ಅನಿರ್ದಿಷ್ಟ ಮಚ್ಚೆಗಳು.',
        'ಬೆಳಗಿನ ತೇವಾಂಶದಲ್ಲಿ ಎಲೆಯ ಕೆಳಭಾಗದಲ್ಲಿ ಚುಕ್ಕೆಗಳ ಅಂಚಿನಲ್ಲಿ ಬಿಳಿ ಬೂಷ್ಟು ಕಾಣಿಸುತ್ತದೆ.',
        'ಕಾಂಡಗಳು ವೇಗವಾಗಿ ಕಪ್ಪಾಗುತ್ತವೆ ಮತ್ತು ಹಸಿರು ಕಾಯಿಗಳ ಮೇಲೆ ಕಂದು ಮಚ್ಚೆ ಬರುತ್ತದೆ.',
      ],
      hi: [
        'पत्तियों के किनारों से शुरू होने वाले पानी से भीगे गहरे हरे-भूरे अनियमित धब्बे।',
        'सुबह की नमी में पत्ते की निचली सतह पर धब्बे के किनारे सफेद रुई जैसी परत।',
        'डंठल और तने का तेजी से काला पड़ना और हरे फलों पर सख्त भूरे धब्बे।',
      ],
    },
    earlySigns: {
      en: 'Sudden translucent dark patches after 2–3 cloudy rainy days without yellow halo borders.',
      kn: 'ಸತತ ಮೋಡ ಮತ್ತು ಮಳೆಯ ನಂತರ ಎಲೆ ಅಂಚಿನಲ್ಲಿ ಹಳದಿ ಗಡಿ ಇಲ್ಲದೆಯೇ ಕಪ್ಪು ಮಚ್ಚೆ ಕಾಣಿಸುವುದು.',
      hi: 'लगातार बादल व बारिश के 2-3 दिनों बाद पीले घेरे के बिना अचानक गहरे धब्बे दिखना।',
    },
    causes: {
      en: 'Wind-borne sporangia thriving in cool (15–22°C), saturated >90% relative humidity conditions.',
      kn: 'ತಂಪು ಹವಾಮಾನ (15–22°C) ಮತ್ತು ಶೇ.90ಕ್ಕೂ ಹೆಚ್ಚಿನ ತೇವಾಂಶದಲ್ಲಿ ಗಾಳಿಯ ಮೂಲಕ ಹರಡುವ ಬೀಜಾಣುಗಳು.',
      hi: 'ठंडे तापमान (15–22°C) और 90% से अधिक नमी में हवा द्वारा तेजी से फैलने वाले रोगाणु।',
    },
    lookalikes: {
      en: 'Bacterial speck/spot creates small scabby spots rather than sweeping soft rot; Early Blight shows clear dry concentric rings.',
      kn: 'ಮುಂಚಿನ ಅಂಗಮಾರಿಯಲ್ಲಿ ಒಣ ಉಂಗುರಗಳಿರುತ್ತವೆ; ತಡ ಅಂಗಮಾರಿಯಲ್ಲಿ ವೇಗವಾಗಿ ಕೊಳೆಯುವ ನೀರು ಮಚ್ಚೆ ಇರುತ್ತದೆ.',
      hi: 'अगेती झुलसा में सूखे गोल छल्ले होते हैं, जबकि पछेती झुलसा में गीले-काले धब्बे बहुत तेजी से फैलते हैं।',
    },
    environmentalFactors: {
      en: 'Extended cloud cover, fog/mist, 15–22°C cool wet nights.',
      kn: 'ಮಂಜು, ಸತತ ಮೋಡ ಮುಸುಕಿದ ಆಕಾಶ ಮತ್ತು ತಂಪು ಮಳೆಯ ರಾತ್ರಿಗಳು.',
      hi: 'लगातार कोहरा, बादल और ठंडी बरसाती रातें।',
    },
    howToPhotograph: {
      en: 'Capture both the top dark water-soaked margin and the underside white mold zone clearly in morning light.',
      kn: 'ಬೆಳಗಿನ ಬೆಳಕಿನಲ್ಲಿ ಎಲೆಯ ಮೇಲ್ಭಾಗದ ಕಪ್ಪು ಮಚ್ಚೆ ಮತ್ತು ಕೆಳಭಾಗದ ಬಿಳಿ ಪದರ ಎರಡರ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
      hi: 'सुबह की रोशनी में पत्ते के ऊपरी काले धब्बे और नीचे की सफेद परत दोनों की साफ फोटो लें।',
    },
    whenToContactExpert: {
      en: 'Immediate same-day consultation is critical because Late Blight can collapse crops within days under wet conditions.',
      kn: 'ತಡ ಅಂಗಮಾರಿ ದಿನಗಳಲ್ಲೇ ಪೂರ್ತಿ ತೋಟವನ್ನು ನಾಶಮಾಡುವ ಸಾಧ್ಯತೆಯಿರುವುದರಿಂದ ಅದೇ ದಿನ ಕೃಷಿ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
      hi: 'गीले मौसम में यह रोग कुछ ही दिनों में पूरी फसल नष्ट कर सकता है, इसलिए उसी दिन विशेषज्ञ से संपर्क करें।',
    },
    preventiveInfo: {
      en: [
        'Avoid late-evening irrigation so canopies dry before dusk.',
        'Monitor weather humidity alerts and space rows for rapid morning air drying.',
        'Consult an agronomist before selecting region-approved protectant schedules.',
      ],
      kn: [
        'ಸಂಜೆಯ ಸಮಯದಲ್ಲಿ ನೀರು ಹಾಯಿಸುವುದನ್ನು ತಪ್ಪಿಸಿ.',
        'ಹವಾಮಾನ ತೇವಾಂಶ ಎಚ್ಚರಿಕೆಗಳನ್ನು ಗಮನಿಸಿ ಮತ್ತು ಗಿಡಗಳ ನಡುವೆ ಗಾಳಿಯಾಡುವಂತೆ ನೋಡಿಕೊಳ್ಳಿ.',
        'ಕೃಷಿ ತಜ್ಞರ ಅನುಮೋದಿತ ಮುನ್ನೆಚ್ಚರಿಕೆ ಕ್ರಮಗಳನ್ನು ಮಾತ್ರ ಅನುಸರಿಸಿ.',
      ],
      hi: [
        'शाम के समय सिंचाई करने से बचें ताकि रात से पहले पत्तियां सूख जाएं।',
        'मौसम में नमी और बारिश की चेतावनी पर लगातार नजर रखें।',
        'रोग की पुष्टि होने पर कृषि विशेषज्ञ की अनुशंसित प्रबंधन योजना अपनाएं।',
      ],
    },
    relatedSlugs: ['tomato', 'tomato-early-blight', 'potato-late-blight'],
    faqs: {
      en: [
        { question: 'How do I quickly tell Late Blight from Early Blight?', answer: 'Early Blight has dry target rings on bottom leaves; Late Blight spreads rapidly on top/middle foliage with oily edges and white morning fuzz underneath.' },
      ],
      kn: [
        { question: 'ಮುಂಚಿನ ಮತ್ತು ತಡ ಅಂಗಮಾರಿ ನಡುವಿನ ಮುಖ್ಯ ವ್ಯತ್ಯಾಸವೇನು?', answer: 'ಮುಂಚಿನ ಅಂಗಮಾರಿ ಕೆಳ ಎಲೆಯಲ್ಲಿ ಒಣ ಉಂಗುರಗಳಾಗಿರುತ್ತದೆ; ತಡ ಅಂಗಮಾರಿ ತೇವದ ನೀರು ಮಚ್ಚೆಯಂತೆ ಅತಿ ವೇಗವಾಗಿ ಹರಡುತ್ತದೆ.' },
      ],
      hi: [
        { question: 'अगेती और पछेती झुलसा में मुख्य अंतर क्या है?', answer: 'अगेती झुलसा में नीचे के पत्तों पर सूखे गोल छल्ले बनते हैं, जबकि पछेती झुलसा में पानी से भीगे गहरे धब्बे ऊपर तक तेजी से फैलते हैं।' },
      ],
    },
    references: [
      { title: 'ICAR-IIHR Bengaluru Vegetable Advisory Portal', url: 'https://www.iihr.res.in' },
      { title: 'Karnataka Agriculture Dept — Raitha Mitra', url: 'https://raitamitra.karnataka.gov.in' },
    ],
  },
  {
    slug: 'tomato-leaf-curl',
    category: 'disease',
    cropKey: 'Tomato',
    cropName: { en: 'Tomato', kn: 'ಟೊಮೆಟೊ', hi: 'टमाटर' },
    diseaseName: {
      en: 'Tomato Leaf Curl Virus Disease (ToLCVD)',
      kn: 'ಟೊಮೆಟೊ ಎಲೆ ಮುದುಡುವ ರೋಗ (Tomato Leaf Curl)',
      hi: 'टमाटर का पत्ता मरोड़ रोग (Tomato Leaf Curl)',
    },
    localNames: 'Tomato yele mududu roga • ಟೊಮೆಟೊ ಎಲೆ ಮುದುಡುವಿಕೆ • टमाटर पत्ता मरोड़',
    pathogenOrCause: 'Begomovirus transmitted by Whitefly (Bemisia tabaci)',
    season: 'Dry warm spells with active whitefly buildup',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Learn why tomato leaves curl upward and turn yellow along margins (tomato yele mududu roga), whitefly transmission, and nursery barrier prevention.',
      kn: 'ಟೊಮೆಟೊ ಎಲೆಗಳು ಮೇಲ್ಮುಖವಾಗಿ ಏಕೆ ಮುದುಡುತ್ತವೆ (ಟೊಮೆಟೊ ಎಲೆ ಮುದುಡುವ ರೋಗ), ಬಿಳಿ ನೊಣ ಹರಡುವಿಕೆ ಮತ್ತು ನರ್ಸರಿ ಬಲೆ ತಡೆಗಟ್ಟುವಿಕೆ ಬಗ್ಗೆ ಓದಿ.',
      hi: 'टमाटर के पत्ते क्यों मुड़ते हैं, सफेद मक्खी से वायरस फैलने के कारण और नर्सरी व खेत में रोकथाम के उपाय जानें।',
    },
    symptoms: {
      en: [
        'Severe upward curling and puckering of young top leaves.',
        'Marked yellowing along leaf margins and reduced leaf size.',
        'Stunted bushy shoot growth with flower drop and minimal fruit set when infected early.',
      ],
      kn: [
        'ಮೇಲಿನ ಎಳೆಯ ಎಲೆಗಳು ಮೇಲ್ಮುಖವಾಗಿ ಬಟ್ಟಲಿನಂತೆ ಮುದುಡುವುದು ಮತ್ತು ಸುಕ್ಕುಗಟ್ಟುವುದು.',
        'ಎಲೆಗಳ ಅಂಚು ಹಳದಿಯಾಗಿ ಗಾತ್ರ ಚಿಕ್ಕದಾಗುವುದು.',
        'ಗಿಡ ಬೆಳವಣಿಗೆ ಕುಂಠಿತಗೊಂಡು ಹೂವು ಉದುರುತ್ತದೆ ಮತ್ತು ಕಾಯಿ ಕಟ್ಟುವುದು ಕಡಿಮೆಯಾಗುತ್ತದೆ.',
      ],
      hi: [
        'शीर्ष की नई पत्तियों का ऊपर की ओर कटोरी जैसा मुड़ना और सिकुड़ना।',
        'पत्तियों के किनारों पर पीलापन और आकार का बहुत छोटा रह जाना।',
        'पौधे का झाड़ी जैसा बौना दिखना, फूल झड़ना और फल बहुत कम लगना।',
      ],
    },
    earlySigns: {
      en: 'Slight crinkling of newborn terminal leaves accompanied by tiny white winged insects fluttering when foliage is tapped.',
      kn: 'ಹೊಸ ತುದಿ ಎಲೆಗಳಲ್ಲಿ ಸಣ್ಣ ಸುಕ್ಕು ಮತ್ತು ಎಲೆಯನ್ನು ಮುಟ್ಟಿದಾಗ ಚಿಕ್ಕ ಬಿಳಿ ನೊಣಗಳು ಹಾರುವುದು.',
      hi: 'नई कोमल पत्तियों में हल्की सिकुड़न और पत्ते हिलाने पर छोटी सफेद मक्खियों का उड़ना।',
    },
    causes: {
      en: 'Transmitted by adult Bemisia tabaci whiteflies carrying Begomovirus from infected crops or weed hosts.',
      kn: 'ರೋಗಪೀಡಿತ ಗಿಡಗಳು ಅಥವಾ ಕಳೆಗಳಿಂದ ಬಿಳಿ ನೊಣಗಳ ಮೂಲಕ ಬೆಗೋಮೋವೈರಸ್ ಹರಡುತ್ತದೆ.',
      hi: 'संक्रमित पौधों या खरपतवार से सफेद मक्खी (Bemisia tabaci) द्वारा वायरस का फैलाव।',
    },
    lookalikes: {
      en: 'Broad mite / thrips feeding, physiological heat curl in mature lower leaves, or growth-regulator drift.',
      kn: 'ಥ್ರಿಪ್ಸ್ / ನುಸಿ ಬಾಧೆ ಅಥವಾ ಬೇಸಿಗೆಯ ಬಿಸಿಲಿನಿಂದ ಹಳೆಯ ಎಲೆ ಮುದುಡುವಿಕೆ.',
      hi: 'माइट्स/थ्रिप्स का हमला या तेज गर्मी से पुरानी निचली पत्तियों का मुड़ना।',
    },
    environmentalFactors: {
      en: 'Warm dry periods (26–35°C) that favor rapid whitefly multiplication.',
      kn: 'ಒಣ ಮತ್ತು ಬಿಸಿ ಹವಾಮಾನ (26–35°C) ಬಿಳಿ ನೊಣ ಹೆಚ್ಚಾಗಲು ಪೂರಕ.',
      hi: 'गर्म और शुष्क मौसम (26–35°C) सफेद मक्खी की संख्या तेजी से बढ़ाता है।',
    },
    howToPhotograph: {
      en: 'Photograph the curled young top crown at eye level and gently capture the underside showing any tiny white insects.',
      kn: 'ಮೇಲಿನ ಮುದುಡಿದ ಕುಡಿಯ ಸ್ಪಷ್ಟ ಫೋಟೋ ಜೊತೆಗೆ ಎಲೆಯ ಕೆಳಭಾಗದ ಫೋಟೋವನ್ನು ತೆಗೆಯಿರಿ.',
      hi: 'पौधे के मुड़े हुए ऊपरी सिरे और पत्ते के निचले हिस्से की साफ फोटो लें।',
    },
    whenToContactExpert: {
      en: 'Because viral infections cannot be cured inside the plant once established, consult an expert early on vector monitoring and healthy seedling sourcing.',
      kn: 'ವೈರಸ್ ಗಿಡದ ಒಳಗೆ ಬಂದ ನಂತರ ಗುಣಪಡಿಸುವುದು ಕಷ್ಟ; ಆದ್ದರಿಂದ ಆರಂಭಿಕ ಹಂತದಲ್ಲೇ ಬಿಳಿ ನೊಣ ನಿಯಂತ್ರಣಕ್ಕೆ ತಜ್ಞರ ಸಲಹೆ ಪಡೆಯಿರಿ.',
      hi: 'वायरस का सीधा इलाज न होने के कारण शुरुआती स्तर पर ही सफेद मक्खी प्रबंधन हेतु विशेषज्ञ से परामर्श लें।',
    },
    preventiveInfo: {
      en: [
        'Raise seedlings inside insect-proof net houses (40–50 mesh) before transplanting.',
        'Rogue and bury isolated early symptomatic plants far from the plot to stop vector spread.',
        'Install yellow sticky traps for vector monitoring and cultivate barrier rows (maize/sorghum borders) where recommended locally.',
      ],
      kn: [
        'ನರ್ಸರಿಯಲ್ಲಿ 40–50 ಮೆಶ್ ಕೀಟ ನಿರೋಧಕ ಬಲೆಯೊಳಗೆ ಸಸಿಗಳನ್ನು ಬೆಳೆಸಿ.',
        'ರೋಗ ಕಾಣಿಸಿದ ಮೊದಲ ಗಿಡಗಳನ್ನು ಕಿತ್ತು ತೋಟದಿಂದ ದೂರ ನಾಶಪಡಿಸಿ.',
        'ಬಿಳಿ ನೊಣ ಗಮನಿಸಲು ಹಳದಿ ಅಂಟು ಬಲೆಗಳನ್ನು (Yellow sticky traps) ಅಳವಡಿಸಿ.',
      ],
      hi: [
        'नर्सरी में पौध तैयार करते समय 40-50 मेश की कीट-रोधी जाली का प्रयोग करें।',
        'शुरू में संक्रमित दिखने वाले इक्का-दुक्का पौधों को उखाड़कर खेत से दूर नष्ट करें।',
        'सफेद मक्खी की निगरानी के लिए खेत में पीले चिपचिपे ट्रैप (Yellow sticky traps) लगाएं।',
      ],
    },
    relatedSlugs: ['tomato', 'chilli-leaf-curl', 'tomato-early-blight'],
    faqs: {
      en: [
        { question: 'Can spraying a tonic reverse Tomato Leaf Curl?', answer: 'No spray cures the virus already inside a plant; management relies on protecting healthy seedlings from whiteflies and removing early infected plants.' },
      ],
      kn: [
        { question: 'ಎಲೆ ಮುದುಡಿದ ನಂತರ ಟಾನಿಕ್ ಸಿಂಪಡಣೆಯಿಂದ ರೋಗ ಗುಣವಾಗುತ್ತದೆಯೇ?', answer: 'ಇಲ್ಲ, ಗಿಡಕ್ಕೆ ಬಂದ ವೈರಸ್ ಹೋಗುವುದಿಲ್ಲ; ಆರೋಗ್ಯಕರ ಗಿಡಗಳನ್ನು ಬಿಳಿ ನೊಣದಿಂದ ಕಾಪಾಡುವುದೇ ಮುಖ್ಯ ಪರಿಹಾರ.' },
      ],
      hi: [
        { question: 'क्या पत्ते मुड़ने के बाद किसी टॉनिक के छिड़काव से वायरस ठीक हो सकता है?', answer: 'नहीं, पौधे के अंदर पहुंचे वायरस का कोई सीधा इलाज नहीं है; स्वस्थ पौधों को सफेद मक्खी से बचाना ही मुख्य उपाय है।' },
      ],
    },
    references: [
      { title: 'ICAR-IIHR Resistant Hybrids & Whitefly Vector Notes', url: 'https://www.iihr.res.in' },
      { title: 'UAS Bengaluru — Horticultural Pathology', url: 'https://uasbangalore.edu.in' },
    ],
  },
  {
    slug: 'rice-blast',
    category: 'disease',
    cropKey: 'Rice',
    cropName: { en: 'Rice (Paddy)', kn: 'ಭತ್ತ', hi: 'धान' },
    diseaseName: {
      en: 'Paddy / Rice Blast Disease (Magnaporthe oryzae)',
      kn: 'ಭತ್ತದ ಬೆಂಕಿ ರೋಗ (Paddy Blast)',
      hi: 'धान का झोंका / ब्लास्ट रोग (Rice Blast)',
    },
    localNames: 'Bhattada benki roga • ಭತ್ತದ ಬೆಂಕಿ ರೋಗ • धान का ब्लास्ट रोग',
    pathogenOrCause: 'Fungus: Magnaporthe oryzae (Pyricularia oryzae)',
    season: 'Kharif & Summer nursery to panicle-emergence stage',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Identify diamond-shaped eye spots of Rice Blast (bhattada benki roga), neck blast risk to grain filling, and balanced nitrogen + water management.',
      kn: 'ಭತ್ತದ ಬೆಂಕಿ ರೋಗದ ಕಣ್ಣಿನ ಆಕಾರದ ಚುಕ್ಕೆಗಳು, ಕುತ್ತಿಗೆ ಬೆಂಕಿ ರೋಗದ ಅಪಾಯ ಮತ್ತು ಸಾರಜನಕ ನಿರ್ವಹಣೆ ಬಗ್ಗೆ ಕನ್ನಡದಲ್ಲಿ ಸಂಪೂರ್ಣ ಮಾಹಿತಿ ಓದಿ.',
      hi: 'धान के झोंका रोग (ब्लास्ट) के आंख जैसे धब्बे, बालियों में नेक ब्लास्ट का खतरा और संतुलित नाइट्रोजन प्रबंधन जानें।',
    },
    symptoms: {
      en: [
        'Spindle- or diamond-shaped lesions on leaves with gray/whitish centers and dark reddish-brown pointed ends.',
        'Severe leaf lesions coalesce, giving the paddy field a scorched or "burnt" appearance (Benki Roga).',
        'Dark rotting at the neck node just below the panicle (Neck Blast), leaving panicles chaffy or white.',
      ],
      kn: [
        'ಎಲೆಗಳ ಮೇಲೆ ಕಣ್ಣಿನ ಆಕಾರದ (ವಜ್ರಾಕಾರದ) ಬಿಳಿ/ಬೂದು ಮಧ್ಯಭಾಗ ಹಾಗೂ ಕಡು ಕಂದು ಅಂಚಿನ ಚುಕ್ಕೆಗಳು.',
        'ಚುಕ್ಕೆಗಳು ಕೂಡಿಕೊಂಡು ಭತ್ತದ ಗದ್ದೆ ಬೆಂಕಿ ತಗುಲಿದಂತೆ ಒಣಗಿದ ಸ್ಥಿತಿಗೆ ಬರುತ್ತದೆ.',
        'ತೆನೆಯ ಕೆಳಗಿನ ಕುತ್ತಿಗೆ ಕಪ್ಪಾಗಿ ಕೊಳೆತು ಜೊಳ್ಳು ತೆನೆ ಬರುವುದು (Neck Blast).',
      ],
      hi: [
        'पत्तियों पर नाव या आंख के आकार के धब्बे जिनका मध्य भाग राख जैसा सफेद और किनारे गहरे भूरे होते हैं।',
        'अधिक धब्बे आपस में मिलकर फसल को जली हुई (झुलसी) जैसा दिखाते हैं।',
        'बाली के ठीक नीचे डंठल पर काला सड़न (नेक ब्लास्ट), जिससे दाने खाली (बदरा) रह जाते हैं।',
      ],
    },
    earlySigns: {
      en: 'Tiny bluish-green water-soaked flecks on upper lush leaves in overly fertilized paddy nursery or tillering plots.',
      kn: 'ಹೆಚ್ಚು ಯೂರಿಯಾ ಹಾಕಿದ ಗದ್ದೆಯಲ್ಲಿ ಹಸಿರು ಎಲೆಗಳ ಮೇಲೆ ಸಣ್ಣ ನೀರು ಮಚ್ಚೆಗಳು ಮೊದಲು ಕಾಣಿಸುವುದು.',
      hi: 'अधिक नाइट्रोजन वाले खेत की नई हरी पत्तियों पर छोटे नीले-हरे धब्बे दिखना।',
    },
    causes: {
      en: 'Airborne fungal conidia triggered by prolonged leaf wetness (>10 hours dew) and excess soluble nitrogen.',
      kn: 'ರಾತ್ರಿಯ ದೀರ್ಘ ಇಬ್ಬನಿ (10 ಗಂಟೆಗಿಂತ ಹೆಚ್ಚು ಎಲೆ ತೇವಾಂಶ) ಮತ್ತು ಅತಿಯಾದ ಸಾರಜನಕ/ಯೂರಿಯಾ ಬಳಕೆ.',
      hi: 'लंबे समय तक पत्तियों पर ओस की नमी और यूरिया/नाइट्रोजन का असंतुलित अधिक उपयोग।',
    },
    lookalikes: {
      en: 'Rice Brown Spot forms rounded oval brown spots without pointed spindle ends or gray centers.',
      kn: 'ಭತ್ತದ ಕಂದು ಚುಕ್ಕೆ ರೋಗದಲ್ಲಿ ಗುಂಡಾದ ಕಂದು ಮಚ್ಚೆ ಇರುತ್ತದೆಯೇ ಹೊರತು ಚೂಪಾದ ತುದಿಗಳಿರುವುದಿಲ್ಲ.',
      hi: 'धान के भूरे धब्बे रोग में गोल-अंडाकार धब्बे होते हैं, न कि नुकीले सिरे वाले नाव जैसे धब्बे।',
    },
    environmentalFactors: {
      en: 'Cool nights (18–22°C), heavy morning dew, cloudy drizzle, high N-fertilizer lushness.',
      kn: 'ತಂಪು ರಾತ್ರಿಗಳು (18–22°C), ದಟ್ಟ ಬೆಳಗಿನ ಮಂಜು ಮತ್ತು ಅತಿಯಾದ ಯೂರಿಯಾ ಗೊಬ್ಬರ.',
      hi: 'ठंडी रातें (18–22°C), घना कोहरा/ओस और अत्यधिक नाइट्रोजन।',
    },
    howToPhotograph: {
      en: 'Flatten one paddy leaf gently against your palm or plain sheet so the pointed diamond shape and gray center show sharply.',
      kn: 'ಭತ್ತದ ಒಂದು ಎಲೆಯನ್ನು ನೇರವಾಗಿ ಹಿಡಿದು ಕಣ್ಣಿನ ಆಕಾರದ ಬೂದು ಚುಕ್ಕೆಗಳು ಸ್ಪಷ್ಟವಾಗಿ ಕಾಣುವಂತೆ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
      hi: 'धान के एक पत्ते को सीधा रखकर नाव जैसे सफेद-भूरे धब्बों की नजदीकी साफ फोटो खींचें।',
    },
    whenToContactExpert: {
      en: 'Contact an agronomist urgently before panicle emergence if leaf lesions are active, to prevent destructive Neck Blast.',
      kn: 'ತೆನೆ ಒಡೆಯುವ ಹಂತದಲ್ಲೇ ಎಲೆಗಳ ಮೇಲೆ ಬೆಂಕಿ ರೋಗವಿದ್ದರೆ ಕುತ್ತಿಗೆ ರೋಗ ತಡೆಯಲು ತಕ್ಷಣ ಕೃಷಿ ತಜ್ಞರ ಸಲಹೆ ಪಡೆಯಿರಿ.',
      hi: 'बाली निकलने से पहले पत्तियों पर ब्लास्ट दिखे तो नेक ब्लास्ट से बचाव हेतु तुरंत विशेषज्ञ से सलाह लें।',
    },
    preventiveInfo: {
      en: [
        'Avoid excessive single-dose urea; apply nitrogen in split doses based on Leaf Color Chart (LCC).',
        'Maintain shallow standing water rather than prolonged upland drought stress.',
        'Select locally recommended blast-tolerant varieties via UAS / IIRR seed centers.',
      ],
      kn: [
        'ಒಂದೇ ಬಾರಿ ಹೆಚ್ಚು ಯೂರಿಯಾ ಹಾಕಬೇಡಿ; ಪತ್ರ ಬಣ್ಣದ ಚಾರ್ಟ್ (LCC) ಪ್ರಕಾರ ಕಂತುಗಳಲ್ಲಿ ಸಾರಜನಕ ನೀಡಿ.',
        'ಗದ್ದೆ ಪೂರ್ತಿ ಒಣಗದಂತೆ ತೆಳುವಾದ ನೀರು ನಿಲ್ಲಿಸಿ.',
        'ಕೃಷಿ ವಿಶ್ವವಿದ್ಯಾಲಯ ಶಿಫಾರಸು ಮಾಡಿದ ರೋಗ ನಿರೋಧಕ ಭತ್ತದ ತಳಿಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
      ],
      hi: [
        'एक साथ अधिक यूरिया न डालें; लीफ कलर चार्ट (LCC) देखकर विभाजित खुराक दें।',
        'खेत को पूरी तरह सूखने न दें और उचित जल स्तर बनाए रखें।',
        'कृषि विश्वविद्यालय द्वारा अनुशंसित ब्लास्ट-सहिष्णु किस्मों का चयन करें।',
      ],
    },
    relatedSlugs: ['rice-brown-spot', 'rice-bacterial-leaf-blight', 'ragi-blast'],
    faqs: {
      en: [
        { question: 'Why does high urea worsen paddy blast?', answer: 'Excess nitrogen makes leaf tissues soft and thin-walled, allowing Magnaporthe spores to penetrate much more easily.' },
      ],
      kn: [
        { question: 'ಹೆಚ್ಚು ಯೂರಿಯಾ ಹಾಕಿದರೆ ಭತ್ತದ ಬೆಂಕಿ ರೋಗ ಏಕೆ ಹೆಚ್ಚಾಗುತ್ತದೆ?', answer: 'ಅತಿಯಾದ ಸಾರಜನಕವು ಎಲೆಯ ಕೋಶಗಳನ್ನು ಮೃದುಗೊಳಿಸಿ ಶಿಲೀಂಧ್ರ ಸುಲಭವಾಗಿ ಒಳನುಗ್ಗಲು ಕಾರಣವಾಗುತ್ತದೆ.' },
      ],
      hi: [
        { question: 'ज्यादा यूरिया डालने से धान का ब्लास्ट क्यों बढ़ता है?', answer: 'अधिक नाइट्रोजन से पत्तियां कोमल हो जाती हैं, जिससे कवक आसानी से पौधे में प्रवेश कर जाता है।' },
      ],
    },
    references: [
      { title: 'IRRI Rice Knowledge Bank — Rice Blast', url: 'https://www.knowledgebank.irri.org' },
      { title: 'ICAR — Indian Institute of Rice Research (RKMP)', url: 'https://www.rkmp.co.in' },
    ],
  },
  {
    slug: 'rice-brown-spot',
    category: 'disease',
    cropKey: 'Rice',
    cropName: { en: 'Rice (Paddy)', kn: 'ಭತ್ತ', hi: 'धान' },
    diseaseName: {
      en: 'Rice Brown Spot Disease (Bipolaris oryzae)',
      kn: 'ಭತ್ತದ ಕಂದು ಚುಕ್ಕೆ ರೋಗ (Brown Spot)',
      hi: 'धान का भूरा धब्बा रोग (Brown Spot)',
    },
    localNames: 'Rice Brown Spot • ಭತ್ತದ ಕಂದು ಚುಕ್ಕೆ • धान भूरा धब्बा',
    pathogenOrCause: 'Fungus: Bipolaris oryzae (often linked with nutrient-deficient soils)',
    season: 'Seedling to ripening stage in rainfed / low-fertility plots',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Spot sesame-shaped brown lesions on rice leaves and understand soil potassium, silicon, and zinc deficiency links to Rice Brown Spot.',
      kn: 'ಭತ್ತದ ಎಲೆಗಳ ಮೇಲಿನ ಎಳ್ಳಿನ ಆಕಾರದ ಕಂದು ಚುಕ್ಕೆಗಳು ಮತ್ತು ಮಣ್ಣಿನ ಪೋಷಕಾಂಶ ಕೊರತೆಗೂ ಇರುವ ಸಂಬಂಧವನ್ನು ತಿಳಿಯಿರಿ.',
      hi: 'धान की पत्तियों पर तिल के आकार के भूरे धब्बों की पहचान और मिट्टी में पोटाश व जिंक की कमी से इसका संबंध समझें।',
    },
    symptoms: {
      en: [
        'Small round to oval dark-brown spots resembling sesame seeds scattered uniformly on leaves.',
        'Older spots can show pale yellowish-brown borders and affect glumes/grains with black discoloration.',
      ],
      kn: [
        'ಎಲೆಗಳ ಮೇಲೆ ಎಳ್ಳಿನ ಬೀಜದ ಆಕಾರದ ಗುಂಡಾದ ಕಂದು ಚುಕ್ಕೆಗಳು ಹರಡಿರುತ್ತವೆ.',
        'ರೋಗ ಹೆಚ್ಚಾದರೆ ಭತ್ತದ ಕಾಳುಗಳ ಮೇಲೂ ಕಪ್ಪು ಮಚ್ಚೆ ಕಾಣಿಸಿಕೊಳ್ಳುತ್ತದೆ.',
      ],
      hi: [
        'पत्तियों पर तिल के दाने जैसे छोटे गोल या अंडाकार गहरे भूरे धब्बे।',
        'संक्रमण बढ़ने पर दानों के छिलकों पर भी काले धब्बे पड़ जाते हैं।',
      ],
    },
    earlySigns: {
      en: 'Pinpoint reddish-brown dots scattered evenly across older rice leaves on poor or flooded soils.',
      kn: 'ಬಡ ಮಣ್ಣಿನ ಗದ್ದೆಗಳಲ್ಲಿ ಹಳೆಯ ಎಲೆಗಳ ಮೇಲೆ ಸಣ್ಣ ಕೆಂಪು-ಕಂದು ಚುಕ್ಕೆಗಳು ಕಾಣಿಸುವುದು.',
      hi: 'कमजोर मिट्टी वाले खेतों में पुरानी पत्तियों पर छोटे लाल-भूरे बिंदु दिखना।',
    },
    causes: {
      en: 'Bipolaris oryzae fungus infecting stressed plants grown under potassium, zinc, or silicon deficiency and erratic irrigation.',
      kn: 'ಪೊಟ್ಯಾಷ್, ಜಿಂಕ್ ಅಥವಾ ಸಿಲಿಕಾನ್ ಕೊರತೆ ಮತ್ತು ಅಸಮರ್ಪಕ ನೀರಿನ ನಿರ್ವಹಣೆ ಇರುವ ಗಿಡಗಳಲ್ಲಿ ಈ ಶಿಲೀಂಧ್ರ ಹರಡುತ್ತದೆ.',
      hi: 'पोटाश, जिंक या सिलिकॉन की कमी तथा अनियमित सिंचाई से कमजोर पौधों में यह कवक तेजी से पनपता है।',
    },
    lookalikes: {
      en: 'Rice Blast shows pointed spindle lesions with gray centers; Zinc deficiency shows uniform rusty bronzing without discrete sesame-spot borders.',
      kn: 'ಬೆಂಕಿ ರೋಗವು ಕಣ್ಣಿನ ಆಕಾರದಲ್ಲಿರುತ್ತದೆ; ಜಿಂಕ್ ಕೊರತೆಯಲ್ಲಿ ಎಲೆ ಪೂರ್ತಿ ತಾಮ್ರ ಬಣ್ಣಕ್ಕೆ ತಿರುಗುತ್ತದೆ.',
      hi: 'ब्लास्ट के धब्बे नुकीले होते हैं; जिंक की कमी में पूरे पत्ते पर जंग जैसा रंग आता है।',
    },
    environmentalFactors: {
      en: 'Humid weather (25–30°C) combined with moisture stress or poor drainage.',
      kn: 'ತೇವಾಂಶದ ಹವಾಮಾನ (25–30°C) ಜೊತೆಗೆ ನೀರಿನ ಏರುಪೇರು.',
      hi: 'उमस भरा मौसम (25–30°C) और जलभराव या सूखे का तनाव।',
    },
    howToPhotograph: {
      en: 'Hold one typical spotted leaf smoothly in bright diffused light so individual oval spots stay sharp.',
      kn: 'ಗುಂಡಾದ ಚುಕ್ಕೆಗಳು ಸ್ಪಷ್ಟವಾಗಿ ಕಾಣುವ ಒಂದು ಎಲೆಯನ್ನು ಹಗಲು ಬೆಳಕಿನಲ್ಲಿ ಹತ್ತಿರದಿಂದ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
      hi: 'रोशनी में पत्ते पर मौजूद गोल भूरे धब्बों की स्पष्ट नजदीकी तस्वीर लें।',
    },
    whenToContactExpert: {
      en: 'Consult your soil lab or agronomist for soil testing (potassium/zinc balance) and seed-treatment advice before the next sowing.',
      kn: 'ಮಣ್ಣು ಪರೀಕ್ಷೆ ಮತ್ತು ಮುಂದಿನ ಬಿತ್ತನೆಗೆ ಬೀಜೋಪಚಾರ ಸಲಹೆ ಪಡೆಯಲು ಕೃಷಿ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
      hi: 'मिट्टी की जांच (पोटाश/जिंक) और अगली बुवाई से पहले बीज उपचार की सलाह के लिए विशेषज्ञ से मिलें।',
    },
    preventiveInfo: {
      en: [
        'Get soil tested and correct Potassium (K), Zinc, and Calcium/Silicon fertility deficits.',
        'Use certified clean seeds and follow KVK seed-treatment recommendations.',
      ],
      kn: [
        'ಮಣ್ಣು ಪರೀಕ್ಷೆ ಮಾಡಿಸಿ ಪೊಟ್ಯಾಷ್ ಮತ್ತು ಜಿಂಕ್ ಪೋಷಕಾಂಶ ಕೊರತೆ ಸರಿಪಡಿಸಿ.',
        'ರೋಗಮುಕ್ತ ಪ್ರಮಾಣಿತ ಬಿತ್ತನೆ ಬೀಜ ಮತ್ತು ಬೀಜೋಪಚಾರ ಬಳಸಿ.',
      ],
      hi: [
        'मिट्टी परीक्षण कराकर पोटाश व जिंक की कमी को संतुलित करें।',
        'प्रमाणित स्वस्थ बीज और केवीके अनुशंसित बीज उपचार अपनाएं।',
      ],
    },
    relatedSlugs: ['rice-blast', 'rice-bacterial-leaf-blight', 'ragi-blast'],
    faqs: {
      en: [
        { question: 'Why is Rice Brown Spot called a poor-soil indicator?', answer: 'IRRI notes severe brown spot almost always appears where rice suffers potassium, silicon, or nitrogen imbalance and water stress.' },
      ],
      kn: [
        { question: 'ಕಂದು ಚುಕ್ಕೆ ರೋಗವನ್ನು ಬಡ ಮಣ್ಣಿನ ಸಂಕೇತವೆಂದು ಏಕೆ ಕರೆಯುತ್ತಾರೆ?', answer: 'ಮಣ್ಣಿನಲ್ಲಿ ಪೊಟ್ಯಾಷ್ ಮತ್ತು ಪೋಷಕಾಂಶ ಕೊರತೆಯಿದ್ದಾಗ ಗಿಡಗಳು ದುರ್ಬಲವಾಗಿ ಈ ರೋಗ ತೀವ್ರವಾಗುತ್ತದೆ.' },
      ],
      hi: [
        { question: 'भूरा धब्बा रोग को कमजोर मिट्टी का संकेत क्यों माना जाता है?', answer: 'मिट्टी में पोटाश और पोषक तत्वों की कमी से कमजोर हुई फसल पर इसका प्रकोप सबसे अधिक होता है।' },
      ],
    },
    references: [
      { title: 'IRRI Rice Knowledge Bank — Brown Spot', url: 'https://www.knowledgebank.irri.org' },
      { title: 'ICAR-IIRR Rice Knowledge Management Portal', url: 'https://www.rkmp.co.in' },
    ],
  },
  {
    slug: 'rice-bacterial-leaf-blight',
    category: 'disease',
    cropKey: 'Rice',
    cropName: { en: 'Rice (Paddy)', kn: 'ಭತ್ತ', hi: 'धान' },
    diseaseName: {
      en: 'Rice Bacterial Leaf Blight (BLB)',
      kn: 'ಭತ್ತದ ಬ್ಯಾಕ್ಟೀರಿಯಾ ಎಲೆ ಅಂಗಮಾರಿ ರೋಗ (BLB)',
      hi: 'धान का जीवाणु झुलसा रोग (BLB)',
    },
    localNames: 'Bacterial Leaf Blight • ಎಲೆ ಅಂಗಮಾರಿ • जीवाणु झुलसा',
    pathogenOrCause: 'Bacterium: Xanthomonas oryzae pv. oryzae',
    season: 'Monsoon storms, strong winds & flooded paddy belts',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Spot wavy yellow-to-straw drying stripes down rice leaf margins (BLB) vs fungal blights, plus drainage and nitrogen management tips.',
      kn: 'ಭತ್ತದ ಎಲೆಯ ತುದಿ ಮತ್ತು ಅಂಚುಗಳಲ್ಲಿ ಅಲೆಯಾಕಾರದ ಹಳದಿ ಒಣಗುವಿಕೆ (BLB) ಲಕ್ಷಣ ಹಾಗೂ ನೀರು ಬಸಿದು ಹೋಗುವ ನಿರ್ವಹಣೆ ಬಗ್ಗೆ ಓದಿ.',
      hi: 'धान की पत्तियों के किनारों पर लहरदार पीले-सफेद सूखने के लक्षण (BLB) की पहचान और जल निकासी प्रबंधन पढ़ें।',
    },
    symptoms: {
      en: [
        'Water-soaked stripes starting at leaf tips and margins, turning pale yellow to straw-white with wavy borders.',
        'Early morning bacterial ooze droplets visible along fresh lesions before drying into yellowish beads.',
        'Complete wilting ("Kresek") in young transplanted seedlings in severe cases.',
      ],
      kn: [
        'ಎಲೆಯ ತುದಿ ಮತ್ತು ಅಂಚಿನಿಂದ ಕೆಳಗೆ ಅಲೆಯಾಕಾರದಲ್ಲಿ ಹಳದಿ-ಬಿಳಿ ಬಣ್ಣಕ್ಕೆ ತಿರುಗಿ ಒಣಗುವುದು.',
        'ಬೆಳಗಿನ ಜಾವ ತಾಜಾ ಚುಕ್ಕೆಗಳ ಮೇಲೆ ತಿಳಿ ಹಳದಿ ಜಿಗುಟು ಹನಿಗಳು ಕಾಣಿಸಬಹುದು.',
        'ತೀವ್ರ ಸ್ಥಿತಿಯಲ್ಲಿ ನಾಟಿ ಮಾಡಿದ ಎಳೆಯ ಸಸಿಗಳು ಸಂಪೂರ್ಣ ಬಾಡಬಹುದು.',
      ],
      hi: [
        'पत्ती की नोक और किनारों से नीचे की ओर लहरदार पीली-भूसी जैसी धारियां सूखना।',
        'सुबह के समय ताजे धब्बों पर जीवाणु के हल्के पीले रिसाव की बूंदें दिखना।',
        'गंभीर स्थिति में रोपे गए छोटे पौधों का पूरी तरह मुरझा जाना (क्रेसेक)।',
      ],
    },
    earlySigns: {
      en: 'Yellowish wavy streaks running along either edge of upper rice leaves following heavy wind or storm damage.',
      kn: 'ಜೋರು ಗಾಳಿ-ಮಳೆಯ ನಂತರ ಭತ್ತದ ಎಲೆಯ ಅಂಚಿನಲ್ಲಿ ಅಲೆಯಂತಹ ಹಳದಿ ಪಟ್ಟಿ ಕಾಣಿಸುವುದು.',
      hi: 'तेज हवा या आंधी से पत्तियां टकराने के बाद किनारों पर पीली लहरदार धारी बनना।',
    },
    causes: {
      en: 'Bacterial entry through wind-torn leaf tips, clipping wounds, and deep stagnant paddy water.',
      kn: 'ಗಾಳಿಯಿಂದ ಹರಿದ ಎಲೆ ತುದಿ ಹಾಗೂ ನಿಂತ ಆಳವಾದ ನೀರಿನ ಮೂಲಕ ಬ್ಯಾಕ್ಟೀರಿಯಾ ಹರಡುತ್ತದೆ.',
      hi: 'तेज हवा से कटी पत्तियों के सिरों और खेत में भरे गहरे पानी से जीवाणु फैलता है।',
    },
    lookalikes: {
      en: 'Do not confuse with fungal Rice Blast (fungicides do NOT control bacterial blight!) or plain potassium tip burn.',
      kn: 'ಇದು ಶಿಲೀಂಧ್ರ ರೋಗವಲ್ಲ—ಹಾಗಾಗಿ ಸಾಮಾನ್ಯ ಶಿಲೀಂಧ್ರನಾಶಕಗಳು ಇದರ ಮೇಲೆ ಕೆಲಸ ಮಾಡುವುದಿಲ್ಲ; ಅಂಚು ಒಣಗುವುದನ್ನು ತಪ್ಪಾಗಿ ಗ್ರಹಿಸಬೇಡಿ.',
      hi: 'यह कवक रोग नहीं है—इसलिए फफूंदनाशक इस पर काम नहीं करते; साधारण पोटाश की कमी से अंतर समझें।',
    },
    environmentalFactors: {
      en: 'Warm temperatures (25–34°C), heavy monsoon winds, deep flooded plots.',
      kn: 'ಬೆಚ್ಚಗಿನ (25–34°C) ವಾತಾವರಣ, ಬಿರುಗಾಳಿ ಮತ್ತು ಆಳವಾಗಿ ನೀರು ನಿಂತ ಗದ್ದೆಗಳು.',
      hi: 'गर्म मौसम (25–34°C), तेज मानसूनी हवाएं और खेत में गहरा पानी।',
    },
    howToPhotograph: {
      en: 'Include the leaf tip and wavy yellow margin along at least 15 cm of leaf length.',
      kn: 'ಎಲೆಯ ತುದಿ ಮತ್ತು ಅಲೆಯಾಕಾರದ ಹಳದಿ ಅಂಚು ಕಾಣುವಂತೆ ಎಲೆಯ ಉದ್ದದ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
      hi: 'पत्ती की नोक और किनारे की लहरदार पीली धारी को एक साथ फ्रेम में दिखाएं।',
    },
    whenToContactExpert: {
      en: 'Seek local expert confirmation immediately because distinguishing bacterial blight from fungal blight avoids wasted fungicide sprays.',
      kn: 'ಬ್ಯಾಕ್ಟೀರಿಯಾ ಮತ್ತು ಶಿಲೀಂಧ್ರ ರೋಗಗಳನ್ನು ಬೇರ್ಪಡಿಸಿ ಸರಿಯಾದ ಕ್ರಮ ಕೈಗೊಳ್ಳಲು ಕೃಷಿ ತಜ್ಞರ ಸಲಹೆ ಪಡೆಯಿರಿ.',
      hi: 'कवक और जीवाणु झुलसा की सही पहचान से अनावश्यक दवा का खर्च बचता है—तुरंत विशेषज्ञ से पुष्टि करें।',
    },
    preventiveInfo: {
      en: [
        'Drain excess standing water from infected paddy fields temporarily where water control allows.',
        'Stop top-dressing urea immediately during an active bacterial outbreak.',
        'Avoid walking through wet diseased plots into healthy ones.',
      ],
      kn: [
        'ರೋಗ ಕಂಡಾಗ ಗದ್ದೆಯಲ್ಲಿ ನಿಂತ ಹೆಚ್ಚುವರಿ ನೀರನ್ನು ಬಸಿದು ಹಾಕಿ.',
        'ಬ್ಯಾಕ್ಟೀರಿಯಾ ರೋಗ ಸಕ್ರಿಯವಾಗಿದ್ದಾಗ ಮೇಲು ಗೊಬ್ಬರ ಯೂರಿಯಾ ಹಾಕುವುದನ್ನು ತಕ್ಷಣ ನಿಲ್ಲಿಸಿ.',
        'ಒದ್ದೆ ರೋಗಪೀಡಿತ ಗದ್ದೆಯಿಂದ ಆರೋಗ್ಯಕರ ಗದ್ದೆಗೆ ನಡೆಯುವುದನ್ನು ತಪ್ಪಿಸಿ.',
      ],
      hi: [
        'रोग दिखने पर संभव हो तो खेत से अतिरिक्त भरा पानी बाहर निकाल दें।',
        'सक्रिय प्रकोप के दौरान ऊपर से यूरिया देना तुरंत बंद कर दें।',
        'भीगी हुई संक्रमित फसल में चलने के बाद तुरंत स्वस्थ खेत में न जाएं।',
      ],
    },
    relatedSlugs: ['rice-blast', 'rice-brown-spot', 'ragi-blast'],
    faqs: {
      en: [
        { question: 'Do fungicides cure Bacterial Leaf Blight?', answer: 'No. Because Xanthomonas is a bacterium, fungal sprays are ineffective; draining excess water and avoiding extra nitrogen are essential steps.' },
      ],
      kn: [
        { question: 'ಶಿಲೀಂಧ್ರನಾಶಕಗಳಿಂದ ಭತ್ತದ BLB ಗುಣವಾಗುತ್ತದೆಯೇ?', answer: 'ಇಲ್ಲ, ಇದು ಬ್ಯಾಕ್ಟೀರಿಯಾದಿಂದ ಬರುವುದರಿಂದ ಶಿಲೀಂಧ್ರನಾಶಕಗಳು ಕೆಲಸ ಮಾಡುವುದಿಲ್ಲ; ನೀರು ಬಸಿಯುವುದು ಮುಖ್ಯ.' },
      ],
      hi: [
        { question: 'क्या फफूंदनाशक दवाओं से बैक्टीरियल लीफ ब्लाइट ठीक होता है?', answer: 'नहीं, यह जीवाणु से होता है, इसलिए फफूंदनाशक असर नहीं करते; खेत से पानी निकालना व यूरिया रोकना आवश्यक है।' },
      ],
    },
    references: [
      { title: 'IRRI Rice Knowledge Bank — Bacterial Blight', url: 'https://www.knowledgebank.irri.org' },
      { title: 'UAS Dharwad / Bengaluru Paddy Advisories', url: 'https://uasd.edu' },
    ],
  },
  {
    slug: 'ragi-blast',
    category: 'disease',
    cropKey: 'Ragi',
    cropName: { en: 'Ragi (Finger Millet)', kn: 'ರಾಗಿ', hi: 'रागी' },
    diseaseName: {
      en: 'Ragi Blast Disease (Finger & Neck Blast)',
      kn: 'ರಾಗಿ ಬೆಂಕಿ ರೋಗ (Ragi Blast)',
      hi: 'रागी का ब्लास्ट रोग (Ragi Blast)',
    },
    localNames: 'Ragi bele roga • ರಾಗಿ ಬೆಂಕಿ ರೋಗ • रागी ब्लास्ट',
    pathogenOrCause: 'Fungus: Pyricularia grisea',
    season: 'Kharif rainfed & irrigated finger millet across South Karnataka',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Understand Ragi leaf, neck, and finger blast symptoms in Karnataka farming and discover resistant UAS Bengaluru finger millet practices.',
      kn: 'ಕರ್ನಾಟಕದ ರಾಗಿ ಬೆಳೆಯಲ್ಲಿ ಕಂಡುಬರುವ ಎಲೆ, ಕುತ್ತಿಗೆ ಮತ್ತು ತೆನೆ ಬೆಂಕಿ ರೋಗದ ಲಕ್ಷಣಗಳು ಹಾಗೂ ನಿರೋಧಕ ತಳಿಗಳ ಮಾಹಿತಿ ಓದಿ.',
      hi: 'रागी (मडुआ) की पत्तियों, गर्दन और बालियों में लगने वाले ब्लास्ट रोग के लक्षण व रोकथाम जानें।',
    },
    symptoms: {
      en: [
        'Spindle-shaped lesions with grayish centers and dark brown borders on leaves (Leaf Blast).',
        'Elongated dark necrotic patch just below the earhead (Neck Blast) causing panicles to break or turn pale.',
        'Shriveled blackened fingers inside the earhead leading to chaffy seedless grains (Finger Blast).',
      ],
      kn: [
        'ಎಲೆಗಳ ಮೇಲೆ ಬೂದು ಮಧ್ಯಭಾಗ ಹಾಗೂ ಕಂದು ಅಂಚಿನ ಕಣ್ಣಿನಾಕಾರದ ಚುಕ್ಕೆಗಳು (ಎಲೆ ಬೆಂಕಿ ರೋಗ).',
        'ತೆನೆಯ ಕೆಳಗಿನ ಕಾಂಡದ ಕುತ್ತಿಗೆ ಕಪ್ಪಾಗಿ ಮುರಿದು ಬೀಳುವುದು (ಕುತ್ತಿಗೆ ಬೆಂಕಿ ರೋಗ).',
        'ರಾಗಿ ತೆನೆಯ ಬೆರಳುಗಳು ಕಪ್ಪಾಗಿ ಕಾಳು ಕಟ್ಟದೆ ಜೊಳ್ಳಾಗುವುದು (ಬೆರಳು ಬೆಂಕಿ ರೋಗ).',
      ],
      hi: [
        'पत्तियों पर बीच में भूरे-सफेद और किनारों पर गहरे धब्बे (लीफ ब्लास्ट)।',
        'बाली के ठीक नीचे डंठल का काला पड़ना व कमजोर होना (नेक ब्लास्ट)।',
        'बाली की अंगुलियों का काला होकर सिकुड़ जाना और खाली दाने बनना (फिंगर ब्लास्ट)।',
      ],
    },
    earlySigns: {
      en: 'Scattered spindle leaf spots during humid vegetative spells; check neck base closely right at heading.',
      kn: 'ಬೆಳವಣಿಗೆ ಹಂತದಲ್ಲಿ ಎಲೆ ಚುಕ್ಕೆಗಳು ಮತ್ತು ತೆನೆ ಹೊರಬರುವಾಗ ಕುತ್ತಿಗೆ ಭಾಗದಲ್ಲಿ ಕಂದು ಛಾಯೆ.',
      hi: 'वृद्धि अवस्था में पत्तियों पर धब्बे और बाली निकलते समय गर्दन के पास भूरापन दिखना।',
    },
    causes: {
      en: 'Seed-borne and wind-dispersed Pyricularia spores thriving in humid, cloudy monsoon periods.',
      kn: 'ಬೀಜ ಮತ್ತು ಗಾಳಿಯ ಮೂಲಕ ಬರುವ ಶಿಲೀಂಧ್ರವು ಮೋಡ ಮುಸುಕಿದ ಆರ್ದ್ರ ಹವಾಮಾನದಲ್ಲಿ ವೃದ್ಧಿಯಾಗುತ್ತದೆ.',
      hi: 'बीज व हवा से फैलने वाला कवक, जो बादल व नमी वाले मौसम में तेजी से बढ़ता है।',
    },
    lookalikes: {
      en: 'Helminthosporium leaf spot creates narrower reddish lesions; stem borer "white ear" cuts the stem inside rather than browning exterior neck epidermis.',
      kn: 'ಕಾಂಡಕೊರಕ ಹುಳುವಿನಿಂದ ತೆನೆ ಬಿಳಿಯಾದಾಗ ಕಾಂಡದ ಒಳಗೆ ರಂಧ್ರವಿರುತ್ತದೆ; ಬೆಂಕಿ ರೋಗದಲ್ಲಿ ಹೊರಗಿನ ಕುತ್ತಿಗೆ ಕಪ್ಪಾಗುತ್ತದೆ.',
      hi: 'तना छेदक से हुई सफेद बाली में तने के अंदर सुरंग होती है, जबकि नेक ब्लास्ट में बाहर से काला सड़न दिखता है।',
    },
    environmentalFactors: {
      en: 'Minimum temperatures ~20°C with >85% humidity and continuous drizzle at ear emergence.',
      kn: 'ಸುಮಾರು 20°C ತಾಪಮಾನ, ಶೇ.85ಕ್ಕೂ ಹೆಚ್ಚು ತೇವಾಂಶ ಹಾಗೂ ತೆನೆ ಬರುವ ಸಮಯದಲ್ಲಿ ಜಿಟಿಜಿಟಿ ಮಳೆ.',
      hi: 'लगभग 20°C तापमान, 85% से अधिक नमी और बाली आते समय लगातार बूंदाबांदी।',
    },
    howToPhotograph: {
      en: 'Photograph both the spotted leaf and a close-up of the neck junction right below the finger-shaped earhead.',
      kn: 'ಚುಕ್ಕೆ ಇರುವ ಎಲೆ ಹಾಗೂ ರಾಗಿ ತೆನೆಯ ಕೆಳಗಿನ ಕುತ್ತಿಗೆ ಭಾಗದ ಹತ್ತಿರದ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
      hi: 'धब्बेदार पत्ते के साथ बाली के ठीक नीचे डंठल के जोड़ की साफ फोटो लें।',
    },
    whenToContactExpert: {
      en: 'Seek local KVK / agronomist review before flowering completion if rain coincides with heading.',
      kn: 'ಹೂವು ಮತ್ತು ತೆನೆ ಕಟ್ಟುವ ಸಮಯದಲ್ಲಿ ಮಳೆ ಇದ್ದರೆ ತಕ್ಷಣ ಕೃಷಿ ತಜ್ಞರ ಮಾರ್ಗದರ್ಶನ ಪಡೆಯಿರಿ.',
      hi: 'यदि बाली निकलने के समय बारिश हो रही हो तो तुरंत केवीके या कृषि विशेषज्ञ से सलाह लें।',
    },
    preventiveInfo: {
      en: [
        'Use blast-resistant UAS Bengaluru / AICRP Ragi varieties suited to your taluk.',
        'Treat clean seed prior to sowing per KVK guidance and avoid excess nitrogenous top dressing.',
      ],
      kn: [
        'UAS ಬೆಂಗಳೂರು ಅಭಿವೃದ್ಧಿಪಡಿಸಿದ ಬೆಂಕಿ ರೋಗ ನಿರೋಧಕ ರಾಗಿ ತಳಿಗಳನ್ನು ಬಳಸಿ.',
        'ಬಿತ್ತನೆ ಮೊದಲು ಶಿಫಾರಸು ಮಾಡಿದ ಬೀಜೋಪಚಾರ ಮಾಡಿ ಮತ್ತು ಅತಿಯಾದ ಸಾರಜನಕ ತಪ್ಪಿಸಿ.',
      ],
      hi: [
        'अपने क्षेत्र के लिए अनुशंसित ब्लास्ट-रोधी रागी किस्मों का चयन करें।',
        'बुवाई से पहले अनुशंसित बीज उपचार करें और अधिक नाइट्रोजन देने से बचें।',
      ],
    },
    relatedSlugs: ['rice-blast', 'rice-brown-spot', 'tomato'],
    faqs: {
      en: [
        { question: 'Which stage of Ragi Blast causes the highest grain loss?', answer: 'Neck and Finger Blast directly choke nutrient flow into developing grains and reduce yield far more severely than early leaf blast.' },
      ],
      kn: [
        { question: 'ರಾಗಿ ಬೆಂಕಿ ರೋಗದ ಯಾವ ಹಂತ ಹೆಚ್ಚು ನಷ್ಟ ತರುತ್ತದೆ?', answer: 'ಕುತ್ತಿಗೆ ಮತ್ತು ಬೆರಳು ಬೆಂಕಿ ರೋಗವು ತೆನೆಗೆ ಪೋಷಕಾಂಶ ತಡೆದು ಅತಿ ಹೆಚ್ಚು ಇಳುವರಿ ನಷ್ಟ ಉಂಟುಮಾಡುತ್ತದೆ.' },
      ],
      hi: [
        { question: 'रागी ब्लास्ट की किस अवस्था से सबसे ज्यादा नुकसान होता है?', answer: 'नेक और फिंगर ब्लास्ट दानों तक पोषण रोक देते हैं, जिससे उपज में भारी गिरावट आती है।' },
      ],
    },
    references: [
      { title: 'University of Agricultural Sciences Bengaluru (AICRP Small Millets)', url: 'https://uasbangalore.edu.in' },
      { title: 'Karnataka Agriculture Dept — Raitha Mitra', url: 'https://raitamitra.karnataka.gov.in' },
    ],
  },
  {
    slug: 'chilli-leaf-curl',
    category: 'disease',
    cropKey: 'Chilli',
    cropName: { en: 'Chilli', kn: 'ಮೆಣಸಿನಕಾಯಿ', hi: 'मिर्च' },
    diseaseName: {
      en: 'Chilli Leaf Curl Complex (Murdia / Vector & Mite Curl)',
      kn: 'ಮೆಣಸಿನ ಎಲೆ ಮುದುಡುವಿಕೆ (ಮುರುಟು ರೋಗ)',
      hi: 'मिर्च का पत्ता मरोड़ रोग (Chilli Leaf Curl)',
    },
    localNames: 'Chilli Leaf Curl • ಮೆಣಸಿನ ಮುರುಟು ರೋಗ • मिर्च पत्ता मरोड़',
    pathogenOrCause: 'Thrips / Broad Mites + Chilli Leaf Curl Virus Complex',
    season: 'Dry warm post-monsoon and summer crops (Byadgi, Haveri, Kolar, Guntur)',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Distinguish upward boat-shaped thrips curl vs downward shiny mite curl vs mosaic virus in Indian chilli crops cleanly.',
      kn: 'ಮೆಣಸಿನಕಾಯಿಯಲ್ಲಿ ಮೇಲ್ಮುಖ ದೋಣಿ ಆಕಾರದ ಥ್ರಿಪ್ಸ್ ಮುದುಡುವಿಕೆ, ಕೆಳಮುಖ ನುಸಿ ಮುದುಡುವಿಕೆ ಹಾಗೂ ವೈರಸ್ ನಡುವಿನ ವ್ಯತ್ಯಾಸ ತಿಳಿಯಿರಿ.',
      hi: 'मिर्च में थ्रिप्स (ऊपर मुड़ना), माइट्स (नीचे की ओर मुड़ना) और वायरस मरोड़ के बीच अंतर व बचाव जानें।',
    },
    symptoms: {
      en: [
        'Upward boat-shaped curling along elongated narrowed leaves (typically Thrips feeding).',
        'Downward inverted-cup curling with thick dark glossy underside (typically Yellow/Broad Mite injury).',
        'Severe puckering, yellow mottling, shortened internodes, and stunted bushiness (Begomovirus).',
      ],
      kn: [
        'ಎಲೆಗಳು ದೋಣಿಯ ಆಕಾರದಲ್ಲಿ ಮೇಲ್ಮುಖವಾಗಿ ಮುದುಡುವುದು (ಸಾಮಾನ್ಯವಾಗಿ ಥ್ರಿಪ್ಸ್ ಕೀಟದಿಂದ).',
        'ಎಲೆಗಳು ಕೆಳಮುಖವಾಗಿ ತಲೆಕೆಳಗಾದ ಬಟ್ಟಲಿನಂತೆ ಬಾಗುವುದು (ಹಳದಿ ನುಸಿ ಬಾಧೆ).',
        'ಹಳದಿ ಮಿಶ್ರಿತ ಸುಕ್ಕುಗಟ್ಟಿದ ಸಣ್ಣ ಎಲೆಗಳು ಮತ್ತು ಕುಂಠಿತ ಗಿಡ (ವೈರಸ್).',
      ],
      hi: [
        'पत्तियों का नाव के आकार में ऊपर की ओर मुड़ना (आमतौर पर थ्रिप्स के प्रकोप से)।',
        'पत्तियों का नीचे की ओर उल्टे कप जैसा मुड़ना व डंठल लंबा होना (माइट्स प्रकोप)।',
        'पीलापन, पत्तियों का सिकुड़ना और पौधे का बौना रहना (लीफ कर्ल वायरस)।',
      ],
    },
    earlySigns: {
      en: 'Silvery scarring along leaf midribs or tiny bronze sheen underneath top chilli leaves.',
      kn: 'ಎಲೆಯ ನರಗಳ ಬಳಿ ಬೆಳ್ಳಿ ಬಣ್ಣದ ಗೀರುಗಳು ಅಥವಾ ಎಲೆಯ ಕೆಳಭಾಗದಲ್ಲಿ ಕಂದು ಹೊಳಪು.',
      hi: 'पत्ती की नसों के पास चांदी जैसे निशान या नीचे की सतह पर तांबे जैसी चमक।',
    },
    causes: {
      en: 'Scirtothrips dorsalis (thrips), Polyphagotarsonemus latus (mites), and whitefly-transmitted begomoviruses—often thriving under hot dry winds.',
      kn: 'ಬಿಸಿ ಒಣ ಗಾಳಿಯಲ್ಲಿ ಹೆಚ್ಚಾಗುವ ಥ್ರಿಪ್ಸ್, ಹಳದಿ ನುಸಿ ಮತ್ತು ಬಿಳಿ ನೊಣ ಹರಡುವ ವೈರಸ್.',
      hi: 'गर्म शुष्क मौसम में बढ़ने वाले थ्रिप्स, पीला माइट और सफेद मक्खी द्वारा फैलने वाला वायरस।',
    },
    lookalikes: {
      en: 'Chilli mites and chilli thrips cause opposite curl directions yet are frequently misdiagnosed as one single issue—applying only an insecticide does not stop mites, and vice versa.',
      kn: 'ಥ್ರಿಪ್ಸ್ ಮತ್ತು ನುಸಿ ಬಾಧೆಗೆ ಬೇರೆ ಬೇರೆ ನಿರ್ವಹಣೆ ಬೇಕಾಗುತ್ತದೆ—ಎರಡನ್ನೂ ಒಂದೇ ಎಂದು ತಪ್ಪಾಗಿ ಭಾವಿಸಬೇಡಿ.',
      hi: 'थ्रिप्स और माइट्स के लिए अलग-अलग प्रबंधन की जरूरत होती है—दोनों की सही पहचान बेहद जरूरी है।',
    },
    environmentalFactors: {
      en: 'Low humidity hot dry days punctuated by moisture stress.',
      kn: 'ಕಡಿಮೆ ತೇವಾಂಶದ ಬಿಸಿಲು ಮತ್ತು ನೀರಿನ ಕೊರತೆ.',
      hi: 'कम नमी वाले गर्म दिन और खेत में सूखे का तनाव।',
    },
    howToPhotograph: {
      en: 'Capture one clear top shot showing curl direction (upward vs downward) plus one zoomed underside photo.',
      kn: 'ಮುದುಡುವಿಕೆ ಮೇಲ್ಮುಖವಾಗಿದೆಯೇ ಅಥವಾ ಕೆಳಮುಖವಾಗಿದೆಯೇ ಎಂದು ತೋರುವಂತೆ ಮೇಲ್ಭಾಗ ಹಾಗೂ ಕೆಳಭಾಗದ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
      hi: 'मुड़ाव की दिशा (ऊपर या नीचे) दिखाने के लिए ऊपर व नीचे दोनों तरफ की साफ फोटो लें।',
    },
    whenToContactExpert: {
      en: 'Consult an agronomist to confirm whether thrips, mites, or virus dominates so targeted non-wasteful treatment can be chosen.',
      kn: 'ಥ್ರಿಪ್ಸ್, ನುಸಿ ಅಥವಾ ವೈರಸ್ ಇವುಗಳಲ್ಲಿ ಯಾವುದು ಪ್ರಮುಖವೆಂದು ಖಚಿತಪಡಿಸಿ ಸರಿಯಾದ ಸಲಹೆ ಪಡೆಯಲು ಕೃಷಿ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
      hi: 'थ्रिप्स, माइट या वायरस की सटीक पहचान के लिए कृषि विशेषज्ञ से सलाह लें ताकि सही व किफायती उपाय हो सके।',
    },
    preventiveInfo: {
      en: [
        'Inspect seedling nurseries strictly before transplanting and maintain uniform soil moisture.',
        'Use blue sticky traps for thrips monitoring and yellow sticky traps for whiteflies.',
      ],
      kn: [
        'ನಾಟಿ ಮಾಡುವ ಮೊದಲು ಸಸಿಮಡಿ ಆರೋಗ್ಯವನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಸಮನಾದ ತೇವಾಂಶ ಕಾಪಾಡಿ.',
        'ಥ್ರಿಪ್ಸ್ ಗಮನಿಸಲು ನೀಲಿ ಅಂಟು ಬಲೆ ಮತ್ತು ಬಿಳಿ ನೊಣಕ್ಕೆ ಹಳದಿ ಅಂಟು ಬಲೆ ಬಳಸಿ.',
      ],
      hi: [
        'रोपाई से पहले स्वस्थ पौध सुनिश्चित करें और मिट्टी में नियमित नमी बनाए रखें।',
        'थ्रिप्स की निगरानी के लिए नीले और सफेद मक्खी के लिए पीले चिपचिपे ट्रैप लगाएं।',
      ],
    },
    relatedSlugs: ['tomato-leaf-curl', 'tomato', 'onion-purple-blotch'],
    faqs: {
      en: [
        { question: 'How can I tell chilli thrips curl from chilli mite curl?', answer: 'Thrips typically curl leaves UPWARD like a boat; mites curl leaves DOWNWARD into an inverted spoon with elongated petioles.' },
      ],
      kn: [
        { question: 'ಮೆಣಸಿನ ಥ್ರಿಪ್ಸ್ ಮತ್ತು ನುಸಿ ಮುದುಡುವಿಕೆಯನ್ನು ಹೇಗೆ ಗುರುತಿಸುವುದು?', answer: 'ಥ್ರಿಪ್ಸ್ ಎಲೆಗಳನ್ನು ದೋಣಿಯಂತೆ ಮೇಲ್ಮುಖವಾಗಿ ಮುದುಡಿಸುತ್ತದೆ; ನುಸಿ ಬಾಧೆಯಲ್ಲಿ ಎಲೆಗಳು ಕೆಳಮುಖವಾಗಿ ಬಾಗುತ್ತವೆ.' },
      ],
      hi: [
        { question: 'मिर्च में थ्रिप्स और माइट्स के मुड़ाव की पहचान कैसे करें?', answer: 'थ्रिप्स में पत्ते नाव की तरह ऊपर की ओर मुड़ते हैं, जबकि माइट्स में पत्ते नीचे की ओर मुड़ जाते हैं।' },
      ],
    },
    references: [
      { title: 'UAS Dharwad — Chilli Pest & Murdia Advisories', url: 'https://uasd.edu' },
      { title: 'ICAR-IIHR Bengaluru', url: 'https://www.iihr.res.in' },
    ],
  },
  {
    slug: 'arecanut-koleroga',
    category: 'disease',
    cropKey: 'Arecanut',
    cropName: { en: 'Arecanut', kn: 'ಅಡಿಕೆ', hi: 'सुपारी' },
    diseaseName: {
      en: 'Arecanut Fruit Rot / Koleroga (Mahali)',
      kn: 'ಅಡಿಕೆ ಕೊಳೆ ರೋಗ (ಮಹಾಲಿ ರೋಗ)',
      hi: 'सुपारी का कोलेरोगा / फल सड़न रोग',
    },
    localNames: 'Adike koleroga • ಅಡಿಕೆ ಕೊಳೆ ರೋಗ • सुपारी कोलेरोगा',
    pathogenOrCause: 'Oomycete: Phytophthora meadii',
    season: 'South-West Monsoon heavy rainfall belts (Malnad, Shivamogga, Dakshina Kannada, Uttara Kannada)',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Spot early nut drop and dark water-soaked rotting at the calyx base in Arecanut Koleroga and review CPCRI pre-monsoon sanitation steps.',
      kn: 'ಮಲೆನಾಡು ಮತ್ತು ಕರಾವಳಿ ಅಡಿಕೆ ತೋಟಗಳಲ್ಲಿ ಕಂಡುಬರುವ ಕೊಳೆ ರೋಗದ ಆರಂಭಿಕ ಲಕ್ಷಣಗಳು, ಕಾಯಿ ಉದುರುವಿಕೆ ಮತ್ತು ಮುಂಗಾರು ಪೂರ್ವ ತಡೆಗಟ್ಟುವಿಕೆ ಬಗ್ಗೆ ಓದಿ.',
      hi: 'भारी मानसूनी बारिश में सुपारी के फल सड़ने (कोलेरोगा) और कच्चे फल गिरने के लक्षण व रोकथाम जानें।',
    },
    symptoms: {
      en: [
        'Water-soaked dark green patches near the calyx (stalk attachment) of green nuts.',
        'Rotting nuts lose luster, develop white fungal mycelium mats in damp air, and drop onto the ground.',
      ],
      kn: [
        'ಹಸಿರು ಅಡಿಕೆ ಕಾಯಿಯ ತೊಟ್ಟಿನ ಬಳಿ ನೀರು ಕುಡಿದಂತಹ ಕಡು ಹಸಿರು ಮಚ್ಚೆ ಕಾಣಿಸುವುದು.',
        'ಕಾಯಿಗಳು ಹೊಳಪು ಕಳೆದುಕೊಂಡು, ಬಿಳಿ ಬೂಷ್ಟು ಬೆಳೆದು ತೋಟದ ನೆಲಕ್ಕೆ ಉದುರುತ್ತವೆ.',
      ],
      hi: [
        'हरी सुपारी के डंठल (कैलिक्स) के पास पानी से भीगे गहरे हरे धब्बे दिखना।',
        'संक्रमित फल चमक खो देते हैं, सफेद फफूंद परत जम जाती है और कच्चे फल जमीन पर गिर जाते हैं।',
      ],
    },
    earlySigns: {
      en: 'First fallen immature nuts under palms 10–15 days after the onset of sustained southwest monsoon rain.',
      kn: 'ಮುಂಗಾರು ಮಳೆ ಆರಂಭವಾದ 10–15 ದಿನಗಳ ನಂತರ ಮರದ ಕೆಳಗೆ ಎಳೆಯ ಅಡಿಕೆ ಕಾಯಿಗಳು ಉದುರಲು ಶುರುವಾಗುವುದು.',
      hi: 'मानसूनी बारिश शुरू होने के 10-15 दिनों बाद पेड़ के नीचे कच्ची सुपारी गिरना।',
    },
    causes: {
      en: 'Phytophthora meadii zoospores splashed by relentless monsoon rain drops and crown-to-crown dripping.',
      kn: 'ನಿರಂತರ ಮುಂಗಾರು ಮಳೆ ಹನಿಗಳು ಮತ್ತು ಗೊನೆಯಿಂದ ಗೊನೆಗೆ ತೊಟ್ಟಿಕ್ಕುವ ನೀರಿನಿಂದ ಶಿಲೀಂಧ್ರ ಹರಡುತ್ತದೆ.',
      hi: 'लगातार भारी बारिश की छींटों और एक गुच्छे से दूसरे पर टपकते पानी से फैलता है।',
    },
    lookalikes: {
      en: 'Button shedding due to nutritional/physiological stress leaves clean unrotted nuts without dark basal water-soaked bands.',
      kn: 'ಪೋಷಕಾಂಶ ಕೊರತೆಯಿಂದ ಉದುರುವ ಕಾಯಿಗಳಲ್ಲಿ ಕಪ್ಪು ಕೊಳೆತ ಮಚ್ಚೆ ಇರುವುದಿಲ್ಲ.',
      hi: 'पोषण कमी से गिरने वाले फलों के डंठल के पास काला गीला सड़न नहीं होता।',
    },
    environmentalFactors: {
      en: 'Continuous heavy rain (>2000 mm monsoon), high humidity, low sunlight hours.',
      kn: 'ಭಾರೀ ಮಳೆ, ಅತಿಯಾದ ತೇವಾಂಶ ಹಾಗೂ ಬಿಸಿಲು ಕಡಿಮೆ ಇರುವ ಮಲೆನಾಡು ವಾತಾವರಣ.',
      hi: 'लगातार भारी बारिश, अत्यधिक नमी और कम धूप।',
    },
    howToPhotograph: {
      en: 'Photograph the fallen nut calyx junction cleanly to check for dark water-soaked bands or white mycelial felt.',
      kn: 'ಉದುರಿದ ಅಡಿಕೆ ಕಾಯಿಯ ತೊಟ್ಟಿನ ಭಾಗವನ್ನು ಸ್ಪಷ್ಟ ಬೆಳಕಿನಲ್ಲಿ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
      hi: 'गिरे हुए फल के डंठल वाले सिरे की साफ रोशनी में नजदीकी तस्वीर लें।',
    },
    whenToContactExpert: {
      en: 'Consult local horticulture officers / CPCRI advisories right before monsoon onset for approved bunch protection schedules.',
      kn: 'ಮುಂಗಾರು ಪೂರ್ವ ಹಾಗೂ ಮಧ್ಯಂತರ ಸಿಂಪಡಣೆ ವೇಳಾಪಟ್ಟಿಗಾಗಿ ಕೃಷಿ/ತೋಟಗಾರಿಕೆ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
      hi: 'मानसून से पहले और बीच में सुरक्षित गुच्छा बचाव प्रबंधन के लिए बागवानी विशेषज्ञ से सलाह लें।',
    },
    preventiveInfo: {
      en: [
        'Collect and destroy all fallen infected nuts and dried diseased bunches out of the garden basin.',
        'Ensure rapid surface drainage in heavy-rainfall gardens.',
        'Follow official CPCRI / KVK pre-monsoon bunch-protection guidance before rains intensify.',
      ],
      kn: [
        'ತೋಟದಲ್ಲಿ ಉದುರಿದ ಎಲ್ಲಾ ಕೊಳೆತ ಕಾಯಿಗಳನ್ನು ಆರಿಸಿ ತೋಟದಿಂದ ದೂರ ಸುಟ್ಟು/ಹೂತು ನಾಶಪಡಿಸಿ.',
        'ತೋಟದಲ್ಲಿ ಮಳೆ ನೀರು ನಿಲ್ಲದಂತೆ ಬಸಿಗಾಲುವೆಗಳನ್ನು ಸ್ವಚ್ಛಗೊಳಿಸಿ.',
        'CPCRI / ಕೃಷಿ ತಜ್ಞರ ಮಾರ್ಗಸೂಚಿಯಂತೆ ಮುಂಗಾರು ಪೂರ್ವ ರಕ್ಷಣಾ ಕ್ರಮ ಅನುಸರಿಸಿ.',
      ],
      hi: [
        'बाग में गिरे हुए सभी संक्रमित फलों को इकट्ठा कर नष्ट करें ताकि रोगाणु न फैलें।',
        'भारी बारिश वाले बागानों में जल निकासी की उचित नालियां साफ रखें।',
        'सीपीसीआरआई (CPCRI) या केवीके की अनुशंसा अनुसार मानसून पूर्व बचाव उपाय करें।',
      ],
    },
    relatedSlugs: ['coconut-bud-rot', 'tomato-late-blight'],
    faqs: {
      en: [
        { question: 'Why should fallen Koleroga nuts never be left under the palm?', answer: 'Infected dropped nuts release millions of spores onto soil splash and rain runoff, increasing next-season inoculum.' },
      ],
      kn: [
        { question: 'ಕೊಳೆ ರೋಗದಿಂದ ಉದುರಿದ ಕಾಯಿಗಳನ್ನು ತೋಟದಲ್ಲಿ ಏಕೆ ಬಿಡಬಾರದು?', answer: 'ಉದುರಿದ ಕಾಯಿಗಳಿಂದ ಲಕ್ಷಾಂತರ ರೋಗ ಬೀಜಾಣುಗಳು ಮಣ್ಣು ಮತ್ತು ನೀರಿನ ಮೂಲಕ ಮತ್ತೆ ಹರಡುತ್ತವೆ.' },
      ],
      hi: [
        { question: 'सड़न से गिरी सुपारी को बाग में क्यों नहीं छोड़ना चाहिए?', answer: 'गिरे हुए संक्रमित फल लाखों नए बीजाणु पैदा करते हैं जो अगले मौसम में रोग बढ़ाते हैं।' },
      ],
    },
    references: [
      { title: 'ICAR — Central Plantation Crops Research Institute (CPCRI Kasaragod)', url: 'https://cpcri.gov.in' },
      { title: 'Keladi Shivappa Nayaka UAHS Shivamogga / Karnataka Horticulture', url: 'https://raitamitra.karnataka.gov.in' },
    ],
  },
  {
    slug: 'coconut-bud-rot',
    category: 'disease',
    cropKey: 'Coconut',
    cropName: { en: 'Coconut', kn: 'ತೆಂಗು', hi: 'नारियल' },
    diseaseName: {
      en: 'Coconut Bud Rot Disease (Phytophthora palmivora)',
      kn: 'ತೆಂಗಿನ ಸುಳಿ ಕೊಳೆ ರೋಗ (Bud Rot)',
      hi: 'नारियल का कली सड़न रोग (Bud Rot)',
    },
    localNames: 'Thengina suli kole • ತೆಂಗಿನ ಸುಳಿ ಕೊಳೆ ರೋಗ • नारियल कली सड़न',
    pathogenOrCause: 'Oomycete: Phytophthora palmivora',
    season: 'Monsoon and high-humidity coastal/interior belts',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Detect Coconut Bud Rot early via yellowing heart-leaf spears and crown sanitation steps guided by ICAR-CPCRI coconut advisories.',
      kn: 'ತೆಂಗಿನ ಮರದ ಮಧ್ಯದ ಸುಳಿ ಎಲೆ ಹಳದಿಯಾಗುವುದು, ದುರ್ವಾಸನೆ ಮತ್ತು ಪ್ರಾಥಮಿಕ ಸುಳಿ ಸ್ವಚ್ಛತಾ ಕ್ರಮಗಳನ್ನು ಕನ್ನಡದಲ್ಲಿ ತಿಳಿಯಿರಿ.',
      hi: 'नारियल की केंद्रीय नई कली (स्पिंडल पत्ती) के पीले पड़ने और कली सड़न की पहचान व बचाव की जानकारी पढ़ें।',
    },
    symptoms: {
      en: [
        'Yellowing and wilting of the central unopened spindle leaf ("heart leaf").',
        'Affected central spear pulls out easily with a foul rotting smell at the base while outer fronds remain green initially.',
      ],
      kn: [
        'ತೆಂಗಿನ ತಲೆಯ ಮಧ್ಯಭಾಗದ ತೆರೆಯದ ಸುಳಿ ಗರಿ ಮೊದಲು ಹಳದಿಯಾಗಿ ಬಾಡುತ್ತದೆ.',
        'ಹೊರಗಿನ ಗರಿಗಳು ಹಸಿರಿದ್ದರೂ ಮಧ್ಯದ ಸುಳಿ ಸುಲಭವಾಗಿ ಕಿತ್ತು ಬಂದು ಕೆಟ್ಟ ವಾಸನೆ ಬರುತ್ತದೆ.',
      ],
      hi: [
        'नारियल के शीर्ष की बीच वाली नई अनखुली पत्ती (हार्ट लीफ) का पीला होकर झुकना।',
        'बाहरी पत्ते हरे होने के बावजूद बीच की कली खींचने पर आसानी से बाहर आ जाती है और बदबू आती है।',
      ],
    },
    earlySigns: {
      en: 'Pale chlorotic discoloration of the newest central spindle leaf before browning/drooping.',
      kn: 'ಮಧ್ಯದ ಹೊಸ ಸುಳಿ ಎಲೆ ಹಸಿರು ಕಳೆದುಕೊಂಡು ತಿಳಿ ಹಳದಿಯಾಗುವುದು.',
      hi: 'केंद्रीय नई पत्ती के आधार पर हल्का पीलापन या मुरझाहट दिखना।',
    },
    causes: {
      en: 'Phytophthora palmivora settling inside moist leaf axils around the growing crown bud during heavy rain.',
      kn: 'ಮಳೆಗಾಲದಲ್ಲಿ ತೆಂಗಿನ ಸುಳಿಯ ತೇವಭರಿತ ಪದರಗಳಲ್ಲಿ ಶಿಲೀಂಧ್ರ ಬೆಳೆಯುತ್ತದೆ.',
      hi: 'बारिश के मौसम में कली के गीले हिस्से में फफूंद रोगाणु पनपते हैं।',
    },
    lookalikes: {
      en: 'Rhinoceros beetle damage causes geometric V-shaped cuts in fronds, whereas Bud Rot leaves slimy base decay in the central spear.',
      kn: 'ಕೊಂಬು ಹುಳು ಕಚ್ಚಿದಾಗ ಗರಿಗಳಲ್ಲಿ V-ಆಕಾರದ ಕತ್ತರಿಸಿದ ಗುರುತು ಕಾಣುತ್ತದೆ; ಸುಳಿ ಕೊಳೆ ರೋಗದಲ್ಲಿ ತಳಭಾಗ ಕೊಳೆಯುತ್ತದೆ.',
      hi: 'गैंडा भृंग पत्तों में V-आकार का कटाव करता है, जबकि कली सड़न में केंद्रीय पत्ती भीतर से सड़ती है।',
    },
    environmentalFactors: {
      en: 'Cool wet monsoon nights, stagnant crown moisture.',
      kn: 'ತಂಪಾದ ಮಳೆಗಾಲ ಮತ್ತು ಸುಳಿಯಲ್ಲಿ ನೀರು ನಿಲ್ಲುವುದು.',
      hi: 'ठंडी मानसूनी रातें और कली के अंदर लगातार नमी रहना।',
    },
    howToPhotograph: {
      en: 'Capture the crown center clearly from elevated perspective or photograph the pulled central spear base in daylight.',
      kn: 'ಮರದ ತಲೆಯ ಮಧ್ಯಭಾಗದ ಬಾಡಿದ ಸುಳಿ ಅಥವಾ ತೆಗೆದ ಸುಳಿಯ ಬುಡದ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
      hi: 'पेड़ के ऊपरी मध्य हिस्से या संक्रमित कली के आधार की स्पष्ट तस्वीर लें।',
    },
    whenToContactExpert: {
      en: 'Urgent palm intervention is needed at the very first yellow spindle sign before the growing point dies permanently.',
      kn: 'ಮಧ್ಯದ ಸುಳಿ ಹಳದಿಯಾದ ತಕ್ಷಣ ತಜ್ಞರಿಂದ ಸುಳಿ ಶುಚಿಗೊಳಿಸುವ ಚಿಕಿತ್ಸೆ ಮಾಡಿಸದಿದ್ದರೆ ಮರ ಸಾಯಬಹುದು.',
      hi: 'पहली कली पीली होते ही विशेषज्ञ को दिखाएं—यदि मुख्य बढ़वार बिंदु सड़ गया तो पेड़ बचाना असंभव हो जाता है।',
    },
    preventiveInfo: {
      en: [
        'Clean dry crown debris safely before monsoon rains so water drains freely.',
        'Monitor neighboring young palms carefully when one tree develops bud rot.',
      ],
      kn: [
        'ಮಳೆಗಾಲದ ಮೊದಲು ತೆಂಗಿನ ತಲೆಯಲ್ಲಿರುವ ಒಣ ಕಸವನ್ನು ಸ್ವಚ್ಛಗೊಳಿಸಿ ನೀರು ನಿಲ್ಲದಂತೆ ಮಾಡಿ.',
        'ಒಂದು ಮರದಲ್ಲಿ ರೋಗ ಕಂಡರೆ ಪಕ್ಕದ ಎಳೆಯ ಮರಗಳನ್ನು ನಿಯಮಿತವಾಗಿ ಪರಿಶೀಲಿಸಿ.',
      ],
      hi: [
        'मानसून से पहले नारियल के शीर्ष से सूखे अवशेष साफ कराएं ताकि पानी न रुके।',
        'एक पेड़ में लक्षण दिखने पर आसपास के युवा पेड़ों की नियमित जांच करें।',
      ],
    },
    relatedSlugs: ['arecanut-koleroga', 'tomato-late-blight'],
    faqs: {
      en: [
        { question: 'Why is early detection vital for Coconut Bud Rot?', answer: 'Coconut palms have only one terminal growing bud; if rot destroys that bud, the palm cannot regenerate new leaves.' },
      ],
      kn: [
        { question: 'ತೆಂಗಿನ ಸುಳಿ ಕೊಳೆ ರೋಗಕ್ಕೆ ತಕ್ಷಣದ ಚಿಕಿತ್ಸೆ ಏಕೆ ಮುಖ್ಯ?', answer: 'ತೆಂಗಿನ ಮರಕ್ಕೆ ಒಂದೇ ಬೆಳವಣಿಗೆಯ ಸುಳಿ ಇರುತ್ತದೆ; ಅದು ಸಂಪೂರ್ಣ ಕೊಳೆತರೆ ಮರ ಉಳಿಯುವುದಿಲ್ಲ.' },
      ],
      hi: [
        { question: 'नारियल कली सड़न में जल्दी पहचान क्यों जरूरी है?', answer: 'नारियल में केवल एक ही मुख्य बढ़वार कली होती है; इसके नष्ट होने पर पेड़ फिर से पत्तियां नहीं निकाल पाता।' },
      ],
    },
    references: [
      { title: 'ICAR-CPCRI Coconut Disease Portal', url: 'https://cpcri.gov.in' },
      { title: 'TNAU Agritech — Coconut Crown Diseases', url: 'https://agritech.tnau.ac.in' },
    ],
  },
  {
    slug: 'onion-purple-blotch',
    category: 'disease',
    cropKey: 'Onion',
    cropName: { en: 'Onion', kn: 'ಈರುಳ್ಳಿ', hi: 'प्याज' },
    diseaseName: {
      en: 'Onion Purple Blotch (Alternaria porri)',
      kn: 'ಈರುಳ್ಳಿ ನೇರಳೆ ಚುಕ್ಕೆ ರೋಗ (Purple Blotch)',
      hi: 'प्याज का बैंगनी धब्बा रोग (Purple Blotch)',
    },
    localNames: 'Onion Purple Blotch • ಈರುಳ್ಳಿ ನೇರಳೆ ಚುಕ್ಕೆ • प्याज बैंगनी धब्बा',
    pathogenOrCause: 'Fungus: Alternaria porri (frequently follows Thrips feeding)',
    season: 'Kharif and late-Rabi onion belts (Gadag, Dharwad, Chitradurga, Nashik)',
    reviewStatus: 'Community Extension Reference — Agricultural Desk',
    isDraft: false,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20',
    metaDescription: {
      en: 'Spot elliptical purple-centered rings on tubular onion leaves, understand how thrips trigger lesions, and apply DOGR field hygiene practices.',
      kn: 'ಈರುಳ್ಳಿ ಪೈರಿನಲ್ಲಿ ನೇರಳೆ ಬಣ್ಣದ ಚುಕ್ಕೆ ರೋಗ (Purple Blotch), ಥ್ರಿಪ್ಸ್ ಕೀಟಕ್ಕೂ ಇದಕ್ಕೂ ಇರುವ ಸಂಬಂಧ ಹಾಗೂ ತಡೆಗಟ್ಟುವ ಕ್ರಮಗಳನ್ನು ಓದಿ.',
      hi: 'प्याज की पत्तियों पर बैंगनी धब्बों (पर्पल ब्लॉच) की पहचान, थ्रिप्स से इसका जुड़ाव और खेत प्रबंधन की जानकारी पढ़ें।',
    },
    symptoms: {
      en: [
        'Small sunken whitish spots enlarging into oval purplish-brown lesions with yellow zones at both ends.',
        'Leaves weaken at the lesion band and snap or die back from the tip downward.',
      ],
      kn: [
        'ಎಲೆಗಳ ಮೇಲೆ ಸಣ್ಣ ಬಿಳಿ ಚುಕ್ಕೆಗಳಾಗಿ ಪ್ರಾರಂಭವಾಗಿ ಎರಡು ತುದಿಗಳಲ್ಲಿ ಹಳದಿ ಗಡಿ ಇರುವ ನೇರಳೆ-ಕಂದು ಉದ್ದ ಚುಕ್ಕೆಗಳಾಗುತ್ತವೆ.',
        'ಚುಕ್ಕೆ ಬಂದ ಭಾಗದಲ್ಲಿ ಎಲೆಗಳು ದುರ್ಬಲವಾಗಿ ಮುರಿದು ಬೀಳುತ್ತವೆ.',
      ],
      hi: [
        'पत्ती पर छोटे सफेद धब्बों से शुरू होकर किनारों पर पीलेपन वाले अंडाकार बैंगनी-भूरे धब्बे बनना।',
        'धब्बे वाले हिस्से से पत्तियां कमजोर होकर ऊपर से मुड़ या टूट जाती हैं।',
      ],
    },
    earlySigns: {
      en: 'Silvery thrips rasp marks followed by sunken watery oval flecks in warm humid fields.',
      kn: 'ಥ್ರಿಪ್ಸ್ ಕೀಟದ ಬೆಳ್ಳಿ ಗೀರುಗಳ ನಂತರ ತೇವಾಂಶದಲ್ಲಿ ಸಣ್ಣ ಉದ್ದನೆಯ ಚುಕ್ಕೆಗಳು ಕಾಣಿಸುವುದು.',
      hi: 'थ्रिप्स के चांदी जैसे निशानों के बाद नमी में धंसे हुए छोटे धब्बे दिखना।',
    },
    causes: {
      en: 'Alternaria porri enters cleanly through onion thrips feeding wounds under warm humid air.',
      kn: 'ಬೆಚ್ಚಗಿನ ಆರ್ದ್ರ ಹವಾಮಾನದಲ್ಲಿ ಥ್ರಿಪ್ಸ್ ಮಾಡಿದ ಗಾಯಗಳ ಮೂಲಕ ಶಿಲೀಂಧ್ರ ಎಲೆಯೊಳಗೆ ಸುಲಭವಾಗಿ ಪ್ರವೇಶಿಸುತ್ತದೆ.',
      hi: 'थ्रिप्स द्वारा पत्तियों पर बनाए गए घावों से गरम-नम मौसम में यह कवक आसानी से प्रवेश करता है।',
    },
    lookalikes: {
      en: 'Stemphylium blight produces smaller dull gray-tan lesions predominantly on the sun-exposed side without strong purple borders.',
      kn: 'ಸ್ಟೆಂಫಿಲಿಯಮ್ ಬ್ಲೈಟ್‌ನಲ್ಲಿ ನೇರಳೆ ಬಣ್ಣಕ್ಕಿಂತ ಬೂದು-ಕಂದು ಮಚ್ಚೆಗಳು ಹೆಚ್ಚಾಗಿರುತ್ತವೆ.',
      hi: 'स्टेम्फिलियम झुलसा में चमकीले बैंगनी किनारों के बजाय हल्के धूसर-भूरे धब्बे बनते हैं।',
    },
    environmentalFactors: {
      en: 'Temperatures 21–30°C with >80% relative humidity and heavy morning dew.',
      kn: '21–30°C ತಾಪಮಾನ, ಶೇ.80ಕ್ಕೂ ಹೆಚ್ಚು ತೇವಾಂಶ ಮತ್ತು ಮುಂಜಾನೆಯ ಮಂಜು.',
      hi: '21–30°C तापमान, 80% से अधिक नमी और सुबह की भारी ओस।',
    },
    howToPhotograph: {
      en: 'Hold one affected onion tubular leaf against neutral soil or cloth so purple center and yellow halo show crisply.',
      kn: 'ನೇರಳೆ ಚುಕ್ಕೆ ಮತ್ತು ಹಳದಿ ಅಂಚು ಕಾಣುವಂತೆ ಈರುಳ್ಳಿಯ ಒಂದು ಎಲೆಯನ್ನು ಹತ್ತಿರದಿಂದ ಫೋಟೋ ತೆಗೆಯಿರಿ.',
      hi: 'बैंगनी धब्बे और पीले घेरे वाली प्याज की पत्ती को साफ पृष्ठभूमि के सामने रखकर फोटो लें।',
    },
    whenToContactExpert: {
      en: 'Consult an agronomist early when both thrips and purple spots co-occur before bulb bulking.',
      kn: 'ಗಡ್ಡೆ ಕಟ್ಟುವ ಮೊದಲು ಥ್ರಿಪ್ಸ್ ಮತ್ತು ನೇರಳೆ ಚುಕ್ಕೆ ಎರಡೂ ಕಂಡರೆ ಕೃಷಿ ತಜ್ಞರ ಸಲಹೆ ಪಡೆಯಿರಿ.',
      hi: 'कंद बनने से पहले ही थ्रिप्स और बैंगनी धब्बे साथ दिखें तो तुरंत विशेषज्ञ से परामर्श लें।',
    },
    preventiveInfo: {
      en: [
        'Use raised beds with good drainage in Kharif onions to avoid root waterlogging.',
        'Monitor thrips counts early; reducing thrips injury sharply slows purple blotch entry.',
        'Rotate away from onion/garlic with cereals or pulses.',
      ],
      kn: [
        'ಮುಂಗಾರು ಈರುಳ್ಳಿಯನ್ನು ಏರು ಮಡಿಗಳಲ್ಲಿ (Raised beds) ಬೆಳೆದು ನೀರು ನಿಲ್ಲದಂತೆ ನೋಡಿಕೊಳ್ಳಿ.',
        'ಆರಂಭದಲ್ಲೇ ಥ್ರಿಪ್ಸ್ ಕೀಟ ನಿಯಂತ್ರಣ ಮಾಡುವುದರಿಂದ ನೇರಳೆ ಚುಕ್ಕೆ ಪ್ರವೇಶ ತಡೆಯಬಹುದು.',
        'ಈರುಳ್ಳಿ-ಬೆಳ್ಳುಳ್ಳಿ ಬಿಟ್ಟು ಧಾನ್ಯ ಅಥವಾ ದ್ವಿದಳ ಧಾನ್ಯಗಳೊಂದಿಗೆ ಬೆಳೆ ಪರಿವರ್ತನೆ ಮಾಡಿ.',
      ],
      hi: [
        'खरीफ प्याज को उठी हुई मेड़ों (Raised beds) पर उगाएं ताकि जलभराव न हो।',
        'थ्रिप्स की शुरुआती रोकथाम करने से बैंगनी धब्बों का संक्रमण काफी कम हो जाता है।',
        'लहसुन/प्याज से हटकर अनाज या दलहन फसलों से फसल चक्र अपनाएं।',
      ],
    },
    relatedSlugs: ['chilli-leaf-curl', 'tomato-early-blight'],
    faqs: {
      en: [
        { question: 'Why does managing onion thrips matter for Purple Blotch?', answer: 'ICAR-DOGR notes feeding wounds from onion thrips create direct entry points for Alternaria porri spores.' },
      ],
      kn: [
        { question: 'ನೇರಳೆ ಚುಕ್ಕೆ ತಡೆಯಲು ಈರುಳ್ಳಿ ಥ್ರಿಪ್ಸ್ ನಿಯಂತ್ರಣ ಏಕೆ ಮುಖ್ಯ?', answer: 'ಥ್ರಿಪ್ಸ್ ಕೀಟ ಮಾಡುವ ಸಣ್ಣ ಗಾಯಗಳ ಮೂಲಕವೇ ಶಿಲೀಂಧ್ರ ಎಲೆಯ ಒಳಗೆ ಸುಲಭವಾಗಿ ಪ್ರವೇಶಿಸುತ್ತದೆ.' },
      ],
      hi: [
        { question: 'पर्पल ब्लॉच से बचने के लिए थ्रिप्स नियंत्रण क्यों आवश्यक है?', answer: 'थ्रिप्स पत्तियों को खुरच कर घाव बनाते हैं, जिससे बैंगनी धब्बा कवक को अंदर घुसने का सीधा रास्ता मिलता है।' },
      ],
    },
    references: [
      { title: 'ICAR — Directorate of Onion and Garlic Research (DOGR Pune)', url: 'https://dogr.icar.gov.in' },
      { title: 'UAS Dharwad Onion Crop Advisories', url: 'https://uasd.edu' },
    ],
  },
];

export function findCropArticleBySlug(slug) {
  const clean = String(slug || '').trim().toLowerCase();
  return CROP_LIBRARY_ARTICLES.find((a) => a.slug === clean && !a.isDraft) || null;
}

export function getPublishedCropLibraryArticles() {
  return CROP_LIBRARY_ARTICLES.filter((a) => !a.isDraft);
}
