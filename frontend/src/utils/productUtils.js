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
  const cat = String(category || 'Product').trim();
  const low = cat.toLowerCase();
  let glyph = '📦';
  let subtitle = cat || 'Agri Supply';

  if (low.includes('nursery')) {
    glyph = '🪴';
    subtitle = 'Live Nursery Plant';
  } else if (low.includes('seed')) {
    glyph = '🌱';
    subtitle = 'Agricultural Seeds';
  } else if (low.includes('organic')) {
    glyph = '♻️';
    subtitle = 'Organic Input';
  } else if (low.includes('bio') || low.includes('fertilizer')) {
    glyph = '🧪';
    subtitle = 'Crop Nutrition';
  } else if (low.includes('pesticide') || low.includes('fungicide')) {
    glyph = '🛡️';
    subtitle = 'Crop Protection';
  } else if (low.includes('equipment')) {
    glyph = '🚜';
    subtitle = 'Farm Equipment';
  }

  const safeTitle = String(name || subtitle)
    .replace(/[<>&"']/g, ' ')
    .slice(0, 28);
  const safeSub = String(subtitle).replace(/[<>&"']/g, ' ');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <rect width="400" height="400" fill="#F0FDF4"/>
    <circle cx="200" cy="175" r="74" fill="#DCFCE7" stroke="#047857" stroke-opacity="0.2" stroke-width="3"/>
    <text x="200" y="196" text-anchor="middle" font-size="68">${glyph}</text>
    <text x="200" y="286" text-anchor="middle" font-family="system-ui, sans-serif" font-size="16" font-weight="700" fill="#065F46">${safeSub}</text>
    <text x="200" y="314" text-anchor="middle" font-family="system-ui, sans-serif" font-size="13" fill="#475569">${safeTitle}</text>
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
  const rows = [
    { label: 'Category', value: cat },
    {
      label: 'Catalog SKU',
      value: product.sku || (product.id ? `AGRI-${String(product.id).slice(0, 6).toUpperCase()}` : 'Catalog Item'),
    },
    {
      label: 'Seller',
      value: product.seller_name
        ? `${product.seller_name}${product.seller_verified ? ' (Verified)' : ''}`
        : 'Dr Agri Catalog Partner',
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
    rows.push({ label: 'Dispatch Form', value: product.dispatch_form || 'Live nursery polybag / root ball' });
    rows.push({ label: 'Care Guidance', value: 'Transplant in morning/evening; water root zone gently after planting.' });
  } else if (catLow === 'seeds') {
    if (product.variety) rows.push({ label: 'Seed Variety', value: String(product.variety) });
    if (product.germination_rate) rows.push({ label: 'Germination Standard', value: String(product.germination_rate) });
    rows.push({ label: 'Sowing Guidance', value: 'Verify lot number and moisture seal on seed packet before sowing.' });
  } else if (catLow.includes('fertilizer')) {
    if (product.npk_ratio) rows.push({ label: 'Nutrient Ratio', value: String(product.npk_ratio) });
    rows.push({ label: 'Input Grade', value: product.is_organic ? 'Organic Input' : 'Conventional Nutrient Input' });
  } else if (catLow === 'pesticide' || catLow === 'fungicide') {
    if (product.active_ingredient) rows.push({ label: 'Active Ingredient', value: String(product.active_ingredient) });
    rows.push({ label: 'Protective Gear', value: 'Wear gloves and protective mask while mixing or spraying.' });
  } else if (catLow === 'equipment') {
    if (product.material) rows.push({ label: 'Build Material', value: String(product.material) });
    if (product.warranty_months) rows.push({ label: 'Warranty', value: `${product.warranty_months} months` });
    rows.push({ label: 'Maintenance', value: 'Clean soil/residue and dry before storage.' });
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
