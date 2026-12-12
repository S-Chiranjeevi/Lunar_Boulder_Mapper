import type { CoordinateFrame, ImageMetadata, RiskClass, RiskGrid } from '../../app/types/contracts';
import {
  applyAffine2D,
  riskCellToLeafletBounds,
  type LunarAffine2D,
} from './coordinates.ts';
import type { DetectionWithGeo, RiskCellWithBounds } from './types';

export type TraverseLatLng = [number, number];

export interface TraverseHazardProfile {
  distanceM: number;
  safePct: number;
  cautionPct: number;
  unsafePct: number;
  uncertainPct: number;
  corridorBoulderCount: number;
  sampleCount: number;
}

export const TRAVERSE_CORRIDOR_RADIUS_M = 5.0;

function leafletToMeters(
  latLng: TraverseLatLng,
  canvasFrame: CoordinateFrame,
  gsdX: number,
  gsdY: number,
): { x: number; y: number } {
  if (canvasFrame === 'lunar_local_m') {
    return { x: latLng[1], y: latLng[0] };
  }
  return { x: latLng[1] * gsdX, y: latLng[0] * gsdY };
}

function detectionCenterMeters(
  det: Pick<DetectionWithGeo, 'bbox_px' | 'position'>,
  canvasFrame: CoordinateFrame,
  heightPx: number,
  gsdX: number,
  gsdY: number,
  affine: LunarAffine2D | null,
): { x: number; y: number } {
  const cxPx = (det.bbox_px[0] + det.bbox_px[2]) / 2;
  const cyPx = (det.bbox_px[1] + det.bbox_px[3]) / 2;

  if (canvasFrame === 'lunar_local_m') {
    if (det.position.frame === 'lunar_local_m') {
      return { x: det.position.x, y: det.position.y };
    }
    if (affine) {
      return applyAffine2D(affine, cxPx, cyPx);
    }
  }

  return {
    x: cxPx * gsdX,
    y: (heightPx - cyPx) * gsdY,
  };
}

function pointToSegmentDistanceM(
  p: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-12) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
  return Math.hypot(p.x - (a.x + t * abx), p.y - (a.y + t * aby));
}

export function computeTraverseHazardProfile(
  start: TraverseLatLng,
  waypoint: TraverseLatLng,
  imageMetadata: ImageMetadata,
  canvasFrame: CoordinateFrame,
  affine: LunarAffine2D | null,
  riskGrid: RiskGrid | null,
  detections: Pick<DetectionWithGeo, 'bbox_px' | 'position'>[],
  corridorRadiusM = TRAVERSE_CORRIDOR_RADIUS_M,
): TraverseHazardProfile {
  const gsdX = imageMetadata.gsd_x_m_per_px ?? 0.5;
  const gsdY = imageMetadata.gsd_y_m_per_px ?? gsdX;

  const startM = leafletToMeters(start, canvasFrame, gsdX, gsdY);
  const endM = leafletToMeters(waypoint, canvasFrame, gsdX, gsdY);
  const distanceM = Math.hypot(endM.x - startM.x, endM.y - startM.y);

  let corridorBoulderCount = 0;
  for (const det of detections) {
    const centerM = detectionCenterMeters(
      det,
      canvasFrame,
      imageMetadata.height_px,
      gsdX,
      gsdY,
      affine,
    );
    if (pointToSegmentDistanceM(centerM, startM, endM) <= corridorRadiusM) {
      corridorBoulderCount += 1;
    }
  }

  const cells = (riskGrid?.cells ?? []) as RiskCellWithBounds[];
  if (cells.length === 0) {
    return {
      distanceM,
      safePct: 0,
      cautionPct: 0,
      unsafePct: 0,
      uncertainPct: 0,
      corridorBoulderCount,
      sampleCount: 0,
    };
  }

  const gridFrame = riskGrid?.coordinate_frame ?? canvasFrame;
  const cellSizeM = riskGrid?.cell_size_m ?? 10;
  const cellBoxes = cells.map((cell) => ({
    cls: cell.class,
    bounds: riskCellToLeafletBounds(
      cell,
      cellSizeM,
      imageMetadata,
      gridFrame,
      canvasFrame,
      affine,
    ),
  }));

  const sampleCount = Math.max(25, Math.min(250, Math.ceil(distanceM / 0.5) + 1));
  const counts: Record<RiskClass, number> = {
    safe: 0,
    caution: 0,
    unsafe: 0,
    uncertain: 0,
  };
  let matchedSamples = 0;

  for (let i = 0; i < sampleCount; i += 1) {
    const t = sampleCount === 1 ? 0 : i / (sampleCount - 1);
    const lat = start[0] + t * (waypoint[0] - start[0]);
    const lng = start[1] + t * (waypoint[1] - start[1]);

    for (const box of cellBoxes) {
      const [[south, west], [north, east]] = box.bounds;
      if (lat >= south && lat <= north && lng >= west && lng <= east) {
        counts[box.cls] += 1;
        matchedSamples += 1;
        break;
      }
    }
  }

  const denom = matchedSamples > 0 ? matchedSamples : sampleCount;
  return {
    distanceM,
    safePct: (counts.safe / denom) * 100,
    cautionPct: (counts.caution / denom) * 100,
    unsafePct: (counts.unsafe / denom) * 100,
    uncertainPct: (counts.uncertain / denom) * 100,
    corridorBoulderCount,
    sampleCount: matchedSamples,
  };
}
