import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viewer = fs.readFileSync(path.join(root, 'viewer.html'), 'utf8');
const updater = fs.readFileSync(path.join(root, 'scripts/update-viewer.ps1'), 'utf8');
const launcher = fs.readFileSync(path.join(root, 'launcher.rs'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/windows-installer.yml'), 'utf8');
const installer = fs.readFileSync(path.join(root, 'installer/GLB-Viewer.iss'), 'utf8');

test('the staged updater bundle contains every direct local module imported by viewer.html', () => {
  const assetBlock = updater.match(/\$assets\s*=\s*@\(([\s\S]*?)\n\s*\)/);
  assert.ok(assetBlock, 'updater asset manifest exists');
  const assets = new Set([...assetBlock[1].matchAll(/^\s*'([^']+)'\s*,?\s*$/gm)].map(match => match[1]));
  const imports = [...viewer.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(match => match[1]);
  assert.ok(imports.length > 0, 'viewer has local module imports');
  for (const asset of imports) {
    assert.ok(assets.has(asset), 'updater bundle is missing viewer dependency: ' + asset);
  }
});

test('the staged updater bundle contains the lazy GLTFExporter module', () => {
  assert.match(updater, /^\s*'three\/examples\/jsm\/exporters\/GLTFExporter\.js',?\s*$/m);
});

test('the launcher preflights installed dependencies and the updater stages newly introduced viewer modules', () => {
  const requiredBlock = launcher.match(/let required = \[([\s\S]*?)\n\s*\];/);
  assert.ok(requiredBlock, 'launcher required-file manifest exists');
  const required = new Set([...requiredBlock[1].matchAll(/"([^"]+)"/g)].map(match => match[1]));
  const assetBlock = updater.match(/\$assets\s*=\s*@\(([\s\S]*?)\n\s*\)/);
  assert.ok(assetBlock, 'updater asset manifest exists');
  const staged = new Set([...assetBlock[1].matchAll(/^\s*'([^']+)'\s*,?\s*$/gm)].map(match => match[1]));
  const imports = [...viewer.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(match => match[1]);
  for (const asset of imports) {
    // Newly introduced modules must be staged, not mandatory preflight files:
    // otherwise older installations could fail before their updater can run.
    assert.ok(required.has(asset) || staged.has(asset), 'viewer dependency is neither installed nor staged: ' + asset);
  }
});
test('the updater stages a pinned official Khronos validator package for offline validation', () => {
  assert.match(updater, /\$validatorVersion\s*=\s*'2\.0\.0-dev\.3\.10'/);
  assert.match(updater, /Join-Path \$stageRoot 'gltf-validator'/);
  assert.match(updater, /'module\.mjs', 'gltf_validator\.dart\.js', 'LICENSE', 'NOTICES'/);
  assert.match(updater, /https:\/\/cdn\.jsdelivr\.net\/npm/);
  assert.match(updater, /https:\/\/unpkg\.com/);
  assert.match(updater, /Validator CDN failed/);
  assert.match(updater, /-and \$asset -notlike '\*\.wasm'/);
  assert.match(updater, /Join-Path \$validatorRoot 'package\.json'/);
});

test('both MCP transports are staged for existing auto-updated installations', () => {
  assert.match(updater, /^\s*'mcp-server\.mjs',?\s*$/m);
  assert.match(updater, /^\s*'mcp-http-server\.mjs',?\s*$/m);
});

test('OBJ, MTL and STL import/export modules are included in the immutable update bundle', () => {
  for (const asset of [
    'three/examples/jsm/loaders/OBJLoader.js',
    'three/examples/jsm/loaders/MTLLoader.js',
    'three/examples/jsm/loaders/STLLoader.js',
    'three/examples/jsm/exporters/OBJExporter.js',
    'three/examples/jsm/exporters/STLExporter.js',
    'src/core/ModelFormatSupport.js'
  ]) assert.ok(updater.includes("'" + asset + "'"), 'updater does not stage ' + asset);
});

test('cached viewer updates must be at least as new as the installed build', () => {
  assert.match(launcher, /build-info\.txt/);
  assert.match(launcher, /bundle_timestamp < installed_timestamp/);
  assert.match(launcher, /bundle-version\.txt/);
  assert.match(updater, /\$commitTimestamp = \[DateTimeOffset\]::Parse/);
  assert.match(updater, /\$expectedBundleVersion/);
  assert.match(updater, /WriteAllText\(\(Join-Path \$stageRoot 'bundle-version\.txt'/);
  assert.ok(updater.includes('"$commitSha`n$commitTimestamp`n"'), 'bundle marker must include the commit timestamp');
  assert.match(workflow, /Generate installed build metadata/);
  assert.match(workflow, /api\.github\.com\/repos\/\$env:GITHUB_REPOSITORY\/commits\/\$commit/);
  assert.match(workflow, /commitData\.commit\.committer\.date/);
  assert.match(installer, /build-info\.txt/);
});
