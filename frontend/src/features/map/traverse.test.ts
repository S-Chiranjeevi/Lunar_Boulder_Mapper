import assert from 'node:assert/strict';
import test from 'node:test';
import type { ImageMetadata, RiskGrid } from '../../app/types/contracts';
import { computeTraverseHazardProfile } from './traverse.ts';

const META: ImageMetadata = {
  image_id: 'nac_traverse_test',
  source_image_id: 'M1234567890L',
  width_px: 200,
  height_px: 100,
  gsd_x_m_per_px: 0.5,
  gsd_y_m_per_px: 0.5,
  coverage: 'valid',
  coordinate_frame: 'image_px',
  image_to_lunar: null,
};

test('computeTraverseHazardProfile measures distance, cell risk breakdown, and 5m corridor boulders', () => {
  const grid: RiskGrid = {
    image_id: 'nac_traverse_test',
    cell_size_m: 10,
    coordinate_frame: 'image_px',
    threshold_profile: 'lander',
    screening_only: true,
    cells: [
      {
        cell_id: 'c_safe',
        x: 10,
        y: 10,
        class: 'safe',
        boulder_count: 0,
        max_size_m: null,
        coverage: 1,
        reason_codes: [],
        // pixel x=[0, 20], y=[0, 20] -> Leaflet lat=[80, 100], lng=[0, 20]
        bounds: [0, 0, 20, 20],
      } as RiskGrid['cells'][number],
      {
        cell_id: 'c_unsafe',
        x: 30,
        y: 10,
        class: 'unsafe',
        boulder_count: 1,
        max_size_m: 2,
        coverage: 1,
        reason_codes: [],
        // pixel x=[20, 40], y=[0, 20] -> Leaflet lat=[80, 100], lng=[20, 40]
        bounds: [20, 0, 40, 20],
      } as RiskGrid['cells'][number],
    ],
  };

  const detections = [
    // Inside 5 m corridor: center at px (10, 12) -> lat=88, lng=10 -> 1m from lat=90 line
    {
      bbox_px: [8, 10, 12, 14] as [number, number, number, number],
      position: { x: 10, y: 12, frame: 'image_px' as const, uncertainty_m: null },
    },
    // Outside 5 m corridor: center at px (10, 40) -> lat=60, lng=10 -> 15m away
    {
      bbox_px: [8, 38, 12, 42] as [number, number, number, number],
      position: { x: 10, y: 40, frame: 'image_px' as const, uncertainty_m: null },
    },
  ];

  // Segment from lng=0 to lng=40 at lat=90 -> 40 px * 0.5 m/px = 20 m
  const profile = computeTraverseHazardProfile(
    [90, 0],
    [90, 40],
    META,
    'image_px',
    null,
    grid,
    detections,
  );

  assert.equal(profile.distanceM, 20);
  assert.equal(profile.corridorBoulderCount, 1);
  assert.ok(profile.safePct > 45 && profile.safePct < 55);
  assert.ok(profile.unsafePct > 45 && profile.unsafePct < 55);
  assert.equal(profile.cautionPct, 0);
});
