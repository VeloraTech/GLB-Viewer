import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const viewer = await readFile(new URL('../viewer.html', import.meta.url), 'utf8');
const updater = await readFile(new URL('../scripts/update-viewer.ps1', import.meta.url), 'utf8');
const shell = await readFile(new URL('../src/editor/ViewerShell.js', import.meta.url), 'utf8');
const launcher = await readFile(new URL('../launcher.rs', import.meta.url), 'utf8');
const installer = await readFile(new URL('../installer/GLB-Viewer.iss', import.meta.url), 'utf8');
const sceneRuntimeSource = await readFile(new URL('../src/editor/SceneRuntime.js', import.meta.url), 'utf8');

test('every local Three.js addon statically imported by the viewer is bundled', () => {
  const imports = [...viewer.matchAll(/from\s+['"]three\/addons\/([^'"]+)['"]/g)].map(match => match[1]);
  assert.ok(imports.length > 0, 'expected local Three.js addon imports');
  for (const path of imports) {
    assert.ok(existsSync(new URL('../three/examples/jsm/' + path, import.meta.url)), 'missing bundled addon: ' + path);
    assert.ok(updater.includes("'three/examples/jsm/" + path + "'"), 'updater does not deliver addon: ' + path);
  }
});

test('updater delivers the bundled sample model used by the startup flow', () => {
  assert.ok(existsSync(new URL('../sample/ring.glb', import.meta.url)), 'missing bundled sample/ring.glb');
  assert.ok(updater.includes("'sample/ring.glb'"), 'updater does not deliver sample/ring.glb');
  assert.match(updater, /asset -notlike '\*\.glb'/, 'binary GLB assets must not be decoded as text');
});

test('launcher starts the updater in the background instead of blocking startup', () => {
  assert.match(launcher, /start_viewer_bundle_refresh\(&root\)/);
  assert.doesNotMatch(launcher, /Duration::from_secs\(300\)/);
});

test('independent shell loads before the application module', () => {
  const shellPosition = viewer.indexOf('<script src="./src/editor/ViewerShell.js"></script>');
  const modulePosition = viewer.indexOf('<script type="module">');
  assert.ok(shellPosition >= 0 && modulePosition > shellPosition);
  assert.ok(updater.includes("'src/editor/ViewerShell.js'"));
});

test('startup failure releases the blocking loader and preserves workspace navigation', () => {
  assert.match(shell, /classList\.add\('hidden'\)/);
  assert.match(shell, /loading\.style\.display = 'none'/);
  assert.match(shell, /\[data-workspace\]/);
  assert.match(shell, /window\.__GLB_VIEWER_BOOTED__/);
  assert.match(viewer, /window\.__GLB_VIEWER_BOOTED__ = true/);
});

test('viewer startup does not wait for the network updater', () => {
  assert.match(launcher, /start_viewer_bundle_refresh\(&root\)/);
  assert.doesNotMatch(launcher, /refresh_viewer_bundle\(&root\)/);
  assert.match(launcher, /ShellExecuteW/);
  assert.match(launcher, /std::ptr::null_mut\(\)/);
  assert.doesNotMatch(launcher, /Command::new\("explorer\.exe"\)/);
  assert.match(launcher, /launcher\.log/);
  assert.match(updater, /Local\\GLBViewerUpdater/);
  assert.match(updater, /WaitOne\(0\)/);
});

test('installer includes the local Three.js runtime and sample model', () => {
  assert.ok(existsSync(new URL('../three/build/three.module.js', import.meta.url)), 'missing local Three.js runtime');
  assert.ok(existsSync(new URL('../sample/ring.glb', import.meta.url)), 'missing bundled sample model');
  assert.match(installer, /Source: "\.\.\\three\\\*"/);
  assert.match(installer, /Source: "\.\.\\sample\\\*"/);
  assert.match(viewer, /"three": "\.\/three\/build\/three\.module\.js"/);
});

test('installer registers a quoted Open With command for GLB files', () => {
  assert.match(installer, /Subkey: "\.glb\\OpenWithProgids"/);
  assert.match(installer, /Subkey: "GLBViewer\\shell\\open\\command"/);
  assert.match(installer, /ValueData: """\{app\}\\launcher\.exe"" ""%1"""/);
});


test('EnvironmentManager owns PMREM resources and keeps uploaded HDRI local', () => {
  assert.ok(viewer.includes("import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'"));
  assert.ok(viewer.includes("import { EnvironmentManager } from './src/core/EnvironmentManager.js'"));
  assert.ok(viewer.includes('new EnvironmentManager({ THREE, renderer, scene, RoomEnvironment, RGBELoader })'));
  assert.ok(viewer.includes('environmentManager.rebuild()'));
  assert.ok(viewer.includes('environmentManager.dispose()'));
  assert.ok(viewer.includes('environmentManager.loadHDRI(await file.arrayBuffer(), file.name)'));
  assert.ok(viewer.includes('environmentManager.reset()'));
  assert.ok(viewer.includes('environmentManager.setBackgroundVisible(event.target.checked)'));
  assert.ok(viewer.includes('environment-background-toggle'));
  assert.ok(updater.includes("'three/examples/jsm/loaders/RGBELoader.js'"));
  assert.ok(updater.includes("'src/core/EnvironmentManager.js'"));
});

test('WebGL context recovery rebuilds the active procedural or uploaded HDRI environment', () => {
  assert.ok(viewer.includes("import { WebGLContextLifecycle } from './src/core/WebGLContextLifecycle.js'"));
  assert.ok(viewer.includes("new WebGLContextLifecycle({"));
  assert.ok(viewer.includes("onLost() {"));
  assert.ok(viewer.includes("renderLoop.stop()"));
  assert.ok(viewer.includes("onRestored() {"));
  assert.ok(viewer.includes("rebuildEnvironmentTarget()"));
  assert.ok(viewer.includes('environmentManager.rebuild()'));
  assert.ok(updater.includes("'src/core/WebGLContextLifecycle.js'"));
});

test('local glTF loading resolves selected sibling resources and rejects missing or remote assets', () => {
  assert.ok(viewer.includes('multiple>'));
  assert.ok(viewer.includes('loadModelFromFiles(files)'));
  assert.ok(viewer.includes('new THREE.LoadingManager()'));
  assert.ok(viewer.includes('manager.setURLModifier'));
  assert.ok(viewer.includes('loader.parse(json, baseUrl'));
  assert.ok(viewer.includes('Missing referenced asset:'));
  assert.ok(viewer.includes('External network asset references are blocked'));
  assert.ok(viewer.includes('objectUrls.forEach((url) => URL.revokeObjectURL(url))'));
});

test('multi-file glTF is not incorrectly saved as a standalone model blob', () => {
  const multiFileLoader = viewer.slice(viewer.indexOf('function loadModelFromFiles'), viewer.indexOf('function loadModelFromFile'));
  assert.doesNotMatch(multiFileLoader, /scheduleSave\(/);
});

test('stale model requests are checked before the last-model autosave is scheduled', () => {
  const applyLoader = viewer.slice(viewer.indexOf('function applyLoadedModel'), viewer.indexOf('function failModelLoad'));
  assert.ok(applyLoader.indexOf('requestId !== loadRequestId') < applyLoader.indexOf('scheduleSave('));
});

test('model installation commits before autosave and rolls back rejected candidates', () => {
  const install = viewer.slice(viewer.indexOf('function applyLoadedModel'), viewer.indexOf('function failModelLoad'));
  assert.ok(install.indexOf('sceneRuntime.replaceModel(nextModel') >= 0);
  assert.ok(install.indexOf('sceneRuntime.replaceModel(nextModel') < install.indexOf('scheduleSave(savedUrl, savedBlob, fileSize)'));
  assert.ok(install.includes('new THREE.AnimationMixer(nextModel)'));
  assert.ok(install.includes('disposeObjectResources(nextModel)'));
  assert.ok(install.includes('failModelLoad(requestId, fileName, fileSize, loadStartedAt, error, onCleanup)'));
  assert.ok(install.includes('status: \'stale\''));
});

test('scene runtime replacement supports a rollback-safe pre-removal hook', () => {
  assert.ok(viewer.includes('beforeRemove(previous)'));
  assert.ok(sceneRuntimeSource.includes('beforeRemove?.(previous, nextModel)'));
  assert.ok(sceneRuntimeSource.includes('this.sceneStore.removeObject(nextModel.uuid)'));
  assert.ok(viewer.includes('onDisposeError(error, model)'));
});

test('viewer exposes bounding-box and renderer diagnostics without mutating the source model', () => {
  assert.ok(viewer.includes('new THREE.BoxHelper(currentModel'));
  assert.ok(viewer.includes('boundsHelper.update()'));
  assert.ok(viewer.includes('renderer.info?.render'));
  assert.ok(viewer.includes('renderer.info?.memory'));
  assert.ok(viewer.includes('updateViewportDiagnostics()'));
  assert.ok(viewer.includes('id="viewport-diagnostics"'));
  assert.ok(viewer.includes('id="geometry-inspection"'));
});
