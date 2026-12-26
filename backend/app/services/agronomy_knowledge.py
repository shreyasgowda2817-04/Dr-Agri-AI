"""
Dr Agri AI - Advanced Autonomous Agronomy Knowledge Engine
Provides intelligent, multi-turn, multi-lingual agronomy consultation when external LLMs
(Gemini API) are unreachable, unauthenticated, rate-limited, or awaiting user key setup.
"""

import re
import unicodedata
from datetime import datetime, timezone
from typing import Optional, Dict, Any, List

from app.services.crop_catalog import CROP_MULTILINGUAL_ALIASES

CROP_DATABASE = {
    "tomato": {
        "name": "Tomato",
        "synonyms": ["tomato", "tomatoes", "tamatar", "ಟೊಮೆಟೊ", "टमाटर", "టమోటా", "தக்காளி"],
        "stages": {
            "seedling": {
                "name": "Seedling / Nursery Stage",
                "fertilizer": "Apply 19:19:19 (3 g/L) root drench or 12:61:0 (Mono Ammonium Phosphate) @ 3 g/L for root initiation. Drench with Trichoderma viride to prevent damping off.",
                "action": "Ensure soil in nursery trays is moist but not saturated. Provide 50% shade netting.",
                "warning": "Do not apply heavy granular fertilizer directly touching tender young stems."
            },
            "vegetative": {
                "name": "Vegetative Growth Stage",
                "fertilizer": "Apply basal DAP (50 kg/acre) + MOP (25 kg/acre). Foliar spray NPK 19:19:19 @ 4-5 g/L every 10 days with Micronutrient mixture (Zinc, Iron, Manganese) @ 1.5 g/L.",
                "action": "Stake plants with bamboo stakes or trellis wires to keep foliage off moist soil. Prune lower sucker leaves.",
                "warning": "Excessive nitrogen at this stage can delay flowering and make plants susceptible to early blight."
            },
            "flowering": {
                "name": "Flowering Stage",
                "fertilizer": "Reduce nitrogen to prevent flower drop. Spray NPK 13:0:45 (Potassium Nitrate) @ 4 g/L or 0:52:34 (MKP) @ 4 g/L every 10-12 days. Spray Soluble Boron (20%) @ 1 g/L + Chelated Calcium @ 1 g/L at peak bloom to prevent blossom drop and blossom end rot.",
                "action": "Maintain uniform soil moisture. Avoid alternate drought and excessive flooding. Tap trellis wires gently to aid self-pollination.",
                "warning": "Never apply high-nitrogen fertilizers (like pure Urea) during bloom; excess nitrogen causes flower abortion and poor fruit set."
            },
            "fruiting": {
                "name": "Fruiting & Harvesting Stage",
                "fertilizer": "Apply Sulphate of Potash (SOP 0:0:50) @ 5 g/L or fertigate 3 kg/acre every 4 days. Spray Calcium Nitrate @ 2 g/L to enhance fruit wall thickness and shelf life.",
                "action": "Harvest mature green or breaker-stage fruits early morning. Scout underside of leaves for fruit borer larvae.",
                "warning": "Irregular irrigation during fruiting causes radial and concentric fruit cracking."
            }
        },
        "common_diseases": {
            "blight": {
                "name": "Tomato Early/Late Blight (Alternaria / Phytophthora)",
                "symptoms": "Dark brown concentric rings on lower leaves, spreading to stems and fruit.",
                "action": [
                    "Prune affected lower leaves immediately to stop spore splash.",
                    "Spray Mancozeb 75% WP (2 g/L) or Copper Oxychloride 50% WP (2.5 g/L).",
                    "For organic control, apply cold-pressed Neem Oil (3 ml/L) + Trichoderma viride."
                ],
                "warning": "Avoid overhead watering; wet foliage accelerates spore germination.",
                "next_step": "Monitor new growth after 48 hours for lesion drying."
            },
            "curl": {
                "name": "Tomato Leaf Curl Virus (ToLCV)",
                "symptoms": "Upward curling, puckering of leaves, stunted plant height, chlorotic margins.",
                "action": [
                    "Target whitefly vectors: Install yellow sticky traps (15-20 traps per acre).",
                    "Spray Imidacloprid 17.8% SL (0.5 ml/L) or Neem oil 1500 ppm (4 ml/L) during early morning.",
                    "Rogue and safely bury severely stunted viral plants."
                ],
                "warning": "Once infected, virus cannot be cured in the plant; vector suppression is critical.",
                "next_step": "Inspect underside of young leaves for whitefly nymphs."
            },
            "wilt": {
                "name": "Bacterial / Fusarium Wilt",
                "symptoms": "Rapid daytime wilting without yellowing (bacterial) or yellowing on one side (fusarium).",
                "action": [
                    "Drench root zone with Copper Oxychloride (3 g/L) + Streptocycline (1 g/10 L water).",
                    "Improve field drainage and avoid water stagnation.",
                    "Apply Trichoderma viride enriched FYM in subsequent planting."
                ],
                "warning": "Do not cultivate soil near roots when soil is wet to prevent vascular root wounds.",
                "next_step": "Check stem vascular ring for brown bacterial streaming."
            }
        },
        "fertilizer_guide": "Basal: DAP (50 kg/acre) + MOP (30 kg/acre). Foliar: NPK 19:19:19 (4 g/L) at vegetative; NPK 13:0:45 + Micronutrients (Boron + Calcium) at flowering and fruit set to prevent blossom end rot."
    },
    "potato": {
        "name": "Potato",
        "synonyms": ["potato", "potatoes", "aloo", "ಆಲೂಗಡ್ಡೆ", "आलू", "బంగాళాదుంప", "உருளைக்கிழங்கு"],
        "stages": {
            "vegetative": {
                "name": "Sprouting & Vegetative Stage",
                "fertilizer": "Apply 50% Nitrogen (Urea 50 kg/acre) + full dose of Phosphorus (SSP 150 kg/acre) and 50% Potash (MOP 40 kg/acre) at planting.",
                "action": "Ensure loose, well-drained ridge beds to allow vigorous stolon initiation.",
                "warning": "Avoid waterlogging; rotting of mother seed tubers occurs rapidly in saturated soil."
            },
            "flowering": {
                "name": "Tuber Initiation & Flowering Stage",
                "fertilizer": "Top-dress remaining 50% Nitrogen (Urea 40 kg/acre) and 50% Potash (MOP 30 kg/acre). Spray NPK 0:52:34 @ 4 g/L + Boron @ 1 g/L.",
                "action": "Perform thorough earthing-up (mounding soil around stems) to prevent tubers from turning green due to sun exposure.",
                "warning": "Green tubers produce toxic solanine and lose commercial market value."
            },
            "fruiting": {
                "name": "Tuber Bulking Stage",
                "fertilizer": "Spray Sulphate of Potash (SOP 0:0:50) @ 5 g/L to accelerate starch deposition and thicken skin.",
                "action": "Withhold irrigation 10-12 days before dehaulming/harvest to cure tuber skins.",
                "warning": "Do not irrigate right before harvest to prevent bacterial soft rot during storage."
            }
        },
        "common_diseases": {
            "blight": {
                "name": "Potato Late Blight (Phytophthora infestans)",
                "symptoms": "Water-soaked dark lesions on leaf tips with white mildew growth on underside in humid weather.",
                "action": [
                    "Spray systemic fungicide Cymoxanil + Mancozeb (2 g/L) or Metalaxyl-M (2.5 g/L).",
                    "Ensure high earthing-up to prevent spores washing into soil and infecting tubers.",
                    "Destroy haulms 10-12 days before harvest if late blight is active in the canopy."
                ],
                "warning": "Late blight can destroy canopy within 5-7 days under cool, fog/humid conditions.",
                "next_step": "Check perimeter rows daily for white underside fungal sporulation."
            }
        },
        "fertilizer_guide": "Potato requires high potassium: Apply 60 kg Nitrogen, 40 kg Phosphorus, and 80 kg Potassium per acre. Apply SOP (Sulphate of Potash) for better tuber skin quality."
    },
    "chilli": {
        "name": "Chilli / Pepper",
        "synonyms": ["chilli", "chili", "pepper", "mirchi", "ಮೆಣಸಿನಕಾಯಿ", "मिर्च", "మిర్చి", "மிளகாய்"],
        "stages": {
            "vegetative": {
                "name": "Vegetative Branching Stage",
                "fertilizer": "Apply basal DAP (40 kg/acre) + MOP (25 kg/acre). Spray NPK 19:19:19 @ 4 g/L + Micronutrient complex (Zinc, Iron) @ 1.5 g/L.",
                "action": "Pinch apical terminal shoots at 30 days after transplanting to encourage bushy lateral branching.",
                "warning": "Monitor undersides of tender leaves with 10x lens for thrips and mites."
            },
            "flowering": {
                "name": "Flowering & Budding Stage",
                "fertilizer": "Spray NPK 13:0:45 (Potassium Nitrate) @ 4 g/L + Boron 20% @ 1 g/L + Planofix (NAA) @ 0.25 ml/4.5 L water to prevent flower drop.",
                "action": "Ensure light, frequent irrigation. Avoid dry spells followed by flooding which triggers flower drop.",
                "warning": "High temperatures (>35°C) combined with dry winds cause severe blossom abscission."
            },
            "fruiting": {
                "name": "Fruit Development & Ripening",
                "fertilizer": "Spray Calcium Nitrate @ 4 g/L + SOP 0:0:50 @ 4 g/L for fruit elongation, pungency, and shiny skin.",
                "action": "Pick green chillies at 10-day intervals or allow full ripening for red dry chilli harvest.",
                "warning": "Over-fertilization of nitrogen during fruiting causes fruit rot (anthracnose) and delayed ripening."
            }
        },
        "common_diseases": {
            "curl": {
                "name": "Chilli Leaf Curl & Thrips/Mite Complex",
                "symptoms": "Leaves curling upward (thrips damage) or curling downward into boat shapes (yellow mite damage).",
                "action": [
                    "For upward curl (Thrips): Spray Fipronil 5% SC (1.5 ml/L) or Spinetoram 11.7% SC (1 ml/L).",
                    "For downward curl (Mites): Spray Diafenthiuron 50% WP (1.2 g/L) or Spiromesifen 22.9% SC (1 ml/L).",
                    "Organic option: Spray 5% Neem Seed Kernel Extract (NSKE) or Pongamia oil."
                ],
                "warning": "Do not spray broad-spectrum pyrethroids as they flare mite populations by killing predators.",
                "next_step": "Use a 10x hand lens under leaves to identify whether pest is yellow mite or thrips."
            },
            "anthracnose": {
                "name": "Chilli Anthracnose / Dieback / Fruit Rot",
                "symptoms": "Sunken circular dark spots on ripening chillies, black concentric dots, dying branch tips.",
                "action": [
                    "Spray Azoxystrobin 18.2% + Difenoconazole 11.4% SC (1 ml/L) or Propiconazole 25% EC (1 ml/L).",
                    "Pick and destroy affected rotten fruits before spraying."
                ],
                "warning": "High temperature with intermittent rainfall triggers rapid fruit infection.",
                "next_step": "Avoid overhead sprinkler irrigation during ripening phase."
            }
        },
        "fertilizer_guide": "Top-dress with Urea (25 kg/acre) + Potash (15 kg/acre) in 3 split doses. Spray Calcium Nitrate (5 g/L) + Boron (1 g/L) at fruit development."
    },
    "rice": {
        "name": "Rice / Paddy",
        "synonyms": ["rice", "paddy", "dhan", "ಭತ್ತ", "धान", "వరి", "அரிசி"],
        "stages": {
            "seedling": {
                "name": "Nursery & Tillering Stage",
                "fertilizer": "Apply basal DAP (50 kg/acre) + MOP (20 kg/acre) + Zinc Sulphate 21% (10 kg/acre) at puddling.",
                "action": "Maintain 2 cm standing water during transplanting. Top-dress first split of Urea (25 kg/acre) at active tillering (21 DAT).",
                "warning": "Do not apply Zinc Sulphate mixed together with DAP/SSP; they precipitate into insoluble zinc phosphate."
            },
            "flowering": {
                "name": "Panicle Initiation & Booting Stage",
                "fertilizer": "Top dress final split of Urea (25 kg/acre) + MOP (15 kg/acre). Foliar spray NPK 13:0:45 @ 5 g/L to boost spikelet fertility.",
                "action": "Maintain 5 cm standing water layer continuously during panicle initiation through flowering.",
                "warning": "Water stress during flowering stage causes empty/chaffy grains (blind panicles)."
            },
            "fruiting": {
                "name": "Grain Filling & Milk Stage",
                "fertilizer": "Spray 1% Potassium Nitrate (10 g/L) or 0:0:50 (5 g/L) for heavy grain weight and luster.",
                "action": "Drain water from the field 10-15 days before expected harvest for uniform ripening and easy mechanical harvesting.",
                "warning": "Avoid late nitrogen application which causes lodging and invites sheath blight / blast."
            }
        },
        "common_diseases": {
            "blast": {
                "name": "Paddy Blast (Magnaporthe oryzae)",
                "symptoms": "Spindle-shaped lesions with brown borders and grey centers on leaves; black nodal blast.",
                "action": [
                    "Spray Tricyclazole 75% WP (0.6 g/L) or Isoprothiolane 40% EC (1.5 ml/L).",
                    "Avoid excessive top-dressing of nitrogenous fertilizers.",
                    "Maintain continuous thin water layer in field."
                ],
                "warning": "Cool night temperatures with high relative humidity (>90%) favor blast epidemic.",
                "next_step": "Inspect neck junction of flag leaves before panicle emergence."
            },
            "borer": {
                "name": "Yellow Stem Borer",
                "symptoms": "Dead hearts in vegetative stage and white ears (chaffy panicles) in reproductive stage.",
                "action": [
                    "Apply Chlorantraniliprole 0.4% GR (4 kg/acre) or Cartap Hydrochloride 4% G (7.5 kg/acre) in standing water.",
                    "Install pheromone traps @ 8 traps/acre for adult moth monitoring."
                ],
                "warning": "Maintain 2-3 inches of standing water for 48 hours after granular insecticide application.",
                "next_step": "Inspect central shoots for pull-out dead hearts."
            }
        },
        "fertilizer_guide": "Apply NPK 100:50:50 kg/ha. Apply Zinc Sulphate (10 kg/acre) at basal puddling to avoid Khaira disease (zinc deficiency)."
    },
    "wheat": {
        "name": "Wheat",
        "synonyms": ["wheat", "gehun", "ಗೋಧಿ", "गेहूं", "గోధుమ", "கோதுமை"],
        "stages": {
            "seedling": {
                "name": "Crown Root Initiation (CRI) Stage (20-25 DAS)",
                "fertilizer": "Basal: 50 kg DAP + 20 kg MOP at sowing. First top dress: 30 kg Urea per acre at CRI accompanied by first critical irrigation.",
                "action": "Ensure first irrigation at exactly 21 days (CRI stage) for strong root anchoring.",
                "warning": "Delaying the first irrigation beyond 25 days permanently reduces tiller count and yield."
            },
            "flowering": {
                "name": "Booting & Heading / Flowering Stage",
                "fertilizer": "Top dress second split of Urea (25 kg/acre) before heading. Spray 0:52:34 @ 4 g/L + Boron 20% @ 1 g/L to improve earhead spikelet fertility.",
                "action": "Irrigate at booting/heading stage, ensuring calm wind conditions to prevent lodging.",
                "warning": "Never irrigate wheat during high wind speeds (>15 km/h) to prevent crop flattening (lodging)."
            },
            "fruiting": {
                "name": "Milking & Dough Stage",
                "fertilizer": "Spray 1% Potassium Nitrate (13:0:45) @ 10 g/L or 2% Urea foliar spray to mitigate terminal heat stress.",
                "action": "Provide light irrigation at grain filling stage if daytime temperatures spike unseasonably.",
                "warning": "Terminal heat (>32°C in March) causes premature grain shriveling."
            }
        },
        "common_diseases": {
            "rust": {
                "name": "Stripe / Yellow Rust or Brown Leaf Rust",
                "symptoms": "Yellowish-orange pustules arranged in linear stripes on leaf blades.",
                "action": [
                    "Spray Propiconazole 25% EC (1 ml/L) or Tebuconazole 25.9% EC (1 ml/L) immediately upon first sighting.",
                    "Spray 200 liters of spray solution per acre with hollow cone nozzle for full canopy coverage."
                ],
                "warning": "Stripe rust spores spread rapidly through wind; delay in spraying can reduce yield by 30-50%.",
                "next_step": "Check cooler, morning dew-prone corners of the plot."
            }
        },
        "fertilizer_guide": "Apply 50 kg Urea + 50 kg DAP per acre at sowing; top dress 25 kg Urea at Crown Root Initiation (CRI, 21 days) with first irrigation."
    },
    "maize": {
        "name": "Maize / Corn",
        "synonyms": ["maize", "corn", "makka", "ಜೋಳ", "मक्का", "మొక్కజొన్న", "மக்காச்சோளம்"],
        "stages": {
            "vegetative": {
                "name": "Knee-High Stage (V6 - V8)",
                "fertilizer": "Apply basal DAP (50 kg/acre) + Potash (20 kg/acre) + Zinc Sulphate (10 kg/acre). Top-dress Urea (35 kg/acre) at knee-high stage alongside earthing-up.",
                "action": "Scout the central leaf whorl for Fall Armyworm windowing and sawdust frass.",
                "warning": "Avoid broadcast fertilizer on wet foliage; granules falling into the whorl scorch young growing leaves."
            },
            "flowering": {
                "name": "Tasseling & Silking Stage",
                "fertilizer": "Top dress second split of Urea (30 kg/acre) + Potash (15 kg/acre) at tasseling. Foliar spray 13:0:45 @ 4 g/L + Boron 20% @ 1 g/L.",
                "action": "This is the most critical moisture-sensitive period; drought during silking leads to poor cob grain setting.",
                "warning": "Water stress for just 2 days during pollination reduces cob grain filling by up to 40%."
            },
            "fruiting": {
                "name": "Grain Filling & Dough Stage",
                "fertilizer": "Spray Sulphate of Potash (0:0:50) @ 5 g/L to increase grain density and cob weight.",
                "action": "Keep field free of late weeds. Monitor for cob borer or rodent damage.",
                "warning": "Withhold irrigation when black layer forms at the grain base (physiological maturity)."
            }
        },
        "common_diseases": {
            "armyworm": {
                "name": "Fall Armyworm (Spodoptera frugiperda)",
                "symptoms": "Pin-holes on whorl leaves, extensive window pane feeding, dense sawdust-like frass inside the whorl.",
                "action": [
                    "Direct spray into the central whorl with Emamectin Benzoate 5% SG (0.4 g/L) or Chlorantraniliprole 18.5% SC (0.4 ml/L).",
                    "Apply dry sand or wood ash + lime into the whorl as an organic physical barrier.",
                    "Spray early in the morning or late evening when larvae are active."
                ],
                "warning": "Regular broadcast spraying does not kill larvae hidden deep inside whorl.",
                "next_step": "Scout 20 plants per row; take action if >10% of plants show windowed leaves."
            }
        },
        "fertilizer_guide": "Maize is a heavy feeder: Apply 50 kg DAP + 20 kg Potash at sowing. Top dress Urea in two equal splits at knee-high stage and tasseling stage."
    },
    "cotton": {
        "name": "Cotton",
        "synonyms": ["cotton", "kapas", "ಹತ್ತಿ", "कपास", "ప్రత్తి", "பருத்தி"],
        "stages": {
            "vegetative": {
                "name": "Squaring & Vegetative Stage",
                "fertilizer": "Apply basal DAP (40 kg/acre) + MOP (20 kg/acre). Top dress Urea (30 kg/acre) at square formation (45 DAS). Spray 19:19:19 @ 4 g/L.",
                "action": "Install yellow and blue sticky traps for whitefly, jassids, and thrips.",
                "warning": "Do not over-apply nitrogen, which causes rank vegetative growth and delays boll setting."
            },
            "flowering": {
                "name": "Peak Flowering & Early Boll Formation",
                "fertilizer": "Spray 2% DAP or Potassium Nitrate (13:0:45) @ 10 g/L + Boron 20% @ 1 g/L at 75 and 90 DAS to prevent square and boll dropping.",
                "action": "Nip apical buds at 85-90 days (terminal topping) to divert photosynthates to sympodial fruiting branches.",
                "warning": "Magnesium deficiency ('reddening of cotton leaves') commonly appears now; spray Magnesium Sulphate @ 10 g/L."
            },
            "fruiting": {
                "name": "Boll Maturation & Bursting",
                "fertilizer": "Foliar spray 1% Potassium Sulphate (SOP) @ 10 g/L to assist uniform boll opening.",
                "action": "Harvest clean, fully opened bolls during midday when dew has dried off completely.",
                "warning": "Do not pick bolls while wet with morning dew to prevent lint staining and mold."
            }
        },
        "common_diseases": {
            "bollworm": {
                "name": "Pink Bollworm (Pectinophora gossypiella)",
                "symptoms": "Rosetted flowers, bore holes plugged with excreta in developing green bolls.",
                "action": [
                    "Install pheromone traps with Gossyplure @ 8 traps/acre.",
                    "Spray Chlorantraniliprole 18.5% SC (0.3 ml/L) or Profenofos 50% EC (2 ml/L) at boll initiation.",
                    "Release Trichogramma egg parasitoids @ 60,000/acre."
                ],
                "warning": "Do not extend crop duration past 160 days to break pink bollworm life cycle.",
                "next_step": "Dissect 10 randomly sampled green bolls to check for internal larval entry."
            }
        },
        "fertilizer_guide": "Apply NPK in split doses. Spray 2% DAP or 1% Potassium Nitrate (13:0:45) + 0.1% Boron at peak flowering to reduce boll dropping."
    },
    "onion": {
        "name": "Onion",
        "synonyms": ["onion", "onions", "pyaz", "ಈರುಳ್ಳಿ", "प्याज", "ఉల్లిపాయ", "வெங்காயம்"],
        "stages": {
            "vegetative": {
                "name": "Vegetative & Early Growth Stage",
                "fertilizer": "Apply basal DAP (40 kg/acre) + MOP (30 kg/acre) + Sulphur 90% WDG (10 kg/acre). Top dress Urea (25 kg/acre) at 30 days after transplanting.",
                "action": "Keep beds free of broadleaf weeds using selective post-emergence weed control.",
                "warning": "Sulphur is mandatory for onion pungency, bulb firmness, and storage quality."
            },
            "flowering": {
                "name": "Bulb Initiation & Development",
                "fertilizer": "Top dress second split of Potash (MOP 20 kg/acre). Foliar spray 0:52:34 @ 4 g/L + Micronutrient mixture with Zinc and Boron.",
                "action": "Maintain shallow, regular irrigations. Onion roots are shallow (<15 cm deep).",
                "warning": "Avoid nitrogen application past 60 days after transplanting; excess late nitrogen causes thick necks and rotting in storage."
            },
            "fruiting": {
                "name": "Bulb Maturity & Harvest",
                "fertilizer": "Spray Sulphate of Potash (0:0:50) @ 5 g/L 20 days before harvest to strengthen tunic layers.",
                "action": "Roll or bend onion tops when 50% of the field shows neck-fall to facilitate uniform bulb curing.",
                "warning": "Stop irrigation completely 10-15 days before harvest to prevent bulb rot."
            }
        },
        "common_diseases": {
            "thrips": {
                "name": "Onion Thrips & Purple Blotch (Alternaria porri)",
                "symptoms": "Silvery white patches on leaf blades accompanied by purplish brown lesions with yellow halos.",
                "action": [
                    "Spray Cyantraniliprole 10.26% OD (1.2 ml/L) or Fipronil (1.5 ml/L) mixed with sticker/spreader.",
                    "Add Mancozeb 75% WP (2.5 g/L) to manage concurrent purple blotch.",
                    "Always use a silicon sticker (0.5 ml/L) because onion leaves are waxy and shed spray droplets."
                ],
                "warning": "Never spray without an agricultural spreader/sticker on onion foliage.",
                "next_step": "Check the leaf sheath axis where thrips congregate."
            }
        },
        "fertilizer_guide": "Apply Sulphur (15-20 kg/acre) at transplanting; sulphur increases pungency, bulb density, and storage shelf-life."
    }
}


# Market aliases describe commodities too. Exclude generic words and processed
# products that do not reliably identify a farmer's growing crop.
_MARKET_ONLY_ALIASES = {
    "gram", "soya", "copra", "elaneer", "ಎಳನೀರು", "jaggery", "gur", "bella", "ಬೆಲ್ಲ",
    "गुड़", "chawal", "akki", "ಅಕ್ಕಿ", "चावल", "sonth", "paak", "aam", "आम",
    "cluster beans", "french beans", "avare",
}
_CROP_KEYS = {"paddy": "rice"}
_CROP_DISPLAY_NAMES = {"ragi": "Ragi (finger millet)", "tur": "Pigeon pea (tur)",
                       "soyabean": "Soybean", "foxtail": "Foxtail millet", "jowar": "Jowar (sorghum)",
                       "bajra": "Bajra (pearl millet)", "bengal gram": "Chickpea (Bengal gram)"}
_CROP_LOOKUP = {key: {**data, "synonyms": tuple(data["synonyms"])}
                for key, data in CROP_DATABASE.items()}
for market_key, aliases in CROP_MULTILINGUAL_ALIASES.items():
    key = _CROP_KEYS.get(market_key, market_key)
    crop = _CROP_LOOKUP.setdefault(key, {
        "name": _CROP_DISPLAY_NAMES.get(key, key.title()), "stages": {}, "synonyms": ()
    })
    crop["synonyms"] = tuple(dict.fromkeys((*crop["synonyms"], *
        (alias for alias in aliases if alias not in _MARKET_ONLY_ALIASES))))
# Ragi's regional names that are not already in the market service.
_CROP_LOOKUP["ragi"]["synonyms"] += ("रागी", "मंडुआ", "नाचनी", "రాగి", "கேழ்வரகு", "ಕೆಪ್ಪು ರಾಗಿ", "ರಾಗಿ ಬೆಳೆ")


EDUCATIONAL_TOPICS = {
    "crop": {
        "keywords": [
            "what is crops", "what is a crop", "what are crops", "define crop", "definition of crop", 
            "crops meaning", "what crops", "what is crop", "ಬೆಳೆ ಅಂದರೆ ಏನು", "ಬೆಳೆ ಎಂದರೇನು", "ಫಸಲು ಎಂದರೇನು", 
            "फसल क्या है", "फसल किसे कहते हैं", "फसल क्या होती है", "పంట అంటే ఏమిటి", "பயிர் என்றால் என்ன"
        ],
        "en": (
            "A **crop** is a cultivated plant grown intentionally on a large scale for food, fodder, fiber, fuel, or commercial purposes.\n\n"
            "**Major Agricultural Classifications:**\n"
            "• **Food Crops:** Cereals (Wheat, Rice, Maize, Millets) and Pulses (Chickpea, Pigeon pea, Lentil).\n"
            "• **Cash / Commercial Crops:** Cotton, Sugarcane, Jute, Oilseeds (Mustard, Groundnut, Soybean).\n"
            "• **Horticultural Crops:** Vegetables (Tomato, Chilli, Potato, Onion), Fruits, and Spices.\n"
            "• **Seasonal Classifications (India):**\n"
            "  - **Kharif (Monsoon):** Sown in June/July (e.g., Rice, Maize, Cotton).\n"
            "  - **Rabi (Winter):** Sown in Oct/Nov (e.g., Wheat, Mustard, Chickpea).\n"
            "  - **Zaid (Summer):** Sown in March/April (e.g., Watermelon, Cucumber).\n\n"
            "If you are cultivating a specific crop, let me know its name and growth stage for tailored fertilizer, irrigation, and pest advice!"
        ),
        "hi": (
            "**फसल (Crop)** उस पौधे को कहा जाता है जिसे मनुष्य अपने भोजन, पशुओं के चारे, वस्त्र (फाइबर), या व्यावसायिक लाभ के लिए बड़े पैमाने पर एक निश्चित क्षेत्र में उगाता है।\n\n"
            "**फसलों के मुख्य प्रकार:**\n"
            "• **खाद्यान्न फसलें:** अनाज (गेहूं, धान, मक्का) और दालें (चना, अरहर, मसूर)।\n"
            "• **नकदी/व्यावसायिक फसलें:** कपास, गन्ना, तिलहन (सरसों, मूंगफली, सोयाबीन)।\n"
            "• **बागवानी फसलें:** सब्जियां (टमाटर, मिर्च, आलू), फल और मसाले।\n"
            "• **ऋतुओं के अनुसार:** खरीफ (मानसून), रबी (सर्दियां), और जायद (गर्मी)।\n\n"
            "यदि आप किसी विशेष फसल के बारे में जानना चाहते हैं, तो कृपया उसका नाम और विकास अवस्था बताएं!"
        ),
        "kn": (
            "**ಬೆಳೆ (Crop)** ಎಂದರೆ ಮಾನವನು ತನ್ನ ಆಹಾರ, ಜಾನುವಾರುಗಳ ಮೇವು, ನಾರು ಅಥವಾ ಆರ್ಥಿಕ ಆದಾಯಕ್ಕಾಗಿ ಒಂದು ನಿರ್ದಿಷ್ಟ ಜಮೀನಿನಲ್ಲಿ ವ್ಯವಸ್ಥಿತವಾಗಿ ದೊಡ್ಡ ಪ್ರಮಾಣದಲ್ಲಿ ಬೆಳೆಯುವ ಸಸ್ಯವಾಗಿದೆ.\n\n"
            "**ಬೆಳೆಗಳ ಮುಖ್ಯ ವರ್ಗೀಕರಣ:**\n"
            "• **ಆಹಾರ ಬೆಳೆಗಳು:** ಧಾನ್ಯಗಳು (ಭತ್ತ, ಗೋಧಿ, ಜೋಳ, ರಾಗಿ) ಮತ್ತು ಬೇಳೆಕಾಳುಗಳು (ತೊಗರಿ, ಕಡಲೆ).\n"
            "• **ವಾಣಿಜ್ಯ ಬೆಳೆಗಳು:** ಹತ್ತಿ, ಕಬ್ಬು, ಎಣ್ಣೆಕಾಳುಗಳು (ಶೇಂಗಾ, ಸೂರ್ಯಕಾಂತಿ).\n"
            "• **ತೋಟಗಾರಿಕಾ ಬೆಳೆಗಳು:** ತರಕಾರಿಗಳು (ಟೊಮೆಟೊ, ಮೆಣಸಿನಕಾಯಿ, ಈರುಳ್ಳಿ, ಆಲೂಗಡ್ಡೆ), ಹಣ್ಣುಗಳು ಮತ್ತು ಸಾಂಬಾರ ಪದಾರ್ಥಗಳು.\n"
            "• **ಋತುಮಾನಗಳು:** ಮುಂಗಾರು (ಖಾರೀಫ್), ಹಿಂಗಾರು (ರಬಿ) ಮತ್ತು ಬೇಸಿಗೆ (ಜಾಯಿದ್) ಬೆಳೆಗಳು.\n\n"
            "ನೀವು ಯಾವುದೇ ನಿರ್ದಿಷ್ಟ ಬೆಳೆಯನ್ನು ಬೆಳೆಯುತ್ತಿದ್ದರೆ, ಅದರ ಹೆಸರು ತಿಳಿಸಿ ಸೂಕ್ತ ಕೃಷಿ ಸಲಹೆ ಪಡೆಯಿರಿ!"
        ),
        "te": (
            "**పంట (Crop)** అంటే మానవుడు తన ఆహారం, పశువుల మేత, నార లేదా వాణిజ్య ప్రయోజనాల కోసం ఒక నిర్దిష్ట భూమిలో విస్తృతంగా సాగు చేసే మొక్క.\n\n"
            "**పంటల ప్రధాన వర్గీకరణ:**\n"
            "• **ఆహార పంటలు:** ధాన్యాలు (వరి, గోధుమ, మొక్కజొన్న), పప్పుధాన్యాలు (కందులు, శనగలు).\n"
            "• **వాణిజ్య పంటలు:** పత్తి, చెరకు, వేరుశనగ.\n"
            "• **ఉద్యానవన పంటలు:** టమోటా, మిరప, ఉల్లి, బంగాళాదుంప.\n\n"
            "మీరు సాగు చేస్తున్న పంట పేరు మరియు దశను తెలియజేస్తే సరియైన ఎరువుల మరియు సస్యరక్షణ సలహాలు ఇవ్వగలను!"
        ),
        "ta": (
            "**பயிர் (Crop)** என்பது மனிதர்கள் உணவு, தீவனம், நார் அல்லது வணிக நோக்கங்களுக்காக பெரிய அளவில் நிலத்தில் பயிரிடும் தாவரமாகும்.\n\n"
            "**பயிர்களின் முக்கிய வகைகள்:**\n"
            "• **உணவுப் பயிர்கள்:** நெல், கோதுமை, சோளம், பருப்பு வகைகள்.\n"
            "• **வணிகப் பயிர்கள்:** பருத்தி, கரும்பு, நிலக்கடலை.\n"
            "• **தோட்டக்கலைப் பயிர்கள்:** தக்காளி, மிளகாய், வெங்காயம், உருளைக்கிழங்கு.\n\n"
            "நீங்கள் பயிரிடும் பயிர் மற்றும் அதன் வளர்ச்சி நிலையைத் தெரிவித்தால் துல்லியமான உர பரிந்துரைகளை வழங்க முடியும்!"
        )
    },
    "photosynthesis": {
        "keywords": [
            "photosynthesis", "photo synthesis", "how plants make food", "प्रकाश संश्लेषण", "ದ್ಯುತಿಸಂಶ್ಲೇಷಣೆ", "కిరణజన్య సంయోగక్రియ", "ஒளிச்சேர்க்கை"
        ],
        "en": (
            "**Photosynthesis** is the biochemical process by which green plants synthesize glucose (energy) from carbon dioxide (CO₂) and water (H₂O) using sunlight trapped by chlorophyll pigments.\n\n"
            "• **Chemical Equation:** 6CO₂ + 6H₂O + Sunlight → C₆H₁₂O₆ + 6O₂\n"
            "• **Why it matters to farmers:** Foliar canopy health directly drives photosynthesis rate. Balanced magnesium, iron, and adequate sunlight directly maximize crop yield and fruit fill."
        ),
        "hi": (
            "**प्रकाश संश्लेषण (Photosynthesis)** वह प्रक्रिया है जिसके माध्यम से हरे पौधे सूर्य के प्रकाश और क्लोरोफिल की उपस्थिति में कार्बन डाइऑक्साइड (CO₂) और पानी (H₂O) से ग्लूकोज और ऑक्सीजन का निर्माण करते हैं।\n\n"
            "• स्वस्थ पत्तियां और सूक्ष्म पोषक तत्व (मैग्नीशियम, आयरन) प्रकाश संश्लेषण को तेज करके पैदावार बढ़ाते हैं।"
        ),
        "kn": (
            "**ದ್ಯುತಿಸಂಶ್ಲೇಷಣೆ (Photosynthesis)** ಎಂದರೆ ಹಸಿರು ಸಸ್ಯಗಳು ಸೂರ್ಯನ ಬೆಳಕಿನ ಶಕ್ತಿಯನ್ನು ಬಳಸಿ ನೀರು ಮತ್ತು ಇಂಗಾಲದ ಡೈಆಕ್ಸೈಡ್‌ನಿಂದ ಆಹಾರವನ್ನು (ಗ್ಲೂಕೋಸ್) ತಯಾರಿಸಿ ಆಮ್ಲಜನಕವನ್ನು ಬಿಡುಗಡೆ ಮಾಡುವ ಪ್ರಕ್ರಿಯೆ.\n\n"
            "• ಎಲೆಗಳು ಆರೋಗ್ಯವಾಗಿದ್ದರೆ ದ್ಯುತಿಸಂಶ್ಲೇಷಣೆ ಹೆಚ್ಚಾಗಿ ಉತ್ತಮ ಇಳುವರಿ ದೊರೆಯುತ್ತದೆ."
        ),
        "te": (
            "**కిరణజన్య సంయోగక్రియ (Photosynthesis)** అనేది ఆకుపచ్చని మొక్కలు సూర్యరశ్మి మరియు క్లోరోఫిల్ సహాయంతో కార్బన్ డయాక్సైడ్ మరియు నీటిని ఉపయోగించి గ్లూకోజ్ (ఆహారం) మరియు ఆక్సిజన్‌ను తయారుచేసే ప్రక్రియ."
        ),
        "ta": (
            "**ஒளிச்சேர்க்கை (Photosynthesis)** என்பது பச்சை தாவரங்கள் சூரிய ஒளி மற்றும் பச்சையம் உதவியுடன் கார்பன் டை ஆக்சைடு மற்றும் நீரிலிருந்து குளுக்கோஸ் (உணவு) தயாரித்து ஆக்ஸிஜனை வெளியிடும் செயல்முறையாகும்."
        )
    },
    "agriculture": {
        "keywords": [
            "what is agriculture", "define agriculture", "meaning of agriculture", "कृषि क्या है", "ಕೃಷಿ ಅಂದರೆ ಏನು", "వ్యవసాయం అంటే ఏమిటి", "விவசாயம் என்றால் என்ன"
        ],
        "en": (
            "**Agriculture** is the science, art, and practice of cultivating soil, growing crops, and raising livestock to provide food, fiber, and other essential products for society."
        ),
        "hi": (
            "**कृषि (Agriculture)** मिट्टी की जुताई, फसल उत्पादन और पशुपालन का विज्ञान और कला है, जिससे भोजन, वस्त्र और आवश्यक संसाधन प्राप्त होते हैं।"
        ),
        "kn": (
            "**ಕೃಷಿ (Agriculture)** ಎಂದರೆ ಮಣ್ಣನ್ನು ಹದಗೊಳಿಸಿ ಬೆಳೆ ಬೆಳೆಯುವ ಮತ್ತು ಜಾನುವಾರುಗಳನ್ನು ಸಾಕುವ ಮೂಲಕ ಮಾನವನಿಗೆ ಅಗತ್ಯವಾದ ಆಹಾರ ಮತ್ತು ಕಚ್ಚಾ ವಸ್ತುಗಳನ್ನು ಉತ್ಪಾದಿಸುವ ವಿಜ್ಞಾನ ಮತ್ತು ಕಲೆಯಾಗಿದೆ."
        ),
        "te": (
            "**వ్యవసాయం (Agriculture)** అనేది నేలను దున్ని పంటలు పండించడం మరియు పశువులను పోషించడం ద్వారా సమాజానికి అవసరమైన ఆహారం మరియు వనరులను అందించే శాస్త్రం."
        ),
        "ta": (
            "**விவசாயம் (Agriculture)** என்பது உணவு மற்றும் பிற தேவைகளுக்காக நிலத்தை பண்படுத்தி பயிர்களை வளர்ப்பதும் கால்நடைகளை வளர்ப்பதும் ஆகும்."
        )
    }
}

GENERAL_TOPICS = {
    "weather": {
        "title": "Microclimate & Spray Advisory",
        "advice": (
            "🌱 **Quick Recommendation**\n"
            "Agrochemical application requires strict meteorological alignment to prevent spray drift and chemical wash-off.\n\n"
            "**What to do now**\n"
            "• Optimal Spray Window: Early morning (6:30 AM – 9:30 AM) when wind speed is below 12 km/h and relative humidity is between 60-80%.\n"
            "• Delay Spraying if: Rain is forecast within 4-6 hours, wind exceeds 14 km/h, or ambient temperature exceeds 32°C (causes chemical evaporation and leaf scorch).\n\n"
            "**Watch for**\n"
            "• Rainfastness: Systemic chemicals require at least 2 hours of dry foliage after application to absorb.\n\n"
            "**Next step**\n"
            "Always include a non-ionic spreader/sticker (0.5 ml/L) to improve droplet coverage on the leaf surface."
        )
    },
    "pesticide": {
        "title": "Safe Pesticide & Integrated Pest Management (IPM)",
        "advice": (
            "🌱 **Quick Recommendation**\n"
            "Follow CIBRC safety guidelines: rotate chemical modes of action (IRAC/FRAC groups) to prevent pest resistance.\n\n"
            "**What to do now**\n"
            "• First line of defense: Neem Oil (1500-3000 ppm @ 3-5 ml/L) or biological agents (Trichoderma, Beauveria bassiana).\n"
            "• Chemical spray: Apply verified active ingredients at recommended dosages. Never mix incompatible organophosphates with alkaline sprays.\n"
            "• Safety Gear (PPE): Always wear gloves, eye goggles, and a respiratory mask while mixing and spraying.\n\n"
            "**Watch for**\n"
            "• Respect Pre-Harvest Interval (PHI): Do not harvest crops before the stipulated waiting period (e.g. 3-7 days for vegetables)."
        )
    },
    "irrigation": {
        "title": "Water Management & Irrigation Scheduling",
        "advice": (
            "🌱 **Quick Recommendation**\n"
            "Over-irrigation is the #1 cause of root rot and damping-off fungal infections.\n\n"
            "**What to do now**\n"
            "• Water during early morning to reduce evaporative loss and keep foliage dry before nightfall.\n"
            "• Adopt drip irrigation: saves 40-50% water while delivering soluble fertilizers directly to the active root zone.\n"
            "• Critical watering stages: Seedling emergence, flowering initiation, and fruit/grain filling.\n\n"
            "**Watch for**\n"
            "• Prolonged water stagnation leads to root hypoxia, yellowing, and vascular wilting."
        )
    }
}


def _normalized(text):
    return " ".join(unicodedata.normalize("NFKC", str(text or "")).casefold().split())


def _contains(text, words):
    # ASCII word boundaries prevent rice/price, maize/maize-like typos, etc.
    # Indic scripts use combining marks; do not split their grapheme sequences.
    return any(re.search(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])", text)
               if w.isascii() else w in text for w in words)


_CROP_PATTERNS = tuple(
    (key, re.compile(re.escape(_normalized(alias))), any("\u0c80" <= ch <= "\u0cff" for ch in alias))
    for key, data in _CROP_LOOKUP.items() for alias in sorted(set((key, *data.get("synonyms", ()))))
)


def detect_crops_in_text(text):
    """Recognize exact crop aliases, resolving nested aliases to the longer one."""
    q = _normalized(text)
    def word_char(ch):
        return bool(ch and (ch.isalnum() or unicodedata.category(ch).startswith("M") or ch in "_‌‍"))
    # Common Kannada crop suffixes (e.g. ರಾಗಿಗೆ, ರಾಗಿಯಲ್ಲಿ).
    suffixes = ("ಯಲ್ಲಿ", "ಯನ್ನು", "ಯಿಂದ", "ಗೆ", "ಯ")
    hits = []
    for key, pattern, kannada in _CROP_PATTERNS:
        for match in pattern.finditer(q):
            left, right = match.span()
            if left and word_char(q[left - 1]):
                continue
            if right < len(q) and word_char(q[right]):
                if not kannada:
                    continue
                end = next((right + len(suffix) for suffix in suffixes
                            if q.startswith(suffix, right)
                            and (right + len(suffix) == len(q) or not word_char(q[right + len(suffix)]))), None)
                if end is None:
                    continue
                right = end
            hits.append((left, right, key))
    # Exact distinct aliases may identify multiple crops; avoid counting the
    # shorter "jola" inside a longer "mekkejola" or "gram" in a pulse name.
    keys = {key for left, right, key in hits
            if not any(other_key != key and a <= left and b >= right and (a < left or b > right)
                       for a, b, other_key in hits)}
    return [key for key in _CROP_LOOKUP if key in keys]


def detect_crop_in_text(text: str) -> Optional[str]:
    """Return a crop only when exactly one known crop is mentioned."""
    crops = detect_crops_in_text(text)
    return crops[0] if len(crops) == 1 else None


def detect_stage_in_text(text: str) -> Optional[str]:
    """Detects growth stage from text."""
    if not text:
        return None
    t_low = _normalized(text)
    
    stage_keywords = {
        "flowering": ["flowering", "bloom", "blooming", "flower stage", "फूल", "ಹೂವಾಡುವ", "ಹೂವು", "పూత", "பூக்கும்"],
        "fruiting": ["fruiting", "fruit set", "grain filling", "grain-filling", "दाना भरने", "గింజ నిండే", "தானியம் நிரம்பும்", "pod filling", "tuber bulking", "फल बनने", "फल आने", "ಕಾಯಿ ಕಟ್ಟುವ", "ಕಾಳು ತುಂಬುವ", "కాయ దశ", "காய் பிடிக்கும்"],
        "vegetative": ["vegetative", "vegetative growth", "branching", "tillering", "knee high", "बढ़वार", "ಬೆಳವಣಿಗೆ", "ఎదుగుదల", "வளர்ச்சி"],
        "seedling": ["seedling", "seedlings", "nursery", "sowing", "transplanting", "germination", "पौध", "ಸಸಿ", "ನಾಟಿ", "நாற்று", "నారు"]
    }

    stages = [key for key, keywords in stage_keywords.items() if _contains(t_low, keywords)]
    return stages[0] if len(stages) == 1 else None


def _normalize_lang_code(language: Optional[str], query: str = "") -> str:
    raw = str(language or "").strip().lower()
    if raw.startswith("en") or "english" in raw:
        return "en"
    if raw.startswith("kn") or "kannada" in raw:
        return "kn"
    if raw.startswith("hi") or "hindi" in raw:
        return "hi"
    if raw.startswith("te") or "telugu" in raw:
        return "te"
    if raw.startswith("ta") or "tamil" in raw:
        return "ta"
    # Auto-detect script if user typed/spoke natively in Kannada or Hindi while UI remained default
    if query:
        if any("\u0c80" <= ch <= "\u0cff" for ch in query):
            return "kn"
        if any("\u0900" <= ch <= "\u097f" for ch in query):
            return "hi"
    return "en"


def get_localized_general_topic(topic_key: str, lang_code: str) -> str:
    if lang_code == "kn":
        kn_topics = {
            "weather": (
                "🌱 **ತ್ವರಿತ ಸಲಹೆ**\n"
                "ಗಾಳಿ ಮತ್ತು ಮಳೆಯ ಮುನ್ಸೂಚನೆ ನೋಡಿ ಸಿಂಪಡಣೆ ಮಾಡುವುದು ಸುರಕ್ಷಿತ.\n\n"
                "**ಈಗ ಏನು ಮಾಡಬೇಕು**\n"
                "• ಉತ್ತಮ ಸಮಯ: ಬೆಳಿಗ್ಗೆ 6:30 – 9:30 ಗಂಟೆಯೊಳಗೆ ಗಾಳಿ ಕಡಿಮೆ ಇರುವಾಗ ಸಿಂಪಡಿಸಿ.\n"
                "• ಮುಂದೂಡಿ: ಮುಂದಿನ 4–6 ಗಂಟೆಗಳಲ್ಲಿ ಮಳೆ ಬರುವ ಸಾಧ್ಯತೆ ಇದ್ದರೆ ಅಥವಾ ಗಾಳಿ ವೇಗ 14 km/h ಮೀರಿದರೆ ಸಿಂಪಡಿಸಬೇಡಿ.\n\n"
                "**ಮುಂದಿನ ಹೆಜ್ಜೆ**\n"
                "ಎಲೆಗಳ ಮೇಲೆ ಔಷಧ ಚೆನ್ನಾಗಿ ಅಂಟಿಕೊಳ್ಳಲು ಅಂಟು ದ್ರಾವಣ (0.5 ml/ಲೀ) ಸೇರಿಸಿ."
            ),
            "pesticide": (
                "🌱 **ಸುರಕ್ಷಿತ ಕೀಟನಾಶಕ ಮತ್ತು IPM ಸಲಹೆ**\n"
                "ಕೀಟಗಳಲ್ಲಿ ನಿರೋಧಕ ಶಕ್ತಿ ಬರದಂತೆ ಒಂದೇ ಔಷಧವನ್ನು ಪದೇ ಪದೇ ಬಳಸಬೇಡಿ.\n\n"
                "**ಈಗ ಏನು ಮಾಡಬೇಕು**\n"
                "• ಮೊದಲ ಹಂತ: ಬೇವಿನ ಎಣ್ಣೆ (1500–3000 ppm, 3–5 ml/ಲೀಟರ್ ನೀರಿಗೆ) ಅಥವಾ ಟ್ರೈಕೋಡರ್ಮಾ ಬಳಸಿ.\n"
                "• ಸುರಕ್ಷತಾ ಕ್ರಮ: ಸಿಂಪಡಿಸುವಾಗ ಕೈಗವಸು, ಕನ್ನಡಕ ಮತ್ತು ಮಾಸ್ಕ್ ಧರಿಸಿ.\n\n"
                "**ಗಮನಿಸಿ**\n"
                "ಔಷಧ ಸಿಂಪಡಿಸಿದ ನಂತರ ಕೊಯ್ಲು ಕಾಯುವ ಅವಧಿ (PHI, ಸಾಮಾನ್ಯವಾಗಿ 3–7 ದಿನ) ಪಾಲಿಸಿ."
            ),
            "irrigation": (
                "🌱 **ನೀರಾವರಿ ಮತ್ತು ನೀರು ನಿರ್ವಹಣೆ**\n"
                "ಅತಿಯಾದ ನೀರು ಹಾಕುವುದರಿಂದ ಬೇರು ಕೊಳೆ ರೋಗ (Root Rot) ಬರುವ ಅಪಾಯ ಹೆಚ್ಚು.\n\n"
                "**ಈಗ ಏನು ಮಾಡಬೇಕು**\n"
                "• ಬೆಳಿಗ್ಗೆ ಬೇಗ ನೀರು ಹಾಯಿಸಿ — ರಾತ್ರಿ ವೇಳೆ ಎಲೆಗಳು ಒಣಗಿರಲಿ.\n"
                "• ಹನಿ ನೀರಾವರಿ (Drip Irrigation) ಬಳಸಿದರೆ 40–50% ನೀರು ಉಳಿತಾಯವಾಗುತ್ತದೆ.\n\n"
                "**ಗಮನಿಸಿ**\n"
                "ಬುಡದಲ್ಲಿ ನೀರು ನಿಲ್ಲದಂತೆ ಬಸಿಗಾಲುವೆ ಸರಿಪಡಿಸಿ."
            ),
        }
        return kn_topics.get(topic_key, GENERAL_TOPICS[topic_key]["advice"])
    if lang_code == "hi":
        hi_topics = {
            "weather": (
                "🌱 **त्वरित मौसम व छिड़काव सलाह**\n"
                "दवा का असर बढ़ाने और बहाव रोकने के लिए शांत मौसम में ही छिड़काव करें।\n\n"
                "**अभी क्या करें**\n"
                "• सही समय: सुबह 6:30 से 9:30 के बीच जब हवा धीमी हो।\n"
                "• छिड़काव टालें: यदि अगले 4–6 घंटे में बारिश की संभावना हो या तेज हवा (14 km/h से अधिक) चले।\n\n"
                "**अगला कदम**\n"
                "पत्तियों पर अच्छी पकड़ के लिए नॉन-आयनिक स्टीकर (0.5 ml/लीटर) मिलाएं।"
            ),
            "pesticide": (
                "🌱 **सुरक्षित कीटनाशक और IPM सलाह**\n"
                "कीटों में प्रतिरोध से बचने के लिए हर बार एक ही दवा न दोहराएं।\n\n"
                "**अभी क्या करें**\n"
                "• पहला उपाय: नीम तेल (1500–3000 ppm, 3–5 ml/लीटर) या जैविक ट्राइकोडर्मा का उपयोग करें।\n"
                "• सुरक्षा: छिड़काव करते समय दस्ताने, चश्मा और मास्क अवश्य पहनें।\n\n"
                "**ध्यान दें**\n"
                "छिड़काव के बाद निर्धारित प्रतीक्षा अवधि (3–7 दिन) के बाद ही कटाई करें।"
            ),
            "irrigation": (
                "🌱 **सिंचाई और जल प्रबंधन**\n"
                "अधिक पानी देने से जड़ सड़न रोग का खतरा बढ़ जाता है।\n\n"
                "**अभी क्या करें**\n"
                "• सुबह जल्दी सिंचाई करें ताकि शाम से पहले पत्तियां सूखी रहें।\n"
                "• ड्रिप सिंचाई से 40–50% पानी की बचत होती है।\n\n"
                "**ध्यान दें**\n"
                "तनों के पास पानी जमा न होने दें; जल निकासी साफ रखें।"
            ),
        }
        return hi_topics.get(topic_key, GENERAL_TOPICS[topic_key]["advice"])
    return GENERAL_TOPICS[topic_key]["advice"]


# Read-only conversational slots are derived from recent USER messages, not claims
# in assistant replies, persisted records, or an external model.
_TOPICS = {
    "disease": ("disease", "fungus", "fungal", "infection", "pest", "insect", "dying", "yellow", "yellowing", "spots", "spot", "rot", "curl", "curling", "blight", "wilt", "wilting", "blast", "rust", "armyworm", "bollworm", "borer", "thrips", "anthracnose", "कीट", "रोग", "बीमारी", "पीली", "धब्बे", "रोगलक्षण", "ರೋಗ", "ಕೀಟ", "ಹಳದಿ", "ಕಲೆ", "ಸುರುಳಿ", "తెగులు", "நோய்"),
    "fertilizer": ("fertilizer", "fertilizers", "fertiliser", "fertilisers", "nutrition", "npk", "urea", "dap", "potash", "nutrient", "nutrients", "dosage", "dose", "खाद", "उर्वरक", "ಗೊಬ್ಬರ", "ಎರವು", "ఎరువు", "உரம்"),
    "irrigation": ("irrigation", "watering", "water", "drip", "soil moisture", "सिंचाई", "पानी", "ನೀರು", "ನೀರಾವರಿ", "నీరు", "நீர்"),
    "pesticide": ("spray", "pesticide", "fungicide", "insecticide", "chemical", "कीटनाशक", "छिड़काव", "ಸಿಂಪಡಣೆ", "ಕೀಟನಾಶಕ"),
    "weather": ("weather", "forecast", "rain", "wind", "temperature", "मौसम", "बारिश", "ಹವಾಮಾನ", "ಮಳೆ"),
}
_REFERENCES = ("it", "its", "this crop", "that crop", "what about", "and what", "ಅದರ", "ಇದರ", "ಈ ಬೆಳೆ", "इसका", "उसका", "इस फसल")
_MORE = ("tell me more", "explain more", "more details", "expand", "elaborate", "ವಿವರವಾಗಿ ತಿಳಿಸಿ", "ಇನ್ನಷ್ಟು ತಿಳಿಸಿ", "विस्तार से बताएं", "और बताएं")
_OTHER_DOMAIN = ("market price", "market watch", "price alerts", "farm briefing", "farm report", "dashboard", "login", "password", "finance", "expenses", "order", "marketplace", "app support", "notifications", "बाजार भाव", "मंडी भाव", "ಮಾರುಕಟ್ಟೆ ಬೆಲೆ")
_SPRAY_WEATHER = ("spray today", "spray now", "spray tomorrow", "can i spray", "should i spray", "safe to spray", "weather spray", "wind spray", "rain spray", "ಸಿಂಪಡಿಸಬಹುದೇ", "छिड़काव सुरक्षित", "छिड़काव कर")
_TOMORROW = ("tomorrow", "ನಾಳೆ", "कल", "రేపు", "நாளை")
_SUITABILITY = ("suitable", "best crop", "why best", "best to grow", "advantages of", "ಏಕೆ ಉತ್ತಮ", "क्यों सबसे अच्छा")
_LEAF_LOCATION = {
    "older": ("older leaves", "old leaves", "lower leaves", "ಹಳೆಯ ಎಲೆಗಳು", "पुरानी पत्तियाँ", "पुरानी पत्तियां"),
    "new": ("new leaves", "younger leaves", "upper leaves", "ಹೊಸ ಎಲೆಗಳು", "नई पत्तियाँ", "नई पत्तियां"),
    "both": ("both", "both leaves", "both types of leaves", "ಎರಡೂ", "दोनों"),
}
_STAGE_OPTIONS = {
    "en": ("Seedling", "Vegetative stage", "Flowering", "Fruiting"),
    "kn": ("ಸಸಿ ಹಂತ", "ಸಸ್ಯ ಬೆಳವಣಿಗೆ", "ಹೂವಾಡುವ ಹಂತ", "ಕಾಯಿ ಕಟ್ಟುವ ಹಂತ"),
    "hi": ("पौध अवस्था", "वानस्पतिक बढ़वार", "फूल आने की अवस्था", "फल बनने की अवस्था"),
    "te": ("నారు దశ", "ఎదుగుదల", "పూత దశ", "కాయ దశ"),
    "ta": ("நாற்று", "வளர்ச்சி நிலை", "பூக்கும் நிலை", "காய் பிடிக்கும் நிலை"),
}
_CEREAL_CROPS = {"rice", "wheat", "maize", "ragi", "jowar", "bajra", "foxtail"}
_GRAIN_STAGE = {"en": "Grain filling", "kn": "ಕಾಳು ತುಂಬುವ ಹಂತ", "hi": "दाना भरने की अवस्था",
                "te": "గింజ నిండే దశ", "ta": "தானியம் நிரம்பும் நிலை"}

def _stage_options(lang, crop_key=None):
    options = _STAGE_OPTIONS.get(lang, _STAGE_OPTIONS["en"])
    return (*options[:3], _GRAIN_STAGE.get(lang, _GRAIN_STAGE["en"])) if crop_key in _CEREAL_CROPS else options


_DISEASE_TERMS = {
    "blight": ("blight", "alternaria", "phytophthora"),
    "curl": ("leaf curl virus", "tolcv"),
    "wilt": ("fusarium wilt", "bacterial wilt"),
    "anthracnose": ("anthracnose", "dieback"),
    "blast": ("blast", "magnaporthe"),
    "borer": ("stem borer",),
    "rust": ("rust",),
    "armyworm": ("armyworm",),
    "bollworm": ("bollworm",),
    "thrips": ("thrips", "purple blotch"),
}


def _say(lang, en, kn, hi, te=None, ta=None):
    return {"kn": kn, "hi": hi, "te": te or en, "ta": ta or en}.get(lang, en)


def chat_language(requested, query, history=()):
    """Honor an explicit language; infer from the current script in Auto mode."""
    supported = {"en": "en-US", "kn": "kn-IN", "hi": "hi-IN", "te": "te-IN", "ta": "ta-IN"}
    raw = str(requested or "auto").lower()
    if raw[:2] in supported and raw != "auto":
        return supported[raw[:2]]
    # A bare English crop name can be a reply to a Kannada/Hindi prompt.
    def script(text):
        for low, high, code in ((0x0C80, 0x0CFF, "kn"), (0x0900, 0x097F, "hi"),
                                (0x0C00, 0x0C7F, "te"), (0x0B80, 0x0BFF, "ta")):
            if any(low <= ord(ch) <= high for ch in text):
                return supported[code]
        return None
    chosen = script(str(query or ""))
    if chosen:
        return chosen
    if len(_normalized(query).split()) <= 2:
        for prior in _recent_user_texts(history):
            if chosen := script(prior):
                return chosen
    return "en-US"


def _recent_user_texts(history):
    result = []
    for item in reversed((history or [])[-8:]):
        role = item.get("role", "") if isinstance(item, dict) else getattr(item, "role", "")
        text = item.get("content", item.get("text", "")) if isinstance(item, dict) else getattr(item, "content", "")
        if isinstance(role, str) and role.lower() in ("user", "human") and isinstance(text, str):
            result.append(_normalized(text[:1000]))
        if len(result) == 3:
            break
    return result


def _topic(q):
    return next((key for key, words in _TOPICS.items() if _contains(q, words)), None)


def dialogue_slots(query, history=()):
    q = _normalized(query).strip(" ?!.।")
    crops = detect_crops_in_text(q)
    stage = detect_stage_in_text(q)
    topic = _topic(q)
    leaf_location = next((kind for kind, words in _LEAF_LOCATION.items() if q in words), None)
    reference = _contains(q, _REFERENCES + _MORE) or bool(leaf_location) or q in {"no soil test", "no test yet", "not tested"}
    bare_crop = bool(crops and len(q.split()) <= 3 and not topic)
    bare_stage = bool(stage and len(q.split()) <= 5 and not topic)
    follow = reference or bare_crop or bare_stage or (not crops and bool(topic) and len(q.split()) <= 8)
    past_crop, past_stage, past_topic, past_location = [], None, None, None
    if follow and not _contains(q, _OTHER_DOMAIN):
        for earlier in _recent_user_texts(history):
            if _contains(earlier, _OTHER_DOMAIN):
                break
            earlier_crops = detect_crops_in_text(earlier)
            earlier_stage = detect_stage_in_text(earlier)
            earlier_topic = _topic(earlier)
            earlier_location = next((kind for kind, words in _LEAF_LOCATION.items() if earlier in words), None)
            if not (earlier_crops or earlier_stage or earlier_topic or earlier_location or _contains(earlier, _REFERENCES + _MORE)):
                break
            # A new explicit crop starts a new context. Never reuse a different crop's stage.
            if earlier_crops and ((crops and set(earlier_crops) != set(crops))
                                  or (past_crop and set(earlier_crops) != set(past_crop))):
                if not past_crop:
                    past_stage, past_topic, past_location = None, None, None
                break
            if not past_crop and earlier_crops:
                past_crop = earlier_crops
            if past_stage is None and earlier_stage:
                past_stage = earlier_stage
            if past_topic is None and earlier_topic:
                past_topic = earlier_topic
            if past_location is None and earlier_location:
                past_location = earlier_location
    resolved = crops or past_crop
    return {"crops": resolved, "stage": stage or (past_stage if len(resolved) == 1 else None),
            "topic": topic or past_topic, "current_topic": topic, "reference": reference,
            "leaf_location": leaf_location or past_location,
            "tomorrow": _contains(q, _TOMORROW), "more": _contains(q, _MORE),
            "spray_weather": _contains(q, _SPRAY_WEATHER), "q": q}


def needs_saved_crop(query, history=()):
    s = dialogue_slots(query, history)
    # Access farm records only for a personal question with no explicit crop.
    return not s["crops"] and s["topic"] == "fertilizer" and _contains(
        s["q"], ("my", "our", "ನನ್ನ", "ನಮ್ಮ", "मेरी", "मेरे", "मेरा"))


def dialogue_suggestions(query, language, history=()):
    lang = _normalize_lang_code(language, query)
    slots = dialogue_slots(query, history)
    if slots["topic"] == "fertilizer" and not slots["crops"]:
        return list(_say(lang, ("Tomato", "Rice", "Ragi", "Chilli"), ("ಟೊಮೆಟೊ", "ಭತ್ತ", "ರಾಗಿ", "ಮೆಣಸಿನಕಾಯಿ"),
                         ("टमाटर", "धान", "रागी", "मिर्च"), ("టమోటా", "వరి", "రాగి", "మిరప"), ("தக்காளி", "நெல்", "கேழ்வரகு", "மிளகாய்")))
    if slots["topic"] == "fertilizer" and not slots["stage"] and len(slots["crops"]) == 1:
        return list(_stage_options(lang, slots["crops"][0]))
    if slots["topic"] == "disease" and len(slots["crops"]) == 1 and not slots["leaf_location"]:
        return list(_say(lang, ("Older leaves", "New leaves", "Both leaves"), ("ಹಳೆಯ ಎಲೆಗಳು", "ಹೊಸ ಎಲೆಗಳು", "ಎರಡೂ"),
                         ("पुरानी पत्तियाँ", "नई पत्तियाँ", "दोनों")))
    if len(slots["crops"]) == 1 and not slots["topic"]:
        crop_name = _CROP_LOOKUP[slots["crops"][0]]["name"]
        return list(_say(lang, (f"{crop_name} fertilizer", f"{crop_name} irrigation", f"{crop_name} disease"),
                         (f"{crop_name} ಗೊಬ್ಬರ", f"{crop_name} ನೀರಾವರಿ", f"{crop_name} ರೋಗ"),
                         (f"{crop_name} खाद", f"{crop_name} सिंचाई", f"{crop_name} रोग")))
    # Explicit, self-contained next questions; never suggest a dosage or invent symptoms.
    return list(_say(lang, ("How do I check soil moisture?", "How can I scan my crop?", "How can I talk to an expert?"),
                     ("ಮಣ್ಣಿನ ತೇವಾಂಶ ಪರಿಶೀಲಿಸುವುದು ಹೇಗೆ?", "ಬೆಳೆ ಸ್ಕ್ಯಾನ್ ಮಾಡುವುದು ಹೇಗೆ?", "ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸುವುದು ಹೇಗೆ?"),
                     ("मिट्टी की नमी कैसे जांचें?", "फसल स्कैन कैसे करें?", "विशेषज्ञ से कैसे बात करें?"),
                     ("నేల తేమను ఎలా పరీక్షించాలి?", "పంటను ఎలా స్కాన్ చేయాలి?"),
                     ("மண் ஈரத்தை எப்படி சரிபார்ப்பது?", "பயிரை எப்படி ஸ்கேன் செய்வது?")))


def _ask_crop(lang, symptom=False):
    if symptom:
        return _say(lang, "Which crop has the problem? Tell me the crop name first, and then we can narrow down the symptoms.",
                    "ಯಾವ ಬೆಳೆಗೆ ಸಮಸ್ಯೆ ಇದೆ? ಮೊದಲು ಬೆಳೆಯ ಹೆಸರನ್ನು ತಿಳಿಸಿ; ನಂತರ ಲಕ್ಷಣಗಳನ್ನು ಪರಿಶೀಲಿಸೋಣ.",
                    "किस फसल में समस्या है? पहले फसल का नाम बताइए, फिर लक्षण समझेंगे।",
                    "ఏ పంటకు సమస్య ఉంది? ముందు పంట పేరు చెప్పండి.", "எந்த பயிரில் பிரச்சினை? முதலில் பயிரின் பெயரைச் சொல்லுங்கள்.")
    return _say(lang, "Which crop are you growing? I’ll ask about its growth stage next so the guidance is relevant.",
                "ನೀವು ಯಾವ ಬೆಳೆ ಬೆಳೆಯುತ್ತಿದ್ದೀರಿ? ನಂತರ ಬೆಳವಣಿಗೆಯ ಹಂತದ ಬಗ್ಗೆ ಕೇಳುತ್ತೇನೆ.",
                "आप कौन-सी फसल उगा रहे हैं? फिर उसकी विकास अवस्था पूछूँगा।",
                "మీరు ఏ పంట సాగు చేస్తున్నారు?", "நீங்கள் எந்த பயிரை வளர்க்கிறீர்கள்?")


def _ask_stage(crop, lang, crop_key=None):
    choices = " / ".join(_stage_options(lang, crop_key))
    return _say(lang, f"What stage is your **{crop}** crop in? {choices}?",
                f"ನಿಮ್ಮ **{crop}** ಬೆಳೆ ಯಾವ ಹಂತದಲ್ಲಿದೆ? {choices}?",
                f"आपकी **{crop}** फसल किस अवस्था में है? {choices}?",
                f"మీ **{crop}** పంట ఏ దశలో ఉంది? {choices}?", f"உங்கள் **{crop}** பயிர் எந்த நிலையில் உள்ளது? {choices}?")


def _symptom_clarification(crop, lang):
    return _say(lang, f"For **{crop}**, these symptoms alone are not enough to identify a disease. Are older leaves, new leaves, or both affected? Please use Crop Scan or consult an expert for confirmation.",
                f"**{crop}** ಬೆಳೆಯಲ್ಲಿ ಈ ಲಕ್ಷಣಗಳಿಂದ ಮಾತ್ರ ರೋಗವನ್ನು ಖಚಿತಪಡಿಸಲಾಗುವುದಿಲ್ಲ. ಹಳೆಯ ಎಲೆಗಳಿಗೋ ಹೊಸ ಎಲೆಗಳಿಗೋ ಎರಡಕ್ಕೂ ಸಮಸ್ಯೆಯಿದೆಯೇ? ಬೆಳೆ ಸ್ಕ್ಯಾನ್ ಅಥವಾ ತಜ್ಞರ ಸಲಹೆ ಪಡೆಯಿರಿ.",
                f"**{crop}** में सिर्फ इन लक्षणों से रोग तय नहीं हो सकता। पुरानी पत्तियाँ, नई पत्तियाँ या दोनों प्रभावित हैं? फसल स्कैन या विशेषज्ञ से पुष्टि करें।",
                f"**{crop}** లో ఈ లక్షణాలు మాత్రమే వ్యాధిని నిర్ధారించవు. పాత ఆకులా కొత్త ఆకులా ప్రభావితమయ్యాయి?",
                f"**{crop}** பயிரில் இந்த அறிகுறிகள் மட்டும் நோயை உறுதி செய்யாது. பழைய இலைகளா புதிய இலைகளா பாதிக்கப்பட்டுள்ளன?")


def _weather_caution(lang, weather_info, tomorrow):
    if weather_info:
        try:
            fetched = datetime.fromisoformat(weather_info["fetched_at"])
            fresh = fetched.tzinfo is not None and -60 <= (datetime.now(timezone.utc) - fetched).total_seconds() <= 1800
            if not fresh or weather_info.get("source") not in {"OpenWeatherMap", "Open-Meteo"}:
                weather_info = None
        except (TypeError, ValueError, KeyError):
            weather_info = None
    if tomorrow or not weather_info:
        return _say(lang, "I can’t verify the requested spray conditions from current data. Check the dated forecast, product label and local conditions before deciding to spray. I cannot confirm a safe spray window.",
                    "ಕೇಳಿದ ಸಿಂಪಡಣೆ ಪರಿಸ್ಥಿತಿಯನ್ನು ಈಗಿನ ಮಾಹಿತಿಯಿಂದ ಖಚಿತಪಡಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ಹವಾಮಾನ ಮುನ್ಸೂಚನೆ, ಲೇಬಲ್ ಮತ್ತು ಸ್ಥಳೀಯ ಪರಿಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ.",
                    "उपलब्ध जानकारी से छिड़काव की स्थिति की पुष्टि नहीं हो सकती। तारीख वाला पूर्वानुमान, उत्पाद लेबल और स्थानीय स्थिति जांचें।",
                    "అందుబాటులోని సమాచారంతో పిచికారీ భద్రతను నిర్ధారించలేను.", "கிடைத்த தகவலால் தெளிப்பு பாதுகாப்பை உறுதி செய்ய முடியாது.")
    observed = ", ".join(f"{label}: {weather_info[key]}{unit}" for key, label, unit in
                         (("temperature", "Temperature", "°C"), ("wind_speed", "Wind", " m/s"),
                          ("rain_probability", "Rain probability", "%")) if weather_info.get(key) is not None)
    if not observed:
        return _weather_caution(lang, None, False)
    evidence = f"{weather_info['source']}, {weather_info['fetched_at']} — {observed}"
    return _say(lang, f"Recent weather ({evidence}). These are not a guarantee that spraying is safe. Check the product label, local wind and rain forecast before deciding.",
                f"ಇತ್ತೀಚಿನ ಹವಾಮಾನ ({evidence}). ಇವು ಸಿಂಪಡಣೆ ಸುರಕ್ಷಿತ ಎನ್ನುವುದಕ್ಕೆ ಖಾತರಿಯಲ್ಲ. ಲೇಬಲ್ ಮತ್ತು ಸ್ಥಳೀಯ ಹವಾಮಾನ ಪರಿಶೀಲಿಸಿ.",
                f"हाल का मौसम ({evidence})। इससे छिड़काव सुरक्षित होने की गारंटी नहीं मिलती। लेबल और स्थानीय मौसम जांचें।")


def build_agronomy_expert_response(
    query: str, language: str = "en-US", user_context: str = "",
    weather_info: Optional[Dict[str, Any]] = None, history: Optional[List[Any]] = None
) -> str:
    q = _normalized(query)
    lang = _normalize_lang_code(language, query)
    for data in EDUCATIONAL_TOPICS.values():
        if _contains(q, data["keywords"]):
            return data.get(lang, data["en"])

    slots = dialogue_slots(query, history)
    crops, stage, topic = slots["crops"], slots["stage"], slots["topic"]
    if len(crops) > 1:
        return _say(lang, f"Which crop do you want to focus on: **{' / '.join(_CROP_LOOKUP[c]['name'] for c in crops)}**?",
                    f"ಯಾವ ಬೆಳೆಯ ಬಗ್ಗೆ ತಿಳಿಯಬೇಕು: **{' / '.join(_CROP_LOOKUP[c]['name'] for c in crops)}**?",
                    f"किस फसल पर ध्यान देना है: **{' / '.join(_CROP_LOOKUP[c]['name'] for c in crops)}**?")
    crop = _CROP_LOOKUP[crops[0]] if crops else None
    name = crop["name"] if crop else None

    # Never treat today's measurements as tomorrow's forecast or approve spraying.
    if slots["spray_weather"] or topic in ("weather", "pesticide"):
        return _weather_caution(lang, weather_info, slots["tomorrow"])
    if slots["tomorrow"]:
        subject = f"**{name}**" if name else "the crop"
        return _say(lang, f"I can’t assess whether tomorrow is suitable for {subject} without a dated local forecast and the planned activity. Are you planning planting, irrigation, or harvesting?",
                    f"ನಾಳೆ {subject} ಬೆಳೆಗೆ ಸೂಕ್ತವೇ ಎಂದು ಹೇಳಲು ಸ್ಥಳೀಯ ಹವಾಮಾನ ಮುನ್ಸೂಚನೆ ಮತ್ತು ಮಾಡುವ ಕೆಲಸದ ಮಾಹಿತಿ ಬೇಕು. ಬಿತ್ತನೆ, ನೀರಾವರಿ ಅಥವಾ ಕೊಯ್ಲು ಮಾಡಲು ಯೋಜಿಸಿದ್ದೀರಾ?",
                    f"कल {subject} के लिए उपयुक्त है या नहीं, यह जानने के लिए स्थानीय मौसम पूर्वानुमान और नियोजित काम चाहिए। बुवाई, सिंचाई या कटाई करनी है?")

    if crop and (_contains(q, _SUITABILITY) or (_contains(q, ("why",)) and _contains(q, ("best",)))) and topic is None:
        return _say(lang, f"I can't determine whether **{name}** is the best crop without the season, soil type and available water. Which growing season are you planning for?",
                    f"ಋತು, ಮಣ್ಣಿನ ವಿಧ ಮತ್ತು ನೀರಿನ ಲಭ್ಯತೆ ತಿಳಿಯದೆ **{name}** ಸೂಕ್ತವೇ ಎಂದು ನಿರ್ಧರಿಸಲಾಗುವುದಿಲ್ಲ. ಯಾವ ಋತುವಿಗೆ ಯೋಜನೆ?",
                    f"मौसम, मिट्टी और पानी जाने बिना **{name}** को सबसे उपयुक्त नहीं कह सकता। किस मौसम में खेती की योजना है?")

    # Symptoms take precedence over stage mentions; neither a symptom nor a
    # disease named in conversation is a confirmed diagnosis.
    if topic == "disease":
        if not crop:
            return _ask_crop(lang, symptom=True)
        # Named conditions are informational, not a diagnosis. Do not infer a
        # disease from generic words in disease names (such as "leaf" or "rot").
        candidates = [info for key, info in crop.get("common_diseases", {}).items()
                      if _contains(q, _DISEASE_TERMS.get(key, ())) ]
        if len(candidates) == 1:
            info = candidates[0]
            title = info["name"]
            if lang == "en":
                return (f"**{title} — general information, not a confirmed diagnosis.**\n\n"
                        f"Signs to compare: {info['symptoms']}\n\n"
                        "Do the visible symptoms match? Use Crop Scan or consult an expert before choosing a treatment.")
            return _say(lang, f"**{title}** is a possible subject for review, not a confirmed diagnosis. Describe the visible signs or use Crop Scan.",
                        f"**{title}** ಕುರಿತು ಪರಿಶೀಲಿಸಬಹುದು; ಇದು ಖಚಿತ ರೋಗನಿರ್ಣಯವಲ್ಲ. ಲಕ್ಷಣಗಳನ್ನು ವಿವರಿಸಿ ಅಥವಾ ಬೆಳೆ ಸ್ಕ್ಯಾನ್ ಬಳಸಿ.",
                        f"**{title}** की जानकारी उपलब्ध है, लेकिन यह पक्का निदान नहीं है। लक्षण बताएं या फसल स्कैन करें।")
        if slots["leaf_location"]:
            if slots["current_topic"] == "disease" or any(_contains(p, ("yellow", "yellowing", "spots", "curl", "curling", "wilt", "wilting", "ಹಳದಿ", "ಕಲೆ", "ಸುರುಳಿ", "पीली", "धब्बे")) for p in _recent_user_texts(history)):
                return _say(lang, f"Thanks — the affected leaves and symptoms help narrow down the issue in **{name}**. Text alone cannot confirm the cause. Please scan the affected leaves or ask an agronomist before treating.",
                            f"ಧನ್ಯವಾದಗಳು — ಎಲೆಗಳ ಸ್ಥಳ ಮತ್ತು ಲಕ್ಷಣಗಳು **{name}** ಸಮಸ್ಯೆಯನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳಲು ಸಹಾಯ ಮಾಡುತ್ತವೆ. ಖಚಿತಪಡಿಸಲು ಬೆಳೆ ಸ್ಕ್ಯಾನ್ ಅಥವಾ ತಜ್ಞರ ಸಲಹೆ ಪಡೆಯಿರಿ.",
                            f"धन्यवाद — प्रभावित पत्तियों और लक्षणों से **{name}** की समस्या समझने में मदद मिलती है। इलाज से पहले स्कैन या विशेषज्ञ से पुष्टि करें।")
            return _say(lang, f"Thanks. For **{name}**, what do those leaves look like: yellowing, distinct spots, curling, or wilting?",
                        f"ಧನ್ಯವಾದಗಳು. **{name}** ಎಲೆಗಳಲ್ಲಿ ಹಳದಿ ಬಣ್ಣ, ಕಲೆ, ಸುರುಳಿ ಅಥವಾ ಬಾಡುವಿಕೆ ಇದೆಯೇ?",
                        f"धन्यवाद। **{name}** की उन पत्तियों में पीलापन, धब्बे, मुड़ना या मुरझाना है?")
        return _symptom_clarification(name, lang)

    if topic == "fertilizer":
        if not crop:
            # The existing caller supplies consenting owner-scoped crop names only.
            saved = detect_crops_in_text(user_context) if user_context else []
            if len(saved) == 1:
                saved_name = _CROP_LOOKUP[saved[0]]["name"]
                return _say(lang, f"Your saved crops include **{saved_name}**. Is that the crop you mean, or a different one?",
                            f"ನಿಮ್ಮ ಉಳಿಸಿದ ಬೆಳೆಗಳಲ್ಲಿ **{saved_name}** ಇದೆ. ಅದೇ ಬೆಳೆಯೇ ಅಥವಾ ಬೇರೆ ಬೆಳೆಯೇ?",
                            f"आपकी दर्ज फसल में **{saved_name}** है। क्या उसी की बात है या किसी और फसल की?")
            return _ask_crop(lang)
        if not stage:
            background = _say(lang,
                "Fertilizer selection depends on growth stage and a soil test for nitrogen, phosphorus and potassium (NPK), not crop name alone.",
                "ಗೊಬ್ಬರದ ಆಯ್ಕೆ ಬೆಳವಣಿಗೆಯ ಹಂತ ಮತ್ತು ಸಾರಜನಕ, ರಂಜಕ, ಪೊಟ್ಯಾಸಿಯಮ್ (NPK) ಮಣ್ಣಿನ ಪರೀಕ್ಷೆಯನ್ನು ಅವಲಂಬಿಸುತ್ತದೆ.",
                "खाद का चयन विकास अवस्था और नाइट्रोजन, फास्फोरस, पोटैशियम (NPK) की मिट्टी जांच पर निर्भर करता है।")
            return background + "\n\n" + _ask_stage(name, lang, crops[0])
        if slots["q"] in {"no soil test", "no test yet", "not tested"}:
            return _say(lang, f"Without a soil test for **{name}**, avoid guessing a fertilizer dose. Open the soil tools or ask a local agronomist to help interpret a test before selecting a product.",
                        f"**{name}** ಬೆಳೆಗೆ ಮಣ್ಣು ಪರೀಕ್ಷೆ ಇಲ್ಲದೆ ಗೊಬ್ಬರದ ಪ್ರಮಾಣ ಊಹಿಸಬೇಡಿ. ಮಣ್ಣು ಪರೀಕ್ಷೆ ಸಾಧನ ಅಥವಾ ತಜ್ಞರ ಸಹಾಯ ಪಡೆಯಿರಿ.",
                        f"**{name}** के लिए मिट्टी जांच के बिना खाद की मात्रा का अंदाजा न लगाएं। मिट्टी जांच या स्थानीय विशेषज्ञ की सहायता लें।")
        stage_name = _stage_options(lang, crops[0])[("seedling", "vegetative", "flowering", "fruiting").index(stage)]
        if crops[0] not in CROP_DATABASE:
            return _say(lang,
                f"**{name} — {stage_name}.** I recognize this crop, but I do not have a verified crop-specific fertilizer schedule. A soil test and previous fertilizer applications are needed before selecting a product or dose. Do you have a soil test result, or would you like to consult an agronomist?",
                f"**{name} — {stage_name}.** ಈ ಬೆಳೆಯನ್ನು ಗುರುತಿಸಿದ್ದೇನೆ, ಆದರೆ ಬೆಳೆಗೆ ನಿರ್ದಿಷ್ಟವಾಗಿ ಪರಿಶೀಲಿಸಿದ ಗೊಬ್ಬರ ವೇಳಾಪಟ್ಟಿ ನನ್ನಲ್ಲಿಲ್ಲ. ಮಣ್ಣು ಪರೀಕ್ಷೆ ಮತ್ತು ಹಿಂದಿನ ಗೊಬ್ಬರ ಬಳಕೆ ತಿಳಿದ ನಂತರವೇ ಗೊಬ್ಬರ ಆಯ್ಕೆಮಾಡಿ. ಮಣ್ಣು ಪರೀಕ್ಷೆಯ ವರದಿ ಇದೆಯೇ? ತಜ್ಞರ ಸಲಹೆ ಬೇಕೇ?",
                f"**{name} — {stage_name}।** मैं इस फसल को पहचानता हूँ, लेकिन मेरे पास इसकी सत्यापित खाद अनुसूची नहीं है। उत्पाद या मात्रा चुनने से पहले मिट्टी जांच और पिछली खाद की जानकारी चाहिए। क्या मिट्टी जांच की रिपोर्ट है, या विशेषज्ञ की सहायता चाहिए?")
        field_note = ""
        if lang == "en":
            action = crop.get("stages", {}).get(stage, {}).get("action", "")
            # Existing curated field observations, without treatment recipes or doses.
            if action and not re.search(r"\d|\b(?:spray|drench|apply|fertigat\w*|chemical|pesticide|fertilizer|urea|dose|destroy)\b", action, re.I):
                field_note = f"\n\nField observation: {action}"
        if crops[0] == "tomato" and stage == "flowering":
            field_note += "\n\n" + _say(lang,
                "During flowering, pay attention to potassium and balanced nutrition; avoid excessive nitrogen. A soil test helps decide whether supplementation is needed.",
                "ಹೂವಾಡುವ ಹಂತದಲ್ಲಿ ಪೊಟ್ಯಾಸಿಯಮ್ ಮತ್ತು ಸಮತೋಲಿತ ಪೋಷಣೆಗೆ ಗಮನ ಕೊಡಿ; ಅಧಿಕ ಸಾರಜನಕ ತಪ್ಪಿಸಿ. ಅಗತ್ಯವನ್ನು ಮಣ್ಣು ಪರೀಕ್ಷೆಯಿಂದ ನಿರ್ಧರಿಸಿ.",
                "फूल आने पर पोटैशियम और संतुलित पोषण पर ध्यान दें; अतिरिक्त नाइट्रोजन से बचें। जरूरत तय करने के लिए मिट्टी की जांच करें।")
        return _say(lang, f"**{name} — {stage_name}.**{field_note}\n\nNutrient needs depend on soil conditions and previous applications. Use a soil test to guide fertilizer choice. Do you have a soil test result?",
                    f"**{name} — {stage_name}.**{field_note}\n\nಪೋಷಕಾಂಶಗಳ ಅಗತ್ಯ ಮಣ್ಣು ಮತ್ತು ಹಿಂದಿನ ಗೊಬ್ಬರ ಬಳಕೆಯನ್ನು ಅವಲಂಬಿಸುತ್ತದೆ. ಮಣ್ಣಿನ ತೇವಾಂಶ ಹಾಗೂ ಲಕ್ಷಣಗಳನ್ನು ನೋಡಿ, ಮಣ್ಣು ಪರೀಕ್ಷೆಯ ಆಧಾರದಲ್ಲಿ ಗೊಬ್ಬರ ಆಯ್ಕೆಮಾಡಿ. ಮಣ್ಣಿನ ಪರೀಕ್ಷೆ ಮಾಡಿಸಿದ್ದೀರಾ?",
                    f"**{name} — {stage_name}।**{field_note}\n\nपोषण की जरूरत मिट्टी और पहले दिए गए उर्वरक पर निर्भर है। मिट्टी की नमी और लक्षण देखें, मिट्टी की जांच के आधार पर उर्वरक चुनें। क्या मिट्टी जांच की रिपोर्ट है?")

    if topic == "irrigation":
        label = f"**{name}.** " if name else ""
        return label + _say(lang, "Check whether the root-zone soil is moist or saturated before watering. Is your soil currently dry, moist, or waterlogged?",
                            "ನೀರು ಕೊಡುವ ಮೊದಲು ಬೇರುಗಳ ಸುತ್ತಲಿನ ಮಣ್ಣಿನ ತೇವಾಂಶ ಪರಿಶೀಲಿಸಿ. ಈಗ ಮಣ್ಣು ಒಣಗಿದೆಯೇ, ತೇವವಾಗಿದೆಯೇ ಅಥವಾ ನೀರು ನಿಂತಿದೆಯೇ?",
                            "सिंचाई से पहले जड़ों के आसपास मिट्टी की नमी देखें। अभी मिट्टी सूखी, नम या पानी भरी है?")

    if crop and slots["more"]:
        return _say(lang, f"**{name} — crop management.** Check soil moisture around the roots, inspect leaves regularly for changes, and use a soil test to plan nutrition. Which area would you like to explore: nutrition, irrigation, or pest management?",
                    f"**{name} — ಬೆಳೆ ನಿರ್ವಹಣೆ.** ಬೇರುಗಳ ಸುತ್ತ ಮಣ್ಣಿನ ತೇವಾಂಶ ಮತ್ತು ಎಲೆಗಳ ಬದಲಾವಣೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ. ಮಣ್ಣು ಪರೀಕ್ಷೆಯಿಂದ ಪೋಷಣೆ ಯೋಜಿಸಿ. ಪೋಷಣೆ, ನೀರಾವರಿ ಅಥವಾ ಕೀಟ ನಿರ್ವಹಣೆ ಬಗ್ಗೆ ಕೇಳಬೇಕೇ?",
                    f"**{name} — फसल प्रबंधन।** जड़ों के पास मिट्टी की नमी और पत्तियों के बदलाव जांचें। मिट्टी जांच से पोषण की योजना बनाएं। पोषण, सिंचाई या कीट प्रबंधन पर जानकारी चाहिए?")
    if crop and crops[0] not in CROP_DATABASE:
        return _say(lang,
            f"You're asking about **{name}**. I recognize the crop; which topic would you like help with: fertilizer, crop health, or irrigation?",
            f"ನೀವು **{name}** ಬಗ್ಗೆ ಕೇಳುತ್ತಿದ್ದೀರಿ. ಬೆಳೆಯನ್ನು ಗುರುತಿಸಿದ್ದೇನೆ. ಗೊಬ್ಬರ, ಬೆಳೆ ಆರೋಗ್ಯ ಅಥವಾ ನೀರಾವರಿ ಬಗ್ಗೆ ಸಹಾಯ ಬೇಕೇ?",
            f"आप **{name}** के बारे में पूछ रहे हैं। फसल की पहचान है। खाद, फसल स्वास्थ्य या सिंचाई में कौन-सी मदद चाहिए?")
    if crop:
        stages = ", ".join(_STAGE_OPTIONS.get(lang, _STAGE_OPTIONS["en"])[("seedling", "vegetative", "flowering", "fruiting").index(k)]
                           for k in crop.get("stages", {}) if k in ("seedling", "vegetative", "flowering", "fruiting"))
        return _say(lang, f"**{name}** — stages in the local guide: {stages or 'growth and harvest'}. Would you like help with crop health, fertilizer, or irrigation?",
                    f"ನೀವು **{name}** ಬಗ್ಗೆ ಕೇಳುತ್ತಿದ್ದೀರಿ. ಬೆಳೆ ಆರೋಗ್ಯ, ಗೊಬ್ಬರ ಅಥವಾ ನೀರಾವರಿಗೆ ಸಹಾಯ ಬೇಕೇ?",
                    f"आप **{name}** के बारे में पूछ रहे हैं। फसल स्वास्थ्य, खाद या सिंचाई में सहायता चाहिए?")
    if stage:
        return _ask_crop(lang)
    if q.strip(" ?!.।") in {"hi", "hello", "hey", "namaste", "namaskara", "ನಮಸ್ಕಾರ", "ನಮಸ್ತೆ", "नमस्ते", "नमस्कार"}:
        return format_conversational_intro(lang)
    return _say(lang, "I’m not sure what you mean yet. Could you rephrase your question or tell me which crop or app feature you need help with?",
                "ನಿಮ್ಮ ಪ್ರಶ್ನೆ ನನಗೆ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ. ಯಾವ ಬೆಳೆ ಅಥವಾ ಅಪ್ಲಿಕೇಶನ್ ವೈಶಿಷ್ಟ್ಯಕ್ಕೆ ಸಹಾಯ ಬೇಕು?",
                "आपका सवाल स्पष्ट नहीं हुआ। किस फसल या ऐप की सुविधा में सहायता चाहिए?",
                "మీ ప్రశ్న స్పష్టంగా లేదు. దయచేసి మరోలా అడగండి.", "உங்கள் கேள்வி தெளிவாக இல்லை. வேறு விதமாகக் கேளுங்கள்.")


# ─── FORMATTERS & MULTILINGUAL LOCALIZERS ─────────────────────────

def format_saved_crop_clarification(crop_name: str, lang_code: str) -> str:
    if lang_code == "hi":
        return (
            f"🌱 **आपकी फार्म प्रोफाइल के आधार पर परामर्श**\n\n"
            f"मैंने आपकी सहेजी गई फार्म प्रोफाइल देखी है, जिसमें आपकी **{crop_name}** की फसल दर्ज है।\n\n"
            f"• क्या आप अपनी **{crop_name}** फसल के लिए उर्वरक पूछना चाहते हैं, या किसी अन्य फसल के लिए?\n"
            f"• यदि **{crop_name}** है, तो कृपया बताएं कि यह वर्तमान में किस विकास अवस्था में है (जैसे वानस्पतिक बढ़वार, फूल आने का समय, या फल/दाना भरने का समय)?\n\n"
            f"आपके उत्तर के आधार पर मैं आपको सटीक बेसल और पर्णीय छिड़काव की खुराक बताऊंगा।"
        )
    elif lang_code == "kn":
        return (
            f"🌱 **ನಿಮ್ಮ ಜಮೀನಿನ ಪ್ರೊಫೈಲ್ ಆಧಾರಿತ ಸಲಹೆ**\n\n"
            f"ನಿಮ್ಮ ಪ್ರೊಫೈಲ್ ಪ್ರಕಾರ ನೀವು **{crop_name}** ಬೆಳೆ ಬೆಳೆಯುತ್ತಿರುವುದು ಕಂಡುಬಂದಿದೆ.\n\n"
            f"• ನೀವು ಈ **{crop_name}** ಬೆಳೆಗಾಗಿ ರಸಗೊಬ್ಬರ ಶಿಫಾರಸು ಬಯಸುತ್ತೀರಾ, ಅಥವಾ ಬೇರೆ ಬೆಳೆಯ ಕುರಿತಾಗಿಯೇ?\n"
            f"• **{crop_name}** ಆಗಿದ್ದರೆ, ಬೆಳೆ ಪ್ರಸ್ತುತ ಯಾವ ಹಂತದಲ್ಲಿದೆ (ಉದಾ. ಸಸಿ ಹಂತ, ಸಸ್ಯ ಬೆಳವಣಿಗೆ ಹಂತ, ಹೂವಾಡುವ ಹಂತ, ಅಥವಾ ಕಾಯಿ/ಕಾಳು ಕಟ್ಟುವ ಹಂತ)?\n\n"
            f"ನಿಮ್ಮ ಹಂತವನ್ನು ತಿಳಿಸಿದ ತಕ್ಷಣ ನಿಖರವಾದ ಪ್ರಮಾಣ ಮತ್ತು ವೇಳಾಪಟ್ಟಿಯನ್ನು ನೀಡುತ್ತೇನೆ."
        )
    elif lang_code == "te":
        return (
            f"🌱 **మీ వ్యవసాయ ప్రొఫైల్ ఆధారంగా సలహా**\n\n"
            f"మీరు **{crop_name}** పంటను సాగు చేస్తున్నట్లు మీ ప్రొఫైల్‌లో ఉంది.\n\n"
            f"• మీరు ఈ **{crop_name}** పంట కోసమే ఎరువుల సలహా అడుగుతున్నారా, లేదా వేరే పంట కోసమా?\n"
            f"• **{crop_name}** అయితే, అది ఇప్పుడు ఏ దశలో ఉంది (ఎదుగుదల దశ, పూత దశ, లేదా కాయ/గింజ దశ)?\n\n"
            f"దశను బట్టి సరైన మోతాదు వివరాలను తెలియజేస్తాను."
        )
    elif lang_code == "ta":
        return (
            f"🌱 **உங்கள் பண்ணை விவரக்குறிப்பு அடிப்படையிலான ஆலோசனை**\n\n"
            f"உங்கள் விவரக்குறிப்பில் நீங்கள் **{crop_name}** பயிரிட்டுள்ளதாகக் குறிப்பிடப்பட்டுள்ளது.\n\n"
            f"• நீங்கள் இந்த **{crop_name}** பயிருக்கான உரப் பரிந்துரையை விரும்புகிறீர்களா, அல்லது வேறு பயிருக்கா?\n"
            f"• **{crop_name}** எனில், தற்போது பயிர் எந்த வளர்ச்சி நிலையில் உள்ளது (வளர்ச்சி நிலை, பூக்கும் நிலை, அல்லது காய் பிடிக்கும் நிலை)?\n\n"
            f"உங்கள் பதிலை அடிப்படையாகக் கொண்டு துல்லியமான உர அட்டவணையை வழங்குகிறேன்."
        )

    return (
        f"🌱 **Advisory Based on Your Saved Farm Profile**\n\n"
        f"I see from your farm records that you are currently cultivating **{crop_name}**.\n\n"
        f"• Are you inquiring about your **{crop_name}** crop, or a different crop?\n"
        f"• If **{crop_name}**, what development stage is it in right now — **vegetative growth**, **flowering**, or **fruiting / grain filling**?\n\n"
        f"Let me know your crop and growth stage so I can provide the exact dosage and foliar spray schedule!"
    )


def format_no_crop_fertilizer_request(lang_code: str) -> str:
    if lang_code == "hi":
        return (
            "🌱 **उर्वरक की सही खुराक के लिए फसल और विकास अवस्था आवश्यक है**\n\n"
            "बिना फसल और उसकी वर्तमान अवस्था जाने कोई भी उर्वरक सीधे प्रयोग नहीं करना चाहिए। उदाहरण के लिए, फूल आने के समय अधिक यूरिया डालने से फूल झड़ने लगते हैं।\n\n"
            "**सटीक सिफारिश के लिए कृपया बताएं:**\n"
            "1. **आप कौन सी फसल उगा रहे हैं?** (जैसे टमाटर, धान, गेहूं, मिर्च, कपास, मक्का, आलू)\n"
            "2. **फसल वर्तमान में किस अवस्था में है?** (जैसे बुवाई/रोपाई, वानस्पतिक बढ़वार, फूल आने का समय, या फल/दाना बनने की अवस्था)\n"
            "3. **मिट्टी का प्रकार क्या है?** (जैसे काली मिट्टी, लाल दोमट, बलुई मिट्टी)"
        )
    elif lang_code == "kn":
        return (
            "🌱 **ಸೂಕ್ತ ರಸಗೊಬ್ಬರ ಶಿಫಾರಸಿಗೆ ಬೆಳೆಯ ಹೆಸರು ಮತ್ತು ಹಂತ ಅಗತ್ಯವಾಗಿದೆ**\n\n"
            "ಬೆಳೆಯ ಹೆಸರು ಮತ್ತು ಬೆಳವಣಿಗೆಯ ಹಂತ ತಿಳಿಯದೆ ರಸಗೊಬ್ಬರವನ್ನು ಅಂಧವಾಗಿ ಶಿಫಾರಸು ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ಹೂವಾಡುವ ಹಂತದಲ್ಲಿ ಅತಿಯಾದ ಯೂರಿಯಾ ಹಾಕಿದರೆ ಹೂವು ಉದುರಿ ಇಳುವರಿ ಕಡಿಮೆಯಾಗುತ್ತದೆ.\n\n"
            "**ನಿಖರ ಪ್ರಮಾಣ ತಿಳಿಯಲು ದಯವಿಟ್ಟು ತಿಳಿಸಿ:**\n"
            "1. **ನೀವು ಯಾವ ಬೆಳೆ ಬೆಳೆಯುತ್ತಿದ್ದೀರಿ?** (ಉದಾ. ಟೊಮೆಟೊ, ಭತ್ತ, ಗೋಧಿ, ಮೆಣಸಿನಕಾಯಿ, ಹತ್ತಿ, ಜೋಳ, ಆಲೂಗಡ್ಡೆ)\n"
            "2. **ಬೆಳೆ ಯಾವ ಹಂತದಲ್ಲಿದೆ?** (ಉದಾ. ಸಸಿ ಹಂತ, ಎಲೆ/ರೆಂಬೆ ಬೆಳವಣಿಗೆ, ಹೂವಾಡುವ ಹಂತ, ಅಥವಾ ಕಾಯಿ ಕಟ್ಟುವ ಹಂತ)\n"
            "3. **ಜಮೀನಿನ ಮಣ್ಣಿನ ವಿಧ ಯಾವುದು?** (ಉದಾ. ಕೆಂಪು ಮಣ್ಣು, ಕಪ್ಪು ಮಣ್ಣು, ಮರಳು ಮಿಶ್ರಿತ ಮಣ್ಣು)"
        )
    elif lang_code == "te":
        return (
            "🌱 **సరైన ఎరువుల సిఫార్సు కోసం పంట మరియు దశ అవసరం**\n\n"
            "పంట పేరు మరియు ఎదుగుదల దశ తెలియకుండా ఏ ఎరువునూ వాడకూడదు.\n\n"
            "**దయచేసి తెలియజేయండి:**\n"
            "1. **మీరు ఏ పంట సాగు చేస్తున్నారు?** (టమోటా, వరి, గోధుమ, మిరప, పత్తి, మొక్కజొన్న)\n"
            "2. **పంట ఏ దశలో ఉంది?** (నారు దశ, ఎదుగుదల దశ, పూత దశ, లేదా కాయ దశ)\n"
            "3. **నేల రకం ఏమిటి?** (నల్లరేగడి, ఎర్ర నేల)"
        )
    elif lang_code == "ta":
        return (
            "🌱 **சரியான உர பரிந்துரைக்கு பயிர் மற்றும் வளர்ச்சி நிலை தேவை**\n\n"
            "பயிரின் பெயர் மற்றும் அதன் நிலையை அறியாமல் எந்த உரத்தையும் பரிந்துரைக்க முடியாது.\n\n"
            "**தயவுசெய்து குறிப்பிடவும்:**\n"
            "1. **நீங்கள் எந்த பயிரை பயிரிடுகிறீர்கள்?** (தக்காளி, நெல், மிளகாய், பருத்தி, சோளம்)\n"
            "2. **பயிர் எந்த நிலையில் உள்ளது?** (வளர்ச்சி நிலை, பூக்கும் நிலை, அல்லது காய் பிடிக்கும் நிலை)\n"
            "3. **மண் வகை என்ன?** (செம்மண், கரிசல் மண்)"
        )

    return (
        "🌱 **Fertilizer Selection Requires Your Crop & Growth Stage**\n\n"
        "Fertilizer cannot be safely prescribed without knowing the specific crop and development stage. A blanket recommendation can cause fertilizer burn, excessive leaf foliage without fruit, or wasted expense.\n\n"
        "**To give you the exact dosage, please tell me:**\n"
        "1. **Which crop are you growing?** (e.g., Tomato, Paddy/Rice, Wheat, Chilli, Cotton, Maize, Potato)\n"
        "2. **What is its current growth stage?** (e.g., Seedling/Nursery, Vegetative growth, Flowering, or Fruiting/Grain filling)\n"
        "3. **What is your soil type?** (e.g., Red loamy, Black clay, Sandy loam)"
    )


def format_ask_growth_stage(crop_name: str, lang_code: str, baseline_guide: str = "") -> str:
    guide_block = f"**Baseline Nutrition:**\n• {baseline_guide}\n\n" if baseline_guide else ""

    if lang_code == "hi":
        guide_hi = f"**मूल पोषण दिशा-निर्देश:**\n• {baseline_guide}\n\n" if baseline_guide else ""
        return (
            f"बहुत बढ़िया! **{crop_name}** के लिए पोषण और उर्वरक की जरूरतें हर अवस्था में बदलती हैं।\n\n"
            f"{guide_hi}"
            f"**आपकी {crop_name} की फसल वर्तमान में किस अवस्था में है?**\n"
            f"• **वानस्पतिक बढ़वार (Vegetative growth)** — पौधे और शाखाओं का विकास\n"
            f"• **फूल आने की अवस्था (Flowering)** — कलियां और फूल खिल रहे हैं\n"
            f"• **फल/दाना बनने की अवस्था (Fruiting / Grain filling)** — फल या दाने विकसित हो रहे हैं\n\n"
            f"कृपया अवस्था बताएं ताकि मैं आपको बेसल खाद, पानी में घुलनशील NPK और सूक्ष्म पोषक तत्वों की सटीक मात्रा बता सकूं।"
        )
    elif lang_code == "kn":
        guide_kn = f"**ಆರಂಭಿಕ ಪೋಷಕಾಂಶ ಮಾರ್ಗಸೂಚಿ:**\n• {baseline_guide}\n\n" if baseline_guide else ""
        return (
            f"ಉತ್ತಮ! **{crop_name}** ಬೆಳೆಗೆ ಪ್ರತಿ ಹಂತದಲ್ಲೂ ಪೋಷಕಾಂಶಗಳ ಅವಶ್ಯಕತೆ ಭಿನ್ನವಾಗಿರುತ್ತದೆ.\n\n"
            f"{guide_kn}"
            f"**ನಿಮ್ಮ {crop_name} ಬೆಳೆ ಪ್ರಸ್ತುತ ಯಾವ ಹಂತದಲ್ಲಿದೆ?**\n"
            f"• **ಸಸ್ಯ ಬೆಳವಣಿಗೆ ಹಂತ (Vegetative stage)** — ಎಲೆ ಮತ್ತು ರೆಂಬೆಗಳ ಬಿರುಸಿನ ಬೆಳವಣಿಗೆ\n"
            f"• **ಹೂವಾಡುವ ಹಂತ (Flowering stage)** — ಹೂ ಮೊಗ್ಗುಗಳು ಅರಳುತ್ತಿರುವ ಸಮಯ\n"
            f"• **ಕಾಯಿ/ಕಾಳು ಕಟ್ಟುವ ಹಂತ (Fruiting / Grain filling)** — ಕಾಯಿ ಅಥವಾ ಕಾಳು ಬೆಳೆಯುತ್ತಿರುವ ಸಮಯ\n\n"
            f"ಬೆಳೆಯ ಹಂತ ತಿಳಿಸಿದರೆ ನಾನು ನಿಖರವಾದ ಗೊಬ್ಬರದ ವೇಳಾಪಟ್ಟಿ ಮತ್ತು ಸಿಂಪಡಣೆ ಪ್ರಮಾಣವನ್ನು ನೀಡುತ್ತೇನೆ."
        )
    elif lang_code == "te":
        return (
            f"చాలా మంచిది! **{crop_name}** పంటకు వివిధ దశల్లో వేర్వేరు ఎరువుల అవసరం ఉంటుంది.\n\n"
            f"{guide_block}"
            f"**మీ {crop_name} పంట ప్రస్తుతం ఏ దశలో ఉంది?**\n"
            f"• **ఎదుగుదల దశ (Vegetative)**\n"
            f"• **పూత దశ (Flowering)**\n"
            f"• **కాయ/గింజ దశ (Fruiting)**\n\n"
            f"దశను తెలియజేస్తే ఖచ్చితమైన ఎరువుల మోతాదును తెలియజేస్తాను."
        )
    elif lang_code == "ta":
        return (
            f"மிக நன்று! **{crop_name}** பயிரின் வளர்ச்சி நிலைக்கு ஏற்ப உரத் தேவைகள் மாறுபடும்.\n\n"
            f"{guide_block}"
            f"**உங்கள் {crop_name} பயிர் தற்போது எந்த நிலையில் உள்ளது?**\n"
            f"• **வளர்ச்சி நிலை (Vegetative)**\n"
            f"• **பூக்கும் நிலை (Flowering)**\n"
            f"• **காய் பிடிக்கும் நிலை (Fruiting)**\n\n"
            f"நிலையைக் குறிப்பிட்டால் துல்லியமான உர அட்டவணையை வழங்குகிறேன்."
        )

    return (
        f"Great! For **{crop_name}**, nutrient requirements change significantly across growth stages.\n\n"
        f"{guide_block}"
        f"**What stage is your {crop_name} crop in right now?**\n"
        f"• **Vegetative growth** (active leaf, stem, and root expansion)\n"
        f"• **Flowering stage** (flower clusters and buds opening)\n"
        f"• **Fruiting / Grain filling** (fruits sizing or grains filling)\n\n"
        f"Tell me the current stage, and I will provide the exact fertilizer dosage (basal NPK, water-soluble foliar sprays, and micronutrients)."
    )


def format_stage_specific_advice(crop_name: str, stage_key: str, stage_info: Dict[str, Any], lang_code: str, weather_info: Optional[Dict[str, Any]]) -> str:
    stage_title = stage_info.get("name", stage_key.title())
    fert = stage_info.get("fertilizer", "")
    action = stage_info.get("action", "")
    warning = stage_info.get("warning", "")

    weather_note = ""
    if weather_info and stage_key == "flowering":
        rain_prob = weather_info.get("rain_probability", 0)
        temp = weather_info.get("temperature", "")
        if int(rain_prob or 0) > 30:
            weather_note = f"\n• ⚠️ **Weather alert:** Rain probability is {rain_prob}%. Delay foliar nutrient spraying until sunny canopy conditions."
        elif temp and float(temp) > 33:
            weather_note = f"\n• ⚠️ **Heat advisory:** High temperature ({temp}°C) accelerates flower drop. Spray early morning before 9 AM."

    if lang_code == "hi":
        return (
            f"🌱 **{crop_name} के लिए उर्वरक और प्रबंधन — {stage_title}**\n\n"
            f"**उर्वरक और पोषण अनुसूची:**\n"
            f"{fert}\n\n"
            f"**महत्वपूर्ण कार्य:**\n"
            f"• {action}{weather_note}\n\n"
            f"**सावधानी:**\n"
            f"• {warning}"
        )
    elif lang_code == "kn":
        return (
            f"🌱 **{crop_name} ಬೆಳೆ ಪೋಷಕಾಂಶ ಮತ್ತು ನಿರ್ವಹಣೆ — {stage_title}**\n\n"
            f"**ರಸಗೊಬ್ಬರ ಮತ್ತು ಪೋಷಕಾಂಶಗಳ ವೇಳಾಪಟ್ಟಿ:**\n"
            f"{fert}\n\n"
            f"**ಮುಖ್ಯ ಕ್ರಮಗಳು:**\n"
            f"• {action}{weather_note}\n\n"
            f"**ಎಚ್ಚರಿಕೆ:**\n"
            f"• {warning}"
        )
    elif lang_code == "te":
        return (
            f"🌱 **{crop_name} ఎరువులు మరియు యాజమాన్యం — {stage_title}**\n\n"
            f"**ఎరువుల సిఫార్సు:**\n"
            f"{fert}\n\n"
            f"**చేయవలసిన పనులు:**\n"
            f"• {action}\n\n"
            f"**జాగ్రత్త:**\n"
            f"• {warning}"
        )
    elif lang_code == "ta":
        return (
            f"🌱 **{crop_name} உர மேலாண்மை — {stage_title}**\n\n"
            f"**உர அட்டவணை:**\n"
            f"{fert}\n\n"
            f"**முக்கிய நடவடிக்கைகள்:**\n"
            f"• {action}\n\n"
            f"**எச்சரிக்கை:**\n"
            f"• {warning}"
        )

    return (
        f"🌱 **{crop_name} Fertilizer & Field Management — {stage_title}**\n\n"
        f"**Recommended Fertilizer Schedule:**\n"
        f"{fert}\n\n"
        f"**Field Action Steps:**\n"
        f"• {action}{weather_note}\n\n"
        f"**Watch out for:**\n"
        f"• {warning}"
    )


def format_disease_response(crop_name: str, d_info: Dict[str, Any], lang_code: str, weather_info: Optional[Dict[str, Any]]) -> str:
    weather_note = ""
    if weather_info:
        rain = weather_info.get("rain_probability", 0)
        if rain and int(rain) > 30:
            weather_note = f"\n• ⚠️ Rain forecast risk is {rain}%. Delay foliar spraying until dry foliage."

    actions = "\n".join([f"• {act}" for act in d_info.get("action", [])])
    
    if lang_code == "hi":
        return (
            f"🌱 **त्वरित निदान: {crop_name} — {d_info['name']}**\n\n"
            f"**प्रमुख लक्षण:** {d_info.get('symptoms')}\n\n"
            f"**उपचार और कार्रवाई:**\n"
            f"{actions}\n{weather_note}\n\n"
            f"**सावधानी:**\n"
            f"• {d_info.get('warning')}\n\n"
            f"**अगला कदम:**\n"
            f"{d_info.get('next_step')}"
        )
    elif lang_code == "kn":
        return (
            f"🌱 **ತ್ವರಿತ ರೋಗ ನಿರ್ಣಯ: {crop_name} — {d_info['name']}**\n\n"
            f"**ಪ್ರಮುಖ ಲಕ್ಷಣಗಳು:** {d_info.get('symptoms')}\n\n"
            f"**ನಿರ್ವಹಣೆ ಮತ್ತು ಉಪಕ್ರಮಗಳು:**\n"
            f"{actions}\n{weather_note}\n\n"
            f"**ಎಚ್ಚರಿಕೆ:**\n"
            f"• {d_info.get('warning')}\n\n"
            f"**ಮುಂದಿನ ಹೆಜ್ಜೆ:**\n"
            f"{d_info.get('next_step')}"
        )

    return (
        f"🌱 **Quick Diagnosis: {crop_name} — {d_info['name']}**\n\n"
        f"**Key Symptoms:** {d_info.get('symptoms')}\n\n"
        f"**Recommended Actions:**\n"
        f"{actions}\n{weather_note}\n\n"
        f"**Watch for:**\n"
        f"• {d_info.get('warning')}\n\n"
        f"**Next step:**\n"
        f"{d_info.get('next_step')}"
    )


def format_crop_general_response(crop_data: Dict[str, Any], lang_code: str, weather_info: Optional[Dict[str, Any]]) -> str:
    name = crop_data["name"]
    stages_list = [s["name"] for s in crop_data.get("stages", {}).values()]
    stages_str = ", ".join(stages_list) if stages_list else "Seedling, Vegetative, Flowering, Fruiting"
    guide = crop_data.get("fertilizer_guide", "")

    if lang_code == "hi":
        return (
            f"🌱 **{name} फसल अवलोकन और मार्गदर्शन**\n\n"
            f"**प्रमुख अवस्थाएं:** {stages_str}\n\n"
            f"**उर्वरक अवलोकन:**\n"
            f"• {guide}\n\n"
            f"**मैं आपकी क्या मदद कर सकता हूँ?**\n"
            f"• अपनी फसल की वर्तमान विकास अवस्था बताएं (वानस्पतिक, फूल, या फल)।\n"
            f"• या यदि पत्तियों पर कोई धब्बे या बीमारी दिख रही है, तो उसके लक्षण बताएं!"
        )
    elif lang_code == "kn":
        return (
            f"🌱 **{name} ಬೆಳೆ ಅವಲೋಕನ ಮತ್ತು ಮಾರ್ಗದರ್ಶನ**\n\n"
            f"**ಪ್ರಮುಖ ಹಂತಗಳು:** {stages_str}\n\n"
            f"**ಪೋಷಕಾಂಶಗಳ ಅವಲೋಕನ:**\n"
            f"• {guide}\n\n"
            f"**ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?**\n"
            f"• ನಿಮ್ಮ ಬೆಳೆಯ ಪ್ರಸ್ತುತ ಹಂತವನ್ನು ತಿಳಿಸಿ (ಬೆಳವಣಿಗೆ, ಹೂವಾಡುವಿಕೆ, ಅಥವಾ ಕಾಯಿ ಕಟ್ಟುವಿಕೆ).\n"
            f"• ಅಥವಾ ಎಲೆಗಳಲ್ಲಿ ಯಾವುದೇ ರೋಗದ ಲಕ್ಷಣಗಳಿದ್ದರೆ ವಿವರ ನೀಡಿ!"
        )

    return (
        f"🌱 **Overview: {name} Management**\n\n"
        f"**Key Growth Stages:** {stages_str}\n\n"
        f"**Nutritional Overview:**\n"
        f"• {guide}\n\n"
        f"**How can I help you today?**\n"
        f"• Let me know your crop's current growth stage for custom fertilizer dosing.\n"
        f"• Or describe any foliar symptoms (spots, curl, yellowing) for pest and disease management!"
    )


def format_ambiguous_crop_clarification(crop_names_str: str, lang_code: str) -> str:
    if lang_code == "hi":
        return (
            f"🌱 **कृपया फसल स्पष्ट करें**\n\n"
            f"हमारी पिछली बातचीत में **{crop_names_str}** दोनों का उल्लेख हुआ है। आप इनमें से किस फसल के बारे में जानकारी चाहते हैं?"
        )
    elif lang_code == "kn":
        return (
            f"🌱 **ದಯವಿಟ್ಟು ಬೆಳೆಯನ್ನು ಸ್ಪಷ್ಟಪಡಿಸಿ**\n\n"
            f"ನಮ್ಮ ಹಿಂದಿನ ಸಂಭಾಷಣೆಯಲ್ಲಿ **{crop_names_str}** ಎರಡೂ ಬೆಳೆಗಳ ಪ್ರಸ್ತಾಪವಾಗಿದೆ. ನೀವು ಯಾವ ಬೆಳೆಯ ಕುರಿತು ಕೇಳುತ್ತಿದ್ದೀರಿ?"
        )
    return (
        f"🌱 **Clarification on Crop**\n\n"
        f"In our conversation we discussed **{crop_names_str}**. Which of these crops are you referring to?"
    )


def format_crop_suitability_reasons(crop_name: str, lang_code: str, weather_info: Optional[Dict[str, Any]]) -> str:
    weather_note = ""
    if weather_info:
        temp = weather_info.get("temperature", "")
        if temp:
            weather_note = f"\n• **Current Microclimate:** Local ambient temperature is {temp}°C, which supports healthy transpiration and metabolic vigor."

    if lang_code == "hi":
        return (
            f"🌱 **{crop_name} की उपयुक्तता और मुख्य लाभ**\n\n"
            f"**{crop_name}** की सिफारिश निम्नलिखित कृषि वैज्ञानिक कारणों से की जाती है:\n\n"
            f"1. **जलवायु और तापमान अनुकूलता:** यह स्थानीय तापमान और धूप में तेजी से वानस्पतिक और प्रजनन विकास करता है।\n"
            f"2. **मृदा और पोषण अनुकूलन:** अच्छी जल निकासी वाली दोमट और बलुई दोमट मिट्टी में इसकी जड़ें गहरी जाती हैं और बेसल NPK को तेजी से अवशोषित करती हैं।\n"
            f"3. **बाजार मांग और उपज क्षमता:** उच्च उपज और स्थानीय मंडियों में सतत मांग के कारण यह किसानों को उत्कृष्ट वित्तीय लाभ प्रदान करता है।\n"
            f"4. **सस्य प्रबंधन लचीलापन:** ड्रिप सिंचाई और उचित दूरी के साथ इसमें कीट-रोग जोखिम न्यूनतम रहता है।{weather_note}\n\n"
            f"क्या आप इसके लिए बुवाई, दूरी, या उर्वरक अनुसूची की जानकारी चाहते हैं?"
        )
    elif lang_code == "kn":
        return (
            f"🌱 **{crop_name} ಬೆಳೆಯ ಸೂಕ್ತತೆ ಮತ್ತು ಪ್ರಮುಖ ಅನುಕೂಲಗಳು**\n\n"
            f"**{crop_name}** ಬೆಳೆಯನ್ನು ಕೆಳಗಿನ ಕೃಷಿ ವೈಜ್ಞಾನಿಕ ಕಾರಣಗಳಿಗಾಗಿ ಶಿಫಾರಸು ಮಾಡಲಾಗಿದೆ:\n\n"
            f"1. **ಹವಾಮಾನ ಮತ್ತು ತಾಪಮಾನ ಹೊಂದಾಣಿಕೆ:** ಸ್ಥಳೀಯ ಸೂರ್ಯನ ಬೆಳಕು ಮತ್ತು ತಾಪಮಾನದಲ್ಲಿ ಈ ಬೆಳೆ ಉತ್ತಮವಾಗಿ ಚಿಗುರೊಡೆಯುತ್ತದೆ.\n"
            f"2. **ಮಣ್ಣಿನ ಸೂಕ್ತತೆ:** ಉತ್ತಮ ನೀರು ಬಸಿದುಹೋಗುವ ಕೆಂಪು ಗೋಡು ಮತ್ತು ಕಪ್ಪು ಮಣ್ಣಿನಲ್ಲಿ ಬೇರುಗಳು ಆಳವಾಗಿ ಇಳಿದು ಪೋಷಕಾಂಶಗಳನ್ನು ಹೀರಿಕೊಳ್ಳುತ್ತವೆ.\n"
            f"3. **ಮಾರುಕಟ್ಟೆ ಬೇಡಿಕೆ ಮತ್ತು ಆದಾಯ:** ಮಾರುಕಟ್ಟೆಯಲ್ಲಿ ನಿರಂತರ ಬೇಡಿಕೆ ಮತ್ತು ಹೆಚ್ಚಿನ ಇಳುವರಿ ಸಾಮರ್ಥ್ಯದಿಂದ ಆರ್ಥಿಕವಾಗಿ ಲಾಭದಾಯಕ.\n"
            f"4. **ನಿರ್ವಹಣಾ ಸುಲಭತೆ:** ಹನಿ ನೀರಾವರಿ ಪದ್ಧತಿಗೆ ಅತ್ಯುತ್ತಮವಾಗಿ ಸ್ಪಂದಿಸುತ್ತದೆ.{weather_note}\n\n"
            f"ನೀವು ಇದರ ನಾಟಿ ಅಂತರ ಅಥವಾ ರಸಗೊಬ್ಬರ ವೇಳಾಪಟ್ಟಿಯ ಬಗ್ಗೆ ತಿಳಿಯಲು ಬಯಸುವಿರಾ?"
        )

    return (
        f"🌱 **Agronomic Suitability & Advantages of {crop_name}**\n\n"
        f"**{crop_name}** is selected and recommended based on these verified agronomic factors:\n\n"
        f"1. **Agro-Climatic Alignment:** Excellent adaptation to ambient temperature regimes and sunlight patterns, maximizing photosynthetic carbon assimilation.\n"
        f"2. **Soil & Root Zone Compatibility:** Performs exceptionally well in well-drained loamy to sandy-loam soils with rapid uptake of basal Phosphorus and Potassium.\n"
        f"3. **High Yield Potential & Market Liquidity:** Features strong consumer demand across local markets with multiple harvesting flushes.\n"
        f"4. **Foliar Management Efficiency:** Highly responsive to micro-irrigation (drip) and water-soluble foliar nutrition (NPK 19:19:19 and 13:0:45).{weather_note}\n\n"
        f"Would you like recommendations on spacing, seed rate, or the fertilizer schedule for your {crop_name}?"
    )


def format_tomorrow_suitability(crop_name: str, lang_code: str, weather_info: Optional[Dict[str, Any]]) -> str:
    if weather_info:
        rain_prob = int(weather_info.get("rain_probability", 0) or 0)
        temp = weather_info.get("temperature", "--")
        wind = float(weather_info.get("wind_speed", 0) or 0)
        is_good = rain_prob < 30 and wind < 14

        if lang_code == "kn":
            verdict = "✅ **ನಾಳೆಯ ತೋಟದ ಕೆಲಸಗಳಿಗೆ ಅನುಕೂಲಕರವಾಗಿದೆ**" if is_good else "⚠️ **ನಾಳೆಯ ಕೆಲಸಗಳಿಗೆ ಮುನ್ನೆಚ್ಚರಿಕೆ ಅಗತ್ಯ**"
            rain_note = "ಮಳೆ ತೊಳೆಯುವ ಅಪಾಯ ಕಡಿಮೆ" if rain_prob < 30 else "ಮಳೆಯಿಂದ ಔಷಧ ತೊಳೆದುಹೋಗುವ ಅಪಾಯ ಹೆಚ್ಚು"
            wind_note = "ಗಾಳಿ ಕಡಿಮೆ ಇದೆ" if wind < 14 else "ಹೆಚ್ಚಿನ ಗಾಳಿ — ಸಿಂಪಡಣೆ ಮುಂದೂಡಿ"
            return (
                f"🌦️ **{crop_name} ಬೆಳೆಗೆ ನಾಳೆಯ ಹವಾಮಾನ ಮತ್ತು ಸೂಕ್ತತೆ**\n\n"
                f"{verdict}\n\n"
                f"• **ಮಳೆ ಸಾಧ್ಯತೆ:** {rain_prob}% ({rain_note})\n"
                f"• **ಗಾಳಿಯ ವೇಗ:** {wind} m/s ({wind_note})\n"
                f"• **ತಾಪಮಾನ:** ಸುಮಾರು {temp}°C\n\n"
                f"**ಸಲಹೆ:** ಎಲೆಗಳಿಗೆ ಸಿಂಪಡಣೆ ಅಥವಾ ಪೋಷಕಾಂಶಗಳನ್ನು ಬೆಳಿಗ್ಗೆ 6:30 – 9:30 ಗಂಟೆಯೊಳಗೆ ನೀಡಿ."
            )

        if lang_code == "hi":
            verdict = "✅ **कल खेत के कार्यों के लिए मौसम अनुकूल है**" if is_good else "⚠️ **कल छिड़काव व खेत कार्यों में सावधानी रखें**"
            rain_note = "बारिश से धुलने का खतरा कम" if rain_prob < 30 else "बारिश से दवा धुलने का अधिक खतरा"
            wind_note = "हवा धीमी व सुरक्षित" if wind < 14 else "तेज हवा — छिड़काव में बहाव हो सकता है"
            return (
                f"🌦️ **{crop_name} के लिए कल का मौसम और उपयुक्तता**\n\n"
                f"{verdict}\n\n"
                f"• **बारिश की संभावना:** {rain_prob}% ({rain_note})\n"
                f"• **हवा की गति:** {wind} m/s ({wind_note})\n"
                f"• **तापमान:** लगभग {temp}°C\n\n"
                f"**सलाह:** छिड़काव सुबह 6:30 से 9:30 के बीच करें जब हवा शांत हो।"
            )

        verdict = "✅ **Tomorrow is suitable for field operations**" if is_good else "⚠️ **Caution advised for tomorrow's field operations**"
        return (
            f"🌦️ **Tomorrow's Weather & Field Suitability for {crop_name}**\n\n"
            f"{verdict}\n\n"
            f"**Forecast Indicators:**\n"
            f"• **Rain Risk:** {rain_prob}% ({'Safe from rain wash-off' if rain_prob < 30 else 'High risk of rain washing away foliar sprays'})\n"
            f"• **Wind Speed:** {wind} m/s ({'Low drift risk' if wind < 14 else 'High wind may cause spray drift'})\n"
            f"• **Temperature:** Approx. {temp}°C\n\n"
            f"**Recommendation:** Schedule any foliar nutrition or pesticide spraying during early morning (6:30 AM – 9:30 AM) when wind is calm."
        )

    if lang_code == "kn":
        return (
            f"🌦️ **{crop_name} ಬೆಳೆಗೆ ನಾಳೆಯ ಕ್ಷೇತ್ರ ಸೂಕ್ತತೆ**\n\n"
            f"ಆಕಾಶ ಸ್ಪಷ್ಟವಾಗಿದ್ದರೆ ಕಳೆ ತೆಗೆಯುವುದು ಮತ್ತು ಗೊಬ್ಬರ ಹಾಕುವುದು ಸಾಮಾನ್ಯವಾಗಿ ಮುಂದುವರಿಸಬಹುದು.\n\n"
            f"• ಸಿಂಪಡಣೆ ಮಾಡುವಾಗ ಗಾಳಿಯ ವೇಗ 12 km/h ಗಿಂತ ಕಡಿಮೆ ಇದ್ದು 4 ಗಂಟೆ ಮಳೆ ಇರಬಾರದು.\n"
            f"• ಬುಡದಲ್ಲಿ ನೀರು ನಿಲ್ಲದಂತೆ ನೋಡಿಕೊಳ್ಳಿ."
        )
    if lang_code == "hi":
        return (
            f"🌦️ **{crop_name} के लिए कल के खेत कार्य की उपयुक्तता**\n\n"
            f"मौसम साफ रहने पर निराई-गुड़ाई और खाद डालना सामान्य रूप से किया जा सकता है।\n\n"
            f"• छिड़काव के समय हवा 12 km/h से कम हो और 4 घंटे तक बारिश की संभावना न हो।\n"
            f"• जड़ों के पास पानी जमा न होने दें।"
        )

    return (
        f"🌦️ **Field Suitability for {crop_name}**\n\n"
        f"Based on seasonal meteorological patterns, field operations like weeding and basal fertilizer application can proceed normally under clear skies.\n\n"
        f"• If spraying agrochemicals, ensure wind speed is below 12 km/h and no rain is expected within 4 hours.\n"
        f"• For irrigation, avoid standing water around the stem zone."
    )


def format_tell_me_more(crop_name: str, stage_key: Optional[str], lang_code: str, crop_data: Dict[str, Any]) -> str:
    stage_text = f" ({stage_key.title()} Stage)" if stage_key else ""
    guide = crop_data.get("fertilizer_guide", "")
    diseases = crop_data.get("common_diseases", {})
    dis_names = ", ".join([d.get("name", k) for k, d in list(diseases.items())[:2]])

    if lang_code == "kn":
        return (
            f"🌱 **ವಿವರವಾದ ಬೆಳೆ ನಿರ್ವಹಣಾ ಮಾರ್ಗದರ್ಶಿ: {crop_name}**\n\n"
            f"ಉತ್ತಮ ಇಳುವರಿ ಮತ್ತು ಬೆಳೆ ಆರೋಗ್ಯಕ್ಕಾಗಿ ಮುಖ್ಯ ಕ್ರಮಗಳು:\n\n"
            f"1. **ಸಮಗ್ರ ಕೀಟ ನಿರ್ವಹಣೆ (IPM):**\n"
            f"   • ಬಿಳಿನೊಣ ಮತ್ತು ಹೇನು ನಿಯಂತ್ರಣಕ್ಕೆ ಎಕರೆಗೆ 15 ಹಳದಿ ಅಂಟು ಬಲೆಗಳನ್ನು ಅಳವಡಿಸಿ.\n"
            f"   • ಗಮನಿಸಬೇಕಾದ ಮುಖ್ಯ ರೋಗಗಳು: {dis_names}.\n"
            f"   • ಪ್ರತಿ 14 ದಿನಗಳಿಗೊಮ್ಮೆ ಬೇವಿನ ಎಣ್ಣೆ (3–5 ml/ಲೀ) ಸಿಂಪಡಿಸಿ.\n\n"
            f"2. **ಪೋಷಕಾಂಶ ನಿರ್ವಹಣೆ:**\n"
            f"   • {guide}\n\n"
            f"3. **ಮಣ್ಣಿನ ಆರೋಗ್ಯ ಮತ್ತು ನೀರಾವರಿ:**\n"
            f"   • ಕೊಟ್ಟಿಗೆ ಗೊಬ್ಬರದೊಂದಿಗೆ ಟ್ರೈಕೋಡರ್ಮಾ ಬೆರೆಸಿ ಹಾಕಿ; ಸಂಜೆ ತಡವಾಗಿ ಎಲೆಗಳ ಮೇಲೆ ನೀರು ಸಿಂಪಡಿಸಬೇಡಿ."
        )

    if lang_code == "hi":
        return (
            f"🌱 **विस्तृत फसल प्रबंधन गाइड: {crop_name}**\n\n"
            f"बेहतर फसल स्वास्थ्य और अधिक उपज के मुख्य उपाय:\n\n"
            f"1. **एकीकृत कीट प्रबंधन (IPM):**\n"
            f"   • सफेद मक्खी और माहू से बचाव के लिए प्रति एकड़ 15 पीले चिपचिपे ट्रैप लगाएं।\n"
            f"   • प्रमुख रोग जिन पर नजर रखें: {dis_names}.\n"
            f"   • हर 14 दिन में नीम का तेल (3–5 ml/लीटर) छिड़कें।\n\n"
            f"2. **संतुलित पोषण:**\n"
            f"   • {guide}\n\n"
            f"3. **मिट्टी स्वास्थ्य और सिंचाई:**\n"
            f"   • गोबर की खाद में ट्राइकोडर्मा मिलाएं और शाम देर से पत्तियों को गीला करने से बचें।"
        )

    return (
        f"🌱 **Comprehensive Management Guide: {crop_name}{stage_text}**\n\n"
        f"Here are the deeper agronomic practices to optimize health and harvest quality:\n\n"
        f"1. **Integrated Pest Management (IPM):**\n"
        f"   • Install 15 yellow sticky traps per acre for whitefly and aphids.\n"
        f"   • Major disease risks to monitor: {dis_names}.\n"
        f"   • Apply prophylactic cold-pressed Neem Oil (3-5 ml/L) every 14 days.\n\n"
        f"2. **Precision Nutrition:**\n"
        f"   • {guide}\n"
        f"   • Supplement secondary nutrients: Apply Magnesium Sulphate (5 kg/acre) and Boron (1 g/L foliar spray) during reproductive onset.\n\n"
        f"3. **Soil Health & Bio-Inoculants:**\n"
        f"   • Enrich 2 tons of farmyard manure (FYM) with Trichoderma viride and Pseudomonas fluorescens (2 kg each) to suppress soil-borne fungal pathogens.\n\n"
        f"4. **Water Scheduling:**\n"
        f"   • Water at 80% field capacity. Avoid wetting the foliar canopy late in the evening to prevent fungal spore germination."
    )


def format_weather_spray_response(weather_info: Optional[Dict[str, Any]], lang_code: str, is_tomorrow: bool = False) -> str:
    timing = "Tomorrow's" if is_tomorrow else "Live"
    if weather_info:
        temp = weather_info.get("temperature", "--")
        rain_prob = weather_info.get("rain_probability", 0)
        wind = weather_info.get("wind_speed", "--")
        cond = weather_info.get("weather_condition", weather_info.get("condition", "Fair"))

        try:
            rain_num = int(rain_prob or 0)
        except (TypeError, ValueError):
            rain_num = 0
        try:
            wind_num = float(wind or 0) if wind != "--" else 0.0
        except (TypeError, ValueError):
            wind_num = 0.0
        try:
            temp_num = float(temp or 25) if temp != "--" else 25.0
        except (TypeError, ValueError):
            temp_num = 25.0

        is_safe = (rain_num < 30) and (wind_num < 14) and (temp_num < 32)

        if lang_code == "kn":
            when_kn = "ನಾಳೆಯ" if is_tomorrow else "ಇಂದಿನ"
            status_kn = f"✅ **{when_kn} ಸಿಂಪಡಣೆಗೆ ಹವಾಮಾನ ಅನುಕೂಲಕರವಾಗಿದೆ**" if is_safe else f"⚠️ **ಎಚ್ಚರಿಕೆ: {when_kn} ಸಿಂಪಡಣೆಗೆ ಅಪಾಯ ಹೆಚ್ಚು**"
            rain_txt = "ಮಳೆ ಅಪಾಯ ಕಡಿಮೆ ಇದೆ." if rain_num < 30 else "ಮಳೆಯಿಂದ ಔಷಧ ತೊಳೆದುಹೋಗುವ ಸಾಧ್ಯತೆ ಹೆಚ್ಚು."
            wind_txt = "ಗಾಳಿಯ ವೇಗ ಸುರಕ್ಷಿತವಾಗಿದೆ." if wind_num < 14 else "ಗಾಳಿ ಜೋರಾಗಿರುವುದರಿಂದ ಸಿಂಪಡಣೆ ಮುಂದೂಡಿ."
            return (
                f"🌦️ **{when_kn} ಹವಾಮಾನ ಸಿಂಪಡಣೆ ಸಲಹೆ**\n\n"
                f"**ಪರಿಸ್ಥಿತಿ:** {cond} | ತಾಪಮಾನ: {temp}°C | ಗಾಳಿ: {wind} m/s | ಮಳೆ ಸಾಧ್ಯತೆ: {rain_prob}%\n\n"
                f"{status_kn}\n"
                f"• **ಮಳೆ ಅಪಾಯ:** {rain_txt}\n"
                f"• **ಗಾಳಿ ಅಪಾಯ:** {wind_txt}\n\n"
                f"**ಉತ್ತಮ ಕ್ರಮ:** ಬೆಳಿಗ್ಗೆ 6:30 – 9:30 ರೊಳಗೆ ಅಂಟು ದ್ರಾವಣ (0.5 ml/ಲೀ) ಜೊತೆ ಸಿಂಪಡಿಸಿ."
            )

        if lang_code == "hi":
            when_hi = "कल की" if is_tomorrow else "आज की"
            status_hi = f"✅ **{when_hi} मौसम स्थिति छिड़काव के लिए सुरक्षित है**" if is_safe else f"⚠️ **सावधानी: {when_hi} मौसम में छिड़काव से बचें**"
            rain_txt = "बारिश का खतरा कम है।" if rain_num < 30 else "बारिश से दवा धुलने की संभावना अधिक है।"
            wind_txt = "हवा की गति सुरक्षित है।" if wind_num < 14 else "तेज हवा से दवा बह सकती है, छिड़काव टालें।"
            return (
                f"🌦️ **{when_hi} मौसम व छिड़काव सलाह**\n\n"
                f"**स्थिति:** {cond} | तापमान: {temp}°C | हवा: {wind} m/s | बारिश: {rain_prob}%\n\n"
                f"{status_hi}\n"
                f"• **बारिश का जोखिम:** {rain_txt}\n"
                f"• **हवा का जोखिम:** {wind_txt}\n\n"
                f"**सही तरीका:** सुबह 6:30 – 9:30 बजे नॉन-आयनिक स्टीकर (0.5 ml/लीटर) के साथ छिड़काव करें।"
            )

        status_text = f"✅ **Favorable spray conditions for {timing.lower()}**" if is_safe else f"⚠️ **Caution: High spray risk for {timing.lower()}**"
        return (
            f"🌦️ **{timing} Weather Spray Advisory**\n\n"
            f"**Conditions:** {cond} | Temp: {temp}°C | Wind: {wind} m/s | Rain Probability: {rain_prob}%\n\n"
            f"{status_text}\n"
            f"• **Rain risk:** {'Rain risk is low.' if rain_num < 30 else 'High chance of rain washing off chemical spray.'}\n"
            f"• **Wind risk:** {'Wind speed is safe for drift prevention.' if wind_num < 14 else 'High wind may cause severe spray drift into neighboring plots.'}\n\n"
            f"**Best Practice:** Always spray during early morning (6:30 AM – 9:30 AM) with a non-ionic spreader/sticker (0.5 ml/L)."
        )

    return get_localized_general_topic("weather", lang_code)


def format_conversational_intro(lang_code: str) -> str:
    if lang_code == "hi":
        return (
            "🌱 **नमस्ते! मैं डॉ एग्री एआई (Dr Agri AI) हूँ।**\n\n"
            "मैं आपका विशेषज्ञ कृषि सहायक हूँ। मैं आपकी फसलों, रोगों, उर्वरकों और मौसम में सहायता कर सकता हूँ।\n\n"
            "**आप क्या पूछना चाहते हैं?**\n"
            "• अपनी फसल का नाम बताएं (जैसे टमाटर, धान, गेहूं, मिर्च, कपास, मक्का)।\n"
            "• या पत्तियों में दिखने वाले लक्षण बताएं।"
        )
    elif lang_code == "kn":
        return (
            "🌱 **ನಮಸ್ಕಾರ! ನಾನು ಡಾ ಅಗ್ರಿ ಎಐ (Dr Agri AI).**\n\n"
            "ನಿಮ್ಮ ಬೆಳೆ ನಿರ್ವಹಣೆ, ರೋಗ ನಿಯಂತ್ರಣ, ರಸಗೊಬ್ಬರ ಮತ್ತು ಹವಾಮಾನ ನಿರ್ವಹಣೆಗೆ ನಾನು ಸದಾ ಸಿದ್ಧ.\n\n"
            "**ನೀವು ಏನು ತಿಳಿಯಲು ಬಯಸುತ್ತೀರಿ?**\n"
            "• ನಿಮ್ಮ ಬೆಳೆಯ ಹೆಸರನ್ನು ತಿಳಿಸಿ (ಉದಾ. ಟೊಮೆಟೊ, ಭತ್ತ, ಗೋಧಿ, ಮೆಣಸಿನಕಾಯಿ, ಹತ್ತಿ, ಜೋಳ).\n"
            "• ಅಥವಾ ಎಲೆಗಳಲ್ಲಿ ಕಾಣುವ ರೋಗಲಕ್ಷಣಗಳನ್ನು ತಿಳಿಸಿ."
        )

    return (
        "🌱 **Hello! I am Dr Agri AI, your AI Agronomist.**\n\n"
        "I can help you with crop nutrient management, disease diagnosis, spray windows, and irrigation scheduling.\n\n"
        "**To get started:**\n"
        "• Tell me which crop you are growing and its current growth stage.\n"
        "• Or describe any symptoms (spots, leaf curl, yellowing) for integrated pest management advice!"
    )
