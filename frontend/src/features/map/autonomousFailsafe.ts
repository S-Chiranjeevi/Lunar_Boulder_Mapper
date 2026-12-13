import type { CoordinateFrame, ImageMetadata, RiskClass, RiskGrid } from '../../app/types/contracts';
import {
  applyAffine2D,
  imagePxToLeafletLatLng,
  riskCellToLeafletBounds,
  type LunarAffine2D,
} from './coordinates.ts';
import type { RecommendedLandingZone } from './landingZones.ts';
import { hasReliableGsd, type FootprintEvaluation } from './missionTools.ts';
import type { DetectionWithGeo, RiskCellWithBounds } from './types';

export type AutonomousFailsafeStateLabel =
  | 'NOMINAL >=50% SAFE'
  | 'AUTO-SEARCHING SAFE TERRAIN + THROTTLE DOWN'
  | 'AUTO THROTTLE DOWN · UNCERTAIN TERRAIN';

export type AutonomousActionType =
  | 'NOMINAL'
  | 'AUTO_DIVERT_AND_THROTTLE_DOWN'
  | 'AUTO_THROTTLE_DOWN_HOVER_HOLD';

export type AutonomousReasonCode =
  | 'low_safe_terrain'
  | 'target_unsafe'
  | 'probe_unsafe'
  | 'uncertain_cells'
  | 'uncertain_coverage'
  | 'missing_gsd'
  | 'low_confidence'
  | 'high_shadow_obscuration';

export interface AutonomousFailsafeInput {
  safeTerrainPct: number | null;
  riskGrid: RiskGrid | null;
  detections: Pick<DetectionWithGeo, 'confidence'>[];
  imageMetadata: ImageMetadata | null;
  canvasFrame: CoordinateFrame;
  affine: LunarAffine2D | null;
  recommendedZones: RecommendedLandingZone[];
  footprintEvaluation?: FootprintEvaluation | null;
  shadowObscuredPct?: number;
}

export interface AutonomousFailsafeEvaluation {
  active: boolean;
  severity: 'nominal' | 'divert' | 'critical';
  stateLabel: AutonomousFailsafeStateLabel;
  autonomousAction: AutonomousActionType;
  divertStatus: string | null;
  throttleAdvisory: string;
  autoSelectedZone: RecommendedLandingZone | null;
  reasons: AutonomousReasonCode[];
  uncertainCellsPct: number;
  meanDetectionConfidence: number | null;
  shadowObscuredPct: number;
  triggerSignature: string;
}

function resolveNominalCenterCellClass(
  riskGrid: RiskGrid | null,
  imageMetadata: ImageMetadata | null,
  canvasFrame: CoordinateFrame,
  affine: LunarAffine2D | null,
): RiskClass | null {
  if (!riskGrid || !imageMetadata || riskGrid.cells.length === 0) return null;

  const cxPx = imageMetadata.width_px / 2;
  const cyPx = imageMetadata.height_px / 2;
  const nominalLatLng: [number, number] =
    canvasFrame === 'lunar_local_m' && affine
      ? (() => {
          const pt = applyAffine2D(affine, cxPx, cyPx);
          return [pt.y, pt.x];
        })()
      : imagePxToLeafletLatLng(cxPx, cyPx, imageMetadata.height_px);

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
      return cell.class;
    }
  }

  return null;
}

function selectBestSafeDivertZone(
  recommendedZones: RecommendedLandingZone[],
): RecommendedLandingZone | null {
  const candidates = recommendedZones.filter((z) => z.safePct >= 50);
  if (candidates.length === 0) return null;

  return [...candidates].sort((a, b) => {
    const aUnsafeFree = a.unsafeCells === 0 ? 1 : 0;
    const bUnsafeFree = b.unsafeCells === 0 ? 1 : 0;
    if (aUnsafeFree !== bUnsafeFree) return bUnsafeFree - aUnsafeFree;
    if (b.safePct !== a.safePct) return b.safePct - a.safePct;
    if (a.unsafeCells !== b.unsafeCells) return a.unsafeCells - b.unsafeCells;
    const aDist = a.nearestBoulderM ?? Number.POSITIVE_INFINITY;
    const bDist = b.nearestBoulderM ?? Number.POSITIVE_INFINITY;
    if (bDist !== aDist) return bDist - aDist;
    return b.score - a.score;
  })[0];
}

export function evaluateAutonomousFailsafe({
  safeTerrainPct,
  riskGrid,
  detections,
  imageMetadata,
  canvasFrame,
  affine,
  recommendedZones,
  footprintEvaluation = null,
  shadowObscuredPct = 0,
}: AutonomousFailsafeInput): AutonomousFailsafeEvaluation {
  const reasons: AutonomousReasonCode[] = [];
  const cells = riskGrid?.cells ?? [];
  const totalCells = cells.length;
  const uncertainCellsCount = cells.filter((c) => c.class === 'uncertain').length;
  const uncertainCellsPct = totalCells > 0 ? (uncertainCellsCount / totalCells) * 100 : 0;

  const nominalCenterClass = resolveNominalCenterCellClass(
    riskGrid,
    imageMetadata,
    canvasFrame,
    affine,
  );

  const validConfs = detections
    .map((d) => d.confidence)
    .filter((c) => typeof c === 'number' && Number.isFinite(c));
  const meanDetectionConfidence =
    validConfs.length > 0
      ? validConfs.reduce((sum, c) => sum + c, 0) / validConfs.length
      : null;

  if (safeTerrainPct !== null && safeTerrainPct < 50) {
    reasons.push('low_safe_terrain');
  }
  if (nominalCenterClass === 'unsafe') {
    reasons.push('target_unsafe');
  }
  if (footprintEvaluation?.worstClass === 'unsafe') {
    reasons.push('probe_unsafe');
  }

  if (
    uncertainCellsPct > 35 ||
    nominalCenterClass === 'uncertain' ||
    footprintEvaluation?.worstClass === 'uncertain'
  ) {
    reasons.push('uncertain_cells');
  }
  if (imageMetadata && imageMetadata.coverage !== 'valid') {
    reasons.push('uncertain_coverage');
  }
  if (imageMetadata && !hasReliableGsd(imageMetadata)) {
    reasons.push('missing_gsd');
  }
  if (meanDetectionConfidence !== null && meanDetectionConfidence < 0.4) {
    reasons.push('low_confidence');
  }
  if (shadowObscuredPct > 35) {
    reasons.push('high_shadow_obscuration');
  }

  const hasHazardTrigger =
    reasons.includes('low_safe_terrain') ||
    reasons.includes('target_unsafe') ||
    reasons.includes('probe_unsafe');
  const hasUncertaintyTrigger =
    reasons.includes('uncertain_cells') ||
    reasons.includes('uncertain_coverage') ||
    reasons.includes('missing_gsd') ||
    reasons.includes('low_confidence') ||
    reasons.includes('high_shadow_obscuration');

  const active = hasHazardTrigger || hasUncertaintyTrigger;

  if (!active) {
    return {
      active: false,
      severity: 'nominal',
      stateLabel: 'NOMINAL >=50% SAFE',
      autonomousAction: 'NOMINAL',
      divertStatus: null,
      throttleAdvisory:
        safeTerrainPct === null
          ? 'NOMINAL · READY FOR AUTONOMOUS SCREENING'
          : `NOMINAL DESCENT · ${safeTerrainPct.toFixed(1)}% SAFE TERRAIN`,
      autoSelectedZone: null,
      reasons,
      uncertainCellsPct,
      meanDetectionConfidence,
      shadowObscuredPct,
      triggerSignature: `nominal:${imageMetadata?.image_id ?? 'none'}:${safeTerrainPct?.toFixed(1) ?? 'na'}`,
    };
  }

  const autoSelectedZone = selectBestSafeDivertZone(recommendedZones);

  if (autoSelectedZone) {
    const stateLabel: AutonomousFailsafeStateLabel = hasHazardTrigger
      ? 'AUTO-SEARCHING SAFE TERRAIN + THROTTLE DOWN'
      : 'AUTO THROTTLE DOWN · UNCERTAIN TERRAIN';
    const divertStatus = `AUTO-DIVERTING TO SAFE TERRAIN (${autoSelectedZone.rank} · ${autoSelectedZone.safePct.toFixed(0)}% SAFE)`;
    return {
      active: true,
      severity: 'divert',
      stateLabel,
      autonomousAction: 'AUTO_DIVERT_AND_THROTTLE_DOWN',
      divertStatus,
      throttleAdvisory: 'AUTO ENGINE THROTTLE DOWN · REDUCE DESCENT RATE',
      autoSelectedZone,
      reasons,
      uncertainCellsPct,
      meanDetectionConfidence,
      shadowObscuredPct,
      triggerSignature: `${imageMetadata?.image_id ?? 'none'}:${reasons.join(',')}:${autoSelectedZone.id}:${autoSelectedZone.safePct.toFixed(1)}`,
    };
  }

  const criticalMsg =
    'CRITICAL: AUTO HOVER-HOLD & ENGINE THROTTLE DOWN — NO >=50% SAFE ZONE FOUND';
  return {
    active: true,
    severity: 'critical',
    stateLabel:
      hasUncertaintyTrigger && !hasHazardTrigger
        ? 'AUTO THROTTLE DOWN · UNCERTAIN TERRAIN'
        : 'AUTO-SEARCHING SAFE TERRAIN + THROTTLE DOWN',
    autonomousAction: 'AUTO_THROTTLE_DOWN_HOVER_HOLD',
    divertStatus: criticalMsg,
    throttleAdvisory: criticalMsg,
    autoSelectedZone: null,
    reasons,
    uncertainCellsPct,
    meanDetectionConfidence,
    shadowObscuredPct,
    triggerSignature: `${imageMetadata?.image_id ?? 'none'}:${reasons.join(',')}:critical`,
  };
}
