import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const shell = await readFile(new URL('../src/editor/ViewerShell.js', import.meta.url), 'utf8');

test('bootstrap errors preserve filename, line, column and stack for diagnosis', () => {
  assert.match(shell, /event\.lineno/);
  assert.match(shell, /event\.colno/);
  assert.match(shell, /event\.error\.stack/);
  assert.match(shell, /sourceLocation/);
});
