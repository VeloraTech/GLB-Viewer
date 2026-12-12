import test from 'node:test';
import assert from 'node:assert/strict';
import { PerformanceMonitor } from '../src/core/PerformanceMonitor.js';

test('records a rolling frame-time window and derives FPS', () => {
  const monitor = new PerformanceMonitor({ frameSampleLimit: 3 });
  monitor.recordFrame(0.01);
  monitor.recordFrame(0.02);
  monitor.recordFrame(0.03);
  monitor.recordFrame(0.04);
  monitor.recordFrame(0);
  const frame = monitor.snapshot().frame;
  assert.equal(frame.sampleCount, 3);
  assert.equal(frame.averageFrameMs, 30);
  assert.ok(Math.abs(frame.fpsFromAverageFrameTime - (1000 / 30)) < 0.0001);
  assert.equal(frame.p95FrameMs, 40);
});

test('ignores invalid frame samples and records bounded load history', () => {
  const monitor = new PerformanceMonitor({ loadHistoryLimit: 2 });
  monitor.recordFrame(NaN);
  monitor.recordFrame(-1);
  monitor.recordLoad({ fileName: 'a.glb', durationMs: 12.345, status: 'success' });
  monitor.recordLoad({ fileName: 'b.glb', durationMs: 8, status: 'failed' });
  monitor.recordLoad({ fileName: 'c.glb', durationMs: 5, status: 'stale' });
  const snapshot = monitor.snapshot();
  assert.equal(snapshot.frame.sampleCount, 0);
  assert.deepEqual(snapshot.recentLoads.map((load) => load.fileName), ['b.glb', 'c.glb']);
  assert.equal(snapshot.recentLoads[0].durationMs, 8);
});

test('stores scene complexity without requiring Three.js', () => {
  const monitor = new PerformanceMonitor();
  monitor.setSceneStats({ triangles: 120, vertices: 80, meshes: 3 });
  assert.deepEqual(monitor.snapshot().scene, { triangles: 120, vertices: 80, meshes: 3 });
});

test('load history records model byte size without retaining file contents', () => {
  const monitor = new PerformanceMonitor({ loadHistoryLimit: 2 });
  monitor.recordLoad({ fileName: 'small.glb', fileSizeBytes: 1024, durationMs: 12.345, status: 'success' });
  monitor.recordLoad({ fileName: 'large.glb', fileSizeBytes: 512 * 1024 * 1024, durationMs: 4200.456, status: 'success' });
  monitor.recordLoad({ fileName: 'latest.glb', fileSizeBytes: 2048, durationMs: 20, status: 'failed' });

  const loads = monitor.snapshot().recentLoads;
  assert.equal(loads.length, 2);
  assert.deepEqual(loads.map(load => load.fileName), ['large.glb', 'latest.glb']);
  assert.equal(loads[0].fileSizeBytes, 512 * 1024 * 1024);
  assert.equal(loads[0].durationMs, 4200.46);
  assert.equal(loads[1].status, 'failed');
  assert.ok(loads.every(load => !Object.hasOwn(load, 'fileBytes')));
});

test('missing or invalid file size remains unknown', () => {
  const monitor = new PerformanceMonitor();
  monitor.recordLoad({ fileName: 'unknown-size.glb', durationMs: 5, status: 'success' });
  monitor.recordLoad({ fileName: 'invalid.glb', fileSizeBytes: 10, durationMs: -1, status: 'success' });
  const loads = monitor.snapshot().recentLoads;
  assert.equal(loads.length, 1);
  assert.equal(loads[0].fileSizeBytes, null);
});
