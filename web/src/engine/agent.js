// Executes MCP tool calls inside the viewer page. Commands arrive over the
// launcher's authenticated loopback bridge (long polling, so hidden tabs are not
// delayed by timer throttling). Anything that changes model data, replaces
// unsaved work or writes a file asks the user first.
import * as THREE from 'three';
import { APPROVALS } from './approvals.js';
import { FACTORY_LIGHTING } from './lighting.js';
import { flushSettings, LAUNCHED, launcherFetch } from './settings.js';
import { formatName } from './viewer.js';

const APPROVAL_TIMEOUT_MS = 240_000;

// MCP argument name <-> viewer lighting key.
const LIGHTING_NAMES = [
  ['preset', 'preset'], ['exposure', 'exposure'], ['key_distance', 'keyDistance'], ['ambient', 'ambient'],
  ['key', 'key'], ['fill', 'fill'], ['azimuth_deg', 'azimuth'], ['elevation_deg', 'elevation'],
  ['key_color', 'keyColor'], ['fill_color', 'fillColor'], ['rim', 'rim'],
  ['shadow_strength', 'shadowStrength'], ['ground_shadow', 'groundShadow'],
];

const toToolLighting = lighting => lighting && Object.fromEntries(LIGHTING_NAMES.map(([tool, key]) => [tool, lighting[key]]));

const vector = value => (value === undefined ? undefined : [value.x, value.y, value.z]);

function materialInfo(material) {
  return {
    name: material.name || '',
    type: material.type,
    color: material.color?.isColor ? '#' + material.color.getHexString() : null,
    emissive: material.emissive?.isColor ? '#' + material.emissive.getHexString() : null,
    metalness: material.metalness ?? null,
    roughness: material.roughness ?? null,
    opacity: material.opacity ?? null,
    transparent: Boolean(material.transparent),
    textureSlots: Object.keys(material).filter(key => material[key]?.isTexture),
  };
}

/** Ask the person at the viewer; an unanswered request is a refusal. */
async function requireApproval(viewer, request) {
  // Set only by a launcher running in test mode (GLB_VIEWER_TEST_AUTO_APPROVE).
  if (window.__GLB_VIEWER_TEST_AUTO_APPROVE__ === true) return;
  const accepted = await viewer.confirm({ ...request, approval: true, timeoutMs: APPROVAL_TIMEOUT_MS });
  if (!accepted) throw new Error('User denied this action in GLB Viewer.');
}

export function createAgentTools(viewer) {
  const requireModel = () => {
    if (!viewer.model) throw new Error(viewer.state.error || 'No model is loaded.');
    return viewer.model;
  };
  const object = id => {
    requireModel();
    const found = viewer.getObject(id);
    if (!found) throw new Error('Unknown scene object ID. Call list_objects for current IDs.');
    return found;
  };
  const parentId = node => (node.parent && node.parent !== viewer.scene ? node.parent.uuid : null);
  const lightingReport = () => ({
    current: toToolLighting(viewer.state.lighting),
    saved_default: toToolLighting(viewer.state.lightingDefault),
    factory_default: toToolLighting(FACTORY_LIGHTING),
    additional_lights: viewer.state.lights.map(({ type, color, intensity, offset }) => ({ type, color, intensity, position: offset })),
  });
  const seekClip = ({ clip, time_seconds: time, progress }) => {
    requireModel();
    if (clip !== undefined) viewer.selectClip(clip);
    const { duration } = viewer.animationStatus();
    if (progress !== undefined) viewer.seek(progress * duration);
    else if (time !== undefined) viewer.seek(time);
    return viewer.animationStatus();
  };

  return {
    get_viewer_status() {
      let objectCount = 0;
      viewer.model?.traverse(node => { if (!node.userData?.editorHelper) objectCount++; });
      const { model, loading, error, dirty, confirm } = viewer.state;
      return {
        running: true,
        modelLoaded: Boolean(viewer.model),
        fileName: model?.name ?? null,
        filePath: model?.path ?? null,
        loading: loading?.text ?? null,
        error,
        unsavedChanges: dirty,
        objectCount,
        animationCount: viewer.animations.length,
        approvalPending: Boolean(confirm?.approval),
      };
    },
    async open_model({ path }) {
      if (viewer.state.dirty) {
        await requireApproval(viewer, {
          title: 'Allow opening another model?',
          body: 'An agent wants to open a file. Your unsaved edits would be lost.',
          detail: path,
          confirmLabel: 'Discard and open',
          destructive: true,
        });
      }
      await viewer.openPath(path);
      return this.get_model_summary();
    },
    get_model_summary() {
      const model = requireModel();
      const inspection = viewer.state.inspection;
      let objects = 0;
      model.traverse(node => { if (!node.userData?.editorHelper) objects++; });
      return {
        fileName: viewer.state.model.name,
        objects,
        meshes: inspection.meshes,
        vertices: inspection.vertices,
        triangles: inspection.triangles,
        groups: inspection.groups,
        materials: inspection.materials,
        textures: inspection.textures,
        dimensions: inspection.size.toArray().map(value => Number(value.toFixed(4))),
        animations: viewer.animations.length,
        warnings: inspection.warnings,
      };
    },
    list_objects() {
      const items = [];
      requireModel().traverse(node => {
        if (node.userData?.editorHelper) return;
        items.push({ id: node.uuid, name: formatName(node), type: node.type, visible: node.visible, isMesh: Boolean(node.isMesh), parentId: parentId(node) });
      });
      return items;
    },
    get_object({ object_id: id }) {
      const node = object(id);
      const degrees = THREE.MathUtils.radToDeg;
      const { geometry } = node;
      return {
        id: node.uuid,
        name: formatName(node),
        type: node.type,
        visible: node.visible,
        isMesh: Boolean(node.isMesh),
        parentId: parentId(node),
        animated: viewer.animatedNodes.has(node),
        position: node.position.toArray(),
        rotation_deg: [degrees(node.rotation.x), degrees(node.rotation.y), degrees(node.rotation.z)],
        scale: node.scale.toArray(),
        geometry: geometry ? {
          type: geometry.type,
          vertices: geometry.attributes.position?.count || 0,
          indices: geometry.index?.count || 0,
          groups: geometry.groups.length,
        } : null,
        materials: [].concat(node.material || []).map(materialInfo),
      };
    },
    list_materials() {
      const materials = new Map();
      requireModel().traverse(node => {
        if (node.userData?.editorHelper) return;
        for (const material of [].concat(node.material || [])) {
          if (!materials.has(material.uuid)) materials.set(material.uuid, { id: material.uuid, ...materialInfo(material) });
        }
      });
      return [...materials.values()];
    },
    list_animations() {
      requireModel();
      return viewer.animations.map((clip, index) => ({
        index,
        name: clip.name || 'Animation ' + (index + 1),
        duration: Number(clip.duration.toFixed(4)),
        tracks: clip.tracks.length,
        trackNames: clip.tracks.slice(0, 100).map(track => track.name),
      }));
    },
    control_animation({ action, ...args }) {
      requireModel();
      if (args.clip !== undefined) viewer.selectClip(args.clip);
      switch (action) {
        case 'select':
          if (args.clip === undefined) throw new TypeError('clip is required to select.');
          break;
        case 'play': viewer.play(); break;
        case 'pause': viewer.pause(); break;
        case 'stop': viewer.stop(); break;
        case 'seek':
          if (args.time_seconds === undefined && args.progress === undefined) throw new TypeError('seek needs time_seconds or progress.');
          seekClip(args);
          break;
        case 'set_speed':
          if (args.speed === undefined) throw new TypeError('speed is required.');
          viewer.setSpeed(args.speed);
          break;
        case 'set_loop':
          if (args.loop === undefined) throw new TypeError('loop is required.');
          viewer.setLoop(args.loop);
          break;
        default: throw new TypeError('Unsupported animation action.');
      }
      return { action, ...viewer.animationStatus() };
    },
    capture_screenshot() {
      return viewer.captureJpeg();
    },
    capture_animation_frame(args) {
      const animation = seekClip(args);
      return { ...viewer.captureJpeg(), caption: `Clip "${animation.clipName}" at ${animation.time.toFixed(3)} s of ${animation.duration.toFixed(3)} s.` };
    },
    set_camera({ preset, azimuth_deg: azimuth, elevation_deg: elevation, zoom_percent: zoom }) {
      requireModel();
      if (preset !== undefined) viewer.setView(preset);
      return viewer.orbitTo({ azimuth, elevation, zoom });
    },
    fit_view({ object_id: id }) {
      requireModel();
      if (id !== undefined) object(id);
      if (!viewer.frameById(id)) throw new Error('That object has no visible geometry to fit.');
      return viewer.getOrbit();
    },
    set_shading_mode({ mode }) {
      requireModel();
      viewer.setShading(mode);
      return { mode };
    },
    get_lighting: lightingReport,
    async set_lighting({ additional_lights: lights, ...args }) {
      const patch = {};
      for (const [tool, key] of LIGHTING_NAMES) if (args[tool] !== undefined) patch[key] = args[tool];
      if (!Object.keys(patch).length && !lights) throw new TypeError('Supply at least one lighting setting.');
      const previous = toToolLighting(viewer.state.lighting);
      if (Object.keys(patch).length) viewer.setLighting(patch);
      if (lights) viewer.replaceLights(lights.map(({ type, color, intensity, position }) => ({ type, color, intensity, offset: position })));
      viewer.notify('An agent changed the lighting.', () => viewer.setLighting(fromToolLighting(previous)));
      // Report success only once it is on disk.
      await flushSettings();
      return { previous, ...lightingReport() };
    },
    async reset_lighting() {
      const before = viewer.resetLighting();
      viewer.notify('An agent reset the lighting.', () => viewer.setLighting(before));
      await flushSettings();
      return { previous: toToolLighting(before), ...lightingReport() };
    },
    async save_lighting_default() {
      const saved = viewer.saveLightingDefault();
      await flushSettings();
      return { saved_default: toToolLighting(saved) };
    },
    select_object({ object_id: id }) {
      const node = object(id);
      viewer.selectById(id);
      return { selectedId: node.uuid, name: formatName(node) };
    },
    set_object_transform({ object_id: id, position, rotation_deg: rotation, scale }) {
      object(id);
      return viewer.setTransform(id, {
        position: vector(position),
        rotation: vector(rotation)?.map(THREE.MathUtils.degToRad),
        scale: vector(scale),
      });
    },
    set_object_visibility({ object_id: id, visible }) { object(id); return viewer.setVisibility(id, visible); },
    rename_object({ object_id: id, name }) { object(id); return viewer.rename(id, name); },
    duplicate_object({ object_id: id }) { object(id); return viewer.duplicate(id); },
    delete_object({ object_id: id }) { object(id); return viewer.delete(id); },
    set_material({ object_id: id, material_index: index = 0, properties }) { object(id); return viewer.setObjectMaterial(id, index, properties); },
    undo() { requireModel(); return viewer.undo(); },
    redo() { requireModel(); return viewer.redo(); },
    async export_glb({ compression = 'none' }) { requireModel(); return viewer.exportModel('glb', compression); },
  };
}

function fromToolLighting(values) {
  return Object.fromEntries(LIGHTING_NAMES.map(([tool, key]) => [key, values[tool]]));
}

// These tools must answer while a model is still loading.
const NO_WAIT = new Set(['get_viewer_status', 'get_lighting', 'open_model']);

export function startAgentBridge(viewer) {
  if (!LAUNCHED) return;
  const tools = createAgentTools(viewer);
  let approvals = Promise.resolve();

  async function run(tool, args) {
    if (!Object.hasOwn(tools, tool)) throw new Error('Unsupported MCP tool: ' + tool);
    if (!NO_WAIT.has(tool)) await viewer.whenIdle();
    if (Object.hasOwn(APPROVALS, tool)) {
      await requireApproval(viewer, {
        title: 'Allow agent action?',
        body: 'An AI agent wants to ' + APPROVALS[tool] + '.',
        detail: Object.keys(args).length ? JSON.stringify(args, null, 2).slice(0, 600) : '',
        confirmLabel: 'Allow',
      });
    }
    return tools[tool](args);
  }

  async function execute({ requestId, payload }) {
    let reply;
    try {
      const { tool, arguments: args = {} } = payload || {};
      let task;
      // One approval prompt at a time, in request order. Everything else runs at once.
      if (Object.hasOwn(APPROVALS, tool)) {
        task = approvals.then(() => run(tool, args));
        approvals = task.catch(() => {});
      } else task = run(tool, args);
      reply = { ok: true, result: await task };
    } catch (error) {
      reply = { ok: false, error: error?.message || 'Agent action failed.' };
    }
    try {
      await launcherFetch('/__agent/result?id=' + encodeURIComponent(requestId), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(reply),
      });
    } catch (error) {
      console.warn('[GLB Viewer] Could not return an agent result:', error);
    }
  }

  (async function poll() {
    for (;;) {
      try {
        const response = await launcherFetch('/__agent/next?wait=10');
        if (response.status === 200) void execute(await response.json());
        else if (response.status !== 204) throw new Error('HTTP ' + response.status);
      } catch {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  })();
}
