/**
 * Dispose GPU-backed resources owned by a loaded Object3D tree.
 *
 * GLTF scenes may share geometry, materials, textures and decoded ImageBitmaps
 * between meshes. Sets ensure each resource is released at most once per call.
 * This function intentionally does not dispose scene.environment or
 * renderer-owned assets.
 */
export function disposeObjectResources(root) {
  if (!root || typeof root.traverse !== 'function') return;

  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const imageBitmaps = new Set();
  const visited = new Set();

  const collectTextures = (value) => {
    if (!value || typeof value !== 'object' || visited.has(value)) return;
    visited.add(value);

    if (value.isTexture) {
      textures.add(value);
      const image = value.image ?? value.source?.data;
      const images = Array.isArray(image) ? image : [image];
      for (const item of images) {
        if (item && typeof item.close === 'function') imageBitmaps.add(item);
      }
      return;
    }

    if (Array.isArray(value)) {
      value.forEach(collectTextures);
      return;
    }

    // Shader uniforms and nested material extension data can contain textures.
    for (const nested of Object.values(value)) {
      if (nested && typeof nested === 'object') collectTextures(nested);
    }
  };

  root.traverse((object) => {
    if (object.geometry?.dispose) geometries.add(object.geometry);

    if (object.material) {
      const list = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of list) {
        if (!material || materials.has(material)) continue;
        materials.add(material);
        collectTextures(material);
      }
    }

    if (object.skeleton?.boneTexture) {
      collectTextures(object.skeleton.boneTexture);
    }
  });

  let firstError = null;
  const attempt = (release) => {
    try { release(); } catch (error) { firstError ||= error; }
  };
  for (const geometry of geometries) attempt(() => geometry.dispose());
  for (const texture of textures) attempt(() => texture.dispose());
  for (const material of materials) attempt(() => material.dispose());
  // Texture.dispose() releases the WebGL allocation, but ImageBitmap.close()
  // is still required to release the decoded CPU-side pixel buffer.
  for (const bitmap of imageBitmaps) attempt(() => bitmap.close());
  if (firstError) throw firstError;
}
