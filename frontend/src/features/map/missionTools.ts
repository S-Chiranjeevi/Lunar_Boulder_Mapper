import type { ImageMetadata, RiskClass, RiskGrid } from '../../app/types/contracts';
import { applyAffine2D, extractLunarAffine, pixelBboxToLeafletBounds } from './coordinates.ts';
import type {
  DetectionWithGeo,
  RiskCellWithBounds,
  ThresholdRecalcPayload,
} from './types';

export interface FootprintEvaluation {
  centerPx: [number, number];
  centerLunar: [number, number] | null;
  radiusPxX: number;
  radiusPxY: number;
  diameterLabel: string;
  bouldersInside: DetectionWithGeo[];
  maxBoulderSizeM: number | null;
  intersectingCells: RiskCellWithBounds[];
  cellCounts: Record<RiskClass, number>;
  worstClass: RiskClass | null;
  uncertaintyWarning: string | null;
}

export interface TraverseSegmentStat {
  index: number;
  fromPx: [number, number];
  toPx: [number, number];
  lengthPx: number;
  lengthM: number | null;
  bouldersInCorridor: number;
}

export interface TraverseEvaluation {
  waypointsPx: Array<[number, number]>;
  segments: TraverseSegmentStat[];
  totalLengthPx: number;
  totalLengthM: number | null;
  corridorHalfWidthPx: number;
  corridorLabel: string;
  bouldersInCorridor: DetectionWithGeo[];
  maxBoulderSizeM: number | null;
  intersectingCells: RiskCellWithBounds[];
  cellCounts: Record<RiskClass, number>;
}

export function hasReliableGsd(metadata: ImageMetadata): boolean {
  return (
    metadata.gsd_x_m_per_px !== null &&
    metadata.gsd_x_m_per_px > 0 &&
    metadata.gsd_y_m_per_px !== null &&
    metadata.gsd_y_m_per_px > 0
  );
}

/**
 * Compute pixel radii for a physical diameter (m) or pixel diameter (px).
 */
export function resolveFootprintRadiiPx(
  metadata: ImageMetadata,
  diameter: number,
  unit: 'm' | 'px',
): { rx: number; ry: number } {
  if (unit === 'm' && hasReliableGsd(metadata)) {
    const rM = diameter / 2;
    return {
      rx: rM / metadata.gsd_x_m_per_px!,
      ry: rM / metadata.gsd_y_m_per_px!,
    };
  }
  const rPx = diameter / 2;
  return { rx: rPx, ry: rPx };
}

function detectionCenterPx(det: DetectionWithGeo): [number, number] {
  return [(det.bbox_px[0] + det.bbox_px[2]) / 2, (det.bbox_px[1] + det.bbox_px[3]) / 2];
}

function cellBoundsPx(
  cell: RiskCellWithBounds,
  cellSizeM: number,
  metadata: ImageMetadata,
  gridFrame: string,
): [number, number, number, number] {
  if (gridFrame === 'image_px' && Array.isArray(cell.bounds) && cell.bounds.length === 4) {
    return cell.bounds;
  }
  const gx = metadata.gsd_x_m_per_px ?? 1;
  const gy = metadata.gsd_y_m_per_px ?? 1;
  if (gridFrame === 'lunar_local_m') {
    const affine = extractLunarAffine(metadata);
    const bounds = cell.bounds ?? [
      cell.x - cellSizeM / 2,
      cell.y - cellSizeM / 2,
      cell.x + cellSizeM / 2,
      cell.y + cellSizeM / 2,
    ];
    if (affine) {
      const [[a, b, tx], [c, d, ty]] = affine.matrix;
      const det = a * d - b * c;
      if (Math.abs(det) > 1e-12) {
        const inv = (lx: number, ly: number) => ({
          x: (d * (lx - tx) - b * (ly - ty)) / det,
          y: (-c * (lx - tx) + a * (ly - ty)) / det,
        });
        const corners = [
          inv(bounds[0], bounds[1]),
          inv(bounds[2], bounds[1]),
          inv(bounds[2], bounds[3]),
          inv(bounds[0], bounds[3]),
        ];
        const xs = corners.map((p) => p.x);
        const ys = corners.map((p) => p.y);
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      }
    }
  }
  const halfW = metadata.gsd_x_m_per_px ? cellSizeM / (2 * gx) : 32;
  const halfH = metadata.gsd_y_m_per_px ? cellSizeM / (2 * gy) : 32;
  return [cell.x - halfW, cell.y - halfH, cell.x + halfW, cell.y + halfH];
}

function ellipseIntersectsRect(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rect: [number, number, number, number],
): boolean {
  const nearestX = Math.max(rect[0], Math.min(cx, rect[2]));
  const nearestY = Math.max(rect[1], Math.min(cy, rect[3]));
  const dx = (nearestX - cx) / Math.max(1e-6, rx);
  const dy = (nearestY - cy) / Math.max(1e-6, ry);
  return dx * dx + dy * dy <= 1;
}

export function evaluateLandingFootprint(
  centerPx: [number, number],
  diameter: number,
  unit: 'm' | 'px',
  metadata: ImageMetadata,
  detections: DetectionWithGeo[],
  riskGrid: RiskGrid | null,
): FootprintEvaluation {
  const { rx, ry } = resolveFootprintRadiiPx(metadata, diameter, unit);
  const affine = extractLunarAffine(metadata);
  const lunarPt = affine ? applyAffine2D(affine, centerPx[0], centerPx[1]) : null;

  const bouldersInside = detections.filter((det) => {
    const [bx, by] = detectionCenterPx(det);
    const dx = (bx - centerPx[0]) / Math.max(1e-6, rx);
    const dy = (by - centerPx[1]) / Math.max(1e-6, ry);
    return dx * dx + dy * dy <= 1;
  });

  const sizes = bouldersInside
    .map((d) => d.estimated_size_m)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const maxBoulderSizeM = sizes.length > 0 ? Math.max(...sizes) : null;

  const intersectingCells: RiskCellWithBounds[] = [];
  const cellCounts: Record<RiskClass, number> = {
    safe: 0,
    caution: 0,
    unsafe: 0,
    uncertain: 0,
  };

  if (riskGrid) {
    for (const rawCell of riskGrid.cells as RiskCellWithBounds[]) {
      const rect = cellBoundsPx(rawCell, riskGrid.cell_size_m, metadata, riskGrid.coordinate_frame);
      if (ellipseIntersectsRect(centerPx[0], centerPx[1], rx, ry, rect)) {
        intersectingCells.push(rawCell);
        cellCounts[rawCell.class] += 1;
      }
    }
  }

  let worstClass: RiskClass | null = null;
  if (cellCounts.unsafe > 0) worstClass = 'unsafe';
  else if (cellCounts.uncertain > 0) worstClass = 'uncertain';
  else if (cellCounts.caution > 0) worstClass = 'caution';
  else if (cellCounts.safe > 0) worstClass = 'safe';

  let uncertaintyWarning: string | null = null;
  if (!hasReliableGsd(metadata)) {
    uncertaintyWarning = 'GSD unavailable — footprint measured in pixels only.';
  } else if (metadata.coverage !== 'valid') {
    uncertaintyWarning = `Image coverage is "${metadata.coverage}" — risk classification remains uncertain.`;
  }

  return {
    centerPx,
    centerLunar: lunarPt ? [lunarPt.x, lunarPt.y] : null,
    radiusPxX: rx,
    radiusPxY: ry,
    diameterLabel: `${diameter} ${unit}`,
    bouldersInside,
    maxBoulderSizeM,
    intersectingCells,
    cellCounts,
    worstClass,
    uncertaintyWarning,
  };
}

/**
 * Find the candidate footprint center on the image that minimizes intersecting
 * unsafe/caution/uncertain risk and boulder density (for screening aid only).
 */
export function findClearestCandidateCenter(
  diameter: number,
  unit: 'm' | 'px',
  metadata: ImageMetadata,
  detections: DetectionWithGeo[],
  riskGrid: RiskGrid | null,
): [number, number] {
  const { rx, ry } = resolveFootprintRadiiPx(metadata, diameter, unit);
  const padX = Math.min(metadata.width_px * 0.4, rx);
  const padY = Math.min(metadata.height_px * 0.4, ry);

  const steps = 11;
  let bestCenter: [number, number] = [metadata.width_px / 2, metadata.height_px / 2];
  let bestScore = Number.POSITIVE_INFINITY;

  for (let iy = 0; iy < steps; iy += 1) {
    const y = padY + ((metadata.height_px - 2 * padY) * iy) / Math.max(1, steps - 1);
    for (let ix = 0; ix < steps; ix += 1) {
      const x = padX + ((metadata.width_px - 2 * padX) * ix) / Math.max(1, steps - 1);
      const evalRes = evaluateLandingFootprint([x, y], diameter, unit, metadata, detections, riskGrid);
      const penalty =
        evalRes.cellCounts.unsafe * 1000 +
        evalRes.cellCounts.caution * 100 +
        evalRes.cellCounts.uncertain * 20 +
        evalRes.bouldersInside.length * 10 +
        (evalRes.maxBoulderSizeM ?? 0);
      if (penalty < bestScore) {
        bestScore = penalty;
        bestCenter = [x, y];
      }
    }
  }
  return bestCenter;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-9) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  const projX = ax + t * abx;
  const projY = ay + t * aby;
  const dx = px - projX;
  const dy = py - projY;
  return dx * dx + dy * dy;
}

export function evaluateTraversePath(
  waypointsPx: Array<[number, number]>,
  corridorHalfWidth: number,
  unit: 'm' | 'px',
  metadata: ImageMetadata,
  detections: DetectionWithGeo[],
  riskGrid: RiskGrid | null,
): TraverseEvaluation {
  const gsdKnown = hasReliableGsd(metadata);
  const avgGsd = gsdKnown
    ? (metadata.gsd_x_m_per_px! + metadata.gsd_y_m_per_px!) / 2
    : null;
  const halfWidthPx =
    unit === 'm' && avgGsd ? corridorHalfWidth / avgGsd : corridorHalfWidth;
  const halfWidthSq = halfWidthPx * halfWidthPx;

  const segments: TraverseSegmentStat[] = [];
  let totalLengthPx = 0;
  let totalLengthM = gsdKnown ? 0 : null;

  const boulderSet = new Set<DetectionWithGeo>();
  for (let i = 0; i < waypointsPx.length - 1; i += 1) {
    const from = waypointsPx[i];
    const to = waypointsPx[i + 1];
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const lenPx = Math.hypot(dx, dy);
    totalLengthPx += lenPx;

    let segLenM: number | null = null;
    if (gsdKnown) {
      const dxM = dx * metadata.gsd_x_m_per_px!;
      const dyM = dy * metadata.gsd_y_m_per_px!;
      segLenM = Math.hypot(dxM, dyM);
      totalLengthM = (totalLengthM ?? 0) + segLenM;
    }

    let segBoulders = 0;
    for (const det of detections) {
      const [bx, by] = detectionCenterPx(det);
      if (pointToSegmentDistSq(bx, by, from[0], from[1], to[0], to[1]) <= halfWidthSq) {
        segBoulders += 1;
        boulderSet.add(det);
      }
    }

    segments.push({
      index: i + 1,
      fromPx: from,
      toPx: to,
      lengthPx: lenPx,
      lengthM: segLenM,
      bouldersInCorridor: segBoulders,
    });
  }

  const bouldersInCorridor = Array.from(boulderSet);
  const sizes = bouldersInCorridor
    .map((d) => d.estimated_size_m)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const maxBoulderSizeM = sizes.length > 0 ? Math.max(...sizes) : null;

  const intersectingCells: RiskCellWithBounds[] = [];
  const cellCounts: Record<RiskClass, number> = {
    safe: 0,
    caution: 0,
    unsafe: 0,
    uncertain: 0,
  };

  if (riskGrid && waypointsPx.length >= 2) {
    for (const rawCell of riskGrid.cells as RiskCellWithBounds[]) {
      const rect = cellBoundsPx(rawCell, riskGrid.cell_size_m, metadata, riskGrid.coordinate_frame);
      const cx = (rect[0] + rect[2]) / 2;
      const cy = (rect[1] + rect[3]) / 2;
      const cellHalfDiag = Math.hypot(rect[2] - rect[0], rect[3] - rect[1]) / 2;
      const thresholdSq = (halfWidthPx + cellHalfDiag) * (halfWidthPx + cellHalfDiag);
      let hits = false;
      for (let i = 0; i < waypointsPx.length - 1; i += 1) {
        const from = waypointsPx[i];
        const to = waypointsPx[i + 1];
        if (pointToSegmentDistSq(cx, cy, from[0], from[1], to[0], to[1]) <= thresholdSq) {
          hits = true;
          break;
        }
      }
      if (hits) {
        intersectingCells.push(rawCell);
        cellCounts[rawCell.class] += 1;
      }
    }
  }

  return {
    waypointsPx,
    segments,
    totalLengthPx,
    totalLengthM,
    corridorHalfWidthPx: halfWidthPx,
    corridorLabel: `±${corridorHalfWidth} ${unit}`,
    bouldersInCorridor,
    maxBoulderSizeM,
    intersectingCells,
    cellCounts,
  };
}

export function footprintToLeafletBounds(
  centerPx: [number, number],
  rx: number,
  ry: number,
  metadata: ImageMetadata,
  canvasFrame: 'image_px' | 'lunar_local_m',
): [[number, number], [number, number]] {
  const affine = extractLunarAffine(metadata);
  const bboxPx: [number, number, number, number] = [
    centerPx[0] - rx,
    centerPx[1] - ry,
    centerPx[0] + rx,
    centerPx[1] + ry,
  ];
  if (canvasFrame === 'lunar_local_m' && affine) {
    const p1 = applyAffine2D(affine, bboxPx[0], bboxPx[1]);
    const p2 = applyAffine2D(affine, bboxPx[2], bboxPx[3]);
    return [
      [Math.min(p1.y, p2.y), Math.min(p1.x, p2.x)],
      [Math.max(p1.y, p2.y), Math.max(p1.x, p2.x)],
    ];
  }
  return pixelBboxToLeafletBounds(bboxPx, metadata.height_px);
}

/**
 * Local client-side fallback RiskGrid recalculation when a Render job record has expired
 * or the backend is temporarily offline. Evaluates cells directly from cached detections.
 */
export function recomputeRiskGridLocally(
  metadata: ImageMetadata,
  detections: DetectionWithGeo[],
  payload: ThresholdRecalcPayload,
  previousGrid?: RiskGrid | null,
): RiskGrid {
  const th = payload.thresholds;
  const gsdX =
    typeof metadata.gsd_x_m_per_px === 'number' && metadata.gsd_x_m_per_px > 0
      ? metadata.gsd_x_m_per_px
      : null;
  const gsdY =
    typeof metadata.gsd_y_m_per_px === 'number' && metadata.gsd_y_m_per_px > 0
      ? metadata.gsd_y_m_per_px
      : gsdX;

  const minConf = th.min_detection_confidence ?? 0;
  const activeDets = detections.filter((d) => d.confidence >= minConf);
  const frame: 'image_px' | 'lunar_local_m' = previousGrid?.coordinate_frame ?? 'image_px';
  const cellW = gsdX ? th.cell_size_m / gsdX : 64;
  const cellH = gsdY ? th.cell_size_m / gsdY : 64;

  const cols = Math.max(1, Math.ceil(metadata.width_px / Math.max(4, cellW)));
  const rows = Math.max(1, Math.ceil(metadata.height_px / Math.max(4, cellH)));
  const cells: RiskCellWithBounds[] = [];

  for (let gy = 0; gy < rows; gy += 1) {
    const minY = gy * cellH;
    const maxY = Math.min(metadata.height_px, (gy + 1) * cellH);
    for (let gx = 0; gx < cols; gx += 1) {
      const minX = gx * cellW;
      const maxX = Math.min(metadata.width_px, (gx + 1) * cellW);

      const inside = activeDets.filter((d) => {
        const cx = (d.bbox_px[0] + d.bbox_px[2]) / 2;
        const cy = (d.bbox_px[1] + d.bbox_px[3]) / 2;
        return cx >= minX && cx < maxX && cy >= minY && cy < maxY;
      });

      const sizes = inside
        .map((d) => {
          if (typeof d.estimated_size_m === 'number' && Number.isFinite(d.estimated_size_m)) {
            return d.estimated_size_m;
          }
          if (gsdX) {
            return Math.max(d.bbox_px[2] - d.bbox_px[0], d.bbox_px[3] - d.bbox_px[1]) * gsdX;
          }
          return null;
        })
        .filter((v): v is number => v !== null);
      const maxBoulderSizeM = sizes.length > 0 ? Math.max(...sizes) : null;
      const boulderCount = inside.length;

      let riskClass: RiskClass = 'safe';
      const reasons: string[] = [];
      if (metadata.coverage !== 'valid' || !gsdX) {
        riskClass = 'uncertain';
        reasons.push(gsdX ? 'partial_or_missing_coverage' : 'missing_gsd');
      } else {
        if (maxBoulderSizeM !== null && maxBoulderSizeM >= th.unsafe_boulder_size_m) {
          riskClass = 'unsafe';
          reasons.push('boulder_size_exceeds_unsafe_threshold');
        } else if (boulderCount >= th.unsafe_boulder_count) {
          riskClass = 'unsafe';
          reasons.push('boulder_density_exceeds_unsafe_threshold');
        } else if (
          (maxBoulderSizeM !== null && maxBoulderSizeM >= th.caution_boulder_size_m) ||
          boulderCount >= th.caution_boulder_count
        ) {
          riskClass = 'caution';
          reasons.push('boulder_hazard_exceeds_caution_threshold');
        }
      }

      cells.push({
        cell_id: `cell_${gx}_${gy}`,
        x: (minX + maxX) / 2,
        y: (minY + maxY) / 2,
        class: riskClass,
        boulder_count: boulderCount,
        max_size_m: maxBoulderSizeM,
        coverage: metadata.coverage === 'valid' ? 1 : 0.5,
        reason_codes: reasons,
        bounds: [minX, minY, maxX, maxY],
      });
    }
  }

  return {
    image_id: metadata.image_id,
    coordinate_frame: frame === 'lunar_local_m' ? 'image_px' : frame,
    cell_size_m: th.cell_size_m,
    threshold_profile: payload.threshold_profile,
    cells,
    screening_only: true,
  };
}
