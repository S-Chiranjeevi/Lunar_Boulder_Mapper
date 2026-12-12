import assert from 'node:assert/strict';
import test from 'node:test';
import type { ImageMetadata, RiskClass, RiskGrid } from '../../app/types/contracts';
import { recommendLandingZones } from './landingZones.ts';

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

test('recommendLandingZones ranks top 3 non-overlapping 3x3 safer pads by clearPct and boulder distance', () => {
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

  const grid: RiskGrid = {
    image_id: 'nac_lz_test',
    cell_size_m: 10,
    coordinate_frame: 'image_px',
    threshold_profile: 'lander',
    screening_only: true,
    cells,
  };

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
