/**
 * Inspect a loaded Three.js Object3D tree without mutating it.
 * Returns geometry, material, texture, skeleton, morph-target and UV metadata.
 */
export function inspectModel(root, THREE) {
  if (!root || typeof root.traverse !== 'function' || !THREE?.Box3 || !THREE?.Vector3) {
    throw new TypeError('A model and Three.js namespace are required.');
  }
  let meshes = 0, vertices = 0, triangles = 0, groups = 0, skinnedMeshes = 0;
  const materials = new Set(), textures = new Set(), warnings = new Set();
  const bones = new Map(), morphTargets = [], uvSets = new Set(), geometryDetails = [], visited = new Set();
  root.updateWorldMatrix?.(true, true);
  const collectTextures = value => {
    if (!value || typeof value !== 'object' || visited.has(value)) return;
    visited.add(value);
    if (value.isTexture) { textures.add(value); return; }
    if (Array.isArray(value)) { value.forEach(collectTextures); return; }
    for (const nested of Object.values(value)) collectTextures(nested);
  };
  root.traverse(object => {
    if (object.isGroup) groups++;
    if (object.isMesh) {
      meshes++;
      const geometry = object.geometry;
      const attributes = geometry?.attributes || {};
      Object.keys(attributes).filter(name => /^uv\d*$/.test(name)).forEach(name => uvSets.add(name));
      if (object.isSkinnedMesh) {
        skinnedMeshes++;
        (object.skeleton?.bones || []).forEach((bone, index) => bones.set(bone.uuid || bone, bone.name || 'Bone ' + (index + 1)));
      }
      const morphNames = Object.keys(geometry?.morphAttributes || {});
      if (morphNames.length) {
        warnings.add('Morph targets are present; verify animation after export.');
        const dictionary = object.morphTargetDictionary || {};
        const indices = new Map(Object.entries(dictionary).map(([name, index]) => [Number(index), name]));
        const count = Math.max(0, ...morphNames.map(name => geometry.morphAttributes[name]?.length || 0));
        for (let index = 0; index < count; index++) {
          morphTargets.push({
            mesh: object,
            meshName: object.name || object.type || 'Mesh',
            index,
            name: indices.get(index) || 'Target ' + (index + 1),
            influence: Number(object.morphTargetInfluences?.[index]) || 0
          });
        }
      }
      const position = attributes.position;
      const indexCount = geometry?.index?.count || 0;
      const vertexCount = position?.count || 0;
      const count = geometry?.index ? indexCount : vertexCount;
      const uvChannels = Object.keys(attributes).filter(name => /^uv\d*$/.test(name)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      geometryDetails.push({
        name: object.name || object.type || 'Mesh',
        geometryType: geometry?.type || 'BufferGeometry',
        vertices: vertexCount,
        indices: indexCount,
        triangles: Math.floor(count / 3),
        indexed: Boolean(geometry?.index),
        hasNormals: Boolean(attributes.normal),
        hasTangents: Boolean(attributes.tangent),
        hasVertexColors: Boolean(attributes.color),
        uvChannels,
        groups: geometry?.groups?.length || 0,
        morphTargets: Math.max(0, ...Object.values(geometry?.morphAttributes || {}).map(items => items?.length || 0)),
        skinned: Boolean(object.isSkinnedMesh),
        drawRange: geometry?.drawRange?.count ?? Infinity
      });
      if (!position) warnings.add('A mesh has no position attribute.');
      else {
        vertices += position.count;
        triangles += Math.floor(count / 3);
        if (count % 3 !== 0) warnings.add('Some mesh geometry is not a complete set of triangles.');
      }
      if (object.isSkinnedMesh) warnings.add('Skinned mesh detected; verify skinning after export.');
      const slots = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of slots) {
        if (!material) continue;
        materials.add(material);
        collectTextures(material);
      }
    }
    if (object.isLine || object.isPoints) warnings.add('Line or point geometry is present; GLB export compatibility should be checked.');
  });
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  if (bounds.isEmpty()) warnings.add('Model bounds could not be calculated.');
  return {
    meshes, vertices, triangles: Math.round(triangles), groups,
    materials: materials.size, textures: textures.size,
    skinnedMeshes, bones: [...bones.values()], morphTargets,
    uvSets: [...uvSets].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    geometryDetails,
    bounds: { min: bounds.min?.toArray?.() || null, max: bounds.max?.toArray?.() || null },
    warnings: [...warnings], size,
  };
}
