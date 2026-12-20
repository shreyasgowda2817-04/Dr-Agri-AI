/**
 * Client-side crop photo compression & lighting/sharpness quality pre-checks.
 */

export async function compressCropImage(file, { maxDimension = 1280, quality = 0.82 } = {}) {
  if (!file || typeof document === 'undefined' || typeof Image === 'undefined') {
    return {
      file,
      originalBytes: file?.size || 0,
      compressedBytes: file?.size || 0,
      wasCompressed: false,
      width: null,
      height: null,
    };
  }

  // Skip small files that are already lightweight JPEGs under 350 KB
  const originalBytes = file.size || 0;

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL ? URL.createObjectURL(file) : null;
    if (!objectUrl) {
      resolve({ file, originalBytes, compressedBytes: originalBytes, wasCompressed: false, width: null, height: null });
      return;
    }

    const img = new Image();
    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl);
        let { width, height } = img;
        if (!width || !height) {
          resolve({ file, originalBytes, compressedBytes: originalBytes, wasCompressed: false, width: null, height: null });
          return;
        }

        const largest = Math.max(width, height);
        if (largest > maxDimension) {
          const ratio = maxDimension / largest;
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext?.('2d');
        if (!ctx) {
          resolve({ file, originalBytes, compressedBytes: originalBytes, wasCompressed: false, width, height });
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob || (blob.size >= originalBytes && largest <= maxDimension)) {
              resolve({ file, originalBytes, compressedBytes: originalBytes, wasCompressed: false, width, height });
              return;
            }
            const cleanName = (file.name || 'crop-scan.jpg').replace(/\.[^/.]+$/, '') + '.jpg';
            const outFile = new File([blob], cleanName, {
              type: 'image/jpeg',
              lastModified: Date.now(),
            });
            resolve({
              file: outFile,
              originalBytes,
              compressedBytes: outFile.size,
              wasCompressed: true,
              width,
              height,
            });
          },
          'image/jpeg',
          quality
        );
      } catch {
        resolve({ file, originalBytes, compressedBytes: originalBytes, wasCompressed: false, width: null, height: null });
      }
    };

    img.onerror = () => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
      resolve({ file, originalBytes, compressedBytes: originalBytes, wasCompressed: false, width: null, height: null });
    };

    img.src = objectUrl;
  });
}

export async function analyzeClientImageQuality(file) {
  if (!file || typeof document === 'undefined' || typeof Image === 'undefined') {
    return { isClear: true, reason: null, warning: null, metrics: null };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL ? URL.createObjectURL(file) : null;
    if (!objectUrl) {
      resolve({ isClear: true, reason: null, warning: null, metrics: null });
      return;
    }

    const img = new Image();
    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl);
        const sampleSize = 128;
        const canvas = document.createElement('canvas');
        canvas.width = sampleSize;
        canvas.height = sampleSize;
        const ctx = canvas.getContext?.('2d');
        if (!ctx) {
          resolve({ isClear: true, reason: null, warning: null, metrics: null });
          return;
        }

        ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
        const imageData = ctx.getImageData(0, 0, sampleSize, sampleSize);
        const data = imageData.data;

        const lum = new Float32Array(sampleSize * sampleSize);
        let sum = 0;
        for (let i = 0; i < lum.length; i++) {
          const idx = i * 4;
          const v = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          lum[i] = v;
          sum += v;
        }
        const meanBrightness = sum / lum.length;

        // Horizontal/vertical gradient energy as lightweight client-side blur estimate
        let edgeSum = 0;
        let edgeCount = 0;
        for (let y = 1; y < sampleSize - 1; y++) {
          for (let x = 1; x < sampleSize - 1; x++) {
            const p = y * sampleSize + x;
            const gx = Math.abs(lum[p + 1] - lum[p - 1]);
            const gy = Math.abs(lum[p + sampleSize] - lum[p - sampleSize]);
            edgeSum += gx + gy;
            edgeCount++;
          }
        }
        const sharpness = edgeCount > 0 ? edgeSum / edgeCount : 20;
        const metrics = {
          meanBrightness: Math.round(meanBrightness),
          sharpness: Number(sharpness.toFixed(1)),
        };

        if (meanBrightness < 38) {
          resolve({
            isClear: false,
            reason: 'too_dark',
            warning: 'Photo looks too dark. Move into daylight or switch on flash for accurate diagnosis.',
            metrics,
          });
          return;
        }
        if (meanBrightness > 240) {
          resolve({
            isClear: false,
            reason: 'overexposed',
            warning: 'Photo appears overexposed. Tilt the leaf slightly away from harsh glare.',
            metrics,
          });
          return;
        }
        if (sharpness < 5.0) {
          resolve({
            isClear: false,
            reason: 'blurry',
            warning: 'Photo looks blurry. Hold the camera steady 20-30 cm from the affected leaf.',
            metrics,
          });
          return;
        }

        resolve({ isClear: true, reason: null, warning: null, metrics });
      } catch {
        resolve({ isClear: true, reason: null, warning: null, metrics: null });
      }
    };

    img.onerror = () => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
      resolve({ isClear: true, reason: null, warning: null, metrics: null });
    };

    img.src = objectUrl;
  });
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}
