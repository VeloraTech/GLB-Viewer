# Testing GLB Viewer

Critical path tests only. Do not write 100 tests.

## How to run

1. `npm ci`
2. `scripts/install-validator.ps1` (once; the Meshopt export tests need it)
3. `npm test`
4. `npm run build:launcher` then `npm run test:launcher`

Interactive behaviour (pointer gestures, dialogs) is checked by hand.

## Release-candidate validation

The v1.1.0 candidate adds dedicated checks for the Meshopt export pipeline, the local MCP server, approval boundaries, and packaged Windows behavior.

The core test suite includes:
- `tests/meshopt-export.test.js`: encoder/decoder round-trip, compressed GLB construction, Khronos glTF Validator errors, index/animation stream coverage and compression worker behavior.
- `tests/test-mcp-server.js`: tool manifest, JSON-RPC initialization, authenticated local bridge, approval allowlist, export completion and timeout behavior.
- `tests/scene-commands.test.js`: undo/redo and world-transform-preserving hierarchy reparenting.
- `tests/model-format-runtime.test.js`: OBJ/STL import and geometry export paths.
- `tests/lighting.test.js`, `tests/pose-drag.test.js`: saved lighting restore and drag-to-pose.

The Windows Installer CI workflow additionally runs the browser scene-editor/Meshopt export smoke test, builds the installer, installs it on the runner, and verifies the packaged launcher and Open With behavior. CI packaging is not a substitute for testing the final installer on a physical Windows device.

## Tests

| # | Test | What it checks |
|---|------|----------------|
| 1 | Viewer loads sample `ring.glb` without error | `viewer.html` loads `sample/ring.glb`, renders a model, no error overlay |
| 2 | Drag and drop / file picker loads a file | Loading a `.glb` via the file picker updates the info chip with model data |
| 3 | Corrupt file shows error message, not crash | A non-GLB file shows "This file could not be loaded..." instead of a black screen |
| 4 | Screenshot button works | Clicking Screenshot triggers a PNG download (`data:image/png`) |
| 5 | Rust launcher opens Chrome on localhost 8000 | `launcher.exe <file>` starts an HTTP server on port 8000 and serves `viewer.html` |
| 6 | Browser scene editor smoke | Selection, visibility, transforms, undo/redo, duplicate/delete, drag/drop reparent and Meshopt export in Chromium |

## Test files

- `tests/test-viewer.js` — browser console tests for tests 1–4 (run in DevTools Console on `viewer.html`).
- `tests/test-launcher.js` — Node.js test for test 5 (checks `launcher.exe` exists, binds port 8000, and serves `viewer.html`).
- `tests/browser/scene-editor-smoke.html` — browser interaction checks against a real loaded sample model.
- `tests/run-browser-smoke.mjs` — serves the repository locally and runs the browser smoke page with Playwright Chromium.

## Manual verification

- Loading state shows percent and never leaves a blank screen.
- Error message: "This file could not be loaded. It may be corrupt or not a valid GLB." plus "Try sample ring.glb" button.
- Info chip bottom-left shows file size, triangles, vertices, meshes.
- Dark/light background toggle works.
- Screenshot downloads a PNG.

## Notes

- Tests verify actual behavior, not just element existence.
- Test 4 spies on anchor creation to confirm a PNG download is triggered.
- Test 5 actually starts `launcher.exe`, waits for port 8000, and fetches `viewer.html` over HTTP.
