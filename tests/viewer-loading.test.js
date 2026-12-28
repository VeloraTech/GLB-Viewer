import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const viewer = fs.readFileSync(path.join(root, '..', 'viewer.html'), 'utf8');

test('GLTFExporter stays out of initial viewer imports and loads only on export', () => {
  assert.doesNotMatch(viewer, /import\s*\{\s*GLTFExporter\s*\}/);
  assert.match(viewer, /await import\(['"]three\/addons\/exporters\/GLTFExporter\.js['"]\)/);
});

test('desktop render loop uses the visibility-aware lifecycle', () => {
  assert.match(viewer, /import\s*\{\s*RenderLoopLifecycle\s*\}/);
  assert.match(viewer, /new RenderLoopLifecycle\(/);
  assert.match(viewer, /document\.addEventListener\(['"]visibilitychange['"]/);
  assert.match(viewer, /if\s*\(document\.hidden\)\s*\{\s*renderLoop\.stop\(\)/);
  assert.match(viewer, /renderLoop\.start\(\)/);
});
