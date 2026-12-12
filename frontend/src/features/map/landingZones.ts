import type { CoordinateFrame, ImageMetadata, RiskGrid } from '../../app/types/contracts';
import {
  applyAffine2D,
  riskCellToLeafletBounds,
  type LunarAffine2D,
} from './coordinates.ts';
import type { DetectionWithGeo, RiskCellWithBounds } from './types';

export interface RecommendedLandingZone {
  id: 'LZ-1' | 'LZ-2' | 'LZ-3';
  centerIx: number;
  centerIy: number;
  clearPct: number;
  safeCells: number;
  cautionCells: number;
  unsafeCells: number;
  uncertainCells: number;
  totalCells: number;
  nearestBoulderDistM: number | null;
  leafletCenter: [number, number];
  leafletBounds: [[number, number], [number, number]];
}

interface IndexedCell {
  cell: RiskCellWithBounds;
  ix: number;
  iy: number;
  bounds: [[number, number], [number, number]];
}

function parseCellIndices(cell: RiskCellWithBounds): { ix: number; iy: number } | null {
  const match = /^cell_(-?\d+)_(-?\d+)$/.exec(cell.cell_id);
  if (match) {
    return { ix: Number(match[1]), iy: Number(match[2]) };
  }
  return null;
}

function detectionPositionMeters(
  det: Pick<DetectionWithGeo, 'bbox_px' | 'position'>,
  gridFrame: CoordinateFrame,
  imageMetadata: ImageMetadata,
  gsdX: number,
  gsdY: number,
  affine: LunarAffine2D | null,
): { x: number; y: number } {
  const cxPx = (det.bbox_px[0] + det.bbox_px[2]) / 2;
  const cyPx = (det.bbox_px[1] + det.bbox_px[3]) / 2;

  if (gridFrame === 'lunar_local_m') {
    if (det.position.frame === 'lunar_local_m') {
      return { x: det.position.x, y: det.position.y };
    }
    if (affine) {
      return applyAffine2D(affine, cxPx, cyPx);
    }
  }

  return { x: cxPx * gsdX, y: (imageMetadata.height_px - cyPx) * gsdY };
}

/**
 * Scan `riskGrid.cells` with a 3x3 cell touchdown footprint to rank up to 3
 * distinct, non-overlapping safer landing pads (`LZ-1`, `LZ-2`, `LZ-3`).
 */
export function recommendLandingZones(
  riskGrid: RiskGrid | null,
  imageMetadata: ImageMetadata | null,
  canvasFrame: CoordinateFrame,
  affine: LunarAffine2D | null,
  detections: Pick<DetectionWithGeo, 'bbox_px' | 'position'>[],
  maxZones = 3,
): RecommendedLandingZone[] {
  if (!riskGrid || !imageMetadata || riskGrid.cells.length < 9) {
    return [];
  }

  const cells = riskGrid.cells as RiskCellWithBounds[];
  const gridFrame = riskGrid.coordinate_frame ?? canvasFrame;
  const cellSizeM = riskGrid.cell_size_m ?? 10;
  const gsdX = imageMetadata.gsd_x_m_per_px ?? 0.5;
  const gsdY = imageMetadata.gsd_y_m_per_px ?? gsdX;

  const parsedAll = cells.map((c) => ({ cell: c, idx: parseCellIndices(c) }));
  const allHaveCellIdCoords = parsedAll.every((item) => item.idx !== null);

  let indexed: IndexedCell[];
  if (allHaveCellIdCoords) {
    indexed = parsedAll.map((item) => ({
      cell: item.cell,
      ix: item.idx!.ix,
      iy: item.idx!.iy,
      bounds: riskCellToLeafletBounds(
        item.cell,
        cellSizeM,
        imageMetadata,
        gridFrame,
        canvasFrame,
        affine,
      ),
    }));
  } else {
    const uniqueX = Array.from(new Set(cells.map((c) => Math.round(c.x * 1000) / 1000))).sort(
      (a, b) => a - b,
    );
    const uniqueY = Array.from(new Set(cells.map((c) => Math.round(c.y * 1000) / 1000))).sort(
      (a, b) => a - b,
    );
    const xMap = new Map(uniqueX.map((v, i) => [v, i]));
    const yMap = new Map(uniqueY.map((v, i) => [v, i]));
    indexed = cells.map((cell) => ({
      cell,
      ix: xMap.get(Math.round(cell.x * 1000) / 1000) ?? 0,
      iy: yMap.get(Math.round(cell.y * 1000) / 1000) ?? 0,
      bounds: riskCellToLeafletBounds(
        cell,
        cellSizeM,
        imageMetadata,
        gridFrame,
        canvasFrame,
        affine,
      ),
    }));
  }

  const byCoord = new Map<string, IndexedCell>();
  for (const item of indexed) {
    byCoord.set(`${item.ix}:${item.iy}`, item);
  }

  const detMeters = detections.map((d) =>
    detectionPositionMeters(d, gridFrame, imageMetadata, gsdX, gsdY, affine),
  );

  interface Candidate {
    centerIx: number;
    centerIy: number;
    clearPct: number;
    safeCells: number;
    cautionCells: number;
    unsafeCells: number;
    uncertainCells: number;
    totalCells: number;
    nearestBoulderDistM: number | null;
    score: number;
    leafletCenter: [number, number];
    leafletBounds: [[number, number], [number, number]];
  }

  const candidates: Candidate[] = [];

  for (const center of indexed) {
    const patch: IndexedCell[] = [];
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const neighbor = byCoord.get(`${center.ix + dx}:${center.iy + dy}`);
        if (neighbor) {
          patch.push(neighbor);
        }
      }
    }

    if (patch.length !== 9) {
      continue;
    }

    let safeCells = 0;
    let cautionCells = 0;
    let unsafeCells = 0;
    let uncertainCells = 0;

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    for (const item of patch) {
      if (item.cell.class === 'safe') safeCells += 1;
      else if (item.cell.class === 'caution') cautionCells += 1;
      else if (item.cell.class === 'unsafe') unsafeCells += 1;
      else uncertainCells += 1;

      const [[south, west], [north, east]] = item.bounds;
      minLat = Math.min(minLat, south);
      maxLat = Math.max(maxLat, north);
      minLng = Math.min(minLng, west);
      maxLng = Math.max(maxLng, east);
    }

    // Skip footprints with zero verifiable clear/caution terrain.
    if (safeCells === 0 && cautionCells === 0) {
      continue;
    }

    const leafletCenter: [number, number] = [(minLat + maxLat) / 2, (minLng + maxLng) / 2];
    const centerM =
      canvasFrame === 'lunar_local_m'
        ? { x: leafletCenter[1], y: leafletCenter[0] }
        : { x: leafletCenter[1] * gsdX, y: leafletCenter[0] * gsdY };

    let nearestBoulderDistM: number | null = null;
    if (detMeters.length > 0) {
      let minDist = Infinity;
      for (const dm of detMeters) {
        const dist = Math.hypot(dm.x - centerM.x, dm.y - centerM.y);
        if (dist < minDist) {
          minDist = dist;
        }
      }
      nearestBoulderDistM = minDist;
    }

    const clearPct = (safeCells / 9) * 100;
    const score =
      safeCells * 100 +
      cautionCells * 15 -
      unsafeCells * 60 -
      uncertainCells * 35 +
      Math.min(50, nearestBoulderDistM ?? 50);

    candidates.push({
      centerIx: center.ix,
      centerIy: center.iy,
      clearPct,
      safeCells,
      cautionCells,
      unsafeCells,
      uncertainCells,
      totalCells: 9,
      nearestBoulderDistM,
      score,
      leafletCenter,
      leafletBounds: [
        [minLat, minLng],
        [maxLat, maxLng],
      ],
    });
  }

  candidates.sort((a, b) => {
    if (b.clearPct !== a.clearPct) return b.clearPct - a.clearPct;
    if (b.score !== a.score) return b.score - a.score;
    return (b.nearestBoulderDistM ?? Infinity) - (a.nearestBoulderDistM ?? Infinity);
  });

  const selected: RecommendedLandingZone[] = [];
  const labels: Array<'LZ-1' | 'LZ-2' | 'LZ-3'> = ['LZ-1', 'LZ-2', 'LZ-3'];

  for (const cand of candidates) {
    const overlapsExisting = selected.some(
      (picked) =>
        Math.abs(cand.centerIx - picked.centerIx) < 3 &&
        Math.abs(cand.centerIy - picked.centerIy) < 3,
    );
    if (overlapsExisting) {
      continue;
    }

    const id = labels[selected.length];
    if (!id) break;

    selected.push({
      id,
      centerIx: cand.centerIx,
      centerIy: cand.centerIy,
      clearPct: cand.clearPct,
      safeCells: cand.safeCells,
      cautionCells: cand.cautionCells,
      unsafeCells: cand.unsafeCells,
      uncertainCells: cand.uncertainCells,
      totalCells: cand.totalCells,
      nearestBoulderDistM: cand.nearestBoulderDistM,
      leafletCenter: cand.leafletCenter,
      leafletBounds: cand.leafletBounds,
    });

    if (selected.length >= maxZones) {
      break;
    }
  }

  return selected;
}
