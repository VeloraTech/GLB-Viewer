const FORMAT_BY_EXTENSION = Object.freeze({ glb: 'glb', gltf: 'gltf', obj: 'obj', stl: 'stl' });

export function detectModelFormat(fileName) {
  if (typeof fileName !== 'string') return null;
  const match = /\.([a-z0-9]+)$/i.exec(fileName.trim());
  return match ? FORMAT_BY_EXTENSION[match[1].toLowerCase()] || null : null;
}

export function isSupportedModelFile(fileName) {
  return detectModelFormat(fileName) !== null;
}
