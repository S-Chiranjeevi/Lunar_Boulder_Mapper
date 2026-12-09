import type { UploadImagePayload } from '../api/client';
import type { CoverageState } from '../types/contracts';

export const DEFAULT_LROC_GSD_M_PER_PX = 0.5;
export const DEFAULT_SCREENSHOT_COVERAGE: CoverageState = 'valid';
export const MAX_UPLOAD_DIMENSION_PX = 1280;
export const JPEG_UPLOAD_QUALITY = 0.85;

function parsePositiveNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function parseCoverage(raw: unknown): CoverageState | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  if (norm === 'valid' || norm === 'partial' || norm === 'missing') {
    return norm;
  }
  return null;
}

async function readManifestObject(manifest?: File | null): Promise<Record<string, unknown>> {
  if (!manifest) return {};
  try {
    const parsed = JSON.parse(await manifest.text());
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function downscaleBrowserImageIfNeeded(file: File): Promise<{
  file: File;
  origWidth: number;
  origHeight: number;
  newWidth: number;
  newHeight: number;
  wasResized: boolean;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const probe = new Image();
      probe.onload = () => resolve(probe);
      probe.onerror = () => reject(new Error(`Unable to decode image "${file.name}".`));
      probe.src = objectUrl;
    });

    const origWidth = img.naturalWidth;
    const origHeight = img.naturalHeight;
    const maxDim = Math.max(origWidth, origHeight);

    if (maxDim <= MAX_UPLOAD_DIMENSION_PX || typeof document === 'undefined') {
      return {
        file,
        origWidth,
        origHeight,
        newWidth: origWidth,
        newHeight: origHeight,
        wasResized: false,
      };
    }

    const scale = MAX_UPLOAD_DIMENSION_PX / maxDim;
    const newWidth = Math.max(1, Math.round(origWidth * scale));
    const newHeight = Math.max(1, Math.round(origHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = newWidth;
    canvas.height = newHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        file,
        origWidth,
        origHeight,
        newWidth: origWidth,
        newHeight: origHeight,
        wasResized: false,
      };
    }

    ctx.drawImage(img, 0, 0, newWidth, newHeight);
    const jpegBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', JPEG_UPLOAD_QUALITY);
    });

    if (!jpegBlob) {
      return {
        file,
        origWidth,
        origHeight,
        newWidth: origWidth,
        newHeight: origHeight,
        wasResized: false,
      };
    }

    const stem = file.name.replace(/\.[^.]+$/, '') || 'lunar_scene';
    const resizedFile = new File([jpegBlob], `${stem}.jpg`, { type: 'image/jpeg' });

    return {
      file: resizedFile,
      origWidth,
      origHeight,
      newWidth,
      newHeight,
      wasResized: true,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Prepare an upload payload for MoonSafe FastAPI:
 * - Defaults raw PNG/JPG screenshots without GeoTIFF/manifest metadata to
 *   0.5 m/px GSD (LROC NAC standard) and "valid" coverage unless overridden.
 * - Downscales browser-decodable images wider/taller than 1280px to JPEG (0.85)
 *   and scales the effective GSD proportionally so metre sizes remain exact.
 */
export async function prepareUploadPayload(payload: UploadImagePayload): Promise<UploadImagePayload> {
  const ext = payload.file.name.toLowerCase().split('.').pop() ?? '';
  const isBrowserRaster = ['png', 'jpg', 'jpeg'].includes(ext);
  const manifestObj = await readManifestObject(payload.manifest);

  const manualGsdX = parsePositiveNumber(payload.gsdXMPerPx);
  const manualGsdY = parsePositiveNumber(payload.gsdYMPerPx);
  const manifestGsdX = parsePositiveNumber(manifestObj.gsd_x_m_per_px);
  const manifestGsdY = parsePositiveNumber(manifestObj.gsd_y_m_per_px);

  const manualCoverage = parseCoverage(payload.coverage);
  const manifestCoverage = parseCoverage(manifestObj.coverage);
  const effectiveCoverage =
    manualCoverage ?? manifestCoverage ?? (isBrowserRaster ? DEFAULT_SCREENSHOT_COVERAGE : undefined);

  // Preserve explicit preview-only "missing" coverage (e.g. uncalibrated demo browse photo).
  const keepUncalibratedDemo = manualCoverage === 'missing' && !manualGsdX && !manualGsdY;

  let baseGsdX = manualGsdX ?? manualGsdY ?? manifestGsdX ?? manifestGsdY;
  let baseGsdY = manualGsdY ?? manualGsdX ?? manifestGsdY ?? manifestGsdX;
  if (isBrowserRaster && !keepUncalibratedDemo) {
    baseGsdX = baseGsdX ?? DEFAULT_LROC_GSD_M_PER_PX;
    baseGsdY = baseGsdY ?? DEFAULT_LROC_GSD_M_PER_PX;
  }

  if (!isBrowserRaster) {
    return {
      ...payload,
      gsdXMPerPx: baseGsdX !== null ? String(baseGsdX) : payload.gsdXMPerPx,
      gsdYMPerPx: baseGsdY !== null ? String(baseGsdY) : payload.gsdYMPerPx,
      coverage: effectiveCoverage ?? payload.coverage,
    };
  }

  // Only skip canvas downscaling if a georeferencing affine transform is attached in the manifest.
  const hasAffineTransform = Boolean(manifestObj.image_to_lunar);
  let uploadFile = payload.file;
  let finalGsdX = baseGsdX;
  let finalGsdY = baseGsdY;

  if (!hasAffineTransform) {
    const resized = await downscaleBrowserImageIfNeeded(payload.file);
    uploadFile = resized.file;
    if (resized.wasResized) {
      const widthRatio = resized.origWidth / resized.newWidth;
      const heightRatio = resized.origHeight / resized.newHeight;
      if (finalGsdX !== null) {
        finalGsdX = Number((finalGsdX * widthRatio).toFixed(6));
      }
      if (finalGsdY !== null) {
        finalGsdY = Number((finalGsdY * heightRatio).toFixed(6));
      }
    }
  }

  return {
    ...payload,
    file: uploadFile,
    gsdXMPerPx: finalGsdX !== null ? String(finalGsdX) : undefined,
    gsdYMPerPx: finalGsdY !== null ? String(finalGsdY) : undefined,
    coverage: effectiveCoverage,
  };
}
