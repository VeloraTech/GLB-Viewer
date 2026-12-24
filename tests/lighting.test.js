import test from 'node:test';
import assert from 'node:assert/strict';
import { FACTORY_LIGHTING, mergeSavedLighting, presetNameFor, sanitizeLighting } from '../ui/src/engine/lighting.js';

test('one unreadable saved value does not reset the others to the factory values', () => {
  const restored = mergeSavedLighting(FACTORY_LIGHTING, { exposure: 1.4, key: 'broken', keyColor: '#ff0000', azimuth: 999, groundShadow: false, preset: 'custom' });
  assert.equal(restored.exposure, 1.4);
  assert.equal(restored.key, FACTORY_LIGHTING.key);
  assert.equal(restored.keyColor, '#ff0000');
  assert.equal(restored.azimuth, 180);
  assert.equal(restored.groundShadow, false);
  assert.equal(restored.preset, 'custom');
});

test('a preset expands to its values, explicit values win, and later edits read as custom', () => {
  const patch = sanitizeLighting({ preset: 'studio', key: 4 });
  assert.deepEqual([patch.ambient, patch.key, patch.azimuth], [1.1, 4, 35]);
  const studio = { ...FACTORY_LIGHTING, ...sanitizeLighting({ preset: 'studio' }) };
  assert.equal(presetNameFor(studio), 'studio');
  assert.equal(presetNameFor({ ...studio, fill: 2 }), 'custom');
  assert.equal(presetNameFor(FACTORY_LIGHTING), 'dramatic');
  assert.throws(() => sanitizeLighting({ exposure: Number.NaN }), /exposure/);
  assert.throws(() => sanitizeLighting({ brightness: 1 }), /Unknown/);
});
