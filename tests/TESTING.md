# Testing GLB Viewer

Critical path tests only. Do not write 100 tests.

## How to run

### Automated browser editor smoke tests

The Windows CI workflow runs the scene-editor smoke page in headless Chromium, including hierarchy duplicate/delete/reparent, undo, and Meshopt worker export. To run it locally:

```powershell
npm init -y
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/run-browser-smoke.mjs
```


### Tests 1–4 (browser console)

1. Open `viewer.html` in Chrome via the Rust launcher on `localhost:8000` (run `open-glb.bat sample\ring.glb` or `launcher.exe sample\ring.glb`).
2. Open DevTools Console (F12).
3. Paste the contents of `tests/test-viewer.js` and press Enter.
4. Each test logs `PASS` or `FAIL` to the console.

### Test 5 (Node.js)

1. Build the launcher: `rustc launcher.rs -o launcher.exe`
2. Run: `node tests/test-launcher.js`

## Release-candidate validation

The v1.1.0 candidate adds dedicated checks for the Meshopt export pipeline, the 20-tool local MCP server, approval boundaries, and packaged Windows behavior.

The core test suite includes:
- `tests/meshopt-export.test.js`: encoder/decoder round-trip, compressed GLB construction, Khronos glTF Validator errors, index/animation stream coverage and compression worker behavior.
- `tests/test-mcp-server.js`: 20-tool manifest, JSON-RPC initialization, authenticated local bridge, approval allowlist, export completion and timeout behavior.
- `tests/scene-commands.test.js`: undo/redo and world-transform-preserving hierarchy reparenting.
- `tests/model-format-import.test.js`: OBJ/STL import and geometry export paths.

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
