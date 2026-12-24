import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AnimationPlayback } from '../src/core/AnimationPlayback.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const threeUrl = pathToFileURL(path.join(root, 'three/build/three.module.js')).href;
const source = fs.readFileSync(path.join(root, 'ui/src/engine/pose-drag.js'), 'utf8').replace("from 'three'", `from '${threeUrl}'`);
const THREE = await import(threeUrl);
const { beginPoseDrag, indexAnimatedNodes, posableMeshes } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

/** A box lid hinged at its back edge that opens 100 degrees over two seconds. */
function chest() {
  const model = new THREE.Group();
  const hinge = new THREE.Group();
  hinge.name = 'lid_hinge';
  hinge.position.set(0, 0, -0.5);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), new THREE.MeshBasicMaterial());
  lid.position.set(0, 0, 0.5);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 1), new THREE.MeshBasicMaterial());
  body.position.y = -0.4;
  hinge.add(lid);
  model.add(hinge, body);
  const turned = angle => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle).toArray();
  const clip = new THREE.AnimationClip('open', 2, [
    new THREE.QuaternionKeyframeTrack('lid_hinge.quaternion', [0, 2], [...turned(0), ...turned(-100 * Math.PI / 180)]),
  ]);
  model.updateMatrixWorld(true);
  return { model, hinge, lid, body, clip };
}

test('dragging a hinged part scrubs its clip to where the grabbed point follows the cursor', () => {
  const { model, hinge, lid, body, clip } = chest();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(3, 1.5, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const mixer = new THREE.AnimationMixer(model);
  const playback = new AnimationPlayback({ mixer, clips: [clip] });
  const index = indexAnimatedNodes(model, [clip]);
  assert.deepEqual(posableMeshes(model, index), [lid], 'only the lid can be grabbed, not the body');

  const rect = { left: 0, top: 0, width: 800, height: 800 };
  const grabbed = new THREE.Vector3(0, 0.05, 0.45); // front edge of the closed lid
  const screen = point => {
    const projected = point.clone().project(camera);
    return [(projected.x + 1) * 400, (1 - projected.y) * 400];
  };
  const drag = beginPoseDrag({ hit: { object: lid, point: grabbed.clone() }, model, index, playback, camera, rect });
  assert.ok(drag);
  assert.equal(playback.time, 0, 'starting a drag does not move the lid');

  // Where the grabbed point ends up at each pose, then follow that path with the cursor.
  const local = hinge.worldToLocal(grabbed.clone());
  for (const time of [0.4, 0.8, 1.2, 1.6, 2]) {
    playback.seek(time);
    model.updateMatrixWorld(true);
    const [x, y] = screen(hinge.localToWorld(local.clone()));
    assert.ok(Math.abs(drag.move(x, y) - time) < 0.08, 'cursor at pose ' + time + ' gives ' + playback.time);
  }
  assert.equal(beginPoseDrag({ hit: { object: body, point: new THREE.Vector3() }, model, index, playback, camera, rect }), null);
});
