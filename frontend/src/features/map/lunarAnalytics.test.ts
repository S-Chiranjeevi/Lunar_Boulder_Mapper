import assert from 'node:assert/strict';
import test from 'node:test';
import type { ImageMetadata, RiskGrid } from '../../app/types/contracts';
import { recommendLandingZones } from './landingZones.ts';
import {
  computeBoulderCsfdStats,
  computeBoulderShadowPolygons,
  computeCrossSectionProfile,
  computeDivertCorridors,
  findPsrCavities,
  isNominalTargetUnsafe,
} from './lunarAnalytics.ts';
import type { LuminanceGrid } from './rasterSampling.ts';

const META: ImageMetadata = {
  image_id: 'nac_analytics_test',
  source_image_id: 'M1234567890L',
  width_px: 200,
  height_px: 200,
  gsd_x_m_per_px: 0.5,
  gsd_y_m_per_px: 0.5,
  coverage: 'valid',
  coordinate_frame: 'image_px',
  image_to_lunar: null,
};

test('computeCrossSectionProfile samples 60 points with boulder spikes and risk classes', () => {
  const grid: RiskGrid = {
    image_id: 'nac_analytics_test',
    cell_size_m: 50,
    coordinate_frame: 'image_px',
    threshold_profile: 'lander',
    screening_only: true,
    cells: [
      {
        cell_id: 'cell_0_0',
        x: 50,
        y: 100,
        class: 'safe',
        boulder_count: 0,
        max_size_m: null,
        coverage: 1,
        reason_codes: [],
        bounds: [0, 0, 100, 200],
      } as RiskGrid['cells'][number],
      {
        cell_id: 'cell_1_0',
        x: 150,
        y: 100,
        class: 'unsafe',
        boulder_count: 1,
        max_size_m: 3.0,
        coverage: 1,
        reason_codes: [],
        bounds: [100, 0, 200, 200],
      } as RiskGrid['cells'][number],
    ],
  };

  const detections = [
    {
      bbox_px: [145, 95, 155, 105] as [number, number, number, number],
      estimated_size_m: 3.0,
    },
  ];

  const profile = computeCrossSectionProfile(
    [100, 0],
    [100, 200],
    META,
    'image_px',
    null,
    grid,
    detections,
    null,
    60,
  );

  assert.equal(profile.samples.length, 60);
  assert.ok(Math.abs(profile.totalDistanceM - 100) < 1e-6);
  assert.equal(profile.maxObstacleHeightM, 3.0);
  assert.ok(profile.safeClearancePct > 40 && profile.safeClearancePct < 60);
});

test('computeBoulderShadowPolygons scales shadow length inversely with tan(sunElevation)', () => {
  const dets = [
    {
      detection_id: 'b_1',
      bbox_px: [98, 98, 102, 102] as [number, number, number, number],
      estimated_size_m: 2.0,
    },
  ];

  const lowSun = computeBoulderShadowPolygons(dets, 10, 90, META, 'image_px', null);
  const highSun = computeBoulderShadowPolygons(dets, 45, 90, META, 'image_px', null);
  assert.equal(lowSun.length, 1);
  assert.ok(lowSun[0].shadowLengthM > highSun[0].shadowLengthM * 4);
  assert.equal(lowSun[0].positions.length, 4);
});

test('findPsrCavities flags dark low-luminance blocks especially at grazing sun angles', () => {
  const values = new Float32Array(100 * 100).fill(0.75);
  // Make top-left 20x20 pixels very dark (0.10 luminance)
  for (let y = 0; y < 20; y += 1) {
    for (let x = 0; x < 20; x += 1) {
      values[y * 100 + x] = 0.1;
    }
  }
  const lumGrid: LuminanceGrid = { width: 100, height: 100, values };
  const psr = findPsrCavities(lumGrid, 10, META, 'image_px', null);
  assert.ok(psr.length >= 1);
  assert.ok(psr[0].meanLuminance < 0.25);
});

test('computeBoulderCsfdStats bins sizes and computes mean spacing and clustering index', () => {
  const dets = [
    { bbox_px: [10, 10, 10.8, 10.8] as [number, number, number, number], estimated_size_m: 0.4 },
    { bbox_px: [20, 10, 21.5, 11.5] as [number, number, number, number], estimated_size_m: 0.75 },
    { bbox_px: [40, 40, 43, 43] as [number, number, number, number], estimated_size_m: 1.5 },
    { bbox_px: [80, 80, 86, 86] as [number, number, number, number], estimated_size_m: 3.0 },
  ];

  const stats = computeBoulderCsfdStats(dets, META);
  assert.equal(stats.totalCount, 4);
  assert.deepEqual(stats.bins, { lt05: 1, b05_10: 1, b10_20: 1, gt20: 1 });
  assert.ok(stats.meanSpacingM !== null && stats.meanSpacingM > 0);
  assert.ok(stats.clusteringIndex !== null && stats.clusteringIndex > 0);
});

test('computeDivertCorridors calculates ΔR, heading, Δv, and landmark lock to LZ-1', () => {
  const cells: RiskGrid['cells'] = [];
  for (let iy = 0; iy < 10; iy += 1) {
    for (let ix = 0; ix < 10; ix += 1) {
      const isPad = ix <= 2 && iy <= 2;
      cells.push({
        cell_id: `cell_${ix}_${iy}`,
        x: ix * 20 + 10,
        y: iy * 20 + 10,
        class: isPad ? 'safe' : 'unsafe',
        boulder_count: isPad ? 0 : 3,
        max_size_m: isPad ? null : 2.0,
        coverage: 1,
        reason_codes: [],
        bounds: [ix * 20, iy * 20, (ix + 1) * 20, (iy + 1) * 20],
      } as RiskGrid['cells'][number]);
    }
  }
  const grid: RiskGrid = {
    image_id: 'nac_analytics_test',
    cell_size_m: 10,
    coordinate_frame: 'image_px',
    threshold_profile: 'lander',
    screening_only: true,
    cells,
  };
  const dets = [
    {
      detection_id: 'nac_det_0001',
      bbox_px: [78, 78, 84, 84] as [number, number, number, number],
      estimated_size_m: 3.0,
      position: { x: 81, y: 81, frame: 'image_px' as const, uncertainty_m: null },
    },
  ];
  const zones = recommendLandingZones(grid, META, 'image_px', null, dets);
  assert.ok(isNominalTargetUnsafe(9, grid, META, 'image_px', null));

  const corridors = computeDivertCorridors(zones, dets, META, 'image_px', null);
  assert.ok(corridors.length >= 1);
  assert.equal(corridors[0].zoneId, 'LZ-1');
  assert.ok(corridors[0].deltaRM > 0);
  assert.ok(corridors[0].deltaVMps >= 1.5);
  assert.ok(corridors[0].headingDeg >= 0 && corridors[0].headingDeg < 360);
  assert.ok(corridors[0].landmarkLock.includes('ROCK-0001'));
});

test('clamps cross-section endpoints, shadows, and divert targets strictly inside raster bounds', () => {
  const profile = computeCrossSectionProfile(
    [250, -40],
    [-30, 260],
    META,
    'image_px',
    null,
    null,
    [],
    null,
    60,
  );
  assert.deepEqual(profile.pointA, [200, 0]);
  assert.deepEqual(profile.pointB, [0, 200]);

  const edgeDet = [
    {
      detection_id: 'edge_boulder',
      bbox_px: [2, 2, 8, 8] as [number, number, number, number],
      estimated_size_m: 4.0,
    },
  ];
  const shadows = computeBoulderShadowPolygons(edgeDet, 5, 135, META, 'image_px', null);
  for (const [lat, lng] of shadows[0].positions) {
    assert.ok(lat >= 0 && lat <= 200 && lng >= 0 && lng <= 200);
  }

  const outZone = {
    id: 'LZ-1' as const,
    rank: 'LZ-1' as const,
    centerIx: 0,
    centerIy: 0,
    centerPx: [5, 5] as [number, number],
    centerLunarM: [2.5, 2.5] as [number, number],
    safePct: 100,
    clearPct: 100,
    safeCells: 9,
    cautionCells: 0,
    unsafeCells: 0,
    uncertainCells: 0,
    totalCells: 9,
    nearestBoulderM: null,
    nearestBoulderDistM: null,
    score: 1000,
    bboxPx: [0, 0, 40, 40] as [number, number, number, number],
    bboxLunarM: [0, 0, 20, 20] as [number, number, number, number],
    bounds: [0, 0, 40, 40] as [number, number, number, number],
    leafletCenter: [215, -15] as [number, number],
    leafletBounds: [
      [160, 0],
      [200, 40],
    ] as [[number, number], [number, number]],
  };
  const corridors = computeDivertCorridors([outZone], [], META, 'image_px', null);
  assert.equal(corridors.length, 1);
  // 40x40 pad -> padRadius = 20 -> toLatLng must be clamped >= 20 px inside [0, 200]
  assert.ok(corridors[0].toLatLng[0] <= 180 && corridors[0].toLatLng[1] >= 20);
});
