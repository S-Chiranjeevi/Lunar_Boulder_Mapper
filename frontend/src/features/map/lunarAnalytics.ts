import type { CoordinateFrame, ImageMetadata, RiskClass, RiskGrid } from '../../app/types/contracts';
import {
  applyAffine2D,
  clampLatLngToImageBounds,
  clampPxToRaster,
  imagePxToLeafletLatLng,
  invertAffine2D,
  leafletLatLngToImagePx,
  pixelBboxToLeafletBounds,
  riskCellToLeafletBounds,
  type LunarAffine2D,
} from './coordinates.ts';
import type { RecommendedLandingZone } from './landingZones.ts';
import { sampleLuminanceAtPx, type LuminanceGrid } from './rasterSampling.ts';
import type { DetectionWithGeo, RiskCellWithBounds } from './types';

export type MapLatLng = [number, number];

export interface CrossSectionSample {
  index: number;
  distM: number;
  reliefM: number;
  boulderSpikeM: number;
  totalHeightM: number;
  riskClass: RiskClass;
  luminance: number;
}

export interface CrossSectionProfile {
  pointA: MapLatLng;
  pointB: MapLatLng;
  totalDistanceM: number;
  maxObstacleHeightM: number;
  safeClearancePct: number;
  samples: CrossSectionSample[];
  ticks: Array<{ position: MapLatLng; label: string }>;
}

export interface BoulderShadowPolygon {
  detectionId: string;
  positions: MapLatLng[];
  shadowLengthM: number;
  boulderHeightM: number;
}

export interface PsrCavityZone {
  id: string;
  bounds: [MapLatLng, MapLatLng];
  meanLuminance: number;
  darkFraction: number;
}

export interface BoulderCsfdStats {
  totalCount: number;
  bins: {
    lt05: number;
    b05_10: number;
    b10_20: number;
    gt20: number;
  };
  meanSpacingM: number | null;
  clusteringIndex: number | null;
  clusteringLabel: 'CLUSTERED' | 'RANDOM' | 'DISPERSED' | 'N/A';
}

export interface DivertCorridor {
  zoneId: RecommendedLandingZone['id'];
  fromLatLng: MapLatLng;
  toLatLng: MapLatLng;
  midpointLatLng: MapLatLng;
  deltaRM: number;
  headingDeg: number;
  deltaVMps: number;
  landmarkLock: string;
  safePct: number;
}

function latLngToImagePx(
  latLng: MapLatLng,
  metadata: ImageMetadata,
  canvasFrame: CoordinateFrame,
  affine: LunarAffine2D | null,
): [number, number] {
  if (canvasFrame === 'lunar_local_m' && affine) {
    const pt = invertAffine2D(affine, latLng[1], latLng[0]);
    if (pt) return [pt.x, pt.y];
  }
  const px = leafletLatLngToImagePx(latLng[0], latLng[1], metadata.height_px);
  return [px.x, px.y];
}

function imagePxToLatLng(
  px: number,
  py: number,
  metadata: ImageMetadata,
  canvasFrame: CoordinateFrame,
  affine: LunarAffine2D | null,
): MapLatLng {
  if (canvasFrame === 'lunar_local_m' && affine) {
    const pt = applyAffine2D(affine, px, py);
    return [pt.y, pt.x];
  }
  return imagePxToLeafletLatLng(px, py, metadata.height_px);
}

function latLngToMeters(
  latLng: MapLatLng,
  canvasFrame: CoordinateFrame,
  gsdX: number,
  gsdY: number,
): { x: number; y: number } {
  if (canvasFrame === 'lunar_local_m') {
    return { x: latLng[1], y: latLng[0] };
  }
  return { x: latLng[1] * gsdX, y: latLng[0] * gsdY };
}

function detectionSizeMeters(
  det: Pick<DetectionWithGeo, 'bbox_px' | 'estimated_size_m'>,
  avgGsd: number,
): number {
  if (typeof det.estimated_size_m === 'number' && Number.isFinite(det.estimated_size_m)) {
    return Math.max(0.1, det.estimated_size_m);
  }
  const [x1, y1, x2, y2] = det.bbox_px;
  return Math.max(0.1, Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) * avgGsd);
}

/**
 * Sample 60 points along `A -> B`, fusing relative luminance relief, sharp vertical
 * spikes where the transect crosses detected boulders, and RiskGrid cell severity.
 */
export function computeCrossSectionProfile(
  pointA: MapLatLng,
  pointB: MapLatLng,
  imageMetadata: ImageMetadata,
  canvasFrame: CoordinateFrame,
  affine: LunarAffine2D | null,
  riskGrid: RiskGrid | null,
  detections: Pick<DetectionWithGeo, 'bbox_px' | 'estimated_size_m'>[],
  luminanceGrid: LuminanceGrid | null,
  numSamples = 60,
): CrossSectionProfile {
  const gsdX = imageMetadata.gsd_x_m_per_px && imageMetadata.gsd_x_m_per_px > 0 ? imageMetadata.gsd_x_m_per_px : 0.5;
  const gsdY = imageMetadata.gsd_y_m_per_px && imageMetadata.gsd_y_m_per_px > 0 ? imageMetadata.gsd_y_m_per_px : gsdX;
  const avgGsd = (gsdX + gsdY) / 2;

  const clampedA = clampLatLngToImageBounds(pointA, imageMetadata, canvasFrame, affine, 0);
  const clampedB = clampLatLngToImageBounds(pointB, imageMetadata, canvasFrame, affine, 0);

  const startM = latLngToMeters(clampedA, canvasFrame, gsdX, gsdY);
  const endM = latLngToMeters(clampedB, canvasFrame, gsdX, gsdY);
  const totalDistanceM = Math.hypot(endM.x - startM.x, endM.y - startM.y);

  const gridFrame = riskGrid?.coordinate_frame ?? canvasFrame;
  const cellSizeM = riskGrid?.cell_size_m ?? 10;
  const cellBoxes = ((riskGrid?.cells ?? []) as RiskCellWithBounds[]).map((cell) => ({
    cls: cell.class,
    bounds: riskCellToLeafletBounds(cell, cellSizeM, imageMetadata, gridFrame, canvasFrame, affine),
  }));

  const sampleCount = Math.max(2, numSamples);
  const samples: CrossSectionSample[] = [];
  let maxObstacleHeightM = 0;
  let safeSamples = 0;

  for (let i = 0; i < sampleCount; i += 1) {
    const t = i / (sampleCount - 1);
    const lat = clampedA[0] + t * (clampedB[0] - clampedA[0]);
    const lng = clampedA[1] + t * (clampedB[1] - clampedA[1]);
    const [px, py] = latLngToImagePx([lat, lng], imageMetadata, canvasFrame, affine);

    const luminance = sampleLuminanceAtPx(
      luminanceGrid,
      px,
      py,
      imageMetadata.width_px,
      imageMetadata.height_px,
    );
    const reliefM = (luminance - 0.5) * 4.0;

    let boulderSpikeM = 0;
    for (const det of detections) {
      const [x1, y1, x2, y2] = det.bbox_px;
      const minX = Math.min(x1, x2) - 1.5;
      const maxX = Math.max(x1, x2) + 1.5;
      const minY = Math.min(y1, y2) - 1.5;
      const maxY = Math.max(y1, y2) + 1.5;
      if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
        boulderSpikeM = Math.max(boulderSpikeM, detectionSizeMeters(det, avgGsd));
      }
    }

    if (boulderSpikeM > maxObstacleHeightM) {
      maxObstacleHeightM = boulderSpikeM;
    }

    let riskClass: RiskClass = cellBoxes.length === 0 ? 'safe' : 'uncertain';
    for (const box of cellBoxes) {
      const [[south, west], [north, east]] = box.bounds;
      if (lat >= south && lat <= north && lng >= west && lng <= east) {
        riskClass = box.cls;
        break;
      }
    }

    if (riskClass === 'safe' && boulderSpikeM === 0) {
      safeSamples += 1;
    }

    samples.push({
      index: i,
      distM: t * totalDistanceM,
      reliefM,
      boulderSpikeM,
      totalHeightM: reliefM + boulderSpikeM,
      riskClass,
      luminance,
    });
  }

  const ticks: Array<{ position: MapLatLng; label: string }> = [];
  const tickCount = 5;
  for (let i = 0; i < tickCount; i += 1) {
    const t = i / (tickCount - 1);
    const lat = clampedA[0] + t * (clampedB[0] - clampedA[0]);
    const lng = clampedA[1] + t * (clampedB[1] - clampedA[1]);
    ticks.push({
      position: [lat, lng],
      label: `${(t * totalDistanceM).toFixed(0)}m`,
    });
  }

  return {
    pointA: clampedA,
    pointB: clampedB,
    totalDistanceM,
    maxObstacleHeightM,
    safeClearancePct: (safeSamples / sampleCount) * 100,
    samples,
    ticks,
  };
}

/**
 * Project directional shadow polygons cast by detected boulders using
 * `shadowLength = boulderHeight / tan(sunElevation)` rotated by `sunAzimuth`.
 */
export function computeBoulderShadowPolygons(
  detections: Pick<DetectionWithGeo, 'detection_id' | 'bbox_px' | 'estimated_size_m'>[],
  sunElevationDeg: number,
  sunAzimuthDeg: number,
  imageMetadata: ImageMetadata,
  canvasFrame: CoordinateFrame,
  affine: LunarAffine2D | null,
): BoulderShadowPolygon[] {
  const gsdX = imageMetadata.gsd_x_m_per_px && imageMetadata.gsd_x_m_per_px > 0 ? imageMetadata.gsd_x_m_per_px : 0.5;
  const gsdY = imageMetadata.gsd_y_m_per_px && imageMetadata.gsd_y_m_per_px > 0 ? imageMetadata.gsd_y_m_per_px : gsdX;
  const avgGsd = (gsdX + gsdY) / 2;

  const elevRad = (Math.max(5, Math.min(45, sunElevationDeg)) * Math.PI) / 180;
  const tanElev = Math.tan(elevRad);
  const azRad = (sunAzimuthDeg * Math.PI) / 180;

  // Sun at azimuth 0° is North (-y), 90° is East (+x); shadow casts opposite the sun.
  const sx = -Math.sin(azRad);
  const sy = Math.cos(azRad);
  // Perpendicular axis to shadow ray
  const pxPerp = Math.cos(azRad);
  const pyPerp = Math.sin(azRad);

  const maxShadowPx = Math.max(imageMetadata.width_px, imageMetadata.height_px) * 0.45;

  return detections.slice(0, 600).map((det) => {
    const [x1, y1, x2, y2] = det.bbox_px;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const halfSpanPx = Math.max(1.5, Math.min(Math.abs(x2 - x1), Math.abs(y2 - y1)) * 0.45);
    const boulderHeightM = detectionSizeMeters(det, avgGsd);
    const shadowLengthM = boulderHeightM / tanElev;
    const shadowLenPx = Math.min(maxShadowPx, Math.max(2, shadowLengthM / avgGsd));

    const tipHalf = halfSpanPx * 0.55;
    const cornersPx: Array<[number, number]> = (
      [
        [cx + pxPerp * halfSpanPx, cy + pyPerp * halfSpanPx],
        [cx - pxPerp * halfSpanPx, cy - pyPerp * halfSpanPx],
        [cx + sx * shadowLenPx - pxPerp * tipHalf, cy + sy * shadowLenPx - pyPerp * tipHalf],
        [cx + sx * shadowLenPx + pxPerp * tipHalf, cy + sy * shadowLenPx + pyPerp * tipHalf],
      ] as Array<[number, number]>
    ).map(([px, py]) => clampPxToRaster(px, py, imageMetadata));

    return {
      detectionId: det.detection_id,
      positions: cornersPx.map(([px, py]) =>
        imagePxToLatLng(px, py, imageMetadata, canvasFrame, affine),
      ),
      shadowLengthM,
      boulderHeightM,
    };
  });
}

/**
 * Identify low-luminance crater cavities (PSR / Low-Illumination Risk zones)
 * whose sensitivity increases at grazing polar sun angles (5°-15°).
 */
export function findPsrCavities(
  luminanceGrid: LuminanceGrid | null,
  sunElevationDeg: number,
  imageMetadata: ImageMetadata,
  canvasFrame: CoordinateFrame,
  affine: LunarAffine2D | null,
): PsrCavityZone[] {
  if (!luminanceGrid) return [];

  const blocksX = 10;
  const blocksY = 10;
  const lumCutoff = 0.20 + ((45 - Math.max(5, Math.min(45, sunElevationDeg))) / 40) * 0.14;
  const zones: PsrCavityZone[] = [];

  for (let by = 0; by < blocksY; by += 1) {
    const gy0 = Math.floor((by * luminanceGrid.height) / blocksY);
    const gy1 = Math.floor(((by + 1) * luminanceGrid.height) / blocksY);
    for (let bx = 0; bx < blocksX; bx += 1) {
      const gx0 = Math.floor((bx * luminanceGrid.width) / blocksX);
      const gx1 = Math.floor(((bx + 1) * luminanceGrid.width) / blocksX);

      let sum = 0;
      let darkCount = 0;
      let total = 0;
      for (let y = gy0; y < gy1; y += 1) {
        for (let x = gx0; x < gx1; x += 1) {
          const val = luminanceGrid.values[y * luminanceGrid.width + x];
          sum += val;
          if (val < lumCutoff) darkCount += 1;
          total += 1;
        }
      }

      if (total === 0) continue;
      const meanLuminance = sum / total;
      const darkFraction = darkCount / total;
      if (meanLuminance < lumCutoff && darkFraction >= 0.48) {
        const px0 = (bx / blocksX) * imageMetadata.width_px;
        const py0 = (by / blocksY) * imageMetadata.height_px;
        const px1 = ((bx + 1) / blocksX) * imageMetadata.width_px;
        const py1 = ((by + 1) / blocksY) * imageMetadata.height_px;

        let bounds: [MapLatLng, MapLatLng];
        if (canvasFrame === 'lunar_local_m' && affine) {
          const p1 = applyAffine2D(affine, px0, py0);
          const p2 = applyAffine2D(affine, px1, py1);
          bounds = [
            [Math.min(p1.y, p2.y), Math.min(p1.x, p2.x)],
            [Math.max(p1.y, p2.y), Math.max(p1.x, p2.x)],
          ];
        } else {
          bounds = pixelBboxToLeafletBounds([px0, py0, px1, py1], imageMetadata.height_px);
        }

        zones.push({
          id: `psr_${bx}_${by}`,
          bounds,
          meanLuminance,
          darkFraction,
        });
      }
    }
  }

  return zones;
}

/**
 * Compute Boulder Size-Frequency Distribution (CSFD) bins, mean nearest-neighbor
 * boulder spacing (m), and Clark-Evans clustering index.
 */
export function computeBoulderCsfdStats(
  detections: Pick<DetectionWithGeo, 'bbox_px' | 'estimated_size_m'>[],
  imageMetadata: ImageMetadata | null,
): BoulderCsfdStats {
  const gsdX = imageMetadata?.gsd_x_m_per_px && imageMetadata.gsd_x_m_per_px > 0 ? imageMetadata.gsd_x_m_per_px : 0.5;
  const gsdY = imageMetadata?.gsd_y_m_per_px && imageMetadata.gsd_y_m_per_px > 0 ? imageMetadata.gsd_y_m_per_px : gsdX;
  const avgGsd = (gsdX + gsdY) / 2;

  const bins = { lt05: 0, b05_10: 0, b10_20: 0, gt20: 0 };
  const centersM: Array<{ x: number; y: number }> = [];

  for (const det of detections) {
    const sizeM = detectionSizeMeters(det, avgGsd);
    if (sizeM < 0.5) bins.lt05 += 1;
    else if (sizeM < 1.0) bins.b05_10 += 1;
    else if (sizeM <= 2.0) bins.b10_20 += 1;
    else bins.gt20 += 1;

    const [x1, y1, x2, y2] = det.bbox_px;
    centersM.push({ x: ((x1 + x2) / 2) * gsdX, y: ((y1 + y2) / 2) * gsdY });
  }

  if (centersM.length < 2) {
    return {
      totalCount: detections.length,
      bins,
      meanSpacingM: null,
      clusteringIndex: null,
      clusteringLabel: 'N/A',
    };
  }

  const sample = centersM.slice(0, 400);
  let nnSum = 0;
  for (let i = 0; i < sample.length; i += 1) {
    let minD = Infinity;
    for (let j = 0; j < sample.length; j += 1) {
      if (i === j) continue;
      const d = Math.hypot(sample[i].x - sample[j].x, sample[i].y - sample[j].y);
      if (d < minD) minD = d;
    }
    if (Number.isFinite(minD)) nnSum += minD;
  }
  const meanSpacingM = nnSum / sample.length;

  const widthM = Math.max(1, (imageMetadata?.width_px ?? 800) * gsdX);
  const heightM = Math.max(1, (imageMetadata?.height_px ?? 600) * gsdY);
  const density = sample.length / (widthM * heightM);
  const expectedSpacing = density > 0 ? 0.5 / Math.sqrt(density) : meanSpacingM;
  const clusteringIndex = expectedSpacing > 0 ? meanSpacingM / expectedSpacing : 1;

  let clusteringLabel: BoulderCsfdStats['clusteringLabel'] = 'RANDOM';
  if (clusteringIndex < 0.85) clusteringLabel = 'CLUSTERED';
  else if (clusteringIndex > 1.15) clusteringLabel = 'DISPERSED';

  return {
    totalCount: detections.length,
    bins,
    meanSpacingM,
    clusteringIndex,
    clusteringLabel,
  };
}

/**
 * Render a smooth Canvas kernel-density heatmap PNG data URL for boulder clusters
 * (`low` cyan -> `moderate` amber -> `high` vermilion).
 */
export function renderDensityHeatmapDataUrl(
  detections: Pick<DetectionWithGeo, 'bbox_px'>[],
  imageMetadata: ImageMetadata,
  targetLongSide = 160,
): string | null {
  if (typeof document === 'undefined' || detections.length === 0) return null;
  const srcW = Math.max(1, imageMetadata.width_px);
  const srcH = Math.max(1, imageMetadata.height_px);
  const scale = targetLongSide / Math.max(srcW, srcH);
  const w = Math.max(24, Math.round(srcW * scale));
  const h = Math.max(24, Math.round(srcH * scale));

  const grid = new Float32Array(w * h);
  const radius = Math.max(8, Math.round(Math.min(w, h) * 0.11));
  const twoSigmaSq = 2 * (radius * 0.45) * (radius * 0.45);

  for (const det of detections.slice(0, 600)) {
    const cx = Math.round((((det.bbox_px[0] + det.bbox_px[2]) / 2) / srcW) * (w - 1));
    const cy = Math.round((((det.bbox_px[1] + det.bbox_px[3]) / 2) / srcH) * (h - 1));
    const xMin = Math.max(0, cx - radius);
    const xMax = Math.min(w - 1, cx + radius);
    const yMin = Math.max(0, cy - radius);
    const yMax = Math.min(h - 1, cy + radius);

    for (let y = yMin; y <= yMax; y += 1) {
      const dy = y - cy;
      for (let x = xMin; x <= xMax; x += 1) {
        const dx = x - cx;
        const dSq = dx * dx + dy * dy;
        if (dSq <= radius * radius) {
          grid[y * w + x] += Math.exp(-dSq / twoSigmaSq);
        }
      }
    }
  }

  let peak = 0;
  for (let i = 0; i < grid.length; i += 1) {
    if (grid[i] > peak) peak = grid[i];
  }
  if (peak <= 1e-6) return null;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const imgData = ctx.createImageData(w, h);
  const denom = Math.max(peak, 2.2);

  for (let i = 0; i < grid.length; i += 1) {
    const t = Math.min(1, grid[i] / denom);
    const p = i * 4;
    if (t < 0.08) {
      imgData.data[p + 3] = 0;
      continue;
    }

    let r = 56;
    let g = 189;
    let b = 248;
    if (t < 0.48) {
      // Cyan (#38bdf8) -> Amber (#f59e0b)
      const u = (t - 0.08) / 0.40;
      r = Math.round(56 + (245 - 56) * u);
      g = Math.round(189 + (158 - 189) * u);
      b = Math.round(248 + (11 - 248) * u);
    } else {
      // Amber (#f59e0b) -> Vermilion (#d83933)
      const u = (t - 0.48) / 0.52;
      r = Math.round(245 + (216 - 245) * u);
      g = Math.round(158 + (57 - 158) * u);
      b = Math.round(11 + (51 - 11) * u);
    }

    imgData.data[p] = r;
    imgData.data[p + 1] = g;
    imgData.data[p + 2] = b;
    imgData.data[p + 3] = Math.round(Math.min(220, 50 + t * 175));
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Determine whether the nominal scene center is unsafe (`safeTerrainPct < 50` or
 * center cell is `unsafe` / `caution`) so divert guidance corridors should render.
 */
export function isNominalTargetUnsafe(
  safeTerrainPct: number | null,
  riskGrid: RiskGrid | null,
  imageMetadata: ImageMetadata | null,
  canvasFrame: CoordinateFrame,
  affine: LunarAffine2D | null,
): boolean {
  if (safeTerrainPct !== null && safeTerrainPct < 50) {
    return true;
  }
  if (!riskGrid || !imageMetadata || riskGrid.cells.length === 0) {
    return false;
  }
  const nominalLatLng = imagePxToLatLng(
    imageMetadata.width_px / 2,
    imageMetadata.height_px / 2,
    imageMetadata,
    canvasFrame,
    affine,
  );
  const gridFrame = riskGrid.coordinate_frame ?? canvasFrame;
  const cellSizeM = riskGrid.cell_size_m ?? 10;

  for (const cell of riskGrid.cells as RiskCellWithBounds[]) {
    const [[south, west], [north, east]] = riskCellToLeafletBounds(
      cell,
      cellSizeM,
      imageMetadata,
      gridFrame,
      canvasFrame,
      affine,
    );
    if (
      nominalLatLng[0] >= south &&
      nominalLatLng[0] <= north &&
      nominalLatLng[1] >= west &&
      nominalLatLng[1] <= east
    ) {
      return cell.class === 'unsafe' || cell.class === 'caution';
    }
  }

  return false;
}

/**
 * Compute Pinpoint Crater-Rim & Fuel-Divert Corridors from nominal landing center
 * to LZ-1..LZ-3 with ΔR (m), heading (°), Δv (m/s), and TRN optical landmark lock.
 */
export function computeDivertCorridors(
  landingZones: RecommendedLandingZone[],
  detections: Pick<DetectionWithGeo, 'detection_id' | 'bbox_px' | 'estimated_size_m' | 'position'>[],
  imageMetadata: ImageMetadata | null,
  canvasFrame: CoordinateFrame,
  affine: LunarAffine2D | null,
): DivertCorridor[] {
  if (!imageMetadata || landingZones.length === 0) return [];

  const gsdX = imageMetadata.gsd_x_m_per_px && imageMetadata.gsd_x_m_per_px > 0 ? imageMetadata.gsd_x_m_per_px : 0.5;
  const gsdY = imageMetadata.gsd_y_m_per_px && imageMetadata.gsd_y_m_per_px > 0 ? imageMetadata.gsd_y_m_per_px : gsdX;
  const avgGsd = (gsdX + gsdY) / 2;

  const fromLatLng = clampLatLngToImageBounds(
    imagePxToLatLng(
      imageMetadata.width_px / 2,
      imageMetadata.height_px / 2,
      imageMetadata,
      canvasFrame,
      affine,
    ),
    imageMetadata,
    canvasFrame,
    affine,
    0,
  );
  const fromM = latLngToMeters(fromLatLng, canvasFrame, gsdX, gsdY);

  return landingZones.map((zone) => {
    const padRadiusX = Math.max(4, Math.abs(zone.bboxPx[2] - zone.bboxPx[0]) / 2);
    const padRadiusY = Math.max(4, Math.abs(zone.bboxPx[3] - zone.bboxPx[1]) / 2);
    const toLatLng = clampLatLngToImageBounds(
      zone.leafletCenter,
      imageMetadata,
      canvasFrame,
      affine,
      padRadiusX,
      padRadiusY,
    );
    const toM = latLngToMeters(toLatLng, canvasFrame, gsdX, gsdY);
    const dEast = toM.x - fromM.x;
    const dNorth = toM.y - fromM.y;
    const deltaRM = Math.hypot(dEast, dNorth);
    const headingDeg = ((Math.atan2(dEast, dNorth) * 180) / Math.PI + 360) % 360;
    // Modeled at ~1.8 m/s per 100 m lateral divert + 1.5 m/s hover margin
    const deltaVMps = 1.8 * (deltaRM / 100) + 1.5;

    let landmarkLock = 'Regolith Contrast Lock';
    if (detections.length > 0) {
      let bestScore = -Infinity;
      let bestLabel = landmarkLock;
      for (const det of detections.slice(0, 400)) {
        const cxPx = (det.bbox_px[0] + det.bbox_px[2]) / 2;
        const cyPx = (det.bbox_px[1] + det.bbox_px[3]) / 2;
        const detLatLng = imagePxToLatLng(cxPx, cyPx, imageMetadata, canvasFrame, affine);
        const detM = latLngToMeters(detLatLng, canvasFrame, gsdX, gsdY);
        const distToZone = Math.hypot(detM.x - toM.x, detM.y - toM.y);
        const sizeM = detectionSizeMeters(det, avgGsd);
        // Prefer prominent features near the landing pad without being inside it
        const score = sizeM * 12 - Math.abs(distToZone - 30) * 0.35;
        if (score > bestScore) {
          bestScore = score;
          const shortId = det.detection_id.replace(/^.*_det_/, 'ROCK-');
          bestLabel = `${shortId} (${sizeM.toFixed(1)}m @ ${distToZone.toFixed(0)}m)`;
        }
      }
      landmarkLock = bestLabel;
    }

    return {
      zoneId: zone.id,
      fromLatLng,
      toLatLng,
      midpointLatLng: [(fromLatLng[0] + toLatLng[0]) / 2, (fromLatLng[1] + toLatLng[1]) / 2],
      deltaRM,
      headingDeg,
      deltaVMps,
      landmarkLock,
      safePct: zone.safePct,
    };
  });
}
