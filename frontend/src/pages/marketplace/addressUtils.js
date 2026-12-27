export const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

export const INDIAN_PIN_REGEX = /^[1-9]\d{5}$/;

export const getLangCode = (lang) => {
  const code = String(lang || 'en').slice(0, 2).toLowerCase();
  return code === 'kn' || code === 'hi' ? code : 'en';
};

const TR = {
  en: {
    invalid_pin: 'Please enter a valid 6-digit Indian PIN code (cannot start with 0).',
    missing_pin: 'Please enter a valid 6-digit PIN code.',
    missing_recipient: 'Please enter the recipient name.',
    missing_phone: 'Please enter a valid 10-digit mobile number.',
    missing_location: 'Enter your village/town, house number, or street address.',
    missing_district: 'Please enter your district, taluk, or post office.',
    missing_state: 'Please select or enter your state.',
    generic_address_fix: 'Please check your delivery address details and try again.',
    edit_delivery_address: 'Edit Delivery Address',
    switch_to_cod: 'Switch to COD',
    retry_order: 'Retry Order',
    address_needs_update: 'Please review the highlighted delivery address fields before continuing:',
    optional: 'Optional',
    order_submit_failed: 'Could not place order. Please review your details.',
  },
  kn: {
    invalid_pin: 'ದಯವಿಟ್ಟು ಮಾನ್ಯವಾದ 6-ಅಂಕಿಯ ಭಾರತೀಯ ಪಿನ್ ಕೋಡ್ ನಮೂದಿಸಿ (0 ನಿಂದ ಪ್ರಾರಂಭವಾಗಬಾರದು).',
    missing_pin: 'ದಯವಿಟ್ಟು 6-ಅಂಕಿಯ ಪಿನ್ ಕೋಡ್ ನಮೂದಿಸಿ.',
    missing_recipient: 'ದಯವಿಟ್ಟು ಸ್ವೀಕರಿಸುವವರ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.',
    missing_phone: 'ದಯವಿಟ್ಟು ಮಾನ್ಯವಾದ 10-ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.',
    missing_location: 'ದಯವಿಟ್ಟು ಗ್ರಾಮ/ಪಟ್ಟಣ, ಮನೆ ಸಂಖ್ಯೆ ಅಥವಾ ರಸ್ತೆ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.',
    missing_district: 'ದಯವಿಟ್ಟು ಜಿಲ್ಲೆ, ತಾಲ್ಲೂಕು ಅಥವಾ ಅಂಚೆ ಕಚೇರಿಯನ್ನು ನಮೂದಿಸಿ.',
    missing_state: 'ದಯವಿಟ್ಟು ರಾಜ್ಯವನ್ನು ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ನಮೂದಿಸಿ.',
    generic_address_fix: 'ದಯವಿಟ್ಟು ವಿತರಣಾ ವಿಳಾಸದ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    edit_delivery_address: 'ವಿತರಣಾ ವಿಳಾಸ ತಿದ್ದುಪಡಿ ಮಾಡಿ',
    switch_to_cod: 'COD ಗೆ ಬದಲಾಯಿಸಿ',
    retry_order: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
    address_needs_update: 'ಮುಂದುವರಿಯುವ ಮೊದಲು ದಯವಿಟ್ಟು ಈ ವಿಳಾಸ ಕ್ಷೇತ್ರಗಳನ್ನು ಸರಿಪಡಿಸಿ:',
    optional: 'ಐಚ್ಛಿಕ',
    order_submit_failed: 'ಆರ್ಡರ್ ಸಲ್ಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
  },
  hi: {
    invalid_pin: 'कृपया एक मान्य 6-अंकीय भारतीय पिन कोड दर्ज करें (0 से शुरू नहीं हो सकता)।',
    missing_pin: 'कृपया 6-अंकीय पिन कोड दर्ज करें।',
    missing_recipient: 'कृपया प्राप्तकर्ता का नाम दर्ज करें।',
    missing_phone: 'कृपया मान्य 10-अंकीय मोबाइल नंबर दर्ज करें।',
    missing_location: 'कृपया गाँव/कस्बा, मकान नंबर या गली का पता दर्ज करें।',
    missing_district: 'कृपया जिला, तहसील/तालुका या डाकघर दर्ज करें।',
    missing_state: 'कृपया राज्य चुनें या दर्ज करें।',
    generic_address_fix: 'कृपया अपना डिलीवरी पता जांचें और पुनः प्रयास करें।',
    edit_delivery_address: 'डिलीवरी पता संपादित करें',
    switch_to_cod: 'कैश ऑन डिलीवरी चुनें',
    retry_order: 'पुनः प्रयास करें',
    address_needs_update: 'आगे बढ़ने से पहले कृपया हाइलाइट किए गए पते के विवरण ठीक करें:',
    optional: 'वैकल्पिक',
    order_submit_failed: 'ऑर्डर सबमिट नहीं हो सका। कृपया अपने विवरण जांचें।',
  },
};

export const msgFor = (lang, key) => {
  const code = getLangCode(lang);
  return TR[code]?.[key] || TR.en[key] || key;
};

export const FIELD_LABELS = {
  en: {
    recipient_name: 'Recipient Name',
    phone: 'Mobile Number',
    recipient_phone: 'Mobile Number',
    house_number: 'House / Plot Number',
    apartment_number: 'Apartment / Flat Number',
    street_name: 'Street / Road Name',
    street_address: 'House / Street Address',
    shipping_address: 'Delivery Address',
    village: 'Village / Town',
    post_office: 'Post Office',
    taluk: 'Taluk',
    district: 'District',
    state: 'State',
    pincode: '6-Digit PIN Code',
    landmark: 'Landmark',
  },
  kn: {
    recipient_name: 'ಸ್ವೀಕರಿಸುವವರ ಹೆಸರು',
    phone: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ',
    recipient_phone: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ',
    house_number: 'ಮನೆ / ಪ್ಲಾಟ್ ಸಂಖ್ಯೆ',
    apartment_number: 'ಅಪಾರ್ಟ್‌ಮೆಂಟ್ ಸಂಖ್ಯೆ',
    street_name: 'ರಸ್ತೆ ಹೆಸರು',
    street_address: 'ಮನೆ / ರಸ್ತೆ ವಿಳಾಸ',
    shipping_address: 'ವಿತರಣಾ ವಿಳಾಸ',
    village: 'ಗ್ರಾಮ / ಪಟ್ಟಣ',
    post_office: 'ಅಂಚೆ ಕಚೇರಿ',
    taluk: 'ತಾಲ್ಲೂಕು',
    district: 'ಜಿಲ್ಲೆ',
    state: 'ರಾಜ್ಯ',
    pincode: '6-ಅಂಕಿಯ ಪಿನ್ ಕೋಡ್',
    landmark: 'ಗುರುತು ಸ್ಥಳ',
  },
  hi: {
    recipient_name: 'प्राप्तकर्ता का नाम',
    phone: 'मोबाइल नंबर',
    recipient_phone: 'मोबाइल नंबर',
    house_number: 'मकान / प्लॉट नंबर',
    apartment_number: 'अपार्टमेंट नंबर',
    street_name: 'सड़क / गली का नाम',
    street_address: 'मकान / सड़क पता',
    shipping_address: 'डिलीवरी पता',
    village: 'गाँव / कस्बा',
    post_office: 'डाकघर (Post Office)',
    taluk: 'तालुका / तहसील',
    district: 'जिला',
    state: 'राज्य',
    pincode: '6-अंकीय पिन कोड',
    landmark: 'पहचान चिह्न',
  },
};

export const cleanToken = (val) => {
  if (val === null || val === undefined || typeof val === 'boolean') return '';
  return String(val).replace(/\s+/g, ' ').trim().replace(/^[,\s;]+|[,\s;]+$/g, '');
};

export const normalizePinInput = (val) => String(val ?? '').replace(/\D/g, '').slice(0, 6);

export const isValidIndianPin = (pin) => typeof pin === 'string' && INDIAN_PIN_REGEX.test(pin.trim());

/**
 * Formats an address cleanly without empty strings, duplicate tokens, or duplicate commas.
 */
export const formatDeliveryAddress = (addr = {}) => {
  if (!addr || typeof addr !== 'object') return '';
  const orderedKeys = [
    'house_number',
    'apartment_number',
    'street_name',
    'street_address',
    'shipping_address',
    'village',
    'post_office',
    'taluk',
    'district',
    'state',
    'pincode',
  ];
  const seen = new Set();
  const out = [];
  for (const key of orderedKeys) {
    const raw = cleanToken(addr[key]);
    if (!raw) continue;
    for (const part of raw.split(',')) {
      const cleaned = part.replace(/[\s;]+/g, ' ').trim();
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(cleaned);
    }
  }
  return out.join(', ');
};

export const createEmptyAddressForm = (user = null) => ({
  id: null,
  label: 'Farm',
  address_type: 'Farm',
  recipient_name: cleanToken(user?.name) || '',
  phone: cleanToken(user?.phone) || '',
  house_number: '',
  apartment_number: '',
  street_name: '',
  street_address: '',
  village: cleanToken(user?.village) || '',
  post_office: '',
  taluk: '',
  district: cleanToken(user?.district) || '',
  state: 'Karnataka',
  pincode: '',
  landmark: '',
  delivery_instructions: '',
  lat: null,
  lng: null,
  is_default: false,
});

export const normalizeAddressRecord = (raw = {}, user = null) => {
  const streetLine = cleanToken(raw.street_address || raw.shipping_address || raw.address_line_1);
  const houseNumber = cleanToken(raw.house_number || raw.house_no || raw.door_no || raw.plot_number);
  const apartmentNumber = cleanToken(raw.apartment_number || raw.apartment || raw.flat_no);
  const streetName = cleanToken(raw.street_name || raw.street);
  const village = cleanToken(raw.village || raw.village_or_town || raw.town || raw.locality);
  const postOffice = cleanToken(raw.post_office || raw.po);
  const taluk = cleanToken(raw.taluk || raw.tehsil);
  const district = cleanToken(raw.district);
  const state = cleanToken(raw.state) || 'Karnataka';
  const pincode = normalizePinInput(raw.pincode ?? raw.pin_code ?? raw.postal_code ?? '');
  const landmark = cleanToken(raw.landmark);
  const instructions = cleanToken(raw.delivery_instructions || raw.instructions);
  const phone = cleanToken(raw.phone || raw.recipient_phone || user?.phone);
  const recipientName = cleanToken(raw.recipient_name || raw.name || user?.name);

  const normalized = {
    id: raw.id || raw._id || null,
    label: cleanToken(raw.label) || 'Farm',
    address_type: cleanToken(raw.address_type) || 'Farm',
    recipient_name: recipientName,
    phone,
    recipient_phone: phone,
    house_number: houseNumber,
    apartment_number: apartmentNumber,
    street_name: streetName,
    street_address: streetLine,
    village,
    post_office: postOffice,
    taluk,
    district,
    state,
    pincode,
    landmark,
    delivery_instructions: instructions,
    lat: raw.lat ?? raw.delivery_lat ?? null,
    lng: raw.lng ?? raw.delivery_lng ?? null,
    has_coordinates: Boolean(raw.has_coordinates || (raw.lat != null && raw.lng != null)),
    is_default: Boolean(raw.is_default),
  };

  if (!normalized.street_address) {
    normalized.street_address = formatDeliveryAddress({
      house_number: normalized.house_number,
      apartment_number: normalized.apartment_number,
      street_name: normalized.street_name,
      ...(normalized.house_number || normalized.street_name
        ? {}
        : { village: normalized.village, post_office: normalized.post_office }),
    });
  }
  normalized.formatted_address = formatDeliveryAddress(normalized);
  return normalized;
};

/**
 * Validates Indian rural & urban delivery address fields before saving or placing an order.
 * Apartment number, street name, and landmark are explicitly optional.
 */
export const validateAddressForm = (form = {}, { lang = 'en', requireContact = true } = {}) => {
  const norm = normalizeAddressRecord(form);
  const fieldErrors = {};

  if (requireContact) {
    if (!norm.recipient_name || norm.recipient_name.length < 2) {
      fieldErrors.recipient_name = msgFor(lang, 'missing_recipient');
    }
    const phoneDigits = String(norm.phone || '').replace(/\D/g, '');
    if (phoneDigits.length < 10 || phoneDigits.length > 13) {
      fieldErrors.phone = msgFor(lang, 'missing_phone');
    }
  }

  const pinStr = String(form.pincode ?? '').trim();
  if (!pinStr) {
    fieldErrors.pincode = msgFor(lang, 'missing_pin');
  } else if (!INDIAN_PIN_REGEX.test(pinStr)) {
    fieldErrors.pincode = msgFor(lang, 'invalid_pin');
  }

  if (!norm.state) {
    fieldErrors.state = msgFor(lang, 'missing_state');
  }

  const hasRuralLocation = Boolean(norm.village && (norm.district || norm.taluk || norm.post_office));
  const hasUrbanOrPrimary = Boolean(
    norm.street_address.length >= 5 ||
      ((norm.house_number || norm.street_name) && (norm.district || norm.village))
  );

  if (!norm.village && !norm.street_address && !norm.house_number && !norm.street_name) {
    fieldErrors.village = msgFor(lang, 'missing_location');
  } else if (!hasRuralLocation && !hasUrbanOrPrimary) {
    fieldErrors.district = msgFor(lang, 'missing_district');
  }

  return {
    isValid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    missingFields: Object.keys(fieldErrors),
    normalized: norm,
  };
};

/**
 * Builds canonical payload accepted by both /addresses and /payments/* endpoints.
 */
export const buildAddressPayload = (addr = {}, user = null) => {
  const norm = normalizeAddressRecord(addr, user);
  const primaryStreet =
    norm.street_address ||
    formatDeliveryAddress({
      house_number: norm.house_number,
      apartment_number: norm.apartment_number,
      street_name: norm.street_name,
      village: norm.village,
      post_office: norm.post_office,
    });

  return {
    label: norm.label || 'Farm',
    address_type: norm.address_type || 'Farm',
    recipient_name: norm.recipient_name || user?.name || undefined,
    phone: norm.phone || user?.phone || undefined,
    recipient_phone: norm.phone || user?.phone || undefined,
    house_number: norm.house_number || undefined,
    apartment_number: norm.apartment_number || undefined,
    street_name: norm.street_name || undefined,
    street_address: primaryStreet || undefined,
    shipping_address: norm.formatted_address || primaryStreet || undefined,
    village: norm.village || undefined,
    post_office: norm.post_office || undefined,
    taluk: norm.taluk || undefined,
    district: norm.district || undefined,
    state: norm.state || 'Karnataka',
    pincode: norm.pincode ? String(norm.pincode) : undefined,
    landmark: norm.landmark || undefined,
    delivery_instructions: norm.delivery_instructions || undefined,
    lat: norm.lat ?? undefined,
    lng: norm.lng ?? undefined,
    delivery_lat: norm.lat ?? undefined,
    delivery_lng: norm.lng ?? undefined,
    is_default: Boolean(addr.is_default),
  };
};

const ADDRESS_FIELD_SET = new Set([
  'shipping_address',
  'street_address',
  'house_number',
  'apartment_number',
  'street_name',
  'village',
  'post_office',
  'taluk',
  'district',
  'state',
  'pincode',
  'pin_code',
  'landmark',
  'recipient_name',
  'recipient_phone',
  'phone',
  'delivery_lat',
  'delivery_lng',
]);

const fieldErrForCode = (field, lang) => {
  if (field === 'pincode' || field === 'pin_code') return msgFor(lang, 'invalid_pin');
  if (field === 'district' || field === 'taluk' || field === 'post_office') return msgFor(lang, 'missing_district');
  if (field === 'state') return msgFor(lang, 'missing_state');
  if (field === 'phone' || field === 'recipient_phone') return msgFor(lang, 'missing_phone');
  if (field === 'recipient_name') return msgFor(lang, 'missing_recipient');
  return msgFor(lang, 'missing_location');
};

/**
 * Classifies backend/client checkout failures cleanly so address errors never show "Switch to COD"
 * and COD failures never prompt "Switch to COD".
 */
export const classifyCheckoutError = (err, paymentMethod = 'card', lang = 'en') => {
  const data = err?.response?.data;
  const detail = data?.detail;
  const fieldErrors = {};
  const missingFields = [];

  if (data?.error_type === 'address_validation') {
    const serverFields = data?.field_errors && typeof data.field_errors === 'object' ? data.field_errors : {};
    for (const key of Object.keys(serverFields)) {
      missingFields.push(key);
      fieldErrors[key] = getLangCode(lang) === 'en' ? serverFields[key] : fieldErrForCode(key, lang);
    }
    const extraMissing = Array.isArray(data?.missing_fields) ? data.missing_fields : [];
    for (const f of extraMissing) {
      if (!missingFields.includes(f)) missingFields.push(f);
      if (!fieldErrors[f]) fieldErrors[f] = fieldErrForCode(f, lang);
    }
    const primaryMsg =
      getLangCode(lang) === 'en' && typeof detail === 'string' && detail
        ? detail
        : fieldErrors[missingFields[0]] || msgFor(lang, 'generic_address_fix');
    return {
      category: 'address',
      message: primaryMsg,
      fieldErrors,
      missingFields,
      canEditAddress: true,
      canSwitchToCod: false,
    };
  }

  // Handle FastAPI 422 Pydantic validation arrays cleanly
  if (Array.isArray(detail) && detail.length > 0) {
    let hasAddressField = false;
    for (const item of detail) {
      const loc = Array.isArray(item?.loc) ? item.loc : [];
      const fieldName = String(loc[loc.length - 1] || '');
      if (ADDRESS_FIELD_SET.has(fieldName)) {
        hasAddressField = true;
        if (!missingFields.includes(fieldName)) missingFields.push(fieldName);
        fieldErrors[fieldName] = getLangCode(lang) === 'en' && item?.msg ? String(item.msg) : fieldErrForCode(fieldName, lang);
      }
    }
    if (hasAddressField) {
      const firstField = missingFields[0];
      return {
        category: 'address',
        message: fieldErrors[firstField] || msgFor(lang, 'generic_address_fix'),
        fieldErrors,
        missingFields,
        canEditAddress: true,
        canSwitchToCod: false,
      };
    }
  }

  const msgText =
    typeof detail === 'string' && detail.trim()
      ? detail.trim()
      : err?.message && typeof err.message === 'string' && !err.message.includes('status code')
      ? err.message
      : msgFor(lang, 'order_submit_failed');

  const looksLikeAddressError =
    /\b(address|pin\s?code|postal|village|district|taluk|street|saplings ship|gps coordinates)\b/i.test(msgText);

  if (looksLikeAddressError) {
    if (/pin\s?code|postal|saplings/i.test(msgText)) {
      missingFields.push('pincode');
      fieldErrors.pincode = getLangCode(lang) === 'en' ? msgText : msgFor(lang, 'invalid_pin');
    } else if (/village|street|address/i.test(msgText)) {
      missingFields.push('village');
      fieldErrors.village = getLangCode(lang) === 'en' ? msgText : msgFor(lang, 'missing_location');
    }
    return {
      category: 'address',
      message: getLangCode(lang) === 'en' ? msgText : fieldErrors[missingFields[0]] || msgFor(lang, 'generic_address_fix'),
      fieldErrors,
      missingFields,
      canEditAddress: true,
      canSwitchToCod: false,
    };
  }

  const isCod = String(paymentMethod || '').toLowerCase() === 'cod';
  return {
    category: isCod ? 'general' : 'payment',
    message: msgText,
    fieldErrors: {},
    missingFields: [],
    canEditAddress: false,
    canSwitchToCod: !isCod,
  };
};

const checkoutStorageKey = (userId) => `dr_agri_checkout_state:${userId || 'guest'}`;

export const loadCheckoutState = (userId) => {
  try {
    const raw = sessionStorage.getItem(checkoutStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

export const saveCheckoutState = (userId, state) => {
  try {
    sessionStorage.setItem(checkoutStorageKey(userId), JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
};

export const clearCheckoutState = (userId) => {
  try {
    sessionStorage.removeItem(checkoutStorageKey(userId));
  } catch {
    // Ignore
  }
};
