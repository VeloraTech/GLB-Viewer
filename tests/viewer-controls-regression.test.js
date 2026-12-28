import test from 'node:test';
import assert from 'node:assert/strict';
import { getEditableMaterialSlots } from '../src/editor/MaterialSlots.js';
import { Vector3 } from '../three/build/three.module.js';
import { MIN_ORBIT_DISTANCE, formatZoom, nextZoomPercent, zoomAbout } from '../src/editor/ZoomLevel.js';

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

test('zoom buttons multiply the view with no upper or lower limit', () => {
  assert.equal(nextZoomPercent(100, 1), 125);
  assert.equal(nextZoomPercent(125, -1), 100);
  assert.equal(nextZoomPercent(1_000_000, 1), 1_250_000);
  assert.equal(nextZoomPercent(1, -1), 0.8);
  assert.throws(() => nextZoomPercent(100, 0), /direction/);
  assert.throws(() => nextZoomPercent(0, 1), /positive/);
});

test('wheel zoom closes in on the point under the cursor without ever reaching or crossing it', () => {
  const position = new Vector3(0, 0, 10), target = new Vector3(0, 0, 0), pivot = new Vector3(1, 0.5, 2);
  const ray = pivot.clone().sub(position).normalize();
  for (let step = 0; step < 60; step += 1) zoomAbout(position, target, pivot, 0.8);
  const remaining = pivot.clone().sub(position);
  assert.ok(remaining.length() > 0 && remaining.length() < 1e-4);
  assert.ok(remaining.normalize().distanceTo(ray) < 1e-6, 'the point stays on the same cursor ray');
  for (let step = 0; step < 500; step += 1) zoomAbout(position, target, pivot, 0.8);
  assert.ok(position.distanceTo(target) >= MIN_ORBIT_DISTANCE * 0.999 && Number.isFinite(position.x));
});

test('large and tiny zoom values stay readable', () => {
  assert.equal(formatZoom(100), '100%');
  assert.equal(formatZoom(2.4), '2.4%');
  assert.equal(formatZoom(1_250_000), '1.3M%');
});
