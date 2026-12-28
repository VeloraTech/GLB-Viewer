import test from 'node:test';
import assert from 'node:assert/strict';
import { ViewportInteraction } from '../src/editor/ViewportInteraction.js';
import { SceneRuntime } from '../src/editor/SceneRuntime.js';

test('ViewportInteraction only selects a mesh on a click, not an orbit drag', () => {
  const listeners = new Map();
  const element = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; }
  };
  const mesh = { isMesh: true };
  const raycaster = {
    setFromCamera() {},
    intersectObjects() { return [{ object: mesh }]; }
  };
  const selected = [];
  const interaction = new ViewportInteraction({ element, camera: {}, scene: { children: [] }, raycaster, onSelect: object => selected.push(object) });
  listeners.get('pointerdown')({ button: 0, pointerId: 1, clientX: 20, clientY: 20 });
  listeners.get('pointerup')({ pointerId: 1, clientX: 21, clientY: 21 });
  assert.deepEqual(selected, [mesh]);
  listeners.get('pointerdown')({ button: 0, pointerId: 2, clientX: 20, clientY: 20 });
  listeners.get('pointerup')({ pointerId: 2, clientX: 60, clientY: 60 });
  assert.equal(selected.length, 1);
  interaction.dispose();
});

test('SceneRuntime replaces and disposes only the previous model', () => {
  const scene = { children: [] };
  const store = {
    addObject(object) { scene.children.push(object); },
    removeObject(id) { const index = scene.children.findIndex(item => item.uuid === id); if (index >= 0) scene.children.splice(index, 1); },
    dispose() {}
  };
  const disposed = [];
  const runtime = new SceneRuntime({ scene, sceneStore: store, disposeResources: object => disposed.push(object.uuid) });
  const first = { uuid: 'first' }, second = { uuid: 'second' };
  runtime.replaceModel(first);
  runtime.replaceModel(second);
  assert.deepEqual(scene.children, [second]);
  assert.deepEqual(disposed, ['first']);
  runtime.dispose();
  assert.equal(runtime.disposed, true);
  assert.throws(() => runtime.replaceModel({ uuid: 'third' }), /disposed/);
});
