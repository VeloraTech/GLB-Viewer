import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

const viewerSource = readFileSync(new URL('../viewer.html', import.meta.url), 'utf8');

test('projection switch updates the active camera used by the render loop and resize handler', () => {
  assert.match(viewerSource, /controls\.object=next;activeCamera=next;useOrthographic=orthographic/);
  assert.equal((viewerSource.match(/renderer\.render\(scene, activeCamera\)/g) || []).length, 3);
  assert.match(viewerSource, /if\(useOrthographic\)syncOrthographicFrustum\(\)/);
  assert.match(viewerSource, /viewportWorkspace\.camera=next;transformGizmo\.camera=next;orbitPreview\.camera=next/);
});

test('zoom controls are visible, labelled, bounded and available through commands', () => {
  assert.match(viewerSource, /id="zoom-controls"/);
  assert.match(viewerSource, /aria-label="Zoom in"/);
  assert.match(viewerSource, /aria-label="Zoom out"/);
  assert.match(viewerSource, /Increase viewport zoom by 15%/);
  assert.match(viewerSource, /Decrease viewport zoom by 15%/);
  assert.match(viewerSource, /Maximum zoom is 300%/);
  assert.match(viewerSource, /Minimum zoom is 25%/);
});
