import type {
  CoordinateFrame,
  ImageMetadata,
  LandingAdvice,
  LandingCandidate,
  RiskGrid,
} from '../../app/types/contracts';
import type { AutonomousFailsafeEvaluation } from './autonomousFailsafe.ts';
import {
  applyAffine2D,
  clampLatLngToImageBounds,
  clampPxToRaster,
  invertAffine2D,
  resolveViewerFrame,
  riskCellToLeafletBounds,
  type LunarAffine2D,
} from './coordinates.ts';
import {
  evaluateLandingFootprint,
  findClearestCandidateCenter,
  resolveFootprintRadiiPx,
} from './missionTools.ts';
import type { DetectionWithGeo, RiskCellWithBounds } from './types';

export type LandingZoneRank = `LZ-${number}`;

export interface SafeLandingZone {
  id: LandingZoneRank;
  rank: LandingZoneRank;
  centerIx: number;
  centerIy: number;
  centerPx: [number, number];
  centerLunarM: [number, number];
  safePct: number;
  clearPct: number;
  safeCells: number;
  cautionCells: number;
  unsafeCells: number;
  uncertainCells: number;
  totalCells: number;
  nearestBoulderM: number | null;
  nearestBoulderDistM: number | null;
  score: number;
  bboxPx: [number, number, number, number];
  bboxLunarM: [number, number, number, number];
  bounds: [number, number, number, number];
}

export interface RecommendedLandingZone extends SafeLandingZone {
  leafletCenter: [number, number];
  leafletBounds: [[number, number], [number, number]];
}

interface IndexedCell {
  cell: RiskCellWithBounds;
  ix: number;
  iy: number;
  gridBounds: [number, number, number, number];
}

interface FindSafeLandingZonesContext {
  imageMetadata?: ImageMetadata | null;
  affine?: LunarAffine2D | null;
}

function parseCellIndices(cell: RiskCellWithBounds): { ix: number; iy: number } | null {
  const match = /^cell_(-?\d+)_(-?\d+)$/.exec(cell.cell_id);
  if (match) {
    return { ix: Number(match[1]), iy: Number(match[2]) };
  }
  return null;
}

function resolveGridCellBounds(
  cell: RiskCellWithBounds,
  cellSizeM: number,
  gridFrame: CoordinateFrame,
  gsdMPerPx: number,
): [number, number, number, number] {
  if (Array.isArray(cell.bounds) && cell.bounds.length === 4) {
    return cell.bounds;
  }
  if (gridFrame === 'lunar_local_m') {
    const half = cellSizeM / 2;
    return [cell.x - half, cell.y - half, cell.x + half, cell.y + half];
  }
  const halfPx = cellSizeM / (2 * gsdMPerPx);
  return [cell.x - halfPx, cell.y - halfPx, cell.x + halfPx, cell.y + halfPx];
}

function detectionCenterPx(det: Pick<DetectionWithGeo, 'bbox_px' | 'position'>): [number, number] {
  if (Array.isArray(det.bbox_px) && det.bbox_px.length === 4) {
    return [(det.bbox_px[0] + det.bbox_px[2]) / 2, (det.bbox_px[1] + det.bbox_px[3]) / 2];
  }
  return [det.position.x, det.position.y];
}

function lunarBoxToPxBox(
  boundsM: [number, number, number, number],
  gsdMPerPx: number,
  affine: LunarAffine2D | null,
): [number, number, number, number] {
  const [x0, y0, x1, y1] = boundsM;
  if (affine) {
    const corners = [
      invertAffine2D(affine, x0, y0),
      invertAffine2D(affine, x1, y0),
      invertAffine2D(affine, x1, y1),
      invertAffine2D(affine, x0, y1),
    ].filter((pt): pt is { x: number; y: number } => pt !== null);
    if (corners.length === 4) {
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
  }
  return [x0 / gsdMPerPx, y0 / gsdMPerPx, x1 / gsdMPerPx, y1 / gsdMPerPx];
}

function indexRiskGridCells(
  cells: RiskCellWithBounds[],
  cellSizeM: number,
  gridFrame: CoordinateFrame,
  gsdMPerPx: number,
): IndexedCell[] {
  const parsedAll = cells.map((c) => ({ cell: c, idx: parseCellIndices(c) }));
  const allHaveCellIdCoords = parsedAll.every((item) => item.idx !== null);

  if (allHaveCellIdCoords) {
    return parsedAll.map((item) => ({
      cell: item.cell,
      ix: item.idx!.ix,
      iy: item.idx!.iy,
      gridBounds: resolveGridCellBounds(item.cell, cellSizeM, gridFrame, gsdMPerPx),
    }));
  }

  const uniqueX = Array.from(new Set(cells.map((c) => Math.round(c.x * 1000) / 1000))).sort(
    (a, b) => a - b,
  );
  const uniqueY = Array.from(new Set(cells.map((c) => Math.round(c.y * 1000) / 1000))).sort(
    (a, b) => a - b,
  );
  const xMap = new Map(uniqueX.map((v, i) => [v, i]));
  const yMap = new Map(uniqueY.map((v, i) => [v, i]));

  return cells.map((cell) => ({
    cell,
    ix: xMap.get(Math.round(cell.x * 1000) / 1000) ?? 0,
    iy: yMap.get(Math.round(cell.y * 1000) / 1000) ?? 0,
    gridBounds: resolveGridCellBounds(cell, cellSizeM, gridFrame, gsdMPerPx),
  }));
}

/**
 * Pure TypeScript 3x3 touchdown-footprint solver that slides across `riskGrid.cells`,
 * scores candidate pads by safe-cell percentage (penalizing unsafe/uncertain cells) and
 * nearest detected boulder clearance in meters, and enforces non-overlapping separation.
 */
export function findSafeLandingZones(
  riskGrid: RiskGrid | null,
  detections: Pick<DetectionWithGeo, 'bbox_px' | 'position'>[],
  gsdMPerPx = 0.5,
  topK = 3,
  context?: FindSafeLandingZonesContext,
): SafeLandingZone[] {
  if (!riskGrid || riskGrid.cells.length < 9 || topK <= 0) {
    return [];
  }

  const gsd = Number.isFinite(gsdMPerPx) && gsdMPerPx > 0 ? gsdMPerPx : 0.5;
  const cells = riskGrid.cells as RiskCellWithBounds[];
  const gridFrame = riskGrid.coordinate_frame ?? 'image_px';
  const cellSizeM = riskGrid.cell_size_m ?? 10;
  const affine = context?.affine ?? null;

  const indexed = indexRiskGridCells(cells, cellSizeM, gridFrame, gsd);
  const byCoord = new Map<string, IndexedCell>();
  for (const item of indexed) {
    byCoord.set(`${item.ix}:${item.iy}`, item);
  }

  const candidates: Array<Omit<SafeLandingZone, 'id' | 'rank'>> = [];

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

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const item of patch) {
      if (item.cell.class === 'safe') safeCells += 1;
      else if (item.cell.class === 'caution') cautionCells += 1;
      else if (item.cell.class === 'unsafe') unsafeCells += 1;
      else uncertainCells += 1;

      const [x0, y0, x1, y1] = item.gridBounds;
      minX = Math.min(minX, x0, x1);
      maxX = Math.max(maxX, x0, x1);
      minY = Math.min(minY, y0, y1);
      maxY = Math.max(maxY, y0, y1);
    }

    // Skip footprints with zero verifiable clear/caution terrain.
    if (safeCells === 0 && cautionCells === 0) {
      continue;
    }

    const bounds: [number, number, number, number] = [minX, minY, maxX, maxY];
    const centerGridX = (minX + maxX) / 2;
    const centerGridY = (minY + maxY) / 2;

    let bboxPx: [number, number, number, number];
    let bboxLunarM: [number, number, number, number];
    let centerPx: [number, number];
    let centerLunarM: [number, number];

    if (gridFrame === 'lunar_local_m') {
      bboxLunarM = bounds;
      centerLunarM = [centerGridX, centerGridY];
      bboxPx = lunarBoxToPxBox(bounds, gsd, affine);
      if (affine) {
        const pxPt = invertAffine2D(affine, centerGridX, centerGridY);
        centerPx = pxPt
          ? [pxPt.x, pxPt.y]
          : [(bboxPx[0] + bboxPx[2]) / 2, (bboxPx[1] + bboxPx[3]) / 2];
      } else {
        centerPx = [centerGridX / gsd, centerGridY / gsd];
      }
    } else {
      bboxPx = bounds;
      centerPx = [centerGridX, centerGridY];
      if (affine) {
        const cLunar = applyAffine2D(affine, centerGridX, centerGridY);
        const p1 = applyAffine2D(affine, minX, minY);
        const p2 = applyAffine2D(affine, maxX, maxY);
        centerLunarM = [cLunar.x, cLunar.y];
        bboxLunarM = [
          Math.min(p1.x, p2.x),
          Math.min(p1.y, p2.y),
          Math.max(p1.x, p2.x),
          Math.max(p1.y, p2.y),
        ];
      } else {
        centerLunarM = [centerGridX * gsd, centerGridY * gsd];
        bboxLunarM = [minX * gsd, minY * gsd, maxX * gsd, maxY * gsd];
      }
    }

    const imgMeta = context?.imageMetadata;
    if (imgMeta && imgMeta.width_px > 0 && imgMeta.height_px > 0) {
      const x0 = Math.max(0, Math.min(imgMeta.width_px, Math.min(bboxPx[0], bboxPx[2])));
      const y0 = Math.max(0, Math.min(imgMeta.height_px, Math.min(bboxPx[1], bboxPx[3])));
      const x1 = Math.max(0, Math.min(imgMeta.width_px, Math.max(bboxPx[0], bboxPx[2])));
      const y1 = Math.max(0, Math.min(imgMeta.height_px, Math.max(bboxPx[1], bboxPx[3])));
      bboxPx = [x0, y0, x1, y1];
      const padRadiusX = Math.max(4, (x1 - x0) / 2);
      const padRadiusY = Math.max(4, (y1 - y0) / 2);
      centerPx = clampPxToRaster(centerPx[0], centerPx[1], imgMeta, padRadiusX, padRadiusY);
      if (affine) {
        const cLunar = applyAffine2D(affine, centerPx[0], centerPx[1]);
        centerLunarM = [cLunar.x, cLunar.y];
      } else if (gridFrame !== 'lunar_local_m') {
        centerLunarM = [centerPx[0] * gsd, centerPx[1] * gsd];
      }
    }

    let nearestBoulderM: number | null = null;
    if (detections.length > 0) {
      let minDist = Infinity;
      for (const det of detections) {
        let dist: number;
        if (gridFrame === 'lunar_local_m' && det.position?.frame === 'lunar_local_m') {
          dist = Math.hypot(det.position.x - centerLunarM[0], det.position.y - centerLunarM[1]);
        } else if (affine && det.position?.frame === 'lunar_local_m') {
          dist = Math.hypot(det.position.x - centerLunarM[0], det.position.y - centerLunarM[1]);
        } else {
          const [detPxX, detPxY] = detectionCenterPx(det);
          dist = Math.hypot(detPxX - centerPx[0], detPxY - centerPx[1]) * gsd;
        }
        if (dist < minDist) {
          minDist = dist;
        }
      }
      nearestBoulderM = Number.isFinite(minDist) ? minDist : null;
    }

    const safePct = (safeCells / 9) * 100;
    const score =
      safePct * 10 +
      cautionCells * 15 -
      unsafeCells * 60 -
      uncertainCells * 35 +
      Math.min(50, nearestBoulderM ?? 50);

    candidates.push({
      centerIx: center.ix,
      centerIy: center.iy,
      centerPx,
      centerLunarM,
      safePct,
      clearPct: safePct,
      safeCells,
      cautionCells,
      unsafeCells,
      uncertainCells,
      totalCells: 9,
      nearestBoulderM,
      nearestBoulderDistM: nearestBoulderM,
      score,
      bboxPx,
      bboxLunarM,
      bounds,
    });
  }

  candidates.sort((a, b) => {
    if (b.safePct !== a.safePct) return b.safePct - a.safePct;
    if (b.score !== a.score) return b.score - a.score;
    return (b.nearestBoulderM ?? Infinity) - (a.nearestBoulderM ?? Infinity);
  });

  const selected: SafeLandingZone[] = [];

  for (const cand of candidates) {
    const overlapsExisting = selected.some(
      (picked) =>
        Math.abs(cand.centerIx - picked.centerIx) < 3 &&
        Math.abs(cand.centerIy - picked.centerIy) < 3,
    );
    if (overlapsExisting) {
      continue;
    }

    const rank = `LZ-${selected.length + 1}` as LandingZoneRank;
    selected.push({
      ...cand,
      id: rank,
      rank,
    });

    if (selected.length >= topK) {
      break;
    }
  }

  return selected;
}

/**
 * Scan `riskGrid.cells` with a 3x3 cell touchdown footprint and attach Leaflet
 * coordinates for 2D Hazard Map rendering (`LZ-1`, `LZ-2`, `LZ-3`).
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

  const gsdX = imageMetadata.gsd_x_m_per_px ?? 0.5;
  const gsdY = imageMetadata.gsd_y_m_per_px ?? gsdX;
  const avgGsd = (gsdX + gsdY) / 2;
  const gridFrame = riskGrid.coordinate_frame ?? canvasFrame;
  const cellSizeM = riskGrid.cell_size_m ?? 10;

  const zones = findSafeLandingZones(riskGrid, detections, avgGsd, maxZones, {
    imageMetadata,
    affine,
  });

  const cells = riskGrid.cells as RiskCellWithBounds[];
  const indexed = indexRiskGridCells(cells, cellSizeM, gridFrame, avgGsd);
  const byCoord = new Map<string, IndexedCell>();
  for (const item of indexed) {
    byCoord.set(`${item.ix}:${item.iy}`, item);
  }

  const { imageBounds } = resolveViewerFrame(imageMetadata, canvasFrame);
  const [[rSouth, rWest], [rNorth, rEast]] = imageBounds;

  return zones.map((zone) => {
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const neighbor = byCoord.get(`${zone.centerIx + dx}:${zone.centerIy + dy}`);
        if (!neighbor) continue;
        const [[south, west], [north, east]] = riskCellToLeafletBounds(
          neighbor.cell,
          cellSizeM,
          imageMetadata,
          gridFrame,
          canvasFrame,
          affine,
        );
        minLat = Math.min(minLat, south);
        maxLat = Math.max(maxLat, north);
        minLng = Math.min(minLng, west);
        maxLng = Math.max(maxLng, east);
      }
    }

    const clampedMinLat = Math.max(rSouth, Math.min(rNorth, minLat));
    const clampedMaxLat = Math.max(rSouth, Math.min(rNorth, maxLat));
    const clampedMinLng = Math.max(rWest, Math.min(rEast, minLng));
    const clampedMaxLng = Math.max(rWest, Math.min(rEast, maxLng));

    const leafletBounds: [[number, number], [number, number]] = [
      [clampedMinLat, clampedMinLng],
      [clampedMaxLat, clampedMaxLng],
    ];
    const padRadiusX = Math.max(4, (zone.bboxPx[2] - zone.bboxPx[0]) / 2);
    const padRadiusY = Math.max(4, (zone.bboxPx[3] - zone.bboxPx[1]) / 2);
    const leafletCenter = clampLatLngToImageBounds(
      [(clampedMinLat + clampedMaxLat) / 2, (clampedMinLng + clampedMaxLng) / 2],
      imageMetadata,
      canvasFrame,
      affine,
      padRadiusX,
      padRadiusY,
    );

    return {
      ...zone,
      leafletCenter,
      leafletBounds,
    };
  });
}

export interface ClientFallbackLandingAdviceInput {
  jobId?: string;
  imageMetadata: ImageMetadata;
  detections: DetectionWithGeo[];
  riskGrid: RiskGrid | null;
  recommendedZones: RecommendedLandingZone[];
  padDiameter: number;
  unit: 'm' | 'px';
  autonomousFailsafe?: AutonomousFailsafeEvaluation | null;
  reasonLabel?: string;
}

/**
 * Pure client-side RiskGrid fallback for Joint ML + Gemini Landing AI.
 * Used for zero-latency auto-evaluation and whenever backend `/landing-advice`
 * returns 404 or `GEMINI_API_KEY` is unavailable.
 */
export function buildClientFallbackLandingAdvice({
  jobId,
  imageMetadata,
  detections,
  riskGrid,
  recommendedZones,
  padDiameter,
  unit,
  autonomousFailsafe = null,
  reasonLabel = 'RiskGrid 3×3 Fallback',
}: ClientFallbackLandingAdviceInput): LandingAdvice {
  const { rx, ry } = resolveFootprintRadiiPx(imageMetadata, padDiameter, unit);
  const safeDiameter = Number.isFinite(padDiameter) && padDiameter > 0 ? padDiameter : 25;

  const candidates: LandingCandidate[] =
    recommendedZones.length > 0
      ? recommendedZones.slice(0, 3).map((zone, idx) => {
          const evalFoot = evaluateLandingFootprint(
            zone.centerPx,
            safeDiameter,
            unit,
            imageMetadata,
            detections,
            riskGrid,
          );
          const mlScore = Number(Math.max(0, Math.min(100, zone.safePct)).toFixed(1));
          const mlVerdict: LandingCandidate['ml_verdict'] =
            zone.unsafeCells > 0
              ? 'unsafe'
              : zone.uncertainCells > 0 && zone.safeCells === 0
                ? 'uncertain'
                : zone.cautionCells > 0 || zone.uncertainCells > 0 || evalFoot.bouldersInside.length > 0
                  ? 'caution'
                  : 'clear';
          const mlVeto = mlVerdict === 'unsafe';
          const finalVerdict: LandingCandidate['final_verdict'] = mlVeto
            ? 'unsafe'
            : zone.safePct >= 50
              ? 'joint_recommended'
              : 'conditional';
          const gemVerdict: LandingCandidate['gemini_verdict'] =
            finalVerdict === 'joint_recommended'
              ? 'recommended'
              : finalVerdict === 'unsafe'
                ? 'veto'
                : 'conditional';
          const clearanceStr =
            zone.nearestBoulderM !== null
              ? `${zone.nearestBoulderM.toFixed(1)} m nearest boulder clearance`
              : 'no nearby boulders detected';

          return {
            candidate_id: zone.rank,
            joint_rank: idx + 1,
            ml_rank: idx + 1,
            center_px: zone.centerPx,
            center_lunar_m: zone.centerLunarM,
            radius_px_x: Number(rx.toFixed(2)),
            radius_px_y: Number(ry.toFixed(2)),
            boulders_inside: evalFoot.bouldersInside.length,
            boulders_nearby_buffer: 0,
            max_boulder_size_m: evalFoot.maxBoulderSizeM,
            nearest_boulder_clearance_px:
              zone.nearestBoulderM !== null && imageMetadata.gsd_x_m_per_px
                ? Number((zone.nearestBoulderM / imageMetadata.gsd_x_m_per_px).toFixed(1))
                : null,
            cell_counts: {
              safe: zone.safeCells,
              caution: zone.cautionCells,
              unsafe: zone.unsafeCells,
              uncertain: zone.uncertainCells,
            },
            ml_verdict: mlVerdict,
            ml_score: mlScore,
            gemini_score: mlScore,
            gemini_verdict: gemVerdict,
            terrain_type: 'RiskGrid 3×3 screening window',
            slope_shadow_risk: finalVerdict === 'joint_recommended' ? 'low' : finalVerdict === 'unsafe' ? 'high' : 'moderate',
            crater_hazard: finalVerdict === 'joint_recommended' ? 'low' : finalVerdict === 'unsafe' ? 'high' : 'moderate',
            surface_roughness: evalFoot.bouldersInside.length === 0 ? 'smooth' : evalFoot.bouldersInside.length <= 2 ? 'moderate' : 'rough',
            visual_hazards:
              zone.unsafeCells > 0
                ? [`${zone.unsafeCells} unsafe RiskGrid cell(s)`]
                : evalFoot.bouldersInside.length > 0
                  ? [`${evalFoot.bouldersInside.length} boulder(s) inside pad`]
                  : [],
            gemini_reasoning: `Local RiskGrid evaluation: ${zone.safePct.toFixed(1)}% safe cells (${zone.safeCells}/${zone.totalCells}), ${clearanceStr}.`,
            ml_veto: mlVeto,
            gemini_veto: false,
            vetoed_by: mlVeto ? 'ml' : null,
            joint_score: mlScore,
            final_verdict: finalVerdict,
          };
        })
      : (() => {
          const centerPx = findClearestCandidateCenter(
            safeDiameter,
            unit,
            imageMetadata,
            detections,
            riskGrid,
          );
          const evalFoot = evaluateLandingFootprint(
            centerPx,
            safeDiameter,
            unit,
            imageMetadata,
            detections,
            riskGrid,
          );
          const total = Math.max(
            1,
            evalFoot.cellCounts.safe +
              evalFoot.cellCounts.caution +
              evalFoot.cellCounts.unsafe +
              evalFoot.cellCounts.uncertain,
          );
          const safePct = Number(((evalFoot.cellCounts.safe / total) * 100).toFixed(1));
          const mlVeto = evalFoot.worstClass === 'unsafe';
          const finalVerdict: LandingCandidate['final_verdict'] = mlVeto
            ? 'unsafe'
            : safePct >= 50 && evalFoot.cellCounts.safe > 0
              ? 'joint_recommended'
              : 'conditional';
          return [
            {
              candidate_id: 'LZ-1',
              joint_rank: 1,
              ml_rank: 1,
              center_px: centerPx,
              center_lunar_m: evalFoot.centerLunar,
              radius_px_x: Number(rx.toFixed(2)),
              radius_px_y: Number(ry.toFixed(2)),
              boulders_inside: evalFoot.bouldersInside.length,
              boulders_nearby_buffer: 0,
              max_boulder_size_m: evalFoot.maxBoulderSizeM,
              nearest_boulder_clearance_px: null,
              cell_counts: evalFoot.cellCounts,
              ml_verdict: mlVeto ? 'unsafe' : evalFoot.worstClass === 'uncertain' ? 'uncertain' : evalFoot.worstClass === 'caution' ? 'caution' : 'clear',
              ml_score: safePct,
              gemini_score: safePct,
              gemini_verdict: finalVerdict === 'joint_recommended' ? 'recommended' : finalVerdict === 'unsafe' ? 'veto' : 'conditional',
              terrain_type: 'RiskGrid local fallback',
              slope_shadow_risk: mlVeto ? 'high' : 'low',
              crater_hazard: mlVeto ? 'high' : 'low',
              surface_roughness: evalFoot.bouldersInside.length === 0 ? 'smooth' : 'moderate',
              visual_hazards: mlVeto ? ['Unsafe RiskGrid footprint'] : [],
              gemini_reasoning: `Local RiskGrid fallback center with ${safePct.toFixed(1)}% safe cell coverage.`,
              ml_veto: mlVeto,
              gemini_veto: false,
              vetoed_by: mlVeto ? 'ml' : null,
              joint_score: safePct,
              final_verdict: finalVerdict,
            },
          ];
        })();

  const winner = candidates[0] ?? null;
  const consensusStatus: LandingAdvice['consensus_status'] =
    !winner || winner.final_verdict === 'unsafe'
      ? 'no_mutually_safe_zone'
      : winner.final_verdict === 'joint_recommended'
        ? 'joint_recommended'
        : 'conditional_consensus';

  const autoAction: LandingAdvice['autonomous_action'] =
    autonomousFailsafe?.autonomousAction ??
    (consensusStatus === 'no_mutually_safe_zone'
      ? 'AUTO_THROTTLE_DOWN_HOVER_HOLD'
      : autonomousFailsafe?.active
        ? 'AUTO_DIVERT_AND_THROTTLE_DOWN'
        : 'NOMINAL');

  const autoSafeZone =
    winner && winner.final_verdict !== 'unsafe' && winner.joint_score >= 50
      ? {
          candidate_id: winner.candidate_id,
          center_px: winner.center_px,
          center_lunar_m: winner.center_lunar_m,
          safe_pct: winner.joint_score,
          joint_score: winner.joint_score,
          ml_score: winner.ml_score,
          final_verdict: winner.final_verdict,
        }
      : null;

  return {
    job_id: jobId,
    image_id: imageMetadata.image_id,
    screening_only: true,
    consensus_status: consensusStatus,
    ml_weight: 1,
    gemini_weight: 0,
    gemini_model: reasonLabel,
    pad_diameter: safeDiameter,
    unit,
    coordinate_frame: riskGrid?.coordinate_frame ?? imageMetadata.coordinate_frame,
    ml_solo_winner_id: winner?.candidate_id ?? null,
    gemini_solo_winner_id: winner?.candidate_id ?? null,
    joint_winner_id: winner?.candidate_id ?? null,
    decision_changed_by_gemini: false,
    scene_terrain_summary: winner
      ? `Automatic RiskGrid screening evaluated ${candidates.length} candidate pad(s). Top safe zone: ${winner.candidate_id} (${winner.joint_score.toFixed(1)}% clear, ${winner.boulders_inside} boulders inside).`
      : 'Automatic RiskGrid screening completed with no clear candidate zones.',
    autonomous_action: autoAction,
    engine_throttle_advisory:
      autonomousFailsafe?.throttleAdvisory ??
      (consensusStatus === 'no_mutually_safe_zone'
        ? 'CRITICAL: AUTO HOVER-HOLD & ENGINE THROTTLE DOWN — NO >=50% SAFE ZONE FOUND'
        : undefined),
    auto_selected_safe_zone: autoSafeZone,
    candidates,
    disclaimer:
      'Local RiskGrid + boulder screening fallback active. Not mission-certified landing guidance.',
  };
}
