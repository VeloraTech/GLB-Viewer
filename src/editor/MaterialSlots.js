/**
 * Resolve editable source materials even while the viewport uses temporary
 * wireframe/normal display materials.
 */
export function getEditableMaterialSlots(object, originalMaterials) {
  if (!object?.isMesh || !object.material) return [];
  const source = originalMaterials?.get(object) || object.material;
  return Array.isArray(source) ? source : [source];
}
