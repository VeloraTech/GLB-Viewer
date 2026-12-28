import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { inspectCompressionCompatibility } from '../src/core/GltfValidation.js';
import { MeshoptDecoder } from '../three/examples/jsm/libs/meshopt_decoder.module.js';
import { MeshoptEncoder } from '../three/examples/jsm/libs/meshopt_encoder.module.js';

const root = new URL('../', import.meta.url);
const viewer = readFileSync(new URL('../viewer.html', import.meta.url), 'utf8');
const updater = readFileSync(new URL('../scripts/update-viewer.ps1', import.meta.url), 'utf8');
const installer = readFileSync(new URL('../installer/GLB-Viewer.iss', import.meta.url), 'utf8');

test('classifies all three supported compressed glTF paths', () => {
  const result = inspectCompressionCompatibility({
    extensionsUsed: ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'],
    extensionsRequired: ['KHR_draco_mesh_compression']
  });
  assert.equal(result.features.length, 3);
  assert.equal(result.unsupportedCompression.length, 0);
  assert.match(result.summary, /Draco geometry/);
  assert.match(result.summary, /Meshopt geometry/);
  assert.match(result.summary, /KTX2 \/ Basis textures/);
});

test('flags unknown compression extensions and required unsupported compression', () => {
  const result = inspectCompressionCompatibility({
    extensionsUsed: ['VENDOR_mesh_compression'],
    extensionsRequired: ['VENDOR_mesh_compression']
  });
  assert.deepEqual(result.unsupportedCompression, ['VENDOR_mesh_compression']);
  assert.deepEqual(result.requiredUnknown, ['VENDOR_mesh_compression']);
});

test('Three.js GLTFLoader is configured with Draco, Meshopt and KTX2 decoders', () => {
  assert.match(viewer, /setDRACOLoader\(dracoLoader\)/);
  assert.match(viewer, /setMeshoptDecoder\(MeshoptDecoder\)/);
  assert.match(viewer, /setKTX2Loader\(ktx2Loader\)/);
  assert.match(viewer, /detectSupport\(renderer\)/);
});

test('all compressed decoder and transcoder dependencies are packaged locally', () => {
  const assets = [
    'three/examples/jsm/libs/draco/gltf/draco_decoder.js',
    'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js',
    'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm',
    'three/examples/jsm/libs/meshopt_decoder.module.js',
    'three/examples/jsm/libs/meshopt_encoder.module.js',
    'three/examples/jsm/libs/basis/basis_transcoder.js',
    'three/examples/jsm/libs/basis/basis_transcoder.wasm',
    'three/examples/jsm/libs/ktx-parse.module.js',
    'three/examples/jsm/libs/zstddec.module.js',
    'three/examples/jsm/utils/WorkerPool.js',
    'three/examples/jsm/math/ColorSpaces.js'
  ];
  for (const asset of assets) {
    const file = new URL(asset, root);
    assert.ok(existsSync(file), 'missing bundled compressed-model dependency: ' + asset);
    assert.ok(statSync(file).size > 1000, 'bundled dependency is unexpectedly small: ' + asset);
    assert.ok(updater.includes("'" + asset + "'"), 'updater does not stage: ' + asset);
    assert.match(installer, /Source: "\.\.\\three\\\*"/);
  assert.match(installer, /THIRD_PARTY_NOTICES\.md/, 'third-party license notices must ship with the desktop installer');
  }
});

test('local .gltf loader keeps app decoder assets local while blocking remote model resources', () => {
  assert.match(viewer, /manager\.setURLModifier/);
  assert.match(viewer, /External network asset references are blocked/);
  assert.match(viewer, /three\/examples\/jsm\/libs\/draco\/gltf\//);
  assert.match(viewer, /three\/examples\/jsm\/libs\/basis\//);
});

test('validator is lazy-loaded from the local offline bundle, not a runtime CDN', () => {
  assert.match(viewer, /await import\('\.\/src\/core\/GltfValidation\.js'\)/);
  assert.doesNotMatch(viewer, /import \{ validateGltfDocument/);
  assert.match(viewer, /validateGltfAsset/);
  assert.match(viewer, /inspectCompressionCompatibility/);
  assert.match(viewer, /validation-download/);
  assert.match(updater, /Join-Path \$stageRoot 'gltf-validator'/);
  assert.match(updater, /'module\.mjs', 'gltf_validator\.dart\.js', 'LICENSE', 'NOTICES'/);
  const validationModule = readFileSync(new URL('../src/core/GltfValidation.js', import.meta.url), 'utf8');
  assert.match(validationModule, /script\.src = new URL\('\.\.\/\.\.\/gltf-validator\/gltf_validator\.dart\.js'/);
  assert.match(validationModule, /Object\.defineProperty\(window, 'exports'/);
  assert.doesNotMatch(viewer, /cdn\.jsdelivr\.net|unpkg\.com/);
});

test('bundled Meshopt decoder initializes and exposes glTF buffer decoding', async () => {
  await MeshoptDecoder.ready;
  assert.equal(typeof MeshoptDecoder.decodeGltfBuffer, 'function');
  assert.equal(typeof MeshoptDecoder.decodeGltfBufferAsync, 'function');
});

test('bundled Meshopt encoder and decoder use the same v0.18 bitstream generation', async () => {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  assert.equal(typeof MeshoptEncoder.encodeGltfBuffer, 'function');
  assert.match(readFileSync(new URL('../three/examples/jsm/libs/meshopt_encoder.module.js', import.meta.url), 'utf8'), /Built from meshoptimizer 0\.18/);
  assert.match(readFileSync(new URL('../three/examples/jsm/libs/meshopt_decoder.module.js', import.meta.url), 'utf8'), /Built from meshoptimizer 0\.18/);
});

test('Meshopt compression is offloaded to a staged module worker in browser exports', () => {
  const compressionModule = readFileSync(new URL('../src/core/MeshoptCompression.js', import.meta.url), 'utf8');
  assert.match(compressionModule, /new Worker\(new URL\('\.\/MeshoptCompressionWorker\.js'/);
  assert.match(compressionModule, /worker\.terminate\(\)/);
  assert.match(updater, /'src\/core\/MeshoptCompressionWorker\.js'/);
});
