import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveRendererController } from '../src/core/AdaptiveRendererController.js';

function mockRenderer(initial = 2) {
  return {
    pixelRatio: initial,
    calls: [],
    getPixelRatio() { return this.pixelRatio; },
    setPixelRatio(value) { this.pixelRatio = value; this.calls.push(value); }
  };
}

test('initial hardware recommendation is applied immediately and caps resolution', () => {
  const renderer = mockRenderer(2);
  const controller = new AdaptiveRendererController(renderer, {
    getDevicePixelRatio: () => 3
  });

  const result = controller.update({ level: 'conservative' }, { immediate: true });
  assert.equal(result.level, 'conservative');
  assert.equal(result.pixelRatio, 1.25);
  assert.deepEqual(renderer.calls, [1.25]);
});

test('performance degradation requires consecutive conservative recommendations', () => {
  const renderer = mockRenderer(2);
  const controller = new AdaptiveRendererController(renderer, {
    getDevicePixelRatio: () => 2,
    degradeConfirmations: 2
  });

  controller.update({ level: 'balanced' }, { immediate: true });
  const first = controller.update({ level: 'conservative' });
  assert.equal(first.level, 'balanced');
  assert.equal(first.changed, false);

  const second = controller.update({ level: 'conservative' });
  assert.equal(second.level, 'conservative');
  assert.equal(second.pixelRatio, 1.25);
  assert.equal(second.changed, true);
});

test('recovery requires more confirmations to avoid quality oscillation', () => {
  const renderer = mockRenderer(1.25);
  const controller = new AdaptiveRendererController(renderer, {
    getDevicePixelRatio: () => 2,
    recoveryConfirmations: 3
  });

  controller.update({ level: 'conservative' }, { immediate: true });
  assert.equal(controller.update({ level: 'balanced' }).level, 'conservative');
  assert.equal(controller.update({ level: 'balanced' }).level, 'conservative');
  const recovered = controller.update({ level: 'balanced' });
  assert.equal(recovered.level, 'balanced');
  assert.equal(recovered.pixelRatio, 2);
});

test('unknown recommendations never alter the current renderer setting', () => {
  const renderer = mockRenderer(1.5);
  const controller = new AdaptiveRendererController(renderer, {
    getDevicePixelRatio: () => 2
  });
  const result = controller.update({ level: 'unknown' }, { immediate: true });
  assert.equal(result.level, null);
  assert.equal(result.pixelRatio, 1.5);
  assert.deepEqual(renderer.calls, []);
});

test('low device pixel ratios are not upscaled to meet a quality cap', () => {
  const renderer = mockRenderer(1);
  const controller = new AdaptiveRendererController(renderer, {
    getDevicePixelRatio: () => 1
  });
  controller.update({ level: 'balanced' }, { immediate: true });
  assert.equal(renderer.pixelRatio, 1);
  assert.deepEqual(renderer.calls, []);
});
