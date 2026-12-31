import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../three/build/three.module.js';
import { createAuthoredAnimationClip } from '../web/src/editor/AuthoredAnimation.js';

function key(time, position, quaternion = [0, 0, 0, 1], scale = [1, 1, 1]) {
  return { time, position, quaternion, scale };
}

test('builds UUID-bound position, quaternion and scale tracks that animate the intended object', () => {
  const root = new THREE.Group();
  const object = new THREE.Object3D();
  root.add(object);
  const clip = createAuthoredAnimationClip(THREE, new Map([[object.uuid, [
    key(1, [10, 0, 0], [0, 1, 0, 0], [3, 3, 3]),
    key(0, [0, 0, 0]),
  ]]]));

  assert.equal(clip.name, 'User Animation');
  assert.equal(clip.duration, 1);
  assert.equal(clip.userData.glbViewerAuthored, true);
  assert.deepEqual(clip.tracks.map(track => track.name), [
    object.uuid + '.position',
    object.uuid + '.quaternion',
    object.uuid + '.scale',
  ]);

  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  mixer.update(0.5);

  assert.ok(Math.abs(object.position.x - 5) < 1e-5);
  assert.ok(Math.abs(object.scale.x - 2) < 1e-5);
  assert.ok(Math.abs(object.quaternion.y - Math.SQRT1_2) < 1e-5);
  assert.ok(Math.abs(object.quaternion.w - Math.SQRT1_2) < 1e-5);
  mixer.stopAllAction();
});

test('creates a valid minimum-duration clip for a single keyframe', () => {
  const object = new THREE.Object3D();
  const clip = createAuthoredAnimationClip(THREE, new Map([[object.uuid, [key(0, [2, 3, 4])]]]));
  assert.equal(clip.duration, 1 / 30);
  assert.equal(clip.tracks.length, 3);
});

test('returns null when no live authored tracks are supplied', () => {
  assert.equal(createAuthoredAnimationClip(THREE, new Map()), null);
  assert.equal(createAuthoredAnimationClip(THREE, new Map([['removed-object', []]])), null);
});

test('rejects malformed or non-finite transform keyframes', () => {
  const invalid = [
    key(Infinity, [0, 0, 0]),
    key(0, [0, NaN, 0]),
    key(0, [0, 0, 0], [0, 0, 1]),
    key(-1, [0, 0, 0]),
  ];
  for (const frame of invalid) {
    assert.throws(
      () => createAuthoredAnimationClip(THREE, new Map([['object-uuid', [frame]]])),
      /finite|keyframes/i,
    );
  }
  assert.throws(() => createAuthoredAnimationClip(THREE, null), /iterable/);
});
