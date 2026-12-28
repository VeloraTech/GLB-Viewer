import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const viewer = readFileSync(new URL('../viewer.html', import.meta.url), 'utf8');

test('scene hierarchy supports drag-and-drop reparenting with undoable commands', () => {
  assert.match(viewer, /row\.draggable = !lockedObjectIds\.has\(object\.uuid\)/);
  assert.match(viewer, /new ReparentObjectCommand\(sceneStore,object\.uuid,parent\.uuid,-1\)/);
  assert.match(viewer, /list\.ondrop=event/);
  assert.match(viewer, /root-drop-target/);
  assert.match(viewer, /row\.classList\.add\('drop-target'\)/);
  assert.match(viewer, /className='duplicate-object'/);
  assert.match(viewer, /className='delete-object'/);
  assert.match(viewer, /window\.confirm\('Delete '/);
  assert.match(viewer, /drag a row onto another object to reparent it/i);
});
