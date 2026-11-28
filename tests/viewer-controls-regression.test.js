import test from 'node:test';
import assert from 'node:assert/strict';
import { getEditableMaterialSlots } from '../src/editor/MaterialSlots.js';
import { MAX_ZOOM_PERCENT, MIN_ZOOM_PERCENT, ZOOM_STEP_PERCENT, nextZoomPercent } from '../src/editor/ZoomLevel.js';

test('material controls resolve original GLB materials while temporary viewport shading is active', () => {
  const original = { name: 'GLB material' };
  const temporary = { name: 'wireframe material' };
  const mesh = { isMesh: true, material: temporary };
  const originals = new Map([[mesh, original]]);
  assert.deepEqual(getEditableMaterialSlots(mesh, originals), [original]);
});

test('material controls preserve multi-material slots and ignore non-mesh selections', () => {
  const materials = [{ name: 'slot A' }, { name: 'slot B' }];
  const mesh = { isMesh: true, material: { name: 'temporary' } };
  assert.deepEqual(getEditableMaterialSlots(mesh, new Map([[mesh, materials]])), materials);
  assert.deepEqual(getEditableMaterialSlots({ isMesh: false, material: materials[0] }, new Map()), []);
  assert.deepEqual(getEditableMaterialSlots(null, new Map()), []);
});

test('zoom changes in steady 15-point increments and clamps at 25%-300%', () => {
  assert.equal(ZOOM_STEP_PERCENT, 15);
  assert.equal(nextZoomPercent(100, 1), 115);
  assert.equal(nextZoomPercent(115, -1), 100);
  assert.equal(nextZoomPercent(295, 1), MAX_ZOOM_PERCENT);
  assert.equal(nextZoomPercent(25, -1), MIN_ZOOM_PERCENT);
  assert.throws(() => nextZoomPercent(100, 0), /direction/);
});
