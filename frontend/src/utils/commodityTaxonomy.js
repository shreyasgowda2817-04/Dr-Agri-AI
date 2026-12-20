export const AGRICULTURAL_CATEGORIES = [
  'Cereals',
  'Vegetables',
  'Fruits',
  'Pulses',
  'Spices',
  'Flowers',
  'Oilseeds',
  'Commercial Crops',
  'Other Crops',
];

export const CROP_TRANSLATIONS = {
  tomato: { kn: 'ಟೊಮೆಟೊ', hi: 'टमाटर', category: 'Vegetables', aliases: ['tamatar', 'tamoto', 'tameta', 'tomatoes'] },
  onion: { kn: 'ಈರುಳ್ಳಿ', hi: 'प्याज', category: 'Vegetables', aliases: ['pyaz', 'pyaaz', 'kanda', 'eerulli', 'irulli', 'ulli', 'vengayam', 'onions'] },
  potato: { kn: 'ಆಲೂಗಡ್ಡೆ', hi: 'आलू', category: 'Vegetables', aliases: ['aloo', 'aalu', 'alu', 'batata', 'batate', 'alugadde', 'potatoes', 'urulai'] },
  ragi: { kn: 'ರಾಗಿ', hi: 'रागी', category: 'Cereals', aliases: ['finger millet', 'nachni', 'mandua', 'raagi', 'kezhvaragu'] },
  paddy: { kn: 'ಭತ್ತ', hi: 'धान', category: 'Cereals', aliases: ['rice', 'dhan', 'dhaan', 'bhatta', 'batta', 'nellu'] },
  rice: { kn: 'ಅಕ್ಕಿ', hi: 'चावल', category: 'Cereals', aliases: ['paddy', 'chawal', 'akki'] },
  wheat: { kn: 'ಗೋಧಿ', hi: 'गेहूं', category: 'Cereals', aliases: ['gehu', 'gehun', 'godhi', 'godhumai'] },
  maize: { kn: 'ಮೆಕ್ಕೆಜೋಳ', hi: 'मक्का', category: 'Cereals', aliases: ['corn', 'sweet corn', 'makka', 'makkai', 'bhutta', 'mekkejola', 'jola'] },
  jowar: { kn: 'ಜೋಳ', hi: 'ज्वार', category: 'Cereals', aliases: ['sorghum', 'jola', 'cholam'] },
  bajra: { kn: 'ಸಜ್ಜೆ', hi: 'बाजरा', category: 'Cereals', aliases: ['pearl millet', 'sajje', 'cumbu', 'kambu'] },
  foxtail: { kn: 'ನವಣೆ', hi: 'कंगनी', category: 'Cereals', aliases: ['foxtail millet', 'navane', 'kangni', 'thinai'] },
  arecanut: { kn: 'ಅಡಿಕೆ', hi: 'सुपारी', category: 'Commercial Crops', aliases: ['areca', 'supari', 'betelnut', 'adike', 'adake', 'paak'] },
  coconut: { kn: 'ತೆಂಗು', hi: 'नारियल', category: 'Fruits', aliases: ['copra', 'nariyal', 'tengu', 'thengu', 'elaneer', 'tender coconut', 'ತೆಂಗಿನಕಾಯಿ', 'ಎಳನೀರು'] },
  groundnut: { kn: 'ಕಡಲೆಕಾಯಿ', hi: 'मूंगफली', category: 'Oilseeds', aliases: ['peanut', 'peanuts', 'moongfali', 'mungfali', 'shengdana', 'kadalekai', 'shenga', 'ಶೇಂಗಾ'] },
  soyabean: { kn: 'ಸೋಯಾಬೀನ್', hi: 'सोयाबीन', category: 'Oilseeds', aliases: ['soybean', 'soya'] },
  sunflower: { kn: 'ಸೂರ್ಯಕಾಂತಿ', hi: 'सूरजमुखी', category: 'Oilseeds', aliases: ['surajmukhi', 'suryakanti'] },
  cotton: { kn: 'ಹತ್ತಿ', hi: 'कपास', category: 'Commercial Crops', aliases: ['kapas', 'kappas', 'hatti'] },
  sugarcane: { kn: 'ಕಬ್ಬು', hi: 'गन्ना', category: 'Commercial Crops', aliases: ['ganna', 'kabbu', 'jaggery', 'gur', 'bella', 'gud', 'ಬೆಲ್ಲ', 'गुड़'] },
  coffee: { kn: 'ಕಾಫಿ', hi: 'कॉफी', category: 'Commercial Crops', aliases: ['kaapi', 'kafi', 'arabica', 'robusta'] },
  tur: { kn: 'ತೊಗರಿ', hi: 'अरहर', category: 'Pulses', aliases: ['arhar', 'red gram', 'toor', 'tuvar', 'togari', 'thogari', 'ತೊಗರಿಬೇಳೆ', 'तूर'] },
  'bengal gram': { kn: 'ಕಡಲೆ', hi: 'चना', category: 'Pulses', aliases: ['chana', 'channa', 'gram', 'chickpea', 'kadale'] },
  'green gram': { kn: 'ಹೆಸರುಕಾಳು', hi: 'मूंग', category: 'Pulses', aliases: ['moong', 'mung', 'hesaru', 'hesarukalu'] },
  'black gram': { kn: 'ಉದ್ದಿನಕಾಳು', hi: 'उड़द', category: 'Pulses', aliases: ['urad', 'urd', 'uddina', 'uddu'] },
  'horse gram': { kn: 'ಹುರುಳಿ', hi: 'कुलथी', category: 'Pulses', aliases: ['kulthi', 'huruli', 'hurali'] },
  chilli: { kn: 'ಮೆಣಸಿನಕಾಯಿ', hi: 'मिर्च', category: 'Spices', aliases: ['chili', 'chilly', 'dry chillies', 'green chilli', 'mirch', 'mirchi', 'menasinkayi', 'byadgi'] },
  turmeric: { kn: 'ಅರಿಶಿನ', hi: 'हल्दी', category: 'Spices', aliases: ['haldi', 'arishina', 'arisina', 'manjal'] },
  ginger: { kn: 'ಶುಂಠಿ', hi: 'अदरक', category: 'Spices', aliases: ['adrak', 'sonth', 'shunti', 'allam'] },
  garlic: { kn: 'ಬೆಳ್ಳುಳ್ಳಿ', hi: 'लहसुन', category: 'Spices', aliases: ['lahsun', 'lasun', 'bellulli'] },
  coriander: { kn: 'ಕೊತ್ತಂಬರಿ', hi: 'धनिया', category: 'Spices', aliases: ['dhaniya', 'kothmir', 'kothambari', 'kottambari'] },
  pepper: { kn: 'ಕಾಳುಮೆಣಸು', hi: 'काली मिर्च', category: 'Spices', aliases: ['black pepper', 'kali mirch', 'kalumenasu'] },
  mango: { kn: 'ಮಾವಿನಹಣ್ಣು', hi: 'आम', category: 'Fruits', aliases: ['ಮಾವು', 'aam', 'mavina', 'mavu', 'alphonso', 'totapuri', 'mangoes'] },
  banana: { kn: 'ಬಾಳೆಹಣ್ಣು', hi: 'केला', category: 'Fruits', aliases: ['kela', 'balehannu', 'bale', 'yelakki', 'elakki', 'nendra', 'bananas'] },
  pomegranate: { kn: 'ದಾಳಿಂಬೆ', hi: 'अनार', category: 'Fruits', aliases: ['anar', 'dalimbe', 'daalimbe'] },
  grapes: { kn: 'ದ್ರಾಕ್ಷಿ', hi: 'अंगूर', category: 'Fruits', aliases: ['angoor', 'drakshi'] },
  papaya: { kn: 'ಪಪ್ಪಾಯಿ', hi: 'पपीता', category: 'Fruits', aliases: ['papita', 'pappayi'] },
  apple: { kn: 'ಸೇಬು', hi: 'सेब', category: 'Fruits', aliases: ['seb', 'sebu', 'apples'] },
  orange: { kn: 'ಕಿತ್ತಳೆ', hi: 'संतरा', category: 'Fruits', aliases: ['santra', 'kittale', 'oranges'] },
  mousambi: { kn: 'ಮೂಸಂಬಿ', hi: 'मौसंबी', category: 'Fruits', aliases: ['sweet lime', 'mosambi', 'moosambi'] },
  sapota: { kn: 'ಸಪೋಟ', hi: 'चीकू', category: 'Fruits', aliases: ['chikoo', 'chiku', 'chikoos', 'ಚಿಕ್ಕು'] },
  seetapal: { kn: 'ಸೀತಾಫಲ', hi: 'सीताफल', category: 'Fruits', aliases: ['custard apple', 'sitaphal', 'seetaphal', 'sharifa'] },
  borehannu: { kn: 'ಬೋರೆಹಣ್ಣು', hi: 'बेर', category: 'Fruits', aliases: ['ber', 'jujube', 'zizyphus'] },
  'water melon': { kn: 'ತರ್ಬೂಜ', hi: 'तरबूज', category: 'Fruits', aliases: ['watermelon', 'tarbooz', 'kallangadi', 'ಕಲ್ಲಂಗಡಿ'] },
  karbuja: { kn: 'ಕರಬೂಜ', hi: 'खरबूजा', category: 'Fruits', aliases: ['muskmelon', 'musk melon', 'kharbuja', 'kharbooja'] },
  brinjal: { kn: 'ಬದನೆಕಾಯಿ', hi: 'बैंगन', category: 'Vegetables', aliases: ['eggplant', 'aubergine', 'baingan', 'badanekai', 'vankaya'] },
  'ladies finger': { kn: 'ಬೆಂಡೆಕಾಯಿ', hi: 'भिंडी', category: 'Vegetables', aliases: ['okra', 'bhindi', 'bhendi', 'lady finger', 'bendekai', 'bendekaayi'] },
  'bottle gourd': { kn: 'ಸೋರೆಕಾಯಿ', hi: 'लौकी', category: 'Vegetables', aliases: ['lauki', 'ghiya', 'dudhi', 'sorekayi'] },
  'bitter gourd': { kn: 'ಹಾಗಲಕಾಯಿ', hi: 'करेला', category: 'Vegetables', aliases: ['karela', 'hagalkai', 'hagalakayi'] },
  ridgeguard: { kn: 'ಹೀರೆಕಾಯಿ', hi: 'तोरई', category: 'Vegetables', aliases: ['tori', 'turai', 'heerekayi', 'ridge gourd'] },
  snakeguard: { kn: 'ಪಡವಲಕಾಯಿ', hi: 'चिचिंडा', category: 'Vegetables', aliases: ['padavalakai', 'chichinda', 'snake gourd'] },
  pumpkin: { kn: 'ಕುಂಬಳಕಾಯಿ', hi: 'कद्दू', category: 'Vegetables', aliases: ['kaddu', 'kumda', 'kumbalakai', 'sweet pumpkin'] },
  ashgourd: { kn: 'ಬೂದುಕುಂಬಳಕಾಯಿ', hi: 'पेठा', category: 'Vegetables', aliases: ['petha', 'boodugumbala', 'ash gourd'] },
  drumstick: { kn: 'ನುಗ್ಗೆಕಾಯಿ', hi: 'सहजन', category: 'Vegetables', aliases: ['moringa', 'sahjan', 'nuggekai'] },
  cabbage: { kn: 'ಎಲೆಕೋಸು', hi: 'पत्ता गोभी', category: 'Vegetables', aliases: ['patta gobhi', 'band gobhi', 'elekosu'] },
  cauliflower: { kn: 'ಹೂಕೋಸು', hi: 'फूलगोभी', category: 'Vegetables', aliases: ['phool gobhi', 'gobi', 'hookosu'] },
  beans: { kn: 'ಬೀನ್ಸ್', hi: 'फलियां', category: 'Vegetables', aliases: ['french beans', 'cluster beans', 'avare', 'sem'] },
  carrot: { kn: 'ಕ್ಯಾರೆಟ್', hi: 'गाजर', category: 'Vegetables', aliases: ['gajar', 'gajjari', 'carrots'] },
  beetroot: { kn: 'ಬೀಟ್‌ರೂಟ್', hi: 'चुकंदर', category: 'Vegetables', aliases: ['chukandar'] },
  raddish: { kn: 'ಮೂಲಂಗಿ', hi: 'मूली', category: 'Vegetables', aliases: ['radish', 'mooli', 'moolangi'] },
  rose: { kn: 'ಗುಲಾಬಿ', hi: 'गुलाब', category: 'Flowers', aliases: ['gulab', 'gulabi'] },
  jasmine: { kn: 'ಮಲ್ಲಿಗೆ', hi: 'चमेली', category: 'Flowers', aliases: ['mallige', 'kakada', 'chameli', 'mogra'] },
  marigold: { kn: 'ಚೆಂಡು ಹೂ', hi: 'गेंदा', category: 'Flowers', aliases: ['genda', 'chendu'] },
  chrysanthemum: { kn: 'ಸೇವಂತಿಗೆ', hi: 'गुलदाउदी', category: 'Flowers', aliases: ['shevanti', 'sevanthige'] },
};

const CATEGORY_RULES = [
  ['Flowers', ['rose', 'jasmine', 'marigold', 'chrysanthemum', 'lily', 'gerbera', 'carnation', 'lotus', 'tuberose', 'kakada', 'mallige', 'flower']],
  ['Spices', ['chilli', 'chillies', 'turmeric', 'ginger', 'garlic', 'coriander', 'cumin', 'jeera', 'pepper', 'cardamom', 'cloves', 'tamarind', 'fenugreek', 'fennel', 'ajwain', 'nutmeg']],
  ['Pulses', ['tur', 'arhar', 'red gram', 'green gram', 'moong', 'black gram', 'urad', 'bengal gram', 'chana', 'alasande', 'cowpea', 'avare', 'gram', 'lentil', 'masur', 'horse gram', 'peas', 'dal']],
  ['Cereals', ['paddy', 'rice', 'wheat', 'maize', 'ragi', 'jowar', 'bajra', 'barley', 'oats', 'sorghum', 'millet', 'foxtail', 'navane', 'kodo']],
  ['Oilseeds', ['groundnut', 'ground nut', 'soybean', 'soyabean', 'sunflower', 'sesame', 'sesamum', 'gingelly', 'castor', 'linseed', 'mustard', 'safflower', 'niger', 'copra']],
  ['Fruits', ['mango', 'banana', 'apple', 'orange', 'grapes', 'pomegranate', 'papaya', 'guava', 'sapota', 'chikoo', 'borehannu', 'watermelon', 'muskmelon', 'karbuja', 'pineapple', 'coconut', 'lemon', 'lime', 'custard apple', 'seetapal', 'jackfruit', 'pear', 'plum', 'litchi', 'mosambi', 'mousambi']],
  ['Vegetables', ['tomato', 'onion', 'potato', 'brinjal', 'cabbage', 'cauliflower', 'okra', 'bhindi', 'ladies finger', 'beans', 'carrot', 'radish', 'raddish', 'pumpkin', 'cucumber', 'cucumbar', 'gourd', 'ridgeguard', 'snakeguard', 'drumstick', 'capsicum', 'spinach', 'beetroot', 'sweet potato', 'tapioca', 'elephant yam', 'pea']],
  ['Commercial Crops', ['arecanut', 'cotton', 'sugarcane', 'coffee', 'tea', 'rubber', 'tobacco', 'jute', 'cashew', 'cocoa', 'betel']],
];

const NLP_STOPWORDS = new Set([
  'what', 'whats', 'is', 'the', 'of', 'for', 'in', 'at', 'to', 'on', 'show', 'me',
  'find', 'get', 'check', 'search', 'tell', 'price', 'prices', 'rate', 'rates',
  'cost', 'market', 'mandi', 'apmc', 'today', 'live', 'current', 'latest', 'crop',
  'commodity', 'ka', 'ki', 'ke', 'se', 'me', 'bhav', 'daam', 'batao', 'dikhao',
  'bele', 'dhara', 'torisu', 'ಬೆಲೆ', 'ದರ', 'ತೋರಿಸು', 'भाव', 'दाम', 'रेट', 'बताओ', 'मंडी',
]);

function levenshteinDistance(a, b) {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  if (al === 0) return bl;
  if (bl === 0) return al;
  const dp = Array.from({ length: al + 1 }, () => new Array(bl + 1).fill(0));
  for (let i = 0; i <= al; i += 1) dp[i][0] = i;
  for (let j = 0; j <= bl; j += 1) dp[0][j] = j;
  for (let i = 1; i <= al; i += 1) {
    for (let j = 1; j <= bl; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[al][bl];
}

function singularizeWord(w) {
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('oes') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('es') && w.length > 4 && !w.endsWith('ses')) return w.slice(0, -1);
  if (w.endsWith('s') && w.length > 4 && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function parseNlpCommodityQuery(rawQuery) {
  const original = String(rawQuery || '').trim().toLowerCase();
  if (!original) return { normalized: '', tokens: [] };

  const cleaned = original.replace(/[?!.,;:'"/()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim();
  const rawWords = cleaned.split(' ').filter(Boolean);
  const meaningful = rawWords.filter((w) => !NLP_STOPWORDS.has(w));
  const activeWords = meaningful.length > 0 ? meaningful : rawWords;
  const normalized = activeWords.join(' ').trim();
  const tokenSet = new Set([normalized]);

  activeWords.forEach((w) => {
    tokenSet.add(w);
    tokenSet.add(singularizeWord(w));
  });

  return { normalized, tokens: Array.from(tokenSet).filter(Boolean) };
}

export function classifyCommodityCategory(commodityName, catalogMap = null) {
  const clean = String(commodityName || '').trim();
  if (!clean) return 'Other Crops';
  if (catalogMap && catalogMap[clean]) return catalogMap[clean];
  const low = clean.toLowerCase();
  const exact = CROP_TRANSLATIONS[low];
  if (exact?.category) return exact.category;
  for (const [cat, keywords] of CATEGORY_RULES) {
    if (keywords.some((kw) => low.includes(kw))) return cat;
  }
  return 'Other Crops';
}

export function scoreNlpCommodityMatch(commodityName, rawQuery, catalogMap = null) {
  const { normalized, tokens } = parseNlpCommodityQuery(rawQuery);
  if (!normalized) return 100;

  const clean = String(commodityName || '').trim().toLowerCase();
  if (!clean) return 0;

  // 1. Direct string & token matching against genuine commodity name
  if (clean === normalized) return 100;
  if (clean.startsWith(normalized)) return 95;
  if (clean.includes(normalized)) return 90;

  const cropWords = clean
    .replace(/[()/-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  // 2. Multilingual & regional synonym expansion
  for (const [canonical, meta] of Object.entries(CROP_TRANSLATIONS)) {
    const terms = [canonical, meta.kn, meta.hi, ...(meta.aliases || [])]
      .filter(Boolean)
      .map((s) => s.toLowerCase());
    const cropMatchesEntry = clean === canonical || clean.includes(canonical) || terms.some((t) => clean === t || (t.length >= 4 && clean.includes(t)));
    if (!cropMatchesEntry) continue;

    for (const term of terms) {
      if (normalized === term || tokens.includes(term)) return 88;
      if (term.includes(normalized) && normalized.length >= 3) return 80;
    }
    // Fuzzy check on ASCII alias terms (e.g. "tamatar" -> "tamatr", "bhindi" -> "bhendi")
    for (const tok of tokens) {
      if (tok.length < 4) continue;
      for (const term of terms) {
        if (term.length < 4 || !/^[\u0020-\u007e]+$/.test(term)) continue;
        const maxDist = Math.min(term.length, tok.length) >= 8 ? 2 : 1;
        if (Math.abs(term.length - tok.length) <= maxDist && levenshteinDistance(term, tok) <= maxDist) {
          return 72;
        }
      }
    }
  }

  // 3. Natural language category match (e.g. "show vegetable prices" or "flowers")
  const cat = classifyCommodityCategory(commodityName, catalogMap).toLowerCase();
  if (tokens.some((tok) => tok.length >= 4 && (cat.includes(tok) || tok.includes(cat.split(' ')[0])))) {
    return 75;
  }

  // 4. Token prefix / fuzzy typo tolerance directly against commodity words ("tomtao" -> Tomato, "onoin" -> Onion)
  for (const tok of tokens) {
    if (tok.length < 3) continue;
    for (const cw of cropWords) {
      if (cw === tok) return 86;
      if (cw.startsWith(tok) || tok.startsWith(cw)) return 78;
      if (tok.length >= 4 && cw.length >= 4) {
        const maxDist = Math.min(cw.length, tok.length) >= 8 ? 2 : 1;
        if (Math.abs(cw.length - tok.length) <= maxDist && levenshteinDistance(cw, tok) <= maxDist) {
          return 68;
        }
      }
    }
  }

  return 0;
}

export function searchAndRankCommodities(list, query, catalogMap = null) {
  if (!Array.isArray(list)) return [];
  const q = String(query || '').trim();
  if (!q) return list;

  const scored = [];
  for (const item of list) {
    const s = scoreNlpCommodityMatch(item, q, catalogMap);
    if (s > 0) {
      scored.push({ item, score: s });
    }
  }
  const hasHighConfidenceMatch = scored.some((entry) => entry.score >= 85);
  const filtered = hasHighConfidenceMatch
    ? scored.filter((entry) => entry.score >= 75)
    : scored;
  filtered.sort((a, b) => b.score - a.score || String(a.item).localeCompare(String(b.item)));
  return filtered.map((entry) => entry.item);
}

export function matchesMultilingualCommoditySearch(commodityName, query) {
  return scoreNlpCommodityMatch(commodityName, query) > 0;
}

export function getLocalizedCropDisplay(commodityName, lang = 'en') {
  const clean = String(commodityName || '').trim();
  if (!clean) return '';
  const code = String(lang || 'en').slice(0, 2).toLowerCase();
  if (code !== 'kn' && code !== 'hi') return clean;
  const low = clean.toLowerCase();
  const direct = CROP_TRANSLATIONS[low];
  if (direct?.[code]) return `${clean} (${direct[code]})`;
  for (const [canonical, meta] of Object.entries(CROP_TRANSLATIONS)) {
    if (low.includes(canonical) && meta?.[code]) {
      return `${clean} (${meta[code]})`;
    }
  }
  return clean;
}
