import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function collectJavaScript(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectJavaScript(target));
    else if (/\.(?:m?js)$/.test(entry.name)) files.push(target);
  }
  return files;
}

function assertModuleSyntax(filename, source) {
  const result = spawnSync(process.execPath, ['--input-type=module', '--check'], {
    input: source,
    encoding: 'utf8'
  });
  assert.equal(
    result.status,
    0,
    `JavaScript syntax check failed for ${path.relative(root, filename)}:\n${result.stderr || result.stdout}`
  );
}

test('desktop viewer inline module and every bundled local module parse before browser startup', async () => {
  const viewerPath = path.join(root, 'viewer.html');
  const viewer = await readFile(viewerPath, 'utf8');
  const inlineModules = [...viewer.matchAll(/<script\s+type=["']module["']\s*>([\s\S]*?)<\/script>/gi)];
  assert.ok(inlineModules.length, 'viewer.html must contain its application module');

  for (const [index, match] of inlineModules.entries()) {
    assertModuleSyntax(`${viewerPath}#inline-module-${index + 1}`, match[1]);
  }

  const shellPath = path.join(root, 'src/editor/ViewerShell.js');
  assertModuleSyntax(shellPath, await readFile(shellPath, 'utf8'));

  const bundledModules = [
    path.join(root, 'three/build/three.module.js'),
    ...await collectJavaScript(path.join(root, 'src')),
    ...await collectJavaScript(path.join(root, 'three/examples/jsm'))
  ];
  for (const filename of bundledModules) {
    assertModuleSyntax(filename, await readFile(filename, 'utf8'));
  }
});
