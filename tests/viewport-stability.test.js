import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);

test('orbit controls stop immediately instead of damping after pointer release', async () => {
  const source = await readFile(new URL('ui/src/engine/viewer.js', root), 'utf8');
  assert.match(source, /controls\.enableDamping\s*=\s*false/);
  assert.doesNotMatch(source, /controls\.dampingFactor\s*=|reducedMotion\.addEventListener/);
});

test('the viewport grid stays fixed at the world origin while the camera moves', async () => {
  const source = await readFile(new URL('src/editor/ViewportWorkspace.js', root), 'utf8');
  const update = source.slice(source.indexOf('  update(camera = this.camera) {'), source.indexOf('  setGrid(visible)'));
  assert.match(source, /this\.grid\.position\.y\s*=\s*0/);
  assert.doesNotMatch(update, /this\.grid\.position\.set\s*\(/);
  assert.match(update, /Keep the grid plane fixed at the world origin/);
});
