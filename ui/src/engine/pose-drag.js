// Drag an animated part in the viewport to scrub the clip that moves it.
// Generic: the grabbed point is replayed through the clip and projected to the
// screen, and the cursor picks the nearest time along that path. Works for
// hinges, sliders, scaling parts and skinned meshes alike.
import * as THREE from 'three';

const SAMPLES = 96;
const MIN_TRAVEL_PX = 8;

/** Map of animated node -> indices of the clips that move it. */
export function indexAnimatedNodes(model, clips) {
  const index = new Map();
  clips.forEach((clip, clipIndex) => {
    for (const track of clip.tracks) {
      const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
      if (!['position', 'quaternion', 'scale'].includes(propertyName)) continue;
      const node = THREE.PropertyBinding.findNode(model, nodeName);
      if (!node || node === model) continue;
      let set = index.get(node);
      if (!set) index.set(node, set = new Set());
      set.add(clipIndex);
    }
  });
  return index;
}

/** Meshes that can be grabbed, used for the hover cursor. */
export function posableMeshes(model, index) {
  const meshes = [];
  model.traverse(object => {
    if (!object.isMesh) return;
    if (object.isSkinnedMesh) {
      if (object.skeleton?.bones.some(bone => index.has(bone))) meshes.push(object);
      return;
    }
    for (let node = object; node && node !== model; node = node.parent) {
      if (index.has(node)) { meshes.push(object); return; }
    }
  });
  return meshes;
}

function dominantBone(hit) {
  const mesh = hit.object;
  if (!mesh.isSkinnedMesh || !hit.face) return mesh;
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  let best = 0;
  for (let i = 1; i < 4; i++) {
    if (skinWeight.getComponent(hit.face.a, i) > skinWeight.getComponent(hit.face.a, best)) best = i;
  }
  return mesh.skeleton.bones[skinIndex.getComponent(hit.face.a, best)] || mesh;
}

/**
 * Start a drag. Returns null when nothing under the hit is moved far enough by
 * any clip to be draggable. Sampling leaves the playback time unchanged.
 */
export function beginPoseDrag({ hit, model, index, playback, camera, rect }) {
  const startIndex = playback.selectedIndex;
  const startTime = playback.time;
  const point = new THREE.Vector3();
  for (let node = dominantBone(hit); node && node !== model; node = node.parent) {
    const clipIndices = index.get(node);
    if (!clipIndices) continue;
    const clipIndex = clipIndices.has(startIndex) ? startIndex : [...clipIndices][0];
    if (clipIndex !== playback.selectedIndex) playback.select(clipIndex);
    const time = clipIndex === startIndex ? startTime : 0;
    playback.seek(time);
    node.updateWorldMatrix(true, false);
    const local = node.worldToLocal(hit.point.clone());
    const duration = playback.duration;
    const path = new Float32Array((SAMPLES + 1) * 2);
    let travel = 0;
    for (let i = 0; i <= SAMPLES; i++) {
      playback.seek((duration * i) / SAMPLES);
      node.updateWorldMatrix(true, false);
      point.copy(local).applyMatrix4(node.matrixWorld).project(camera);
      path[i * 2] = rect.left + ((point.x + 1) / 2) * rect.width;
      path[i * 2 + 1] = rect.top + ((1 - point.y) / 2) * rect.height;
      travel = Math.max(travel, Math.hypot(path[i * 2] - path[0], path[i * 2 + 1] - path[1]));
    }
    playback.seek(time);
    if (travel < MIN_TRAVEL_PX) continue;
    let current = duration ? (time / duration) * SAMPLES : 0;
    return {
      /** Move the part toward the cursor; returns the new clip time. */
      move(x, y) {
        let best = current;
        let bestCost = Infinity;
        for (let i = 0; i < SAMPLES; i++) {
          const ax = path[i * 2], ay = path[i * 2 + 1];
          const dx = path[i * 2 + 2] - ax, dy = path[i * 2 + 3] - ay;
          const length = dx * dx + dy * dy;
          const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
          const sample = i + t;
          // Prefer times near the current one so looping clips do not jump
          // between poses that look alike on screen.
          const cost = Math.hypot(x - ax - dx * t, y - ay - dy * t) + Math.abs(sample - current) * 0.6;
          if (cost < bestCost) { bestCost = cost; best = sample; }
        }
        current = best;
        return playback.seek((duration * current) / SAMPLES);
      },
    };
  }
  if (playback.selectedIndex !== startIndex) playback.select(startIndex);
  playback.seek(startTime);
  return null;
}
