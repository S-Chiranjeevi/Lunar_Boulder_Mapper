import assert from 'node:assert/strict';
import test from 'node:test';
import type { ImageMetadata, RiskGrid } from '../../app/types/contracts';
import type { DetectionWithGeo } from './types';
import {
  evaluateLandingFootprint,
  evaluateTraversePath,
  findClearestCandidateCenter,
} from './missionTools.ts';

const META: ImageMetadata = {
  image_id: 'nac_test',
  source_image_id: 'M123L',
  width_px: 200,
  height_px: 200,
  gsd_x_m_per_px: 0.5,
  gsd_y_m_per_px: 0.5,
  coverage: 'valid',
  coordinate_frame: 'image_px',
  image_to_lunar: null,
};

const DETECTIONS: DetectionWithGeo[] = [
  {
    detection_id: 'det_1',
    image_id: 'nac_test',
    bbox_px: [95, 95, 105, 105],
    confidence: 0.9,
    model_version: 'v1',
    estimated_size_m: 5.0,
    size_uncertainty_m: 0.5,
    position: { x: 100, y: 100, frame: 'image_px', uncertainty_m: null },
  },
  {
    detection_id: 'det_2',
    image_id: 'nac_test',
    bbox_px: [10, 10, 14, 14],
    confidence: 0.7,
    model_version: 'v1',
    estimated_size_m: 2.0,
    size_uncertainty_m: 0.5,
    position: { x: 12, y: 12, frame: 'image_px', uncertainty_m: null },
  },
];

const GRID: RiskGrid = {
  image_id: 'nac_test',
  cell_size_m: 25,
  coordinate_frame: 'image_px',
  threshold_profile: 'lander',
  screening_only: true,
  cells: [
    {
      cell_id: 'cell_safe',
      x: 175,
      y: 175,
      class: 'safe',
      boulder_count: 0,
      max_size_m: null,
      coverage: 1,
      reason_codes: [],
    },
    {
      cell_id: 'cell_unsafe',
      x: 100,
      y: 100,
      class: 'unsafe',
      boulder_count: 1,
      max_size_m: 5.0,
      coverage: 1,
      reason_codes: ['boulder_size_exceeds_unsafe_threshold'],
    },
  ],
};

test('evaluateLandingFootprint counts enclosed detections and intersecting risk cells', () => {
  const res = evaluateLandingFootprint([100, 100], 20, 'm', META, DETECTIONS, GRID);
  assert.equal(res.radiusPxX, 20);
  assert.equal(res.bouldersInside.length, 1);
  assert.equal(res.maxBoulderSizeM, 5.0);
  assert.equal(res.worstClass, 'unsafe');
  assert.equal(res.uncertaintyWarning, null);
});

test('findClearestCandidateCenter avoids unsafe center boulders', () => {
  const best = findClearestCandidateCenter(20, 'm', META, DETECTIONS, GRID);
  const distFromCenter = Math.hypot(best[0] - 100, best[1] - 100);
  assert.ok(distFromCenter > 20, 'Expected candidate center away from unsafe boulder');
});

test('evaluateTraversePath measures distance in meters and counts corridor hazards', () => {
  const res = evaluateTraversePath(
    [
      [0, 100],
      [200, 100],
    ],
    5,
    'm',
    META,
    DETECTIONS,
    GRID,
  );
  assert.equal(res.totalLengthPx, 200);
  assert.equal(res.totalLengthM, 100);
  assert.equal(res.bouldersInCorridor.length, 1);
  assert.equal(res.bouldersInCorridor[0].detection_id, 'det_1');
});
