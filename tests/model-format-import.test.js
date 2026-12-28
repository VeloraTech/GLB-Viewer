import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viewer = fs.readFileSync(path.join(root, 'viewer.html'), 'utf8');
const updater = fs.readFileSync(path.join(root, 'scripts/update-viewer.ps1'), 'utf8');

test('OBJ, MTL and STL importers are dynamically loaded from bundled local Three.js modules', () => {
  const loaders = [
    'three/examples/jsm/loaders/OBJLoader.js',
    'three/examples/jsm/loaders/MTLLoader.js',
    'three/examples/jsm/loaders/STLLoader.js'
  ];
  for (const asset of loaders) {
    assert.ok(fs.existsSync(path.join(root, asset)), 'missing bundled loader: ' + asset);
    assert.ok(updater.includes("'" + asset + "'"), 'updater does not stage loader: ' + asset);
  }
  assert.match(viewer, /import\('three\/addons\/loaders\/OBJLoader\.js'\)/);
  assert.match(viewer, /import\('three\/addons\/loaders\/MTLLoader\.js'\)/);
  assert.match(viewer, /import\('three\/addons\/loaders\/STLLoader\.js'\)/);
});

test('OBJ import resolves companion MTL files and local texture paths without network access', () => {
  assert.match(viewer, /mtllib\\s\+/);
  assert.match(viewer, /MTLLoader\(manager\)\.parse/);
  assert.match(viewer, /materialBaseUrl/);
  assert.match(viewer, /External texture references are blocked for local imports/);
  assert.match(viewer, /currentImportedResourceCleanup/);
});

test('OBJ and STL exporters are bundled and export edited geometry', () => {
  for (const asset of [
    'three/examples/jsm/exporters/OBJExporter.js',
    'three/examples/jsm/exporters/STLExporter.js'
  ]) {
    assert.ok(fs.existsSync(path.join(root, asset)), 'missing bundled exporter: ' + asset);
    assert.ok(updater.includes("'" + asset + "'"), 'updater does not stage exporter: ' + asset);
  }
  assert.match(viewer, /new OBJExporter\(\)\.parse\(currentModel\)/);
  assert.match(viewer, /new STLExporter\(\)\.parse\(currentModel, \{ binary: true \}\)/);
  assert.match(viewer, /-edited\.' \+ extension/);
});

test('file picker and drag/drop route supported formats while GLB export remains the common conversion target', () => {
  assert.match(viewer, /accept="\.glb,\.gltf,\.obj,\.stl,\.mtl/);
  assert.match(viewer, /detectModelFormat\(file\.name\)/);
  assert.match(viewer, /loadModelFromMeshFile\(file, files, format\)/);
  assert.match(viewer, /link\.download = base \+ \(compression === 'meshopt' \? '-edited-meshopt\.glb' : '-edited\.glb'\)/);
});

test('mesh exporters refresh world transforms before serializing the edited model', () => {
  const start = viewer.indexOf('async function exportMeshFormat(format)');
  const end = viewer.indexOf("document.getElementById('export-obj-btn')", start);
  const exportHandler = viewer.slice(start, end);
  assert.match(exportHandler, /currentModel\.updateWorldMatrix\(true, true\)/);
  assert.match(exportHandler, /document\.body\.appendChild\(link\)/);
  assert.match(exportHandler, /link\.remove\(\)/);
});
