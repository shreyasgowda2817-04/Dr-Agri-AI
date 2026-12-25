const BLOCKED_IMAGE_HOSTS = ['chatgpt.com', 'share.google', 'google.com/url', 'localhost:0'];
const HEALTHY_TOKENS = new Set(['healthy', 'tomato___healthy', 'normal', 'none', 'unknown', '']);
const RECURRING_CATEGORIES = new Set([
  'fertilizer',
  'organic fertilizer',
  'bio fertilizer',
  'pesticide',
  'fungicide',
]);

export function isValidImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  const low = trimmed.toLowerCase();
  if (BLOCKED_IMAGE_HOSTS.some((host) => low.includes(host))) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  if (low.startsWith('https://') || low.startsWith('http://') || low.startsWith('data:image/')) {
    return true;
  }
  return false;
}

export function getCategoryFallbackSvgUrl(category = 'Product', name = '') {
  const subtitle = String(category || 'Agricultural Input').trim().replace(/[<>&"']/g, ' ');
  const safeTitle = String(name || subtitle)
    .replace(/[<>&"']/g, ' ')
    .slice(0, 32);

  // Honest "Product Image Unavailable" placeholder (never fabricates chemical bottles or synthetic labels)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <rect width="400" height="400" fill="#F8FAF8"/>
    <rect x="132" y="102" width="136" height="110" rx="16" fill="#FFFFFF" stroke="#E5E7EB" stroke-width="2.5"/>
    <path d="M168 176 L192 148 L214 170 L226 158 L244 176 Z" fill="#CBD5E1"/>
    <circle cx="176" cy="134" r="10" fill="#CBD5E1"/>
    <line x1="150" y1="120" x2="250" y2="196" stroke="#94A3B8" stroke-width="3" stroke-linecap="round"/>
    <text x="200" y="246" text-anchor="middle" font-family="system-ui, sans-serif" font-size="15" font-weight="700" fill="#111827">Product Image Unavailable</text>
    <text x="200" y="272" text-anchor="middle" font-family="system-ui, sans-serif" font-size="12" font-weight="600" fill="#00875A">${subtitle}</text>
    <text x="200" y="294" text-anchor="middle" font-family="system-ui, sans-serif" font-size="11.5" fill="#64748B">${safeTitle}</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

export function getProductImages(product) {
  if (!product) return [];
  const raw = [];
  if (product.image_url) raw.push(product.image_url);
  if (Array.isArray(product.images)) raw.push(...product.images);
  const seen = new Set();
  const valid = [];
  for (const item of raw) {
    if (!isValidImageUrl(item)) continue;
    const key = item.trim();
    if (!seen.has(key)) {
      seen.add(key);
      valid.push(key);
    }
  }
  return valid;
}

export function sanitizeProductDescription(desc, name = '', category = '') {
  const cleaned = String(desc || '')
    .replace(/\bTrusted by thousands of farmers for excellent results\.?/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[ .,-]+|[ .,-]+$/g, '');
  if (!cleaned || cleaned.toLowerCase() === `premium grade ${String(name || '').toLowerCase()}`) {
    return `${name || 'Agricultural Product'}${category ? ` (${category})` : ''} available in the Dr Agri AI catalog. Review verified specifications before ordering.`;
  }
  return cleaned;
}

export function isSubscriptionEligible(product) {
  if (!product) return false;
  if (typeof product.is_subscription_eligible === 'boolean') {
    return product.is_subscription_eligible;
  }
  const catLow = String(product.category || '').trim().toLowerCase();
  return RECURRING_CATEGORIES.has(catLow);
}

export function computeProductPricing(product, quantity = 1, purchaseMode = 'onetime') {
  const safeQty = Math.max(1, Number(quantity) || 1);
  const sellingPrice = Math.max(0, Number(product?.price || 0));
  const discountPct = Math.max(0, Math.min(90, Number(product?.discount_percentage || 0)));
  const explicitOriginal = Number(product?.original_price || product?.mrp || 0);
  const originalPrice =
    explicitOriginal > sellingPrice
      ? explicitOriginal
      : discountPct > 0 && sellingPrice > 0
      ? Number((sellingPrice / (1 - discountPct / 100)).toFixed(2))
      : sellingPrice;

  const canSubscribe = isSubscriptionEligible(product);
  const isSubscribed = canSubscribe && purchaseMode === 'subscribe';
  const unitPrice = Number((sellingPrice * (isSubscribed ? 0.9 : 1)).toFixed(2));
  const totalPrice = Number((unitPrice * safeQty).toFixed(2));
  const savings = Number(Math.max(0, originalPrice * safeQty - totalPrice).toFixed(2));

  return {
    quantity: safeQty,
    sellingPrice,
    originalPrice,
    discountPct,
    isSubscribed,
    unitPrice,
    totalPrice,
    savings,
  };
}

export function getCategorySpecifications(product) {
  if (Array.isArray(product?.specifications) && product.specifications.length > 0) {
    return product.specifications;
  }
  if (!product) return [];
  const cat = String(product.category || 'General');
  const catLow = cat.toLowerCase();
  const hasRealSeller = Boolean(product.seller_profile_present !== false && product.seller_name && product.seller_name !== 'Dr Agri Catalog Partner');
  const rows = [
    { label: 'Category', value: cat },
    {
      label: 'Catalog SKU',
      value: product.sku || (product.id ? `AGRI-${String(product.id).slice(0, 6).toUpperCase()}` : 'Catalog Item'),
    },
    {
      label: 'Manufacturer / Brand',
      value: product.manufacturer || (product.brand_verified !== false && product.brand && product.brand !== 'Dr Agri Catalog Partner' ? product.brand : 'Not specified by seller'),
    },
    {
      label: 'Seller',
      value: hasRealSeller
        ? `${product.seller_name}${product.seller_verified ? ' (Verified)' : ''}`
        : 'Not specified by seller',
    },
  ];
  if (product.pack_size || product.weight || product.unit) {
    rows.push({ label: 'Pack / Unit', value: String(product.pack_size || product.weight || product.unit) });
  }
  if (product.dosage_per_acre) {
    rows.push({ label: 'Dosage per Acre', value: String(product.dosage_per_acre) });
  }

  if (catLow === 'nursery') {
    if (product.variety) rows.push({ label: 'Variety / Rootstock', value: String(product.variety) });
    if (product.plant_age_months) rows.push({ label: 'Plant Age', value: `${product.plant_age_months} months` });
    if (product.dispatch_form) rows.push({ label: 'Dispatch Form', value: String(product.dispatch_form) });
  } else if (catLow === 'seeds') {
    if (product.variety) rows.push({ label: 'Seed Variety', value: String(product.variety) });
    if (product.germination_rate) rows.push({ label: 'Germination Standard', value: String(product.germination_rate) });
    if (product.sowing_season) rows.push({ label: 'Suitable Season', value: String(product.sowing_season) });
  } else if (catLow.includes('fertilizer')) {
    if (product.npk_ratio) rows.push({ label: 'Nutrient Ratio', value: String(product.npk_ratio) });
    if (product.is_organic) rows.push({ label: 'Input Grade', value: 'Organic Fertilizer' });
  } else if (catLow === 'pesticide' || catLow === 'fungicide') {
    if (product.active_ingredient) rows.push({ label: 'Active Ingredient', value: String(product.active_ingredient) });
    if (product.pre_harvest_interval_days) rows.push({ label: 'Pre-Harvest Interval', value: `${product.pre_harvest_interval_days} days` });
  } else if (catLow === 'equipment' || catLow.includes('tool') || catLow === 'irrigation' || catLow === 'machinery') {
    if (product.material) rows.push({ label: 'Build Material', value: String(product.material) });
    if (product.warranty_months) rows.push({ label: 'Warranty', value: `${product.warranty_months} months` });
  }

  const crops = (product.target_crops || []).filter((c) => String(c || '').trim());
  if (crops.length > 0) {
    rows.push({ label: 'Target Crops', value: crops.join(', ') });
  }
  const issues = (product.target_diseases || [])
    .map((d) => String(d).replace(/___/g, ' ').replace(/_/g, ' ').trim())
    .filter((d) => d && !HEALTHY_TOKENS.has(d.toLowerCase()));
  if (issues.length > 0) {
    rows.push({ label: 'Target Issues', value: Array.from(new Set(issues)).join(', ') });
  }
  return rows;
}

export function getReviewPlaceholderByCategory(category = '', t) {
  const low = String(category || '').toLowerCase();
  if (low.includes('seed') || low.includes('nursery')) {
    return t
      ? t('pdp_review_ph_seeds', 'Share germination rate, seedling health on arrival, or packaging condition...')
      : 'Share germination rate, seedling health on arrival, or packaging condition...';
  }
  if (low.includes('pesticide') || low.includes('fungicide')) {
    return t
      ? t('pdp_review_ph_protection', 'Share pest/disease control results, seal integrity, and spraying experience...')
      : 'Share pest/disease control results, seal integrity, and spraying experience...';
  }
  if (low.includes('fertilizer') || low.includes('organic') || low.includes('bio')) {
    return t
      ? t('pdp_review_ph_fertilizer', 'Share crop growth response, solubility, and bag condition...')
      : 'Share crop growth response, solubility, and bag condition...';
  }
  if (low.includes('equipment') || low.includes('tool') || low.includes('irrigation') || low.includes('machinery')) {
    return t
      ? t('pdp_review_ph_equipment', 'Share build quality, setup ease, and field durability...')
      : 'Share build quality, setup ease, and field durability...';
  }
  return t
    ? t('pdp_review_ph_default', 'Share product quality, packaging, and field performance...')
    : 'Share product quality, packaging, and field performance...';
}

export function formatInrPrice(value) {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}
