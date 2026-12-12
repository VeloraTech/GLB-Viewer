import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const homepage = fs.readFileSync(path.join(root, 'docs/index.html'), 'utf8');

test('hero animation cancels its pending frame when hidden or outside the viewport', () => {
  assert.match(homepage, /function stopHero\(\)[\s\S]*?cancelAnimationFrame\(heroFrame\)/);
  assert.match(homepage, /if \(heroVisible\) startHero\(\);\s*else stopHero\(\)/);
  assert.match(homepage, /if \(document\.hidden\)\s*\{\s*stopHero\(\)/);
  assert.match(homepage, /else if \(heroVisible && heroStarted && !reducedMotion\)\s*\{\s*startHero\(\)/);
});

test('hero animation does not schedule duplicate animation-frame loops', () => {
  assert.match(homepage, /if \(document\.hidden \|\| !heroVisible \|\| heroFrame\) return/);
  assert.match(homepage, /heroFrame = requestAnimationFrame\(animate\)/);
});
