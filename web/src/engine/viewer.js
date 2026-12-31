// The Three.js viewer core. It owns the scene, camera, lighting, animation,
// editing history and persistence, and publishes immutable snapshots that the
// React UI (and the MCP bridge) read.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import validatorUrl from 'gltf-validator/gltf_validator.dart.js?url';
import { toast } from 'sonner';

import { AdaptiveRendererController } from '../core/AdaptiveRendererController.js';
import { evaluateAdaptiveQuality } from '../core/AdaptiveQualityPolicy.js';
import { AnimationPlayback } from '../core/AnimationPlayback.js';
import { CommandHistory } from '../core/CommandHistory.js';
import { EnvironmentManager } from '../core/EnvironmentManager.js';
import { BrowserCapabilityProvider, NativeRelayHardwareProvider } from '../core/HardwareProviders.js';
import { inspectModel } from '../core/ModelInspector.js';
import { PerformanceMonitor } from '../core/PerformanceMonitor.js';
import { RenderLoopLifecycle } from '../core/RenderLoopLifecycle.js';
import { disposeObjectResources } from '../core/ResourceDisposer.js';
import {
  AddObjectCommand, RemoveObjectCommand, RenameObjectCommand, ReparentObjectCommand,
  SetMaterialPropertiesCommand, SetTransformCommand, SetVisibilityCommand,
} from '../core/SceneCommands.js';
import { SceneStore } from '../core/SceneStore.js';
import { WebGLContextLifecycle } from '../core/WebGLContextLifecycle.js';
import { createAuthoredAnimationClip } from '../editor/AuthoredAnimation.js';
import { getEditableMaterialSlots } from '../editor/MaterialSlots.js';
import { MultiObjectTransform } from '../editor/MultiObjectTransform.js';
import { OrbitPreview } from '../editor/OrbitPreview.js';
import { SceneRuntime } from '../editor/SceneRuntime.js';
import { ViewportInteraction } from '../editor/ViewportInteraction.js';
import { ViewportWorkspace } from '../editor/ViewportWorkspace.js';
import { MIN_ORBIT_DISTANCE, nextZoomPercent, zoomAbout } from '../editor/ZoomLevel.js';

import {
  FACTORY_LIGHTING, mergeSavedLighting, presetNameFor, sanitizeLighting,
} from './lighting.js';
import { fileSource, parseModel, sessionSource } from './parse-model.js';
import { beginPoseDrag, indexAnimatedNodes, posableMeshes } from './pose-drag.js';
import { getSetting, LAUNCHED, launcherFetch, loadSettings, saveSetting } from './settings.js';
import { loadLastModel, saveLastModel, clearSavedModel, savedModelSize } from './last-model.js';

export const VIEW_ANGLES = Object.freeze({
  front: [0, 0], right: [90, 0], back: [180, 0], left: [-90, 0], top: [0, 89.9], bottom: [0, -89.9],
});
const DEFAULT_ANGLES = [30, 18];
const TEXTURE_CHANNELS = [
  ['map', 'Base color', true], ['metalnessMap', 'Metalness', false], ['roughnessMap', 'Roughness', false],
  ['normalMap', 'Normal', false], ['aoMap', 'Ambient occlusion', false], ['emissiveMap', 'Emissive', true],
];
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)');

export const formatName = object => object.name || object.type || 'Object';

function createStore(initial) {
  let snapshot = initial;
  const listeners = new Set();
  return {
    get: () => snapshot,
    set(patch) {
      snapshot = { ...snapshot, ...patch };
      listeners.forEach(listener => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const isShown = object => {
  for (let node = object; node; node = node.parent) if (!node.visible) return false;
  return true;
};

export class Viewer {
  constructor() {
    this.store = createStore({
      ready: false,
      model: null,
      loading: null,
      error: null,
      stats: null,
      dirty: false,
      theme: 'dark',
      dark: true,
      lighting: { ...FACTORY_LIGHTING },
      lightingDefault: null,
      lights: [],
      lightId: null,
      grid: true,
      axes: true,
      shading: 'material',
      projection: 'perspective',
      zoom: 100,
      panMode: false,
      gizmo: { mode: 'translate', space: 'local', locks: { x: false, y: false, z: false } },
      orbit: { active: false, paused: false, speed: 0.45 },
      dragPose: true,
      timeline: true,
      watch: false,
      animation: { clips: [], index: -1, playing: false, loop: 'repeat', speed: 1, posable: false, keyframeUndo: false, keyframeRedo: false },
      tree: [],
      selection: { ids: [], activeId: null, name: null, transform: null },
      history: { undo: false, redo: false },
      material: null,
      inspection: null,
      helpers: { skeleton: false, bounds: false },
      environment: { name: 'Studio room', custom: false, background: true, status: null },
      recent: [],
      savedModelBytes: 0,
      confirm: null,
    });
    this.time = createStore({ time: 0, duration: 0 });

    this.model = null;
    this.source = null;
    this.validation = null;
    this.validationDocument = null;
    this.animations = [];
    this.authoredKeyframes = new Map();
    this.authoredHistory = [];
    this.authoredFuture = [];
    this.authoredClipIndex = null;
    this.mixer = null;
    this.playback = null;
    this.animatedNodes = new Map();
    this.posable = [];
    this.selectedIds = new Set();
    this.lockedIds = new Set();
    this.userLights = new Map();
    this.nextLightId = 1;
    this.materialSlot = 0;
    this.materialStart = null;
    this.loadId = 0;
    this.loadPromise = Promise.resolve();
    this.revision = 0;
    this.confirms = [];
    this.confirmId = 0;

    this.#setupScene();
    this.#setupInteraction();
  }

  get state() { return this.store.get(); }
  #set(patch) { this.store.set(patch); }

  // ───────────────────────── scene ─────────────────────────
  #setupScene() {
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute('aria-label', '3D viewport. Drag to orbit, right drag to pan, scroll to zoom.');
    renderer.domElement.setAttribute('role', 'img');

    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111111);
    this.environment = new EnvironmentManager({ THREE, renderer, scene, RoomEnvironment, RGBELoader });
    this.environment.rebuild();

    this.perspective = this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000);
    this.camera.position.set(0, 1, 3);
    this.orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 10000);
    this.viewHeight = 4;
    this.baseDistance = 3;
    this.clipLimits = { near: this.perspective.near, far: this.perspective.far };

    const controls = this.controls = new OrbitControls(this.camera, renderer.domElement);
    controls.enableDamping = !reducedMotion.matches;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.8;
    reducedMotion.addEventListener('change', event => { controls.enableDamping = !event.matches; });
    controls.addEventListener('change', () => this.#syncZoom());
    controls.minDistance = MIN_ORBIT_DISTANCE;
    controls.addEventListener('start', () => queueMicrotask(() => this.#syncOrbit()));

    this.ambient = new THREE.AmbientLight(0xffffff, 1);
    this.keyLight = new THREE.DirectionalLight(0xffffff, 1);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.fillLight = new THREE.DirectionalLight(0xffffff, 1);
    this.rimLight = new THREE.DirectionalLight(0xffffff, 1);
    this.keyLight.position.set(5, 7, 6);
    this.fillLight.position.set(-5, 2, -4);
    this.rimLight.position.set(0, 5, -7);
    this.groundShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ color: 0x000000 }));
    this.groundShadow.name = 'Ground Shadow';
    this.groundShadow.rotation.x = -Math.PI / 2;
    this.groundShadow.receiveShadow = true;
    this.groundShadow.scale.setScalar(200);
    for (const object of [this.ambient, this.keyLight, this.keyLight.target, this.fillLight, this.rimLight, this.groundShadow]) {
      object.userData.editorHelper = true;
      scene.add(object);
    }

    this.sceneStore = new SceneStore(scene);
    this.sceneStore.on('scene:changed', event => {
      if (!['add', 'remove'].includes(event.action) || !this.authoredKeyframes.size) return;
      let containsAuthoredObject = false;
      event.object?.traverse?.(node => {
        if (this.authoredKeyframes.has(node.uuid)) containsAuthoredObject = true;
      });
      if (containsAuthoredObject) this.#rebuildAuthoredClip();
    });
    this.runtime = new SceneRuntime({
      scene,
      sceneStore: this.sceneStore,
      disposeResources: disposeObjectResources,
      onDisposeError: (error, model) => console.error('[GLB Viewer] Could not release model resources:', model?.name, error),
    });
    this.history = new CommandHistory({ limit: 100, onChange: () => this.#set({ history: { undo: this.history.canUndo(), redo: this.history.canRedo() } }) });

    this.gizmo = new TransformControls(this.camera, renderer.domElement);
    this.gizmo.setSpace('local');
    const helper = this.gizmo.getHelper();
    helper.userData.editorHelper = true;
    scene.add(helper);
    this.multi = new MultiObjectTransform({ THREE, scene, controls: this.gizmo });
    this.#setupGizmo();

    this.workspace = new ViewportWorkspace({
      THREE, scene, camera: this.camera, controls, renderer,
      getModel: () => this.model, getSelection: () => this.sceneStore.getSelection(),
    });
    this.orbitPreview = new OrbitPreview({ THREE, camera: this.camera, controls, getModel: () => this.model });
    this.raycaster = new THREE.Raycaster();

    this.performance = new PerformanceMonitor();
    this.capabilities = new BrowserCapabilityProvider().getCapabilities({ renderer });
    this.adaptive = new AdaptiveRendererController(renderer);
    this.hardware = { available: false, status: 'pending' };
    this.#refreshQuality(true);
    new NativeRelayHardwareProvider().getProfile().then(profile => { this.hardware = profile; this.#refreshQuality(true); });

    const clock = new THREE.Clock(false);
    let frame = 0;
    this.loop = new RenderLoopLifecycle({
      clock,
      isHidden: () => document.hidden,
      render: delta => {
        this.performance.recordFrame(delta);
        if (++frame % 30 === 0) this.#refreshQuality(false);
        if (this.playback?.isPlaying) {
          this.mixer.update(delta);
          if (frame % 2 === 0) this.#syncTime();
        }
        this.skeletonHelper?.update?.();
        this.boundsHelper?.update();
        this.controls.update();
        // OrbitControls skips 'change' for sub-millimetre moves, so deep zooms are synced every frame
        this.#syncZoom();
        this.#syncClip();
        this.orbitPreview.update(delta);
        this.renderer.render(this.scene, this.camera);
      },
    });
    this.context = new WebGLContextLifecycle({
      canvas: renderer.domElement,
      onLost: () => {
        this.loop.stop();
        this.#set({ loading: { text: 'Graphics context lost. Waiting for the browser to restore it…' } });
      },
      onRestored: () => {
        try {
          this.environment.rebuild();
          this.#set({ loading: null });
          this.#refreshQuality(true);
          if (!document.hidden) this.loop.start();
        } catch (error) {
          console.error('[GLB Viewer] WebGL context recovery failed:', error);
          this.#set({ loading: null, error: 'Graphics were restored, but the environment could not be rebuilt. Reload the viewer to continue.' });
        }
      },
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.loop.stop();
      else this.loop.start();
    });
  }

  #refreshQuality(immediate) {
    this.quality = evaluateAdaptiveQuality({ nativeRelay: this.hardware, browser: this.capabilities, performance: this.performance.snapshot() });
    if (this.adaptive.update(this.quality, { immediate }).changed) this.#resize();
  }

  attach(host) {
    host.append(this.renderer.domElement);
    this.host = host;
    new ResizeObserver(() => this.#resize()).observe(host);
    host.addEventListener('pointerdown', event => this.#pointerDown(event), { capture: true });
    this.#resize();
    this.loop.start();
  }

  #resize() {
    if (!this.host) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(width, height);
    this.perspective.aspect = width / height;
    this.perspective.updateProjectionMatrix();
    this.#syncFrustum();
    // Resizing clears the drawing buffer; repaint now so hidden tabs stay current.
    this.renderer.render(this.scene, this.camera);
  }

  #syncFrustum() {
    const aspect = this.perspective.aspect;
    const half = this.viewHeight / 2;
    Object.assign(this.orthographic, { left: -half * aspect, right: half * aspect, top: half, bottom: -half });
    this.orthographic.updateProjectionMatrix();
  }

  // ───────────────────────── startup ─────────────────────────
  async start() {
    await loadSettings(message => toast.error(message, { id: 'settings-error' }));
    this.#restoreSettings();
    if (LAUNCHED) {
      const heartbeat = () => fetch('/__heartbeat', { cache: 'no-store' }).catch(() => {});
      heartbeat();
      setInterval(heartbeat, 30000);
    }
    const session = LAUNCHED ? await this.refreshSession() : null;
    if (session?.model) void this.#load(sessionSource(session.model));
    else {
      const record = !LAUNCHED && await loadLastModel();
      if (record?.blob) void this.#load(fileSource([new File([record.blob], record.name || 'model.glb')]));
      else void this.loadSample();
    }
    if (!LAUNCHED) this.#set({ savedModelBytes: await savedModelSize() });
    this.#startWatching();
    this.#set({ ready: true });
  }

  loadSample() {
    const promise = (async () => {
      const response = await fetch(new URL('sample/ring.glb', document.baseURI), { cache: 'no-store' });
      if (!response.ok) throw new Error('The bundled sample model is unavailable.');
      return this.#load(fileSource([new File([await response.blob()], 'ring.glb')]), { remember: false });
    })().catch(error => this.#set({ loading: null, error: error.message }));
    this.loadPromise = promise;
    return promise;
  }

  whenIdle() {
    const current = this.loadPromise;
    return current.then(() => (current === this.loadPromise ? undefined : this.whenIdle()));
  }

  // ───────────────────────── settings ─────────────────────────
  #restoreSettings() {
    const theme = getSetting('view.theme', 'dark');
    const lightingDefault = getSetting('lightingDefault', null);
    const base = mergeSavedLighting(FACTORY_LIGHTING, lightingDefault);
    const saved = {};
    for (const key of Object.keys(FACTORY_LIGHTING)) saved[key] = getSetting('lighting.' + key, undefined);
    this.#set({
      theme,
      lightingDefault: lightingDefault && base,
      lighting: mergeSavedLighting(base, saved),
      grid: getSetting('view.grid', true),
      axes: getSetting('view.axes', true),
      shading: getSetting('view.shading', 'material'),
      dragPose: getSetting('view.dragPose', true),
      timeline: getSetting('view.timeline', true),
      watch: getSetting('view.watch', false),
    });
    this.workspace.setGrid(this.state.grid);
    this.workspace.setAxes(this.state.axes);
    this.#applyTheme();
    prefersDark.addEventListener('change', () => this.#applyTheme());
    for (const record of getSetting('lights', [])) {
      try { this.#createLight(record); } catch (error) { console.warn('[GLB Viewer] Skipped a saved light:', error); }
    }
    this.#applyLighting();
    this.#publishLights();
  }

  #applyTheme() {
    const { theme } = this.state;
    const dark = theme === 'dark' || (theme === 'system' && prefersDark.matches);
    document.documentElement.classList.toggle('dark', dark);
    this.environment.setDefaultBackground(new THREE.Color(dark ? 0x111113 : 0xf1f1f3));
    this.#set({ dark });
  }

  setTheme(theme) {
    if (!['system', 'dark', 'light'].includes(theme)) return;
    this.#set({ theme });
    saveSetting('view.theme', theme);
    this.#applyTheme();
  }

  setViewOption(key, value) {
    if (!['grid', 'axes', 'dragPose', 'timeline', 'watch'].includes(key)) return;
    this.#set({ [key]: Boolean(value) });
    saveSetting('view.' + key, Boolean(value));
    if (key === 'grid') this.workspace.setGrid(value);
    if (key === 'axes') this.workspace.setAxes(value);
  }

  setShading(mode) {
    this.workspace.setShading(mode);
    this.#set({ shading: mode });
    saveSetting('view.shading', mode);
    this.#syncMaterial();
  }

  // ───────────────────────── lighting ─────────────────────────
  /** Change lighting and remember it. Returns the values from before. */
  setLighting(input) {
    const patch = sanitizeLighting(input);
    const before = this.state.lighting;
    const next = { ...before, ...patch };
    if (patch.preset === undefined) next.preset = presetNameFor(next);
    for (const key of Object.keys(next)) {
      // Save what was requested even if unchanged, plus anything it altered.
      if (key in patch || next[key] !== before[key]) saveSetting('lighting.' + key, next[key]);
    }
    this.#set({ lighting: next });
    this.#applyLighting();
    return before;
  }

  /** Back to the saved default, or the factory values when none is saved. */
  resetLighting() {
    const before = this.state.lighting;
    const { preset, ...values } = this.state.lightingDefault || FACTORY_LIGHTING;
    this.setLighting(values);
    this.#set({ lighting: { ...this.state.lighting, preset } });
    saveSetting('lighting.preset', preset);
    return before;
  }

  saveLightingDefault() {
    const lighting = { ...this.state.lighting };
    saveSetting('lightingDefault', lighting);
    this.#set({ lightingDefault: lighting });
    return lighting;
  }

  clearLightingDefault() {
    saveSetting('lightingDefault', null);
    this.#set({ lightingDefault: null });
  }

  #applyLighting() {
    const l = this.state.lighting;
    this.renderer.toneMappingExposure = l.exposure;
    this.ambient.intensity = l.ambient;
    this.keyLight.intensity = l.key;
    this.keyLight.color.set(l.keyColor);
    this.fillLight.intensity = l.fill;
    this.fillLight.color.set(l.fillColor);
    this.rimLight.intensity = l.rim;
    this.groundShadow.material.opacity = l.shadowStrength;
    this.groundShadow.visible = l.groundShadow;
    this.keyLight.castShadow = l.groundShadow;
    this.userLights.forEach(({ light }) => { if (light.shadow) light.castShadow = l.groundShadow; });
    this.#placeLights();
  }

  #modelBox() {
    if (!this.model) return null;
    this.model.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(this.model);
    return box.isEmpty() ? null : box;
  }

  /** Lights, shadow frustum, ground and grid follow the model's size and place. */
  #placeLights() {
    const box = this.#modelBox();
    if (!box) return;
    const center = box.getCenter(new THREE.Vector3());
    const diagonal = box.getSize(new THREE.Vector3()).length() || 1;
    const l = this.state.lighting;
    const radius = Math.max(diagonal, 3) * l.keyDistance;
    const azimuth = THREE.MathUtils.degToRad(l.azimuth);
    const elevation = THREE.MathUtils.degToRad(l.elevation);
    this.keyLight.position.set(
      center.x + radius * Math.cos(elevation) * Math.sin(azimuth),
      center.y + radius * Math.sin(elevation),
      center.z + radius * Math.cos(elevation) * Math.cos(azimuth));
    this.keyLight.target.position.copy(center);
    this.fillLight.position.set(center.x - radius * 0.65, center.y + radius * 0.25, center.z - radius * 0.55);
    this.rimLight.position.set(center.x, center.y + radius * 0.65, center.z - radius * 0.8);
    const half = diagonal * 1.25;
    const shadow = this.keyLight.shadow;
    Object.assign(shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: radius * 0.02, far: radius + diagonal * 3 });
    shadow.camera.updateProjectionMatrix();
    shadow.bias = -0.0002;
    shadow.normalBias = diagonal * 0.002;
    this.groundShadow.position.set(center.x, box.min.y - diagonal * 0.001, center.z);
    this.groundShadow.scale.setScalar(Math.max(diagonal * 20, 10));
    this.userLights.forEach(entry => {
      entry.light.position.copy(center).add(entry.offset);
      entry.light.target?.position.copy(center);
    });
  }

  #createLight({ type, name, color = '#ffffff', intensity = 1, offset = [2, 3, 2] }) {
    let light;
    if (type === 'spot') {
      light = new THREE.SpotLight(color, intensity);
      light.angle = Math.PI / 5;
      light.penumbra = 0.25;
      light.decay = 0;
    } else if (type === 'directional') light = new THREE.DirectionalLight(color, intensity);
    else if (type === 'point') light = new THREE.PointLight(color, intensity, 0, 2);
    else throw new TypeError('Unknown light type: ' + type);
    if (light.shadow) light.castShadow = this.state.lighting.groundShadow;
    const id = 'light-' + this.nextLightId++;
    const entry = { id, type, name: name || type[0].toUpperCase() + type.slice(1) + ' ' + (this.nextLightId - 1), light, offset: new THREE.Vector3(...offset) };
    light.userData.editorHelper = true;
    light.position.copy(entry.offset);
    this.scene.add(light);
    if (light.target) {
      light.target.userData.editorHelper = true;
      this.scene.add(light.target);
    }
    this.userLights.set(id, entry);
    return entry;
  }

  #lightRecords() {
    return [...this.userLights.values()].map(({ id, type, name, light, offset }) => ({
      id, type, name, color: '#' + light.color.getHexString(), intensity: light.intensity, offset: offset.toArray(),
    }));
  }

  #publishLights(lightId = this.state.lightId) {
    const lights = this.#lightRecords();
    this.#set({ lights, lightId: lights.some(light => light.id === lightId) ? lightId : lights[0]?.id ?? null });
  }

  #saveLights(lightId) {
    this.#placeLights();
    this.#publishLights(lightId);
    saveSetting('lights', this.state.lights.map(({ id, ...record }) => record));
  }

  addLight(type) {
    const entry = this.#createLight({ type });
    this.#saveLights(entry.id);
  }

  updateLight(id, { color, intensity, offset }) {
    const entry = this.userLights.get(id);
    if (!entry) return;
    if (color) entry.light.color.set(color);
    if (Number.isFinite(intensity)) entry.light.intensity = intensity;
    if (offset?.every(Number.isFinite)) entry.offset.fromArray(offset);
    this.#saveLights(id);
  }

  removeLight(id) {
    const entry = this.userLights.get(id);
    if (!entry) return;
    this.scene.remove(entry.light);
    if (entry.light.target) this.scene.remove(entry.light.target);
    entry.light.dispose?.();
    this.userLights.delete(id);
    this.#saveLights();
  }

  selectLight(id) { this.#set({ lightId: id }); }

  /** Replace all additional lights at once. */
  replaceLights(records) {
    for (const { type } of records) {
      if (!['point', 'spot', 'directional'].includes(type)) throw new TypeError('Unknown light type: ' + type);
    }
    for (const id of [...this.userLights.keys()]) this.removeLight(id);
    for (const record of records) this.#createLight(record);
    this.#saveLights();
  }

  /** Short notice with an optional Undo button. */
  notify(message, undo) {
    toast(message, undo ? { action: { label: 'Undo', onClick: undo } } : undefined);
  }

  async loadEnvironment(file) {
    this.#set({ environment: { ...this.state.environment, status: 'Loading ' + file.name + '…' } });
    try {
      await this.environment.loadHDRI(await file.arrayBuffer(), file.name);
      this.#set({ environment: { name: this.environment.environmentName, custom: true, background: this.environment.showHDRIBackground, status: null } });
    } catch (error) {
      this.#set({ environment: { ...this.state.environment, status: 'Could not load HDRI: ' + error.message } });
    }
  }

  resetEnvironment() {
    this.environment.reset();
    this.#set({ environment: { name: 'Studio room', custom: false, background: true, status: null } });
  }

  setEnvironmentBackground(visible) {
    this.environment.setBackgroundVisible(visible);
    this.#set({ environment: { ...this.state.environment, background: visible } });
  }

  // ───────────────────────── confirmation ─────────────────────────
  confirm({ title, body, detail = '', confirmLabel = 'Continue', destructive = false, approval = false, timeoutMs = 0 }) {
    return new Promise(resolve => {
      const request = { id: ++this.confirmId, title, body, detail, confirmLabel, destructive, approval };
      request.resolve = accepted => {
        clearTimeout(request.timer);
        const index = this.confirms.indexOf(request);
        if (index < 0) return;
        this.confirms.splice(index, 1);
        this.#publishConfirm();
        resolve(accepted);
      };
      if (timeoutMs) request.timer = setTimeout(() => request.resolve(false), timeoutMs);
      this.confirms.push(request);
      this.#publishConfirm();
    });
  }

  #publishConfirm() {
    this.#set({ confirm: this.confirms[0] || null });
    this.#syncTitle();
  }

  resolveConfirm(id, accepted) {
    this.confirms.find(request => request.id === id)?.resolve(accepted);
  }

  confirmDiscard() {
    if (!this.state.dirty) return Promise.resolve(true);
    return this.confirm({
      title: 'Discard unsaved edits?',
      body: 'Opening another model drops the edits you have not exported.',
      confirmLabel: 'Discard and open',
      destructive: true,
    });
  }

  // ───────────────────────── loading ─────────────────────────
  async openFiles(files) {
    const source = fileSource(files);
    if (!source) {
      toast.error('No GLB, glTF, OBJ or STL file in that selection.');
      return;
    }
    if (!await this.confirmDiscard()) return source.release();
    await this.#load(source);
  }

  /** Use the launcher's native picker when available; otherwise use a browser picker. */
  async openDialog() {
    if (!LAUNCHED) {
      const picker = window.showOpenFilePicker?.bind(window);
      if (!picker) return false;
      try {
        const handles = await picker({ multiple: true });
        const files = await Promise.all(handles.map(handle => handle.getFile()));
        await this.openFiles(files);
      } catch (error) {
        if (error?.name !== 'AbortError') toast.error('Could not open the file picker: ' + error.message);
      }
      return true;
    }
    if (!await this.confirmDiscard()) return true;
    try {
      const response = await launcherFetch('/__dialog', { method: 'POST' });
      if (response.status === 204) return true;
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'HTTP ' + response.status);
      await this.#openSession(await response.json());
    } catch (error) {
      toast.error('Could not open the file picker: ' + error.message);
    }
    return true;
  }

  /** Open a file by absolute path through the launcher (recent files, MCP). */
  async openPath(path) {
    if (!LAUNCHED) throw new Error('Opening by path needs the desktop launcher.');
    const response = await launcherFetch('/__open', { method: 'POST', body: path });
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'Could not open the file (HTTP ' + response.status + ').');
    return this.#openSession(await response.json());
  }

  async #openSession(session) {
    this.#set({ recent: session.recent });
    await this.#load(sessionSource(session.model));
    if (this.state.error) throw new Error(this.state.error);
  }

  async refreshSession() {
    try {
      const response = await launcherFetch('/__session');
      if (!response.ok) return null;
      const session = await response.json();
      this.#set({ recent: session.recent });
      return session;
    } catch {
      return null;
    }
  }

  async clearRecent() {
    const response = await launcherFetch('/__recent', { method: 'DELETE' });
    if (response.ok) this.#set({ recent: [] });
  }

  async reload({ preserveView = true } = {}) {
    const source = this.source;
    if (!source || !await this.confirmDiscard()) return;
    try {
      if (source.path) {
        const response = await launcherFetch('/__open', { method: 'POST', body: source.path });
        if (!response.ok) throw new Error('The file is no longer available.');
        await this.#load(sessionSource((await response.json()).model), { preserveView });
      } else if (source.file) await this.#load(fileSource([source.file]), { preserveView });
    } catch (error) {
      toast.error('Reload failed: ' + error.message);
    }
  }

  #startWatching() {
    let seen = null;
    setInterval(async () => {
      const source = this.source;
      if (!this.state.watch || !source?.path || this.state.loading) return;
      const model = (await this.refreshSession())?.model;
      if (!model || model.path !== source.path || model.version === source.version) { seen = null; return; }
      // Require two identical readings so a half-written file is not loaded.
      if (seen !== model.version) { seen = model.version; return; }
      seen = null;
      if (this.state.dirty) {
        source.version = model.version;
        toast.warning('The file changed on disk. Reload to replace your unsaved edits.', { id: 'watch' });
        return;
      }
      await this.#load(sessionSource(model), { preserveView: true });
    }, 1500);
  }

  #load(source, { preserveView = false, remember = true } = {}) {
    const promise = this.#loadNow(source, preserveView, remember);
    this.loadPromise = promise;
    return promise;
  }

  async #loadNow(source, preserveView, remember) {
    const id = ++this.loadId;
    const started = performance.now();
    this.#set({ error: null, loading: { text: 'Loading ' + source.name + '…', progress: null } });
    const record = status => this.performance.recordLoad({ fileName: source.name, fileSizeBytes: source.size, durationMs: performance.now() - started, status });
    try {
      const result = await parseModel(source, {
        renderer: this.renderer,
        onProgress: progress => { if (id === this.loadId) this.#set({ loading: { text: 'Loading ' + source.name + '…', progress } }); },
      });
      if (id !== this.loadId) {
        record('stale');
        disposeObjectResources(result.scene);
        source.release();
        return;
      }
      this.#apply(result, source, preserveView);
      record('success');
      this.#set({ loading: null });
      if (!LAUNCHED && remember && source.file && source.format === 'glb') {
        await saveLastModel(source.name, source.file);
        this.#set({ savedModelBytes: source.file.size });
      }
    } catch (error) {
      source.release();
      if (id !== this.loadId) return;
      record('failed');
      console.error(error);
      this.#set({ loading: null, error: error?.message || 'The file may be corrupt or a referenced resource may be missing.' });
    }
  }

  #apply(result, source, preserveView) {
    const next = result.scene;
    if (!next) throw new Error('The loaded file did not contain a scene.');
    const keep = preserveView && this.model ? {
      position: this.camera.position.clone(), target: this.controls.target.clone(), zoom: this.orthographic.zoom,
      clip: this.animations[this.playback?.selectedIndex]?.name, time: this.playback?.time,
    } : null;
    this.#clearHelpers();
    const mixer = new THREE.AnimationMixer(next);
    const previous = this.model;
    const previousSource = this.source;
    try {
      this.runtime.replaceModel(next, {
        beforeRemove: old => { if (old && this.workspace.mode !== 'material') this.workspace.restoreMaterials(old); },
      });
    } catch (error) {
      disposeObjectResources(next);
      throw error;
    }
    if (previous) {
      this.workspace.mode = 'material';
      this.stopOrbit();
      this.playback?.dispose();
      this.mixer?.uncacheRoot(previous);
      this.history.clear();
      this.gizmo.detach();
    }
    previousSource?.release();

    this.model = next;
    this.source = source;
    this.validation = result.validation;
    this.validationDocument = result.document || null;
    this.animations = result.animations;
    this.authoredKeyframes = new Map();
    this.authoredHistory = [];
    this.authoredFuture = [];
    this.authoredClipIndex = null;
    this.mixer = mixer;
    this.playback = this.animations.length ? new AnimationPlayback({ mixer, clips: this.animations }) : null;
    mixer.addEventListener('finished', () => queueMicrotask(() => this.#syncAnimation()));
    this.animatedNodes = indexAnimatedNodes(next, this.animations);
    this.posable = posableMeshes(next, this.animatedNodes);
    this.selectedIds.clear();
    this.lockedIds.clear();
    this.materialSlot = 0;
    this.home = next.position.clone();
    next.traverse(object => { if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; } });

    this.#set({
      model: { name: source.name, size: source.size, format: source.format, path: source.path, canValidate: Boolean(result.validation) },
      dirty: false,
      tree: this.#buildTree(),
      history: { undo: false, redo: false },
      helpers: { skeleton: false, bounds: false },
    });
    this.#syncTitle();
    if (this.state.shading !== 'material') this.workspace.setShading(this.state.shading);
    this.#fitHelpers();
    this.frame(next, { angles: keep ? null : DEFAULT_ANGLES });
    if (keep) {
      this.camera.position.copy(keep.position);
      this.controls.target.copy(keep.target);
      if (this.camera === this.orthographic) { this.orthographic.zoom = keep.zoom; this.orthographic.updateProjectionMatrix(); }
      this.controls.update();
      const index = this.animations.findIndex(clip => clip.name === keep.clip);
      if (index >= 0) { this.playback.select(index); this.playback.seek(keep.time); }
    }
    this.#applyLighting();
    this.#select(null);
    this.#updateStats();
    this.#syncAnimation();
  }

  /** Scale the grid and axes to the model so tiny and huge assets both read well. */
  #fitHelpers() {
    const box = this.#modelBox();
    if (!box) return;
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z) || 1;
    const center = box.getCenter(new THREE.Vector3());
    // Keep the world origin fixed; scale only the grid density to the asset.
    // This makes the X/Z ground plane and XYZ axes a stable reference even when
    // the imported model is offset or has a very different physical size.
    this.workspace.grid.scale.setScalar(10 ** Math.round(Math.log10(span / 4)));
    this.workspace.grid.position.set(0, 0, 0);
    this.workspace.axes.scale.setScalar(span * 0.4);
    this.workspace.axes.position.set(0, 0, 0);
  }

  #updateStats() {
    if (!this.model) return this.#set({ stats: null, inspection: null });
    const inspection = inspectModel(this.model, THREE);
    this.performance.setSceneStats(inspection);
    this.#set({
      stats: { triangles: inspection.triangles, vertices: inspection.vertices, meshes: inspection.meshes },
      inspection,
    });
  }

  async clearSavedModel() {
    await clearSavedModel();
    this.#set({ savedModelBytes: 0 });
  }

  // ───────────────────────── dirty state ─────────────────────────
  markDirty() {
    this.revision++;
    if (!this.state.dirty) this.#set({ dirty: true });
    this.#syncTitle();
  }

  #syncTitle() {
    const name = this.state.model?.name;
    document.title = (this.confirms.some(c => c.approval) ? '⚠ Approval needed · ' : '')
      + (this.state.dirty ? '* ' : '') + (name ? name + ' · ' : '') + 'GLB Viewer';
  }

  #afterEdit({ tree = false, stats = false } = {}) {
    this.markDirty();
    this.#placeLights();
    if (tree) this.#set({ tree: this.#buildTree() });
    if (stats) this.#updateStats();
    this.#publishSelection();
  }

  // ───────────────────────── hierarchy & selection ─────────────────────────
  #buildTree() {
    const rows = [];
    const visit = (object, depth) => {
      if (object.userData?.editorHelper) return;
      const children = object.children.filter(child => !child.userData?.editorHelper);
      rows.push({
        id: object.uuid, name: formatName(object), type: object.type, depth, visible: object.visible,
        locked: this.lockedIds.has(object.uuid), isMesh: Boolean(object.isMesh), children: children.length,
        animated: this.animatedNodes.has(object),
      });
      children.forEach(child => visit(child, depth + 1));
    };
    if (!this.model) return rows;
    if (this.model.isMesh) visit(this.model, 0);
    else this.model.children.forEach(child => visit(child, 0));
    return rows;
  }

  getObject(id) {
    const object = this.sceneStore.getObject(id);
    return object && !object.userData?.editorHelper && object !== this.scene ? object : null;
  }

  selectById(id, additive = false) {
    this.#select(id ? this.getObject(id) : null, additive);
  }

  #select(object, additive = false) {
    if (additive && object) {
      if (this.selectedIds.has(object.uuid)) this.selectedIds.delete(object.uuid);
      else this.selectedIds.add(object.uuid);
    } else this.selectedIds = new Set(object ? [object.uuid] : []);
    let active = object && this.selectedIds.has(object.uuid) ? object : null;
    if (!active) active = [...this.selectedIds].map(id => this.getObject(id)).filter(Boolean).at(-1) || null;
    if (active && this.lockedIds.has(active.uuid)) active = null;
    this.sceneStore.select(active ? active.uuid : null);
    this.materialSlot = 0;
    this.#attachGizmo();
    this.#publishSelection();
  }

  /** Selected, unlocked objects with no selected ancestor. */
  #selectionRoots() {
    const selected = [...this.selectedIds].map(id => this.getObject(id)).filter(o => o && !this.lockedIds.has(o.uuid));
    const set = new Set(selected);
    return selected.filter(object => {
      for (let parent = object.parent; parent; parent = parent.parent) if (set.has(parent)) return false;
      return true;
    });
  }

  #attachGizmo() {
    const roots = this.#selectionRoots();
    const active = this.sceneStore.getSelection();
    this.multi.setSelection(roots, roots.includes(active) ? active : roots[0] || null, this.state.gizmo.space);
    this.gizmo.enabled = roots.length > 0;
  }

  #publishSelection() {
    const object = this.sceneStore.getSelection();
    const degrees = THREE.MathUtils.radToDeg;
    this.#set({
      selection: {
        ids: [...this.selectedIds],
        activeId: object?.uuid ?? null,
        name: object ? formatName(object) : null,
        transform: object ? {
          position: object.position.toArray(),
          rotation: [degrees(object.rotation.x), degrees(object.rotation.y), degrees(object.rotation.z)],
          scale: object.scale.toArray(),
        } : null,
      },
    });
    this.#syncMaterial();
  }

  toggleLock(id) {
    if (this.lockedIds.has(id)) this.lockedIds.delete(id);
    else { this.lockedIds.add(id); this.selectedIds.delete(id); }
    this.#set({ tree: this.#buildTree() });
    const active = this.sceneStore.getSelection();
    this.#select(active && !this.lockedIds.has(active.uuid) ? active : null);
  }

  // ───────────────────────── editing ─────────────────────────
  #editable(id, { allowRoot = true } = {}) {
    if (!this.model) throw new Error('No model is loaded.');
    const object = this.getObject(id);
    if (!object || (!allowRoot && object === this.model)) throw new Error('Unknown or unsupported scene object ID.');
    return object;
  }

  setVisibility(id, visible) {
    const object = this.#editable(id);
    this.history.execute(new SetVisibilityCommand(this.sceneStore, object.uuid, Boolean(visible)));
    this.#afterEdit({ tree: true });
    return { objectId: object.uuid, visible: object.visible };
  }

  rename(id, name) {
    const object = this.#editable(id);
    const next = String(name || '').trim();
    if (!next || next.length > 160) throw new Error('Object name must contain 1 to 160 characters.');
    if (next !== object.name) {
      this.history.execute(new RenameObjectCommand(this.sceneStore, object.uuid, next));
      this.#afterEdit({ tree: true });
    }
    return { objectId: object.uuid, name: object.name };
  }

  createPrimitive(type = 'box') {
    const geometries = {
      box: () => new THREE.BoxGeometry(1, 1, 1),
      sphere: () => new THREE.SphereGeometry(0.5, 32, 20),
      cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 32),
      plane: () => new THREE.PlaneGeometry(1, 1),
      torus: () => new THREE.TorusGeometry(0.5, 0.16, 16, 48),
    };
    if (!Object.hasOwn(geometries, type)) throw new TypeError('Unsupported primitive geometry: ' + type);
    if (!this.model) {
      const root = new THREE.Group();
      root.name = 'Untitled Scene';
      this.runtime.replaceModel(root);
      this.model = root;
      this.source = null;
      this.validation = null;
      this.validationDocument = null;
      this.animations = [];
      this.mixer = new THREE.AnimationMixer(root);
      this.playback = null;
      this.animatedNodes = new Set();
      this.posable = [];
      this.home = root.position.clone();
      this.#set({
        model: { name: root.name, size: 0, format: 'scene', path: null, canValidate: false },
        dirty: false, tree: this.#buildTree(), history: { undo: false, redo: false },
      });
      this.#syncAnimation();
    }
    const geometry = geometries[type]();
    const material = new THREE.MeshStandardMaterial({ color: 0xb8c7d8, roughness: 0.72, metalness: 0.04 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = type[0].toUpperCase() + type.slice(1);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.history.execute(new AddObjectCommand(this.sceneStore, mesh, this.model.uuid));
    this.#afterEdit({ tree: true, stats: true });
    this.#select(mesh);
    this.#fitHelpers();
    this.frame(mesh);
    return { objectId: mesh.uuid, name: mesh.name, type };
  }

  duplicate(id) {
    const source = this.#editable(id, { allowRoot: false });
    const parent = source.parent;
    const clone = source.clone(true);
    clone.name = formatName(source) + ' Copy';
    const strip = node => [...node.children].forEach(child => (child.userData?.editorHelper ? node.remove(child) : strip(child)));
    strip(clone);
    this.history.execute(new AddObjectCommand(this.sceneStore, clone, parent.uuid, parent.children.indexOf(source) + 1));
    this.#afterEdit({ tree: true, stats: true });
    this.#select(clone);
    return { objectId: clone.uuid, name: clone.name, parentId: parent.uuid };
  }

  delete(id) {
    const object = this.#editable(id, { allowRoot: false });
    const parentId = object.parent?.uuid || null;
    const removed = new Set();
    object.traverse(node => removed.add(node.uuid));
    this.history.execute(new RemoveObjectCommand(this.sceneStore, object.uuid));
    removed.forEach(uuid => this.selectedIds.delete(uuid));
    this.#afterEdit({ tree: true, stats: true });
    this.#select(this.getObject([...this.selectedIds].at(-1)));
    return { deletedId: id, parentId, removedObjectCount: removed.size };
  }

  async deleteWithConfirm(id) {
    const object = this.getObject(id);
    if (!object || object === this.model) return;
    const accepted = await this.confirm({
      title: 'Delete ' + formatName(object) + '?',
      body: 'Its children are removed too. You can undo this.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (accepted && this.getObject(id)) this.delete(id);
  }

  reparent(objectId, parentId) {
    const object = this.#editable(objectId, { allowRoot: false });
    const parent = parentId ? this.#editable(parentId) : this.model;
    if (this.lockedIds.has(object.uuid) || this.lockedIds.has(parent.uuid)) throw new Error('Unlock the source and destination objects before moving them.');
    if (object.parent === parent || object === parent) return false;
    this.history.execute(new ReparentObjectCommand(this.sceneStore, object.uuid, parent.uuid, -1));
    this.#afterEdit({ tree: true });
    this.#select(object);
    return true;
  }

  /** Absolute position/rotation(radians)/scale for one object, undoably. */
  setTransform(id, transform) {
    const object = this.#editable(id);
    const normalized = {};
    for (const key of ['position', 'rotation', 'scale']) {
      const value = transform?.[key];
      if (value === undefined) continue;
      if (!Array.isArray(value) || value.length !== 3 || !value.every(n => Number.isFinite(n) && Math.abs(n) <= 100000)) {
        throw new Error('Transform vectors must be three finite numbers within ±100000.');
      }
      normalized[key] = key === 'rotation' ? new THREE.Euler(...value, object.rotation.order) : new THREE.Vector3(...value);
    }
    if (!Object.keys(normalized).length) throw new Error('Supply position, rotation or scale.');
    this.history.execute(new SetTransformCommand(this.sceneStore, object.uuid, normalized));
    this.#afterEdit();
    return { objectId: object.uuid, position: object.position.toArray(), rotation: [object.rotation.x, object.rotation.y, object.rotation.z], scale: object.scale.toArray() };
  }

  #snapshotTransforms(objects) {
    return objects.map(object => ({ object, position: object.position.clone(), rotation: object.rotation.clone(), scale: object.scale.clone() }));
  }

  #restoreTransforms(snapshots) {
    for (const { object, position, rotation, scale } of snapshots) {
      object.position.copy(position);
      object.rotation.copy(rotation);
      object.scale.copy(scale);
      object.updateMatrixWorld(true);
    }
  }

  #recordTransforms(before) {
    const after = this.#snapshotTransforms(before.map(entry => entry.object));
    const changed = after.some((entry, i) => !entry.position.equals(before[i].position) || !entry.rotation.equals(before[i].rotation) || !entry.scale.equals(before[i].scale));
    if (!changed) return;
    this.history.execute({ do: () => this.#restoreTransforms(after), undo: () => this.#restoreTransforms(before) });
    this.#afterEdit();
  }

  /**
   * Numeric edit from the panel: the active object gets the values and every
   * other selected object receives the same delta. Rotation is in degrees.
   */
  applyTransform(values) {
    const active = this.sceneStore.getSelection();
    if (!active) return;
    let objects = this.#selectionRoots();
    if (!objects.includes(active)) objects = [active];
    const before = this.#snapshotTransforms(objects);
    const position = new THREE.Vector3(...values.position).sub(active.position);
    const radians = values.rotation.map(THREE.MathUtils.degToRad);
    const rotation = [radians[0] - active.rotation.x, radians[1] - active.rotation.y, radians[2] - active.rotation.z];
    const scale = new THREE.Vector3(...values.scale).sub(active.scale);
    for (const object of objects) {
      object.position.add(position);
      object.rotation.set(object.rotation.x + rotation[0], object.rotation.y + rotation[1], object.rotation.z + rotation[2], object.rotation.order);
      object.scale.add(scale);
      object.updateMatrixWorld(true);
    }
    this.#recordTransforms(before);
  }

  resetTransform() {
    const objects = this.#selectionRoots();
    if (!objects.length) return;
    const before = this.#snapshotTransforms(objects);
    for (const object of objects) {
      object.position.set(0, 0, 0);
      object.rotation.set(0, 0, 0);
      object.scale.set(1, 1, 1);
      object.updateMatrixWorld(true);
    }
    this.#recordTransforms(before);
  }

  setGizmo(patch) {
    const gizmo = { ...this.state.gizmo, ...patch };
    this.gizmo.setMode(gizmo.mode);
    this.gizmo.setSpace(gizmo.space);
    this.multi.setSpace(gizmo.space);
    this.#set({ gizmo });
  }

  #setupGizmo() {
    let snapshot = null;
    this.gizmo.addEventListener('dragging-changed', event => {
      this.controls.enabled = !event.value && !this.state.panMode;
      const { mode, locks } = this.state.gizmo;
      if (event.value) {
        if (this.multi.objects.length > 1) this.multi.begin(mode, locks);
        else {
          const object = this.sceneStore.getSelection();
          snapshot = object && this.#snapshotTransforms([object])[0];
        }
      } else if (this.multi.before) {
        const command = this.multi.finish();
        if (command) { this.history.execute(command); this.#afterEdit(); }
      } else if (snapshot) {
        const before = snapshot;
        snapshot = null;
        this.#recordTransforms([before]);
      }
    });
    this.gizmo.addEventListener('objectChange', () => {
      if (this.multi.before) this.multi.update();
      else if (snapshot) {
        const { mode, locks } = this.state.gizmo;
        const key = mode === 'translate' ? 'position' : mode === 'rotate' ? 'rotation' : 'scale';
        for (const axis of ['x', 'y', 'z']) if (locks[axis]) snapshot.object[key][axis] = snapshot[key][axis];
        snapshot.object.updateMatrixWorld(true);
      }
      this.#placeLights();
      this.#publishSelection();
    });
  }

  undo() { return this.#historyStep('undo'); }
  redo() { return this.#historyStep('redo'); }

  #historyStep(action) {
    const command = action === 'undo' ? this.history.undo() : this.history.redo();
    if (command) {
      for (const id of [...this.selectedIds]) if (!this.getObject(id)) this.selectedIds.delete(id);
      this.#afterEdit({ tree: true, stats: true });
      this.#attachGizmo();
    }
    return { changed: Boolean(command), canUndo: this.history.canUndo(), canRedo: this.history.canRedo() };
  }

  // ───────────────────────── materials ─────────────────────────
  #materialSlots(object = this.sceneStore.getSelection()) {
    return getEditableMaterialSlots(object, this.workspace.originalMaterials);
  }

  #currentMaterial() { return this.#materialSlots()[this.materialSlot] || null; }

  #syncMaterial() {
    const object = this.sceneStore.getSelection();
    const slots = this.#materialSlots(object);
    this.materialSlot = Math.min(this.materialSlot, Math.max(0, slots.length - 1));
    const material = slots[this.materialSlot];
    this.#set({
      material: material ? {
        objectName: formatName(object),
        slots: slots.map((m, i) => m.name || 'Material ' + (i + 1)),
        slot: this.materialSlot,
        color: material.color ? '#' + material.color.getHexString() : null,
        metalness: material.metalness ?? 0,
        roughness: material.roughness ?? 1,
        opacity: material.opacity ?? 1,
        textures: TEXTURE_CHANNELS.map(([property, label]) => ({ property, label, set: Boolean(material[property]) })),
      } : null,
    });
  }

  selectMaterialSlot(index) {
    this.materialSlot = index;
    this.#syncMaterial();
  }

  /** Select the first mesh when the material panel opens with nothing usable selected. */
  ensureMaterialSelection() {
    if (this.sceneStore.getSelection()?.isMesh || !this.model) return;
    let mesh = null;
    this.model.traverse(object => { if (!mesh && object.isMesh && object.material) mesh = object; });
    if (mesh) this.#select(mesh);
  }

  #materialPatch(key, value) {
    if (key === 'color' || key === 'emissive') return { [key]: new THREE.Color(value) };
    if (key === 'opacity') return { opacity: Number(value), transparent: Number(value) < 1, depthWrite: Number(value) >= 1 };
    return { [key]: value };
  }

  #applyMaterialValues(material, values) {
    for (const [key, value] of Object.entries(values)) {
      if (material[key]?.copy && value && typeof value === 'object') material[key].copy(value);
      else material[key] = value;
    }
    material.needsUpdate = true;
  }

  previewMaterial(key, value) {
    const material = this.#currentMaterial();
    if (!material) return;
    const patch = this.#materialPatch(key, value);
    if (this.materialStart?.material !== material || this.materialStart.key !== key) {
      const values = {};
      for (const name of Object.keys(patch)) values[name] = material[name]?.clone ? material[name].clone() : material[name];
      this.materialStart = { material, key, values };
    }
    this.#applyMaterialValues(material, patch);
    this.#syncMaterial();
  }

  commitMaterial(key, value) {
    const material = this.#currentMaterial();
    if (!material) return;
    if (this.materialStart?.material === material) this.#applyMaterialValues(material, this.materialStart.values);
    this.materialStart = null;
    this.history.execute(new SetMaterialPropertiesCommand(material, this.#materialPatch(key, value)));
    this.markDirty();
    this.#syncMaterial();
  }

  setTexture(property, file) {
    const material = this.#currentMaterial();
    const channel = TEXTURE_CHANNELS.find(([name]) => name === property);
    if (!material || !channel) return;
    const url = URL.createObjectURL(file);
    new THREE.TextureLoader().load(url, texture => {
      URL.revokeObjectURL(url);
      // The model may have been replaced while the image decoded.
      let owned = false;
      this.model?.traverse(object => { if ([].concat(object.material).includes(material)) owned = true; });
      if (!owned) return texture.dispose();
      if (channel[2]) texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      this.history.execute(new SetMaterialPropertiesCommand(material, { [property]: texture }));
      this.markDirty();
      this.#updateStats();
      this.#syncMaterial();
    }, undefined, () => {
      URL.revokeObjectURL(url);
      toast.error('Could not load that texture image.');
    });
  }

  clearTexture(property) {
    const material = this.#currentMaterial();
    if (!material?.[property]) return;
    this.history.execute(new SetMaterialPropertiesCommand(material, { [property]: null }));
    this.markDirty();
    this.#updateStats();
    this.#syncMaterial();
  }

  setObjectMaterial(id, index, values) {
    const object = this.#editable(id);
    const material = this.#materialSlots(object)[index];
    if (!material) throw new Error('The requested material slot does not exist.');
    if (!values || typeof values !== 'object' || !Object.keys(values).length) throw new TypeError('At least one material property is required.');
    const properties = {};
    for (const [key, value] of Object.entries(values)) {
      if (key === 'color' || key === 'emissive') {
        if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value) || !material[key]?.isColor) throw new TypeError(key + ' must be a #rrggbb color supported by this material.');
        properties[key] = new THREE.Color(value);
      } else if (['metalness', 'roughness', 'opacity'].includes(key)) {
        if (!Number.isFinite(value) || value < 0 || value > 1 || !Number.isFinite(material[key])) throw new TypeError(key + ' must be 0 to 1 and supported by this material.');
        properties[key] = value;
      } else if (key === 'transparent') {
        if (typeof value !== 'boolean') throw new TypeError('transparent must be a boolean.');
        properties[key] = value;
      } else throw new TypeError('Unsupported material property: ' + key);
    }
    this.history.execute(new SetMaterialPropertiesCommand(material, properties));
    let sharedUsers = 0;
    this.model.traverse(node => { if ([].concat(node.material).includes(material)) sharedUsers++; });
    this.markDirty();
    this.#syncMaterial();
    return {
      objectId: id, materialIndex: index, name: material.name || 'Unnamed material', sharedUsers,
      properties: Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, v?.isColor ? '#' + v.getHexString() : v])),
    };
  }

  setMorph(targetIndex, value) {
    const target = this.state.inspection?.morphTargets[targetIndex];
    if (!target) return;
    target.mesh.morphTargetInfluences[target.index] = value;
    const morphTargets = this.state.inspection.morphTargets.map((item, i) => (i === targetIndex ? { ...item, influence: value } : item));
    this.#set({ inspection: { ...this.state.inspection, morphTargets } });
    this.markDirty();
  }

  // ───────────────────────── animation ─────────────────────────
  #syncAnimation() {
    const playback = this.playback;
    this.#set({
      animation: {
        clips: this.animations.map((clip, i) => ({ name: clip.name || 'Animation ' + (i + 1), duration: clip.duration, authored: Boolean(clip.userData?.glbViewerAuthored) })),
        index: playback?.selectedIndex ?? -1,
        playing: Boolean(playback?.isPlaying),
        loop: playback?.loop ?? 'repeat',
        speed: playback?.speed ?? 1,
        posable: this.posable.length > 0,
        keyframeUndo: this.authoredHistory.length > 0,
        keyframeRedo: this.authoredFuture.length > 0,
      },
    });
    this.#syncTime();
  }

  #syncTime() {
    this.time.set({ time: this.playback?.time ?? 0, duration: this.playback?.duration ?? 0 });
  }

  #requirePlayback() {
    if (!this.playback) throw new Error('The current model has no animation clips.');
    return this.playback;
  }

  /** `clip` is an index or a clip name. */
  selectClip(clip) {
    const playback = this.#requirePlayback();
    const index = typeof clip === 'string' ? this.animations.findIndex(a => a.name === clip) : clip;
    if (index !== playback.selectedIndex) playback.select(index);
    this.#syncAnimation();
  }

  play() { this.#requirePlayback().play(); this.#syncAnimation(); }
  pause() { this.#requirePlayback().pause(); this.#syncAnimation(); }
  togglePlay() { if (this.playback) this.playback.isPlaying ? this.pause() : this.play(); }
  stop() { this.#requirePlayback().stop(); this.#syncAnimation(); }
  seek(seconds) {
    const playback = this.#requirePlayback();
    const wasPlaying = playback.isPlaying;
    playback.seek(seconds);
    this.boundsHelper?.update();
    if (wasPlaying) this.#syncAnimation();
    else this.#syncTime();
  }
  setLoop(mode) { this.#requirePlayback().setLoop(mode); this.#syncAnimation(); }
  setSpeed(speed) { this.#requirePlayback().setSpeed(speed); this.#syncAnimation(); }

  /** Return authored keyframe times for the currently selected scene object. */
  getKeyframes() {
    const object = this.sceneStore.getSelection();
    if (!object) return [];
    return (this.authoredKeyframes.get(object.uuid) || []).map(key => key.time).sort((a, b) => a - b);
  }

  /** Record or replace a transform keyframe for the selected scene object. */
  recordKeyframe(seconds = this.playback?.time ?? 0) {
    const object = this.sceneStore.getSelection();
    if (!object) throw new Error('Select a scene object before recording a keyframe.');
    const time = Number(seconds);
    if (!Number.isFinite(time) || time < 0) throw new RangeError('Keyframe time must be a finite, non-negative number.');
    const frameTime = Math.round(time * 30) / 30;
    if (!Number.isFinite(frameTime)) throw new RangeError('Keyframe time is outside the supported range.');
    const before = (this.authoredKeyframes.get(object.uuid) || []).map(key => structuredClone(key));
    const after = before.slice();
    const key = {
      time: frameTime,
      position: object.position.toArray(),
      quaternion: object.quaternion.toArray(),
      scale: object.scale.toArray(),
    };
    const existing = after.findIndex(item => Math.abs(item.time - frameTime) < 1 / 60);
    if (existing >= 0) after[existing] = key;
    else after.push(key);
    after.sort((a, b) => a.time - b.time);
    this.#pushAuthoredHistory({ uuid: object.uuid, before, after: structuredClone(after) });
    this.#setAuthoredKeyframes(object.uuid, after);
    return this.getKeyframes();
  }

  /** Remove the selected object's keyframe at the current playhead. */
  deleteKeyframe(seconds = this.playback?.time ?? 0) {
    const object = this.sceneStore.getSelection();
    if (!object) return false;
    const before = (this.authoredKeyframes.get(object.uuid) || []).map(key => structuredClone(key));
    const time = Number(seconds);
    if (!Number.isFinite(time) || time < 0) throw new RangeError('Keyframe time must be a finite, non-negative number.');
    const frameTime = Math.round(time * 30) / 30;
    if (!Number.isFinite(frameTime)) throw new RangeError('Keyframe time is outside the supported range.');
    const after = before.filter(item => Math.abs(item.time - frameTime) >= 1 / 60);
    if (after.length === before.length) return false;
    this.#pushAuthoredHistory({ uuid: object.uuid, before, after });
    this.#setAuthoredKeyframes(object.uuid, after);
    return true;
  }

  #pushAuthoredHistory(entry) {
    this.authoredHistory.push(entry);
    if (this.authoredHistory.length > 100) this.authoredHistory.shift();
    this.authoredFuture = [];
  }

  #setAuthoredKeyframes(uuid, keys) {
    if (keys.length) this.authoredKeyframes.set(uuid, keys);
    else this.authoredKeyframes.delete(uuid);
    this.#rebuildAuthoredClip();
    this.markDirty();
  }

  undoKeyframe() {
    const entry = this.authoredHistory.pop();
    if (!entry) return false;
    this.authoredFuture.push(entry);
    this.#setAuthoredKeyframes(entry.uuid, structuredClone(entry.before));
    return true;
  }

  redoKeyframe() {
    const entry = this.authoredFuture.pop();
    if (!entry) return false;
    this.authoredHistory.push(entry);
    this.#setAuthoredKeyframes(entry.uuid, structuredClone(entry.after));
    return true;
  }

  #rebuildAuthoredClip() {
    // Keep keyframe data while an object is temporarily removed so scene undo can
    // restore its authored tracks. Only live scene objects belong in the clip.
    const liveEntries = [...this.authoredKeyframes].filter(([uuid]) => this.sceneStore.getObject(uuid));
    const clip = createAuthoredAnimationClip(THREE, liveEntries);
    const oldIndex = this.authoredClipIndex;
    const oldClip = oldIndex == null ? null : this.animations[oldIndex];
    const previous = this.playback && {
      index: this.playback.selectedIndex, time: this.playback.time,
      speed: this.playback.speed, loop: this.playback.loop,
    };
    this.mixer?.stopAllAction();
    if (oldClip) this.mixer?.uncacheClip(oldClip);
    if (!clip) {
      if (oldIndex != null) this.animations.splice(oldIndex, 1);
      this.authoredClipIndex = null;
    } else if (oldIndex == null) {
      this.authoredClipIndex = this.animations.length;
      this.animations.push(clip);
    } else {
      this.animations[oldIndex] = clip;
    }
    if (this.playback) this.playback.dispose();
    this.playback = this.animations.length ? new AnimationPlayback({ mixer: this.mixer, clips: this.animations }) : null;
    if (this.playback && previous) {
      const index = oldIndex == null
        ? this.authoredClipIndex
        : oldIndex != null && previous.index === oldIndex && this.authoredClipIndex == null
          ? Math.max(0, oldIndex - 1)
          : Math.min(previous.index, this.animations.length - 1);
      this.playback.select(index);
      this.playback.setSpeed(previous.speed);
      this.playback.setLoop(previous.loop);
      this.playback.seek(Math.min(previous.time, this.playback.duration));
    }
    if (this.model) {
      this.animatedNodes = indexAnimatedNodes(this.model, this.animations);
      this.posable = posableMeshes(this.model, this.animatedNodes);
      this.#set({ tree: this.#buildTree() });
    }
    this.#syncAnimation();
  }

  animationStatus() {
    const playback = this.#requirePlayback();
    return {
      clipIndex: playback.selectedIndex, clipName: this.animations[playback.selectedIndex]?.name || null,
      duration: playback.duration, time: playback.time, isPlaying: playback.isPlaying,
      speed: playback.speed, loop: playback.loop,
    };
  }

  // ───────────────────────── camera ─────────────────────────
  /** Fit the object in view from the current direction, or from [azimuth, elevation]. */
  frame(object = this.sceneStore.getSelection() || this.model, { angles = null } = {}) {
    if (!object) return false;
    object.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return false;
    this.stopOrbit();
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = sphere.radius || 0.01;
    const vertical = THREE.MathUtils.degToRad(this.perspective.fov);
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * this.perspective.aspect);
    const distance = (radius / Math.sin(Math.min(vertical, horizontal) / 2)) * 1.05;
    const direction = angles
      ? new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - angles[1]), THREE.MathUtils.degToRad(angles[0]))
      : this.camera.position.clone().sub(this.controls.target).normalize();
    if (direction.lengthSq() < 1e-8) direction.set(0, 0, 1);
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(direction, distance);
    this.clipLimits = { near: Math.max(radius / 500, 0.0001), far: Math.max(distance * 100, 100) };
    Object.assign(this.perspective, this.clipLimits);
    this.perspective.updateProjectionMatrix();
    this.viewHeight = 2.15 * radius / Math.min(1, this.perspective.aspect);
    this.orthographic.zoom = 1;
    this.#syncFrustum();
    this.controls.update();
    this.#resetZoomBaseline();
    return true;
  }

  frameById(id) {
    const object = id ? this.#editable(id) : this.model;
    if (!object) throw new Error('No model is loaded.');
    return this.frame(object);
  }

  setView(name) {
    const angles = VIEW_ANGLES[name];
    if (!angles) throw new TypeError('Unknown view: ' + name);
    return this.frame(this.model, { angles });
  }

  resetView() { return this.frame(this.model, { angles: DEFAULT_ANGLES }); }

  getOrbit() {
    const spherical = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    return {
      azimuth: Number(THREE.MathUtils.radToDeg(spherical.theta).toFixed(2)),
      elevation: Number((90 - THREE.MathUtils.radToDeg(spherical.phi)).toFixed(2)),
      zoom: this.state.zoom,
      projection: this.state.projection,
    };
  }

  /** Point the camera at the current target from azimuth/elevation degrees. */
  orbitTo({ azimuth, elevation, zoom } = {}) {
    if (!this.model) throw new Error('No model is loaded.');
    this.stopOrbit();
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    if (azimuth !== undefined) spherical.theta = THREE.MathUtils.degToRad(azimuth);
    if (elevation !== undefined) spherical.phi = THREE.MathUtils.degToRad(90 - Math.max(-89.9, Math.min(89.9, elevation)));
    this.camera.position.copy(this.controls.target).add(offset.setFromSpherical(spherical));
    this.controls.update();
    if (zoom !== undefined) this.setZoom(zoom);
    return this.getOrbit();
  }

  #resetZoomBaseline() {
    this.baseDistance = Math.max(this.camera.position.distanceTo(this.controls.target), 1e-4);
    this.#set({ zoom: 100 });
  }

  #syncZoom() {
    const raw = this.camera === this.orthographic
      ? this.orthographic.zoom * 100
      : (this.baseDistance / this.camera.position.distanceTo(this.controls.target)) * 100;
    const zoom = Number(raw.toPrecision(4));
    if (Number.isFinite(zoom) && zoom !== this.state.zoom) this.#set({ zoom });
  }

  /** Clip planes follow the camera in, so a deep zoom is not sliced open by the near plane. */
  #syncClip() {
    const distance = this.camera.position.distanceTo(this.controls.target);
    const near = Math.min(this.clipLimits.near, distance / 100);
    const far = Math.max(this.clipLimits.far, distance * 10);
    if (near === this.perspective.near && far === this.perspective.far) return;
    Object.assign(this.perspective, { near, far });
    this.perspective.updateProjectionMatrix();
  }

  setZoom(percent) {
    const zoom = Number(percent);
    if (!Number.isFinite(zoom) || zoom <= 0) throw new TypeError('Zoom must be a positive number.');
    if (this.camera === this.orthographic) {
      this.orthographic.zoom = zoom / 100;
      this.orthographic.updateProjectionMatrix();
    } else {
      const offset = this.camera.position.clone().sub(this.controls.target);
      this.camera.position.copy(this.controls.target).add(offset.setLength(Math.max(this.baseDistance / (zoom / 100), MIN_ORBIT_DISTANCE)));
    }
    this.controls.update();
    this.#syncZoom();
    this.#syncClip();
  }

  stepZoom(direction) { this.setZoom(nextZoomPercent(this.state.zoom, direction)); }

  /** Wheel zoom toward whatever is under the cursor; `factor` below 1 moves closer. */
  #zoomAt(event, factor) {
    const last = this.wheelPivot;
    // Zooming about a point keeps it under the cursor, so a steady spin reuses one raycast
    const reuse = last && event.timeStamp - last.time < 600 && Math.abs(event.clientX - last.x) < 3
      && Math.abs(event.clientY - last.y) < 3 && last.quaternion.angleTo(this.camera.quaternion) < 1e-4;
    let point = reuse ? last.point : null;
    if (!point) {
      point = this.#raycast(event, [this.model], true)[0]?.point;
      // Over empty space: the spot on the cursor ray level with the orbit point
      if (!point) point = this.raycaster.ray.at(this.camera.position.distanceTo(this.controls.target), new THREE.Vector3());
    }
    this.wheelPivot = { point, x: event.clientX, y: event.clientY, time: event.timeStamp, quaternion: this.camera.quaternion.clone() };

    if (this.camera === this.orthographic) {
      const forward = this.camera.getWorldDirection(new THREE.Vector3());
      const shift = point.clone().sub(this.camera.position);
      shift.addScaledVector(forward, -shift.dot(forward)).multiplyScalar(1 - factor);
      this.camera.position.add(shift);
      this.controls.target.add(shift);
      this.orthographic.zoom /= factor;
      this.orthographic.updateProjectionMatrix();
    } else {
      zoomAbout(this.camera.position, this.controls.target, point, factor);
    }
    this.controls.update();
    this.#syncZoom();
    this.#syncClip();
  }

  setProjection(projection) {
    const orthographic = projection === 'orthographic';
    if (orthographic === (this.camera === this.orthographic)) return;
    this.#syncZoom();
    const previous = this.camera;
    const next = orthographic ? this.orthographic : this.perspective;
    const zoom = this.state.zoom;
    const half = Math.tan(THREE.MathUtils.degToRad(this.perspective.fov) / 2);
    next.position.copy(previous.position);
    next.quaternion.copy(previous.quaternion);
    if (orthographic) {
      this.viewHeight = 2 * this.baseDistance * half;
      next.zoom = zoom / 100;
      this.#syncFrustum();
    } else {
      this.baseDistance = this.viewHeight / (2 * half);
      const offset = previous.position.clone().sub(this.controls.target);
      next.position.copy(this.controls.target).add(offset.setLength(this.baseDistance / (zoom / 100)));
    }
    this.camera = this.controls.object = this.workspace.camera = this.gizmo.camera = this.orbitPreview.camera = next;
    this.viewport.camera = next;
    this.controls.update();
    this.#set({ projection });
  }

  #syncOrbit() {
    this.#set({ orbit: { active: this.orbitPreview.active, paused: this.orbitPreview.paused, speed: this.orbitPreview.speed } });
  }

  startOrbit() { if (this.orbitPreview.start()) this.#syncOrbit(); }
  stopOrbit() { if (this.orbitPreview.active) { this.orbitPreview.stop(); this.#syncOrbit(); } }
  toggleOrbitPause() {
    if (!this.orbitPreview.active) return;
    if (this.orbitPreview.paused) this.orbitPreview.resume(); else this.orbitPreview.pause();
    this.#syncOrbit();
  }
  setOrbitSpeed(speed) { this.orbitPreview.setSpeed(speed); this.#syncOrbit(); }

  setPanMode(enabled) {
    this.controls.enabled = !enabled;
    this.#set({ panMode: enabled });
  }

  resetModelPosition() {
    if (!this.model || this.model.position.equals(this.home)) return;
    const before = this.#snapshotTransforms([this.model]);
    this.model.position.copy(this.home);
    this.model.updateMatrixWorld(true);
    this.#recordTransforms(before);
  }

  // ───────────────────────── pointer ─────────────────────────
  #raycast(event, objects, recursive) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1), this.camera);
    return this.raycaster.intersectObjects(objects, recursive).filter(hit => hit.object.isMesh && isShown(hit.object) && !hit.object.userData?.editorHelper);
  }

  #setupInteraction() {
    this.viewport = new ViewportInteraction({
      element: this.renderer.domElement, camera: this.camera, raycaster: this.raycaster,
      scene: { children: [] },
      onSelect: (_object, hits, event) => this.#clickSelect(hits, event),
    });
    this.viewport.scene.children = this.scene.children;

    // Capture phase runs before OrbitControls' own wheel handler, which only zooms toward the orbit point
    this.renderer.domElement.addEventListener('wheel', event => {
      if (!this.model || !this.controls.enabled) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const pixels = event.deltaY * [1, 16, 100][event.deltaMode];
      this.controls.dispatchEvent({ type: 'start' });
      this.#zoomAt(event, Math.exp(pixels * (event.ctrlKey ? 0.01 : 0.0015)));
      this.controls.dispatchEvent({ type: 'end' });
    }, { capture: true, passive: false });

    let hoverAt = 0;
    this.renderer.domElement.addEventListener('pointermove', event => {
      if (event.buttons || event.timeStamp - hoverAt < 80) return;
      hoverAt = event.timeStamp;
      const grab = this.state.dragPose && !this.state.panMode && this.posable.length && !this.gizmo.axis
        && this.#raycast(event, this.posable, false).length;
      this.renderer.domElement.style.cursor = grab ? 'grab' : '';
    });
  }

  #clickSelect(hits, event) {
    if (this.state.panMode || !this.model || this.gizmo.axis) return;
    const additive = event.ctrlKey || event.metaKey || event.shiftKey;
    const hit = hits.find(h => h.object.isMesh && isShown(h.object) && !h.object.userData?.editorHelper && this.model.getObjectById(h.object.id));
    if (!hit) {
      if (!additive) this.#select(null);
      return;
    }
    let target = hit.object;
    while (target !== this.model && target.parent && target.parent !== this.model) target = target.parent;
    this.#select(target, additive);
  }

  #pointerDown(event) {
    if (event.button !== 0 || !this.model || this.gizmo.axis) return;
    const element = this.renderer.domElement;
    const start = { x: event.clientX, y: event.clientY };
    let onMove, onEnd;

    if (this.state.panMode) {
      const before = this.#snapshotTransforms([this.model]);
      let { x, y } = start;
      onMove = move => {
        this.#panModel(move.clientX - x, move.clientY - y);
        x = move.clientX;
        y = move.clientY;
      };
      onEnd = () => this.#recordTransforms(before);
    } else {
      if (!this.state.dragPose || !this.posable.length) return;
      const hit = this.#raycast(event, [this.model], true)[0];
      if (!hit || !this.posable.includes(hit.object)) return;
      const previous = { index: this.playback.selectedIndex, time: this.playback.time };
      const drag = beginPoseDrag({
        hit, model: this.model, index: this.animatedNodes, playback: this.playback,
        camera: this.camera, rect: element.getBoundingClientRect(),
      });
      if (!drag) return this.#syncAnimation();
      // Keep OrbitControls and click selection out of this gesture.
      event.stopPropagation();
      this.orbitPreview.pause();
      this.#syncOrbit();
      this.#syncAnimation();
      element.style.cursor = 'grabbing';
      let moved = false;
      onMove = move => {
        moved ||= Math.hypot(move.clientX - start.x, move.clientY - start.y) > 4;
        if (!moved) return;
        drag.move(move.clientX, move.clientY);
        this.#syncTime();
      };
      onEnd = end => {
        element.style.cursor = 'grab';
        if (moved) return;
        // A click, not a drag: keep the pose and select the part.
        this.playback.select(previous.index);
        this.playback.seek(previous.time);
        this.#syncAnimation();
        this.#clickSelect([hit], end);
      };
    }

    const move = e => { if (e.pointerId === event.pointerId) onMove(e); };
    const end = e => {
      if (e.pointerId !== event.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      onEnd(e);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  #panModel(dx, dy) {
    const height = Math.max(this.renderer.domElement.clientHeight, 1);
    const perPixel = this.camera === this.orthographic
      ? this.viewHeight / (height * this.orthographic.zoom)
      : (2 * this.camera.position.distanceTo(this.controls.target) * Math.tan(THREE.MathUtils.degToRad(this.perspective.fov) / 2)) / height;
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.model.position.addScaledVector(right, dx * perPixel).addScaledVector(up, -dy * perPixel);
    this.#placeLights();
  }

  // ───────────────────────── inspection & output ─────────────────────────
  #clearHelper(name) {
    const helper = this[name];
    if (!helper) return;
    this.scene.remove(helper);
    helper.geometry?.dispose();
    [].concat(helper.material).forEach(material => material?.dispose());
    this[name] = null;
  }

  #clearHelpers() {
    this.#clearHelper('skeletonHelper');
    this.#clearHelper('boundsHelper');
  }

  toggleHelper(kind) {
    if (!this.model) return;
    const name = kind === 'skeleton' ? 'skeletonHelper' : 'boundsHelper';
    if (this[name]) this.#clearHelper(name);
    else {
      const helper = kind === 'skeleton' ? new THREE.SkeletonHelper(this.model) : new THREE.BoxHelper(this.model, 0x62c6a3);
      helper.userData.editorHelper = true;
      this.scene.add(helper);
      this[name] = helper;
    }
    this.#set({ helpers: { skeleton: Boolean(this.skeletonHelper), bounds: Boolean(this.boundsHelper) } });
  }

  renderDiagnostics() {
    const frame = this.performance.snapshot().frame;
    const { calls = 0, triangles = 0 } = this.renderer.info.render;
    const { geometries = 0, textures = 0 } = this.renderer.info.memory;
    return {
      fps: frame.fpsFromAverageFrameTime, p95: frame.p95FrameMs, calls, triangles, geometries, textures,
      context: this.context.lost ? 'lost' : 'available',
    };
  }

  downloadDiagnostics() {
    const gl = this.renderer.getContext();
    const navigation = performance.getEntriesByType('navigation')[0];
    const diagnostics = {
      ...this.performance.snapshot(),
      startup: {
        domInteractiveMs: navigation?.domInteractive ?? null,
        domContentLoadedMs: navigation?.domContentLoadedEventEnd ?? null,
        loadEventMs: navigation?.loadEventEnd ?? null,
        firstContentfulPaintMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
      },
      adaptiveQuality: this.quality,
      rendererPixelRatio: this.renderer.getPixelRatio(),
      hardwareAvailability: { nativeRelay: this.hardware.status, browserWebGL: this.capabilities.status },
      memoryMeasurementNotes: 'renderer.info.memory reports live GPU resource counts, not process RAM or VRAM bytes.',
      runtime: {
        userAgent: navigator.userAgent,
        devicePixelRatio: window.devicePixelRatio || 1,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
        maxRenderbufferSize: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
        extensions: gl.getSupportedExtensions() || [],
      },
      renderer: { ...this.renderer.info.render, memory: { ...this.renderer.info.memory }, programs: this.renderer.info.programs?.length ?? null },
    };
    download(new Blob([JSON.stringify(diagnostics, null, 2)], { type: 'application/json' }), 'glb-viewer-diagnostics.json');
  }

  async validate() {
    const source = this.validation;
    if (!source) throw new Error('Validation is available for GLB and glTF models.');
    const { validateGltfAsset, inspectCompressionCompatibility, configureValidator } = await import('../core/GltfValidation.js');
    configureValidator(validatorUrl);
    const compatibility = inspectCompressionCompatibility(this.validationDocument).summary;
    const bytes = new Uint8Array(await source.getBytes());
    const report = await validateGltfAsset(bytes, { uri: source.name, format: source.format, externalResourceFunction: source.externalResourceFunction });
    return { compatibility, report, name: source.name };
  }

  #baseName() {
    return (this.state.model?.name || 'model').replace(/\.(glb|gltf|obj|stl)$/i, '');
  }

  /** Export a copy through the browser's download flow. */
  async exportModel(format, compression = 'none') {
    if (!this.model) throw new Error('Open a model before exporting.');
    if (!['glb', 'obj', 'stl'].includes(format)) throw new TypeError('Unknown export format.');
    if (!['none', 'meshopt'].includes(compression)) throw new TypeError('compression must be none or meshopt.');
    if (this.exporting) throw new Error('An export is already in progress.');
    this.exporting = true;
    const revision = this.revision;
    const shading = this.workspace.mode;
    const posed = this.playback && { index: this.playback.selectedIndex, time: this.playback.time, playing: this.playback.isPlaying };
    try {
      // Export source materials and the rest pose, not viewport-only state.
      if (shading !== 'material') { this.workspace.restoreMaterials(this.model); this.workspace.mode = 'material'; }
      this.mixer.stopAllAction();
      this.model.updateWorldMatrix(true, true);
      let blob, name, compressionStats = null;
      if (format === 'glb') {
        const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
        let result = await new GLTFExporter().parseAsync(this.model, { binary: true, onlyVisible: false, animations: this.animations });
        if (compression === 'meshopt') {
          // Compress after parseAsync: r170 does not await async afterParse hooks.
          const { compressMeshoptGlb } = await import('../core/MeshoptCompression.js');
          const compressed = await compressMeshoptGlb(result);
          result = compressed.buffer;
          compressionStats = compressed.stats;
        }
        blob = new Blob([result], { type: 'model/gltf-binary' });
        name = this.#baseName() + (compression === 'meshopt' ? '-edited-meshopt.glb' : '-edited.glb');
      } else if (format === 'obj') {
        const { OBJExporter } = await import('three/addons/exporters/OBJExporter.js');
        blob = new Blob([new OBJExporter().parse(this.model)], { type: 'text/plain' });
        name = this.#baseName() + '-edited.obj';
      } else {
        const { STLExporter } = await import('three/addons/exporters/STLExporter.js');
        blob = new Blob([new STLExporter().parse(this.model, { binary: true })], { type: 'model/stl' });
        name = this.#baseName() + '-edited.stl';
      }
      download(blob, name);
      if (format === 'glb' && this.revision === revision) { this.#set({ dirty: false }); this.#syncTitle(); }
      return { downloadTriggered: true, filename: name, bytes: blob.size, compression: format === 'glb' ? compression : undefined, compressionStats };
    } finally {
      if (posed) {
        this.playback.select(posed.index);
        this.playback.seek(posed.time);
        if (posed.playing) this.playback.play();
        this.#syncAnimation();
      }
      if (shading !== 'material') this.workspace.setShading(shading);
      this.exporting = false;
    }
  }

  async screenshot(target = 'file') {
    this.renderer.render(this.scene, this.camera);
    const blob = await new Promise(resolve => this.renderer.domElement.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The viewport is not ready for a screenshot.');
    if (target === 'clipboard') await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    else download(blob, this.#baseName() + '-' + Date.now() + '.png');
  }

  /** Bounded JPEG of the viewport for the MCP bridge. */
  captureJpeg() {
    if (!this.model) throw new Error('No model is loaded.');
    this.#resize();
    const source = this.renderer.domElement;
    if (!source.width || !source.height) throw new Error('The viewport is not ready for a screenshot.');
    const scale = Math.min(1, 1280 / source.width, 720 / source.height);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    for (const reduction of [1, 0.85, 0.7, 0.55]) {
      canvas.width = Math.max(1, Math.round(source.width * scale * reduction));
      canvas.height = Math.max(1, Math.round(source.height * scale * reduction));
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.72, 0.6, 0.5]) {
        const url = canvas.toDataURL('image/jpeg', quality);
        if (url.length <= 2_800_000) {
          return { mimeType: 'image/jpeg', data: url.slice(url.indexOf(',') + 1), width: canvas.width, height: canvas.height };
        }
      }
    }
    throw new Error('The screenshot could not be compressed below the transfer limit.');
  }
}
