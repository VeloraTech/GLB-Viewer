import test from 'node:test';
import assert from 'node:assert/strict';
import { RenderLoopLifecycle } from '../src/core/RenderLoopLifecycle.js';

function harness() {
  let hidden = false;
  let nextId = 1;
  const callbacks = new Map();
  const cancelled = [];
  const deltas = [];
  const clock = {
    running: false,
    start() { this.running = true; },
    stop() { this.running = false; },
    getDelta() { return 0.016; }
  };
  const loop = new RenderLoopLifecycle({
    clock,
    isHidden: () => hidden,
    requestFrame(callback) { const id = nextId++; callbacks.set(id, callback); return id; },
    cancelFrame(id) { cancelled.push(id); callbacks.delete(id); },
    render(delta) { deltas.push(delta); }
  });
  return {
    loop, clock, callbacks, cancelled, deltas,
    hide() { hidden = true; },
    show() { hidden = false; },
    fireNext() {
      const entry = callbacks.entries().next().value;
      if (!entry) return false;
      callbacks.delete(entry[0]);
      entry[1]();
      return true;
    }
  };
}

test('starts one animation frame and renders/reschedules while visible', () => {
  const h = harness();
  assert.equal(h.loop.start(), true);
  assert.equal(h.callbacks.size, 1);
  assert.equal(h.fireNext(), true);
  assert.deepEqual(h.deltas, [0.016]);
  assert.equal(h.callbacks.size, 1);
  assert.equal(h.clock.running, true);
});

test('stops scheduling while hidden and resumes with one frame when visible', () => {
  const h = harness();
  h.loop.start();
  const scheduled = [...h.callbacks.keys()][0];
  h.hide();
  h.loop.stop();
  assert.ok(h.cancelled.includes(scheduled));
  assert.equal(h.callbacks.size, 0);
  assert.equal(h.clock.running, false);

  h.show();
  assert.equal(h.loop.start(), true);
  assert.equal(h.callbacks.size, 1);
  assert.equal(h.loop.start(), false);
  assert.equal(h.callbacks.size, 1);
});

test('does not start while hidden and dispose prevents future frames', () => {
  const h = harness();
  h.hide();
  assert.equal(h.loop.start(), false);
  assert.equal(h.callbacks.size, 0);
  h.show();
  h.loop.start();
  h.loop.dispose();
  assert.equal(h.callbacks.size, 0);
  assert.equal(h.loop.start(), false);
  assert.equal(h.loop.disposed, true);
});

test('a frame that fires after the document becomes hidden stops without rendering', () => {
  const h = harness();
  h.loop.start();
  h.hide();
  assert.equal(h.fireNext(), true);
  assert.deepEqual(h.deltas, []);
  assert.equal(h.callbacks.size, 0);
  assert.equal(h.clock.running, false);
});
