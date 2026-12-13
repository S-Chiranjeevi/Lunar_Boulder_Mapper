import assert from 'node:assert/strict';
import test from 'node:test';
import type { ImageMetadata, RiskClass, RiskGrid } from '../../app/types/contracts';
import {
  buildClientFallbackLandingAdvice,
  findSafeLandingZones,
  recommendLandingZones,
} from './landingZones.ts';

const META: ImageMetadata = {
  image_id: 'nac_lz_test',
  source_image_id: 'M1234567890L',
  width_px: 240,
  height_px: 240,
  gsd_x_m_per_px: 0.5,
  gsd_y_m_per_px: 0.5,
  coverage: 'valid',
  coordinate_frame: 'image_px',
  image_to_lunar: null,
};

function buildTestGrid(): RiskGrid {
  const cells: RiskGrid['cells'] = [];
  for (let iy = 0; iy < 12; iy += 1) {
    for (let ix = 0; ix < 12; ix += 1) {
      const isPad1 = ix >= 0 && ix <= 2 && iy >= 0 && iy <= 2;
      const isPad2 = ix >= 8 && ix <= 10 && iy >= 0 && iy <= 2;
      const isPad3 = ix >= 0 && ix <= 2 && iy >= 8 && iy <= 10;
      let cls: RiskClass = 'unsafe';
      if (isPad1) cls = 'safe';
      else if (isPad2) cls = ix === 10 && iy === 2 ? 'caution' : 'safe';
      else if (isPad3) cls = ix === 2 && iy >= 9 ? 'caution' : 'safe';

      cells.push({
        cell_id: `cell_${ix}_${iy}`,
        x: ix * 20 + 10,
        y: iy * 20 + 10,
        class: cls,
        boulder_count: cls === 'unsafe' ? 2 : 0,
        max_size_m: cls === 'unsafe' ? 1.5 : null,
        coverage: 1,
        reason_codes: [],
        bounds: [ix * 20, iy * 20, (ix + 1) * 20, (iy + 1) * 20],
      } as RiskGrid['cells'][number]);
    }
  }

  return {
    image_id: 'nac_lz_test',
    cell_size_m: 10,
    coordinate_frame: 'image_px',
    threshold_profile: 'lander',
    screening_only: true,
    cells,
  };
}

test('findSafeLandingZones slides 3x3 window, scores safePct + boulder clearance, and enforces non-overlap', () => {
  const grid = buildTestGrid();
  const detections = [
    {
      bbox_px: [98, 98, 102, 102] as [number, number, number, number],
      position: { x: 100, y: 100, frame: 'image_px' as const, uncertainty_m: null },
    },
  ];

  const zones = findSafeLandingZones(grid, detections, 0.5, 3);
  assert.equal(zones.length, 3);

  assert.equal(zones[0].rank, 'LZ-1');
  assert.deepEqual(zones[0].centerPx, [30, 30]);
  assert.deepEqual(zones[0].centerLunarM, [15, 15]);
  assert.deepEqual(zones[0].bboxPx, [0, 0, 60, 60]);
  assert.equal(zones[0].safePct, 100);
  // Nearest boulder at (100, 100) px from (30, 30) px at 0.5 m/px => hypot(70, 70) * 0.5 = 49.497m
  assert.ok(zones[0].nearestBoulderM !== null && Math.abs(zones[0].nearestBoulderM - Math.hypot(70, 70) * 0.5) < 1e-6);

  assert.equal(zones[1].rank, 'LZ-2');
  assert.deepEqual(zones[1].centerPx, [190, 30]);
  assert.ok(zones[1].safePct > 88 && zones[1].safePct < 89);

  assert.equal(zones[2].rank, 'LZ-3');
  assert.deepEqual(zones[2].centerPx, [30, 190]);
  assert.ok(zones[2].safePct > 77 && zones[2].safePct < 78);
});

test('findSafeLandingZones penalizes unsafe/uncertain cells over caution cells and tie-breaks by boulder distance', () => {
  const cells: RiskGrid['cells'] = [];
  for (let iy = 0; iy < 3; iy += 1) {
    for (let ix = 0; ix < 11; ix += 1) {
      let cls: RiskClass = 'unsafe';
      if (ix <= 2) {
        // Pad A: 8 safe + 1 unsafe
        cls = ix === 2 && iy === 2 ? 'unsafe' : 'safe';
      } else if (ix >= 4 && ix <= 6) {
        // Pad B: 8 safe + 1 caution
        cls = ix === 6 && iy === 2 ? 'caution' : 'safe';
      } else if (ix >= 8 && ix <= 10) {
        // Pad C: 8 safe + 1 uncertain
        cls = ix === 10 && iy === 2 ? 'uncertain' : 'safe';
      }
      cells.push({
        cell_id: `cell_${ix}_${iy}`,
        x: ix * 20 + 10,
        y: iy * 20 + 10,
        class: cls,
        boulder_count: 0,
        max_size_m: null,
        coverage: 1,
        reason_codes: [],
        bounds: [ix * 20, iy * 20, (ix + 1) * 20, (iy + 1) * 20],
      } as RiskGrid['cells'][number]);
    }
  }

  const grid: RiskGrid = {
    image_id: 'nac_penalty_test',
    cell_size_m: 10,
    coordinate_frame: 'image_px',
    threshold_profile: 'lander',
    screening_only: true,
    cells,
  };

  const zones = findSafeLandingZones(grid, [], 0.5, 3);
  assert.equal(zones.length, 3);
  assert.equal(zones[0].centerIx, 5); // caution preferred over uncertain and unsafe
  assert.equal(zones[1].centerIx, 9); // uncertain (-35) preferred over unsafe (-60)
  assert.equal(zones[2].centerIx, 1); // unsafe last
});

test('recommendLandingZones ranks top 3 non-overlapping 3x3 safer pads by clearPct and boulder distance', () => {
  const grid = buildTestGrid();
  const detections = [
    {
      bbox_px: [98, 98, 102, 102] as [number, number, number, number],
      position: { x: 100, y: 100, frame: 'image_px' as const, uncertainty_m: null },
    },
  ];

  const zones = recommendLandingZones(grid, META, 'image_px', null, detections);
  assert.equal(zones.length, 3);
  assert.equal(zones[0].id, 'LZ-1');
  assert.equal(zones[0].centerIx, 1);
  assert.equal(zones[0].centerIy, 1);
  assert.equal(zones[0].clearPct, 100);

  assert.equal(zones[1].id, 'LZ-2');
  assert.equal(zones[1].centerIx, 9);
  assert.equal(zones[1].centerIy, 1);
  assert.ok(zones[1].clearPct > 88 && zones[1].clearPct < 89);

  assert.equal(zones[2].id, 'LZ-3');
  assert.equal(zones[2].centerIx, 1);
  assert.equal(zones[2].centerIy, 9);
  assert.ok(zones[2].clearPct > 77 && zones[2].clearPct < 78);
});

test('buildClientFallbackLandingAdvice produces LZ-1..LZ-3 Joint advice from RiskGrid without backend', () => {
  const grid = buildTestGrid();
  const zones = recommendLandingZones(grid, META, 'image_px', null, []);
  const advice = buildClientFallbackLandingAdvice({
    imageMetadata: META,
    detections: [],
    riskGrid: grid,
    recommendedZones: zones,
    padDiameter: 25,
    unit: 'm',
  });

  assert.equal(advice.joint_winner_id, 'LZ-1');
  assert.equal(advice.consensus_status, 'joint_recommended');
  assert.equal(advice.candidates.length, 3);
  assert.equal(advice.candidates[0].candidate_id, 'LZ-1');
  assert.equal(advice.candidates[0].final_verdict, 'joint_recommended');
  assert.equal(advice.candidates[0].joint_score, 100);
});
