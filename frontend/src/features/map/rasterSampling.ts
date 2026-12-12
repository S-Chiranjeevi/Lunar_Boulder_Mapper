export interface LuminanceGrid {
  width: number;
  height: number;
  /** Normalized luminance values in [0, 1] stored row-major (top-to-bottom). */
  values: Float32Array;
}

/**
 * Load an image URL into a downsampled normalized luminance grid for fast
 * client-side relief sampling and PSR low-illumination cavity analysis.
 * Returns null cleanly if browser canvas or CORS prevents pixel readback.
 */
export async function sampleImageLuminanceGrid(
  url: string,
  targetLongSide = 160,
): Promise<LuminanceGrid | null> {
  if (typeof document === 'undefined' || !url) return null;

  return new Promise<LuminanceGrid | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        if (!srcW || !srcH) {
          resolve(null);
          return;
        }
        const scale = targetLongSide / Math.max(srcW, srcH);
        const w = Math.max(16, Math.min(targetLongSide, Math.round(srcW * scale)));
        const h = Math.max(16, Math.min(targetLongSide, Math.round(srcH * scale)));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);
        const values = new Float32Array(w * h);
        for (let i = 0; i < w * h; i += 1) {
          const idx = i * 4;
          values[i] = (0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255;
        }
        resolve({ width: w, height: h, values });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Bilinearly sample normalized luminance at image pixel coordinates `(px, py)`.
 */
export function sampleLuminanceAtPx(
  grid: LuminanceGrid | null,
  px: number,
  py: number,
  imageWidthPx: number,
  imageHeightPx: number,
): number {
  if (!grid || imageWidthPx <= 0 || imageHeightPx <= 0) return 0.5;
  const u = Math.max(0, Math.min(1, px / imageWidthPx)) * (grid.width - 1);
  const v = Math.max(0, Math.min(1, py / imageHeightPx)) * (grid.height - 1);
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const x1 = Math.min(grid.width - 1, x0 + 1);
  const y1 = Math.min(grid.height - 1, y0 + 1);
  const fx = u - x0;
  const fy = v - y0;

  const v00 = grid.values[y0 * grid.width + x0];
  const v10 = grid.values[y0 * grid.width + x1];
  const v01 = grid.values[y1 * grid.width + x0];
  const v11 = grid.values[y1 * grid.width + x1];

  const top = v00 + (v10 - v00) * fx;
  const bot = v01 + (v11 - v01) * fx;
  return top + (bot - top) * fy;
}
