import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const homepage = fs.readFileSync(path.join(root, 'docs/index.html'), 'utf8');
const { spawnSync } = await import('node:child_process');

test('hero animation cancels its pending frame when hidden or outside the viewport', () => {
  assert.doesNotMatch(homepage, /import \* as THREE from ['\"]three['\"]/);
  assert.match(homepage, /const threeModule = await import\(['\"]three['\"]\)/);
  assert.match(homepage, /function stopHero\(\)[\s\S]*?cancelAnimationFrame\(heroFrame\)/);
  assert.match(homepage, /if \(heroVisible\) startHero\(\);\s*else stopHero\(\)/);
  assert.match(homepage, /if \(document\.hidden\)\s*\{\s*stopHero\(\)/);
  assert.match(homepage, /else if \(heroVisible && !reducedMotion\)\s*\{\s*startHero\(\)/);
});

test('hero animation does not schedule duplicate animation-frame loops', () => {
  assert.match(homepage, /if \(!heroInitialized \|\| document\.hidden \|\| !heroVisible \|\| heroFrame\) return/);
  assert.match(homepage, /heroFrame = requestAnimationFrame\(animate\)/);
});

test('homepage hero module is syntactically valid after lazy initialization changes', () => {
  const modules = [...homepage.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
  assert.ok(modules.length > 0);
  for (const [index, match] of modules.entries()) {
    const result = spawnSync(process.execPath, ['--input-type=module', '--check'], {
      encoding: 'utf8',
      input: match[1]
    });
    assert.equal(result.status, 0, 'homepage module ' + index + ': ' + result.stderr);
  }
});
