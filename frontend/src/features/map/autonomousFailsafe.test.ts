import assert from 'node:assert/strict';
import test from 'node:test';
import type { ImageMetadata, RiskGrid } from '../../app/types/contracts';
import { evaluateAutonomousFailsafe } from './autonomousFailsafe.ts';
import { recommendLandingZones } from './landingZones.ts';

const VALID_META: ImageMetadata = {
  image_id: 'nac_failsafe_test',
  source_image_id: 'M123L',
  width_px: 300,
  height_px: 300,
  gsd_x_m_per_px: 0.5,
  gsd_y_m_per_px: 0.5,
  coverage: 'valid',
  coordinate_frame: 'image_px',
  image_to_lunar: null,
};

function buildGrid(classes: Array<'safe' | 'caution' | 'unsafe' | 'uncertain'>): RiskGrid {
  const cols = 6;
  const rows = Math.ceil(classes.length / cols);
  const cellPx = 50;
  return {
    image_id: VALID_META.image_id,
    cell_size_m: 25,
    coordinate_frame: 'image_px',
    threshold_profile: 'lander',
    screening_only: true,
    cells: classes.map((cls, idx) => {
      const ix = idx % cols;
      const iy = Math.floor(idx / cols);
      const cx = ix * cellPx + cellPx / 2;
      const cy = iy * cellPx + cellPx / 2;
      return {
        cell_id: `cell_${ix}_${iy}`,
        x: cx,
        y: cy,
        bounds: [ix * cellPx, iy * cellPx, (ix + 1) * cellPx, (iy + 1) * cellPx],
        class: cls,
        boulder_count: cls === 'unsafe' ? 3 : 0,
        max_size_m: cls === 'unsafe' ? 1.5 : 0,
        coverage: 1,
        reason_codes: [],
      };
    }),
  };
}

test('stays NOMINAL when >=50% safe, center safe, and metadata valid', () => {
  const classes = Array.from({ length: 36 }, (_, i) => (i < 4 ? 'unsafe' : 'safe')) as Array<
    'safe' | 'unsafe'
  >;
  const grid = buildGrid(classes);
  const zones = recommendLandingZones(grid, VALID_META, 'image_px', null, []);
  const result = evaluateAutonomousFailsafe({
    safeTerrainPct: (32 / 36) * 100,
    riskGrid: grid,
    detections: [{ confidence: 0.8 }],
    imageMetadata: VALID_META,
    canvasFrame: 'image_px',
    affine: null,
    recommendedZones: zones,
  });

  assert.equal(result.active, false);
  assert.equal(result.autonomousAction, 'NOMINAL');
  assert.equal(result.stateLabel, 'NOMINAL >=50% SAFE');
  assert.equal(result.autoSelectedZone, null);
});

test('triggers AUTO_DIVERT_AND_THROTTLE_DOWN when <50% safe but a >=50% LZ exists', () => {
  // Bottom-right 3x3 is safe (9 cells), remaining 27 are unsafe -> 25% safe overall, but 100% safe LZ exists.
  const classes: Array<'safe' | 'unsafe'> = [];
  for (let iy = 0; iy < 6; iy += 1) {
    for (let ix = 0; ix < 6; ix += 1) {
      classes.push(ix >= 3 && iy >= 3 ? 'safe' : 'unsafe');
    }
  }
  const grid = buildGrid(classes);
  const zones = recommendLandingZones(grid, VALID_META, 'image_px', null, []);
  const result = evaluateAutonomousFailsafe({
    safeTerrainPct: 25,
    riskGrid: grid,
    detections: [{ confidence: 0.72 }],
    imageMetadata: VALID_META,
    canvasFrame: 'image_px',
    affine: null,
    recommendedZones: zones,
  });

  assert.equal(result.active, true);
  assert.equal(result.autonomousAction, 'AUTO_DIVERT_AND_THROTTLE_DOWN');
  assert.equal(result.stateLabel, 'AUTO-SEARCHING SAFE TERRAIN + THROTTLE DOWN');
  assert.equal(result.throttleAdvisory, 'AUTO ENGINE THROTTLE DOWN · REDUCE DESCENT RATE');
  assert.ok(result.autoSelectedZone);
  assert.ok(result.autoSelectedZone.safePct >= 50);
  assert.match(result.divertStatus ?? '', /^AUTO-DIVERTING TO SAFE TERRAIN \(LZ-1/);
});

test('escalates to CRITICAL HOVER-HOLD when <50% safe and no >=50% LZ exists', () => {
  const classes = Array.from({ length: 36 }, (_, i) => (i < 4 ? 'safe' : 'unsafe')) as Array<
    'safe' | 'unsafe'
  >;
  const grid = buildGrid(classes);
  const zones = recommendLandingZones(grid, VALID_META, 'image_px', null, []);
  const result = evaluateAutonomousFailsafe({
    safeTerrainPct: (4 / 36) * 100,
    riskGrid: grid,
    detections: [{ confidence: 0.68 }],
    imageMetadata: VALID_META,
    canvasFrame: 'image_px',
    affine: null,
    recommendedZones: zones,
  });

  assert.equal(result.active, true);
  assert.equal(result.autonomousAction, 'AUTO_THROTTLE_DOWN_HOVER_HOLD');
  assert.equal(
    result.throttleAdvisory,
    'CRITICAL: AUTO HOVER-HOLD & ENGINE THROTTLE DOWN — NO >=50% SAFE ZONE FOUND',
  );
  assert.equal(result.autoSelectedZone, null);
});

test('triggers AUTO THROTTLE DOWN on uncertain coverage / unverified GSD / high PSR shadows', () => {
  const classes = Array.from({ length: 36 }, () => 'safe') as Array<'safe'>;
  const grid = buildGrid(classes);
  const zones = recommendLandingZones(grid, VALID_META, 'image_px', null, []);
  const uncertainMeta: ImageMetadata = { ...VALID_META, coverage: 'partial' };

  const result = evaluateAutonomousFailsafe({
    safeTerrainPct: 100,
    riskGrid: grid,
    detections: [{ confidence: 0.75 }],
    imageMetadata: uncertainMeta,
    canvasFrame: 'image_px',
    affine: null,
    recommendedZones: zones,
    shadowObscuredPct: 42,
  });

  assert.equal(result.active, true);
  assert.equal(result.stateLabel, 'AUTO THROTTLE DOWN · UNCERTAIN TERRAIN');
  assert.ok(result.reasons.includes('uncertain_coverage'));
  assert.ok(result.reasons.includes('high_shadow_obscuration'));
});
