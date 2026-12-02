import assert from 'node:assert/strict';
import test from 'node:test';
import type { ImageMetadata } from '../../app/types/contracts';
import {
  applyAffine2D,
  getLinkedDetectionsForCell,
  imagePxToLeafletLatLng,
  invertAffine2D,
  pixelBboxToLeafletBounds,
  resolveViewerFrame,
  riskCellToLeafletBounds,
} from './coordinates.ts';

const BASE_META: ImageMetadata = {
  image_id: 'nac_001',
  source_image_id: 'M1234567890L',
  width_px: 200,
  height_px: 100,
  gsd_x_m_per_px: 0.5,
  gsd_y_m_per_px: 0.5,
  coverage: 'valid',
  coordinate_frame: 'image_px',
  image_to_lunar: null,
};

test('imagePxToLeafletLatLng maps top-left (0,0) to [height, 0]', () => {
  assert.deepEqual(imagePxToLeafletLatLng(0, 0, 100), [100, 0]);
  assert.deepEqual(imagePxToLeafletLatLng(200, 100, 100), [0, 200]);
});

test('pixelBboxToLeafletBounds produces valid Leaflet SW/NE bounds', () => {
  const bounds = pixelBboxToLeafletBounds([10, 20, 30, 50], 100);
  assert.deepEqual(bounds, [
    [50, 10],
    [80, 30],
  ]);
});

test('resolveViewerFrame uses lunar_local_m bounds for valid axis-aligned north-up affine', () => {
  const lunarMeta: ImageMetadata = {
    ...BASE_META,
    coordinate_frame: 'lunar_local_m',
    image_to_lunar: {
      type: 'affine_2d',
      units: 'm',
      matrix: [
        [0.5, 0, 1000],
        [0, -0.5, 2000],
        [0, 0, 1],
      ],
    },
  };
  const resolved = resolveViewerFrame(lunarMeta, 'lunar_local_m');
  assert.equal(resolved.canvasFrame, 'lunar_local_m');
  assert.deepEqual(resolved.imageBounds, [
    [1950, 1000],
    [2000, 1100],
  ]);

  const pt = applyAffine2D(resolved.affine!, 20, 40);
  assert.deepEqual(pt, { x: 1010, y: 1980 });
  const inv = invertAffine2D(resolved.affine!, 1010, 1980);
  assert.deepEqual(inv, { x: 20, y: 40 });
});

test('resolveViewerFrame falls back to image_px if transform is unreliable or missing', () => {
  const badMeta: ImageMetadata = {
    ...BASE_META,
    coordinate_frame: 'lunar_local_m',
    image_to_lunar: {
      type: 'affine_2d',
      units: 'm',
      reliable: false,
      matrix: [
        [0.5, 0, 0],
        [0, -0.5, 0],
        [0, 0, 1],
      ],
    },
  };
  const resolved = resolveViewerFrame(badMeta, 'lunar_local_m');
  assert.equal(resolved.canvasFrame, 'image_px');
  assert.deepEqual(resolved.imageBounds, [
    [0, 0],
    [100, 200],
  ]);
});

test('riskCellToLeafletBounds uses explicit bounds in both frames', () => {
  const lunarBounds = riskCellToLeafletBounds(
    { x: 1005, y: 1995, bounds: [1000, 1990, 1010, 2000] },
    10,
    BASE_META,
    'lunar_local_m',
    'lunar_local_m',
    null,
  );
  assert.deepEqual(lunarBounds, [
    [1990, 1000],
    [2000, 1010],
  ]);

  const pxBounds = riskCellToLeafletBounds(
    { x: 10, y: 10, bounds: [0, 0, 20, 20] },
    10,
    BASE_META,
    'image_px',
    'image_px',
    null,
  );
  assert.deepEqual(pxBounds, [
    [80, 0],
    [100, 20],
  ]);
});

test('getLinkedDetectionsForCell matches explicit ids/bounds and refuses to infer when absent', () => {
  const detections = [
    {
      detection_id: 'd1',
      bbox_px: [2, 2, 6, 6] as [number, number, number, number],
      position: { x: 4, y: 4, frame: 'image_px' as const },
    },
    {
      detection_id: 'd2',
      bbox_px: [24, 24, 28, 28] as [number, number, number, number],
      position: { x: 26, y: 26, frame: 'image_px' as const },
    },
  ];

  const byBounds = getLinkedDetectionsForCell(
    { bounds: [0, 0, 20, 20] },
    detections,
    'image_px',
  );
  assert.equal(byBounds.available, true);
  assert.equal(byBounds.basis, 'cell_bounds');
  assert.deepEqual(
    byBounds.detections.map((d) => d.detection_id),
    ['d1'],
  );

  const byIds = getLinkedDetectionsForCell(
    { detection_ids: ['d2'] },
    detections,
    'image_px',
  );
  assert.equal(byIds.available, true);
  assert.equal(byIds.basis, 'detection_ids');
  assert.deepEqual(
    byIds.detections.map((d) => d.detection_id),
    ['d2'],
  );

  const withoutRelationship = getLinkedDetectionsForCell({}, detections, 'image_px');
  assert.equal(withoutRelationship.available, false);
  assert.equal(withoutRelationship.basis, 'unavailable');
  assert.equal(withoutRelationship.detections.length, 0);
});
