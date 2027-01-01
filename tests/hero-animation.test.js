import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hero = fs.readFileSync(path.join(root, 'docs/hero.js'), 'utf8');
const homepage = fs.readFileSync(path.join(root, 'docs/index.html'), 'utf8');

test('hero loads a separate CC0 animated GLB model rather than the former procedural ring', () => {
  assert.match(homepage, /src="hero\.js"/);
  assert.match(hero, /GLTFLoader/);
  assert.match(hero, /\.\/models\/leela-mech\.glb/);
  assert.match(hero, /new THREE\.AnimationMixer/);
  assert.match(hero, /animation\.name\.toLowerCase\(\)\.includes/);
  assert.doesNotMatch(hero, /TorusGeometry\(0\.92, 0\.29/);
  assert.match(homepage, /Leela Mech by Quaternius/);
  assert.match(homepage, /creativecommons.org\/publicdomain\/zero\/1.0/);
});

test('hero animation is lazy, pauses offscreen and avoids duplicate animation-frame loops', () => {
  assert.match(hero, /observer\.observe\(container\)/);
  assert.match(hero, /if \(visible\) \{ if \(!initialized\) void init\(\); else start\(\); \}/);
  assert.match(hero, /function stop\(\)[\s\S]*?cancelAnimationFrame\(frame\)/);
  assert.match(hero, /if \(!initialized \|\| !visible \|\| document\.hidden \|\| reducedMotion \|\| frame\) return/);
  assert.match(hero, /frame = requestAnimationFrame\(tick\)/);
  assert.match(hero, /if \(document\.hidden\) stop\(\)/);
});

test('hero and seasonal effects respect reduced-motion preferences', () => {
  assert.match(hero, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/);
  assert.match(hero, /if \(reducedMotion\) renderOnce\(\)/);
  assert.match(hero, /if \(particleCanvas && !reducedMotion\)/);
});

test('homepage hero module is syntactically valid', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '--check'], {
    encoding: 'utf8',
    input: hero
  });
  assert.equal(result.status, 0, result.stderr);
});
