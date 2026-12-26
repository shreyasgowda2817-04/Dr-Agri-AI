/**
 * Consent-gated Offline Scan Queue backed by IndexedDB (with lightweight fallback
 * in environments where IndexedDB is unavailable).
 */

const DB_NAME = 'dr_agri_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'scan_queue';
const FALLBACK_KEY = 'dr_agri_offline_queue_v2:';
// Legacy queues have no proven owner. Never assign them to the next sign-in.
function ownerKey(owner) {
  if (typeof owner !== 'string' || !owner.trim()) throw new Error('Sign in to save scans offline.');
  return encodeURIComponent(owner);
}

function hasIndexedDB() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDb(owner) {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDB()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME + ":" + ownerKey(owner), DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      resolve('');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result || '');
    reader.onerror = () => reject(new Error('Failed to serialize offline image'));
    reader.readAsDataURL(file);
  });
}

export function dataUrlToFile(dataUrl, filename = 'offline-scan.jpg', mimeType = 'image/jpeg') {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.includes(',')) {
    return new File([''], filename, { type: mimeType });
  }
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+)/);
  const type = mimeMatch ? mimeMatch[1] : mimeType;
  const bin = atob(base64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return new File([arr], filename, { type, lastModified: Date.now() });
}

function readFallbackQueue(owner) {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY + ownerKey(owner));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeFallbackQueue(owner, items) {
  try {
    localStorage.setItem(FALLBACK_KEY + ownerKey(owner), JSON.stringify(items));
  } catch {
    throw new Error('Storage full. Free space and retry.');
  }
}

export async function enqueueOfflineScan({
  owner,
  files = [],
  cropHint = '',
  plotId = '',
  location = null,
  consentGranted = false,
}) {
  if (!consentGranted) {
    throw new Error('Explicit farmer consent is required before storing scans locally on device.');
  }
  ownerKey(owner);
  if (!files.length) {
    throw new Error('No crop images provided for offline queue.');
  }

  const serializedFiles = await Promise.all(
    files.slice(0, 3).map(async (f, idx) => ({
      name: f.name || `crop-${idx + 1}.jpg`,
      type: f.type || 'image/jpeg',
      size: f.size || 0,
      dataUrl: await fileToDataUrl(f),
    }))
  );

  const entry = {
    owner,
    id: `offline_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    cropHint: cropHint || 'Auto-detect',
    plotId: plotId || '',
    location: location || null,
    consentGranted: true,
    consentTimestamp: new Date().toISOString(),
    files: serializedFiles,
  };

  if (hasIndexedDB()) {
    try {
      const db = await openDb(owner);
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return entry;
    } catch {
      // Fallback below
    }
  }

  const existing = readFallbackQueue(owner);
  if (existing.length >= 15) throw new Error('Upload saved scans before adding more.');
  writeFallbackQueue(owner, [entry, ...existing]);
  return entry;
}

export async function getQueuedScans(owner) {
  if (!owner) return [];
  const local = readFallbackQueue(owner);
  if (hasIndexedDB()) {
    try {
      const db = await openDb(owner);
      const rows = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      return [...rows, ...local].filter(row => row.owner === owner).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    } catch {
      // fallback below
    }
  }
  return local.filter(row => row.owner === owner);
}

export async function removeQueuedScan(id, owner) {
  ownerKey(owner);
  if (hasIndexedDB()) {
    try {
      const db = await openDb(owner);
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // fallback below
    }
  }
  const local = readFallbackQueue(owner);
  if (local.some(item => item.id === id)) writeFallbackQueue(owner, local.filter(item => item.id !== id));
}

export async function clearQueuedScans(owner) {
  ownerKey(owner);
  if (hasIndexedDB()) {
    try {
      const db = await openDb(owner);
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // fallback below
    }
  }
  writeFallbackQueue(owner, []);
}
