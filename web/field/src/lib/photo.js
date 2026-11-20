// src/lib/photo.js
// Purpose: Image scaling and canvas-based EXIF-stripping JPEG compression for offline photo upload
// Owner: Person B

// DEMO ASSUMPTION (client UX only)
export const PHOTO_MAX_SIDE_PX = 1280;
export const PHOTO_QUALITY_START = 0.7;
export const PHOTO_QUALITY_MIN = 0.4;
export const PHOTO_QUALITY_STEP = 0.1;
export const PHOTO_TARGET_BYTES = 800000;
export const PHOTO_MAX_SHRINK_ROUNDS = 3;
export const PHOTO_SHRINK_FACTOR = 0.75;

/**
 * Pure calculation to scale dimensions so max(width, height) <= maxSide.
 * Preserves aspect ratio, never upscales, returns integer dimensions.
 */
export function planScale(width, height, maxSide = PHOTO_MAX_SIDE_PX) {
  if (!width || !height || width <= 0 || height <= 0 || !maxSide || maxSide <= 0) {
    return { width: 0, height: 0 };
  }

  const w = Math.round(width);
  const h = Math.round(height);

  // If both dimensions already within maxSide, do not upscale
  if (w <= maxSide && h <= maxSide) {
    return { width: w, height: h };
  }

  const scale = w >= h ? maxSide / w : maxSide / h;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/**
 * Strips EXIF metadata via canvas re-encoding and compresses image to JPEG <= PHOTO_TARGET_BYTES.
 * If needed, quality steps down to PHOTO_QUALITY_MIN, then dimensions are shrunk up to PHOTO_MAX_SHRINK_ROUNDS.
 * Throws 'photo_unreadable' or 'photo_too_large'.
 *
 * @param {Blob|File} file
 * @returns {Promise<Blob>}
 */
export async function downscaleToJpeg(file) {
  if (!file || typeof file.size !== 'number') {
    throw new Error('photo_unreadable');
  }

  let imgSource = null;
  let origWidth = 0;
  let origHeight = 0;

  try {
    if (typeof createImageBitmap === 'function') {
      imgSource = await createImageBitmap(file);
      origWidth = imgSource.width;
      origHeight = imgSource.height;
    } else if (typeof Image !== 'undefined') {
      imgSource = await new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(url);
          resolve(img);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('photo_unreadable'));
        };
        img.src = url;
      });
      origWidth = imgSource.naturalWidth || imgSource.width;
      origHeight = imgSource.naturalHeight || imgSource.height;
    } else {
      throw new Error('photo_unreadable');
    }
  } catch {
    throw new Error('photo_unreadable');
  }

  if (!origWidth || !origHeight) {
    if (imgSource && typeof imgSource.close === 'function') imgSource.close();
    throw new Error('photo_unreadable');
  }

  let { width, height } = planScale(origWidth, origHeight, PHOTO_MAX_SIDE_PX);
  const canvas = document.createElement('canvas');

  const canvasToBlob = (cvs, quality) =>
    new Promise((resolve) => cvs.toBlob(resolve, 'image/jpeg', quality));

  let currentBlob = null;
  let rounds = 0;

  while (rounds <= PHOTO_MAX_SHRINK_ROUNDS) {
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext('2d');
    if (!ctx) break;

    // Fill white background before drawing (strips EXIF, handles transparent PNGs)
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imgSource, 0, 0, canvas.width, canvas.height);

    let quality = PHOTO_QUALITY_START;
    while (quality >= PHOTO_QUALITY_MIN - 0.001) {
      const blob = await canvasToBlob(canvas, quality);
      if (blob) {
        currentBlob = blob;
        if (blob.size <= PHOTO_TARGET_BYTES) {
          if (imgSource && typeof imgSource.close === 'function') imgSource.close();
          return blob;
        }
      }
      quality = Math.round((quality - PHOTO_QUALITY_STEP) * 10) / 10;
    }

    // Still too large, reduce dimensions
    rounds++;
    if (rounds <= PHOTO_MAX_SHRINK_ROUNDS) {
      width = Math.round(width * PHOTO_SHRINK_FACTOR);
      height = Math.round(height * PHOTO_SHRINK_FACTOR);
    }
  }

  if (imgSource && typeof imgSource.close === 'function') imgSource.close();

  // Enforce contract limit (1 MB = 1,000,000 bytes)
  if (currentBlob && currentBlob.size <= 1000000) {
    return currentBlob;
  }

  throw new Error('photo_too_large');
}
