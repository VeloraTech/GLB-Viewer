import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = relative => fs.readFileSync(new URL('../' + relative, import.meta.url), 'utf8');
const updater = read('scripts/update-viewer.ps1');

test('every file the launcher requires is delivered by both the updater and the installer', () => {
  const required = [...read('launcher.rs').match(/let required = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map(match => match[1]);
  const delivered = new RegExp(updater.match(/\$_\.path -match '([^']+)'/)[1]);
  const installed = [...read('installer/GLB-Viewer.iss').matchAll(/^Source: "\.\.\\([^"]+)"/gm)]
    .map(match => match[1].replaceAll('\\', '/').replace(/\*$/, ''));
  for (const file of required) {
    assert.ok(fs.existsSync(new URL('../' + file, import.meta.url)), 'missing from the repository: ' + file);
    assert.match(file, delivered, 'updater does not deliver ' + file);
    assert.ok(installed.some(source => file === source || (source.endsWith('/') && file.startsWith(source))), 'installer does not ship ' + file);
  }
});

test('the committed build only references chunks that exist', () => {
  const page = read('app/viewer.html');
  const assets = [...page.matchAll(/(?:src|href)="\/app\/([^"]+)"/g)].map(match => match[1]);
  assert.ok(assets.includes('viewer.js') && assets.includes('viewer.css'));
  for (const asset of assets) assert.ok(fs.existsSync(new URL('../app/' + asset, import.meta.url)), 'missing built asset: ' + asset);
});

test('downloads are verified against the commit and stale bundles are never activated over a newer build', () => {
  assert.match(updater, /Get-GitBlobHash \$destination\) -ne \$entry\.sha/);
  const launcher = read('launcher.rs');
  assert.match(launcher, /bundle_timestamp < installed_timestamp/);
  assert.ok(updater.includes('"$commitSha`n$commitTimestamp`n"'), 'bundle marker must include the commit timestamp');
});
