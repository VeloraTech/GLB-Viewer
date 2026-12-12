import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viewer = fs.readFileSync(path.join(root, 'viewer.html'), 'utf8');
const updater = fs.readFileSync(path.join(root, 'scripts/update-viewer.ps1'), 'utf8');
const launcher = fs.readFileSync(path.join(root, 'launcher.rs'), 'utf8');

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

test('the launcher validates every direct local module imported by viewer.html', () => {
  const requiredBlock = launcher.match(/let required = \[([\s\S]*?)\n\s*\];/);
  assert.ok(requiredBlock, 'launcher required-file manifest exists');
  const required = new Set([...requiredBlock[1].matchAll(/"([^"]+)"/g)].map(match => match[1]));
  const imports = [...viewer.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(match => match[1]);
  for (const asset of imports) {
    assert.ok(required.has(asset), 'launcher does not validate viewer dependency: ' + asset);
  }
});

test('both MCP transports are staged for existing auto-updated installations', () => {
  assert.match(updater, /^\s*'mcp-server\.mjs',?\s*$/m);
  assert.match(updater, /^\s*'mcp-http-server\.mjs',?\s*$/m);
});
