/**
 * Client-side canvas helpers for document scanning:
 * resizing, 90° rotation, edge cropping, and enhancement filters.
 */

export type ScanFilter = 'original' | 'auto' | 'bw' | 'gray';

export interface CropInsets {
  top: number; // 0..40 (%)
  right: number; // 0..40 (%)
  bottom: number; // 0..40 (%)
  left: number; // 0..40 (%)
}

export const DEFAULT_CROP: CropInsets = { top: 0, right: 0, bottom: 0, left: 0 };

const MAX_WORKING_DIMENSION = 1800;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode captured image.'));
    img.src = src;
  });
}

export async function normalizeCapturedSource(source: File | Blob | string): Promise<{
  dataUrl: string;
  width: number;
  height: number;
}> {
  let tempUrl = '';
  try {
    const src =
      typeof source === 'string'
        ? source
        : (() => {
            tempUrl = URL.createObjectURL(source);
            return tempUrl;
          })();
    const img = await loadImage(src);
    const scale = Math.min(1, MAX_WORKING_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable in this browser.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.9),
      width,
      height,
    };
  } finally {
    if (tempUrl) URL.revokeObjectURL(tempUrl);
  }
}

export async function captureVideoFrame(video: HTMLVideoElement): Promise<{
  dataUrl: string;
  width: number;
  height: number;
}> {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) {
    throw new Error('Camera stream is still starting. Please try again.');
  }
  const scale = Math.min(1, MAX_WORKING_DIMENSION / Math.max(vw, vh));
  const width = Math.max(1, Math.round(vw * scale));
  const height = Math.max(1, Math.round(vh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(video, 0, 0, width, height);
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.9),
    width,
    height,
  };
}

function clampByte(n: number): number {
  if (n < 0) return 0;
  if (n > 255) return 255;
  return n;
}

function applyDocumentFilter(ctx: CanvasRenderingContext2D, width: number, height: number, filter: ScanFilter) {
  if (filter === 'original') return;

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  if (filter === 'gray') {
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      // Mild S-curve contrast for cleaner paper background
      const boosted = clampByte((lum - 128) * 1.18 + 138);
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
    }
    ctx.putImageData(imgData, 0, 0);
    return;
  }

  if (filter === 'auto') {
    // Estimate paper highlight percentile (sample every 16th pixel for speed)
    let sumLum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 64) {
      sumLum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      count += 1;
    }
    const meanLum = count > 0 ? sumLum / count : 140;
    const gain = Math.min(1.42, Math.max(1.06, 205 / Math.max(meanLum, 80)));

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      // Gentle brightness lift + saturation preserve + crisp text darkening
      const er = clampByte(((r - 120) * 1.16 + 120) * gain * 0.92);
      const eg = clampByte(((g - 120) * 1.16 + 120) * gain * 0.92);
      const eb = clampByte(((b - 120) * 1.16 + 120) * gain * 0.92);
      data[i] = er;
      data[i + 1] = eg;
      data[i + 2] = eb;
    }
    ctx.putImageData(imgData, 0, 0);
    return;
  }

  if (filter === 'bw') {
    // Fast integral-image adaptive thresholding for crisp receipt/document scans
    const gray = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      gray[p] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    }

    // Build integral image in Float64 to avoid overflow
    const stride = width + 1;
    const integral = new Uint32Array(stride * (height + 1));
    for (let y = 1; y <= height; y += 1) {
      let rowSum = 0;
      const grayRow = (y - 1) * width;
      const intRow = y * stride;
      const prevRow = (y - 1) * stride;
      for (let x = 1; x <= width; x += 1) {
        rowSum += gray[grayRow + (x - 1)];
        integral[intRow + x] = integral[prevRow + x] + rowSum;
      }
    }

    const radius = Math.max(12, Math.round(Math.min(width, height) * 0.025));
    for (let y = 0; y < height; y += 1) {
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height - 1, y + radius);
      for (let x = 0; x < width; x += 1) {
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(width - 1, x + radius);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum =
          integral[(y1 + 1) * stride + (x1 + 1)] -
          integral[y0 * stride + (x1 + 1)] -
          integral[(y1 + 1) * stride + x0] +
          integral[y0 * stride + x0];
        const localMean = sum / area;
        const val = gray[y * width + x];
        // Clean paper threshold with soft edge anti-aliasing
        const diff = val - localMean * 0.91;
        let out: number;
        if (diff > 6) {
          out = 255;
        } else if (diff < -18) {
          out = 18;
        } else {
          out = clampByte(((diff + 18) / 24) * 237 + 18);
        }
        const di = (y * width + x) * 4;
        data[di] = out;
        data[di + 1] = out;
        data[di + 2] = out;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }
}

export async function renderProcessedPage(
  sourceDataUrl: string,
  options: {
    rotation: number; // 0 | 90 | 180 | 270
    crop: CropInsets;
    filter: ScanFilter;
    maxDimension?: number;
    quality?: number;
  }
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImage(sourceDataUrl);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;

  // Apply crop relative to original image orientation first
  const cropX = Math.round((Math.min(40, Math.max(0, options.crop.left)) / 100) * srcW);
  const cropY = Math.round((Math.min(40, Math.max(0, options.crop.top)) / 100) * srcH);
  const cropRight = Math.round((Math.min(40, Math.max(0, options.crop.right)) / 100) * srcW);
  const cropBottom = Math.round((Math.min(40, Math.max(0, options.crop.bottom)) / 100) * srcH);
  const subW = Math.max(16, srcW - cropX - cropRight);
  const subH = Math.max(16, srcH - cropY - cropBottom);

  const normalizedRotation = ((options.rotation % 360) + 360) % 360;
  const swaps = normalizedRotation === 90 || normalizedRotation === 270;
  const rawOutW = swaps ? subH : subW;
  const rawOutH = swaps ? subW : subH;

  const limit = options.maxDimension ?? MAX_WORKING_DIMENSION;
  const scale = Math.min(1, limit / Math.max(rawOutW, rawOutH));
  const outW = Math.max(1, Math.round(rawOutW * scale));
  const outH = Math.max(1, Math.round(rawOutH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((normalizedRotation * Math.PI) / 180);
  const drawW = swaps ? outH : outW;
  const drawH = swaps ? outW : outH;
  ctx.drawImage(img, cropX, cropY, subW, subH, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  applyDocumentFilter(ctx, outW, outH, options.filter);

  const dataUrl = canvas.toDataURL('image/jpeg', options.quality ?? 0.88);
  return { dataUrl, width: outW, height: outH };
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/i);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}
