// Turns a model "source" into a Three.js scene. A source is either a set of
// files picked/dropped in the browser or the model directory served by the
// launcher; both expose the root file's bytes plus a resolver for siblings.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { detectModelFormat } from '../../../src/core/ModelFormatSupport.js';

const BASE = 'https://glb-viewer.local/';
const DECODERS = typeof window !== 'undefined' && window.__GLB_VIEWER_WEB_RUNTIME__
  ? [new URL('./three/examples/jsm/libs/draco/gltf/', document.baseURI).href, new URL('./three/examples/jsm/libs/basis/', document.baseURI).href]
  : ['/three/examples/jsm/libs/draco/gltf/', '/three/examples/jsm/libs/basis/'];

export function normalizeResourcePath(value) {
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch {}
  return decoded.replace(/\\/g, '/').replace(/^\/+/, '').replace(/[?#].*$/, '');
}

const directoryOf = path => path.slice(0, path.lastIndexOf('/') + 1);

/** Source backed by browser File objects. Returns null when nothing is openable. */
export function fileSource(fileList) {
  const files = Array.from(fileList || []).filter(file => file?.name);
  const root = files.find(file => /\.gltf$/i.test(file.name))
    || files.find(file => detectModelFormat(file.name));
  if (!root) return null;
  const byPath = new Map();
  const ambiguous = new Set();
  for (const file of files) {
    const path = normalizeResourcePath(file.webkitRelativePath || file.name);
    byPath.set(path, file);
    const base = path.split('/').pop();
    if (byPath.has(base) && byPath.get(base) !== file) ambiguous.add(base);
    else byPath.set(base, file);
  }
  const urls = new Map();
  const find = path => byPath.get(path) || (ambiguous.has(path.split('/').pop()) ? null : byPath.get(path.split('/').pop()));
  const multi = files.length > 1;
  return {
    name: root.name,
    format: detectModelFormat(root.name),
    size: multi ? files.reduce((total, file) => total + file.size, 0) : root.size,
    directory: directoryOf(normalizeResourcePath(root.webkitRelativePath || root.name)),
    file: root,
    path: null,
    bytes: () => root.arrayBuffer(),
    resolve(path) {
      const file = find(path);
      if (!file) return null;
      let url = urls.get(file);
      if (!url) urls.set(file, url = URL.createObjectURL(file));
      return url;
    },
    release() {
      urls.forEach(url => URL.revokeObjectURL(url));
      urls.clear();
    },
  };
}

/** Source backed by the launcher's `/__model/` route (the opened file's folder). */
export function sessionSource(session) {
  const { name, size, path, version } = session;
  const url = relative => '/__model/' + relative.split('/').map(encodeURIComponent).join('/') + '?v=' + encodeURIComponent(version);
  return {
    name,
    size,
    path,
    version,
    format: detectModelFormat(name),
    directory: '',
    file: null,
    async bytes(onProgress) {
      const response = await fetch(url(name), { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not read ' + name + ' (HTTP ' + response.status + ').');
      const total = Number(response.headers.get('content-length')) || size;
      if (!response.body || !onProgress || !total) return response.arrayBuffer();
      const buffer = new Uint8Array(total);
      let offset = 0;
      for await (const chunk of response.body) {
        buffer.set(chunk, offset);
        offset += chunk.length;
        onProgress(Math.round((offset / total) * 100));
      }
      return offset === total ? buffer.buffer : buffer.slice(0, offset).buffer;
    },
    resolve: path => url(path),
    release() {},
  };
}

function createManager(source) {
  const manager = new THREE.LoadingManager();
  const decoderPaths = DECODERS.map(prefix => new URL(prefix, document.baseURI).pathname);
  manager.setURLModifier(resourceUrl => {
    if (/^(data:|blob:)/i.test(resourceUrl)) return resourceUrl;
    // Decoder and transcoder files belong to the application, not the model.
    const local = new URL(resourceUrl, window.location.href);
    if (local.origin === window.location.origin && decoderPaths.some(prefix => local.pathname.startsWith(prefix))) {
      return local.href;
    }
    const resolved = new URL(resourceUrl, BASE + source.directory);
    if (resolved.origin !== new URL(BASE).origin) {
      throw new Error('External network asset references are blocked for local files: ' + resourceUrl);
    }
    const match = source.resolve(normalizeResourcePath(resolved.pathname));
    if (!match) throw new Error('Missing referenced asset: ' + resourceUrl + '. Select the model together with its .bin, .mtl and texture files.');
    return match;
  });
  return manager;
}

async function parseGltf(source, bytes, renderer) {
  const manager = createManager(source);
  const draco = new DRACOLoader(manager).setDecoderPath(DECODERS[0]).setWorkerLimit(2);
  const ktx2 = new KTX2Loader(manager).setTranscoderPath(DECODERS[1]).setWorkerLimit(2).detectSupport(renderer);
  const loader = new GLTFLoader(manager).setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  try {
    const data = source.format === 'gltf' ? new TextDecoder().decode(bytes) : bytes;
    return await new Promise((resolve, reject) => loader.parse(data, BASE + source.directory, resolve, reject));
  } finally {
    draco.dispose();
    ktx2.dispose();
  }
}

async function parseObj(source, bytes) {
  const [{ OBJLoader }, { MTLLoader }] = await Promise.all([
    import('three/addons/loaders/OBJLoader.js'),
    import('three/addons/loaders/MTLLoader.js'),
  ]);
  const manager = createManager(source);
  const text = new TextDecoder().decode(bytes);
  const loader = new OBJLoader(manager);
  const reference = text.match(/^\s*mtllib\s+(.+)$/im)?.[1].trim().replace(/^["']|["']$/g, '');
  if (reference) {
    const path = normalizeResourcePath(source.directory + reference);
    const url = source.resolve(path);
    const response = url && await fetch(url);
    if (!response?.ok) throw new Error('The OBJ references ' + reference + '. Select the OBJ together with its MTL and texture files.');
    const materials = new MTLLoader(manager).parse(await response.text(), BASE + directoryOf(path));
    materials.preload();
    loader.setMaterials(materials);
  }
  return { scene: loader.parse(text), animations: [] };
}

async function parseStl(source, bytes) {
  const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
  const geometry = new STLLoader().parse(bytes);
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const colored = Boolean(geometry.hasColors || geometry.attributes.color);
  const alpha = Number.isFinite(geometry.alpha) ? geometry.alpha : 1;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: colored ? 0xffffff : 0xb7bdc6,
    vertexColors: colored,
    roughness: 0.72,
    metalness: 0.04,
    opacity: alpha,
    transparent: alpha < 1,
  }));
  mesh.name = source.name.replace(/\.stl$/i, '') || 'STL Model';
  return { scene: mesh, animations: [] };
}

/**
 * Parse a source. The returned `validation` object feeds the Khronos validator
 * (null for OBJ/STL). Call `source.release()` once the model is replaced.
 */
export async function parseModel(source, { renderer, onProgress } = {}) {
  if (!source.format) throw new Error('Unsupported file type. Open a GLB, glTF, OBJ or STL file.');
  const bytes = await source.bytes(onProgress);
  if (source.format === 'obj') return { ...await parseObj(source, bytes), validation: null };
  if (source.format === 'stl') return { ...await parseStl(source, bytes), validation: null };
  const gltf = await parseGltf(source, bytes, renderer);
  return {
    scene: gltf.scene,
    animations: gltf.animations || [],
    document: gltf.parser?.json || null,
    validation: {
      name: source.name,
      format: source.format,
      getBytes: () => source.bytes(),
      async externalResourceFunction(uri) {
        const resolved = new URL(uri, BASE + source.directory);
        if (resolved.origin !== new URL(BASE).origin) throw new Error('External network resources are not validated: ' + uri);
        const url = source.resolve(normalizeResourcePath(resolved.pathname));
        const response = url && await fetch(url);
        if (!response?.ok) throw new Error('Missing validation resource: ' + uri);
        return new Uint8Array(await response.arrayBuffer());
      },
    },
  };
}
