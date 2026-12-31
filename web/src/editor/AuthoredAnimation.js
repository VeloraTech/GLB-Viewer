/**
 * Build a Three.js clip from editor-authored transform keyframes.
 *
 * The helper accepts Three.js as an argument so the animation data contract can
 * be tested in Node without relying on Vite's browser-only import aliases.
 */
export function createAuthoredAnimationClip(THREE, entries) {
  if (!THREE?.AnimationClip || !THREE?.VectorKeyframeTrack || !THREE?.QuaternionKeyframeTrack) {
    throw new TypeError('A compatible Three.js animation API is required.');
  }
  if (!entries || typeof entries[Symbol.iterator] !== 'function') {
    throw new TypeError('Authored keyframes must be an iterable of object entries.');
  }

  const tracks = [];
  let duration = 0;

  for (const [uuid, sourceKeys] of entries) {
    if (typeof uuid !== 'string' || !uuid || !Array.isArray(sourceKeys)) {
      throw new TypeError('Each authored track requires an object UUID and keyframe array.');
    }
    if (!sourceKeys.length) continue;

    const byTime = new Map();
    for (const key of sourceKeys) {
      const time = Number(key?.time);
      const validVector = (value, length) => Array.isArray(value) && value.length === length &&
        value.every(component => Number.isFinite(component));
      if (!Number.isFinite(time) || time < 0 ||
          !validVector(key.position, 3) || !validVector(key.quaternion, 4) ||
          !validVector(key.scale, 3)) {
        throw new TypeError('Authored transform keyframes must contain finite time, position, quaternion and scale values.');
      }
      byTime.set(time, { ...key, time });
    }

    const keys = [...byTime.values()].sort((a, b) => a.time - b.time);
    if (!keys.length) continue;
    const times = keys.map(key => key.time);
    duration = Math.max(duration, times[times.length - 1]);
    tracks.push(
      new THREE.VectorKeyframeTrack(uuid + '.position', times, keys.flatMap(key => key.position)),
      new THREE.QuaternionKeyframeTrack(uuid + '.quaternion', times, keys.flatMap(key => key.quaternion)),
      new THREE.VectorKeyframeTrack(uuid + '.scale', times, keys.flatMap(key => key.scale)),
    );
  }

  if (!tracks.length) return null;
  const clip = new THREE.AnimationClip('User Animation', Math.max(duration, 1 / 30), tracks);
  clip.userData = { glbViewerAuthored: true };
  return clip;
}
