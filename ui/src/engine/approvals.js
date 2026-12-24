// MCP tools that change model data or write files, with what the user is asked
// to allow. Every other tool runs without a prompt.
export const APPROVALS = Object.freeze({
  set_object_transform: 'change an object transform',
  set_object_visibility: 'show or hide an object',
  rename_object: 'rename an object',
  duplicate_object: 'duplicate an object',
  delete_object: 'delete an object',
  set_material: 'change a material',
  undo: 'undo the last edit',
  redo: 'redo the last undone edit',
  export_glb: 'export a GLB copy to your downloads',
  save_lighting_default: 'replace your saved default lighting',
});
