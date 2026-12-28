#!/usr/bin/env node
// GLB Viewer MCP server. Uses only Node built-ins; transport is stdio.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PROTOCOL_VERSION = '2025-11-25';
const SESSION_DIR = process.env.GLB_VIEWER_SESSION_DIR ||
  path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'GLBViewer', 'mcp-sessions');
const LAUNCHER = process.env.GLB_VIEWER_EXE || path.join(path.dirname(fileURLToPath(import.meta.url)), 'launcher.exe');
const MODEL_FILE = /\.(glb|gltf|obj|stl)$/i;

// ───────────── tool definitions ─────────────
const object = (properties = {}, required = [], extra = {}) => ({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false, ...extra });
const number = (description, minimum, maximum) => ({ type: 'number', description, ...(minimum === undefined ? {} : { minimum }), ...(maximum === undefined ? {} : { maximum }) });
const text = (description, extra = {}) => ({ type: 'string', description, ...extra });
const oneOf = (values, description) => ({ type: 'string', enum: values, description });
const color = description => text(description, { pattern: '^#[0-9a-fA-F]{6}$' });
const vector = description => ({ ...object({ x: number('X'), y: number('Y'), z: number('Z') }, ['x', 'y', 'z']), description });
const objectId = text('Object ID from list_objects (IDs change when a model is reloaded).');
const clip = { type: ['integer', 'string'], description: 'Clip index or exact clip name from list_animations. Defaults to the selected clip.' };
const clipTime = number('Time in seconds (clamped to the clip).', 0);
const progress = number('Position in the clip from 0 (start) to 1 (end). Overrides time_seconds.', 0, 1);

const lightingProperties = {
  preset: oneOf(['studio', 'soft', 'dramatic', 'neutral'], 'Sets ambient, key, fill, rim, azimuth and elevation; explicit values override it.'),
  exposure: number('Tone mapping exposure.', 0.1, 2.5),
  key_distance: number('Key light distance multiplier.', 0.4, 2.5),
  ambient: number('Ambient light intensity.', 0, 3),
  key: number('Key light intensity.', 0, 5),
  fill: number('Fill light intensity.', 0, 3),
  azimuth_deg: number('Key light direction around the model; 0 is the front, positive is the right.', -180, 180),
  elevation_deg: number('Key light height above the horizon.', 5, 85),
  key_color: color('Key light color as #rrggbb.'),
  fill_color: color('Fill light color as #rrggbb.'),
  rim: number('Rim light intensity.', 0, 3),
  shadow_strength: number('Ground shadow opacity.', 0, 1),
  ground_shadow: { type: 'boolean', description: 'Show the ground shadow.' },
  additional_lights: {
    type: 'array', maxItems: 8, description: 'Replaces all user-added lights. Pass [] to remove them.',
    items: object({
      type: oneOf(['point', 'spot', 'directional'], 'Light type.'),
      color: color('Color as #rrggbb.'),
      intensity: number('Intensity.', 0, 10),
      position: { type: 'array', items: number('Component'), minItems: 3, maxItems: 3, description: '[x, y, z] offset from the model center.' },
    }, ['type']),
  },
};

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const VIEW = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const tool = (name, title, description, inputSchema = object(), annotations = VIEW) => ({ name, title, description, inputSchema, annotations: { title, ...annotations } });

const TOOLS = [
  tool('get_viewer_status', 'Viewer status', 'Is GLB Viewer running, which file is loaded, is it still loading, are there unsaved edits or a pending approval.', object(), READ),
  tool('open_model', 'Open a model file', 'Open a local .glb, .gltf, .obj or .stl by absolute path and return its summary. Starts GLB Viewer if it is not running. Asks the user first only when unsaved edits would be lost.',
    object({ path: text('Absolute path of the model file.') }, ['path'])),
  tool('get_model_summary', 'Model summary', 'Object, mesh, vertex, triangle, material, texture and clip counts plus bounding-box dimensions.', object(), READ),
  tool('list_objects', 'List objects', 'Every object with its ID, name, type, visibility and parent ID.', object(), READ),
  tool('get_object', 'Inspect an object', 'Transform (rotation in degrees), geometry counts, materials and whether animations move it.', object({ object_id: objectId }, ['object_id']), READ),
  tool('list_materials', 'List materials', 'Unique materials with PBR values and which texture slots are filled.', object(), READ),
  tool('list_animations', 'List animation clips', 'Clip index, name, duration and animated tracks.', object(), READ),
  tool('capture_screenshot', 'Screenshot the viewport', 'Return the current viewport as a JPEG.', object(), READ),
  tool('capture_animation_frame', 'Screenshot an animation frame', 'Seek a clip to a time or progress, then return the viewport as a JPEG. The viewer stays paused on that frame.',
    object({ clip, time_seconds: clipTime, progress })),
  tool('control_animation', 'Control animation playback', 'Select a clip, play, pause, stop, seek, or set speed or loop mode. Does not edit the model.',
    object({
      action: oneOf(['select', 'play', 'pause', 'stop', 'seek', 'set_speed', 'set_loop'], 'What to do.'),
      clip, time_seconds: clipTime, progress,
      speed: number('Playback speed.', 0.1, 2),
      loop: oneOf(['repeat', 'once'], 'Loop mode.'),
    }, ['action'])),
  tool('set_camera', 'Move the camera', 'Orbit the camera to a preset view or any azimuth/elevation around the current target, optionally zooming. Returns the resulting camera angles.',
    object({
      preset: oneOf(['front', 'back', 'left', 'right', 'top', 'bottom'], 'Framed preset view, applied first.'),
      azimuth_deg: number('Angle around the model; 0 is the front, 90 the right side.', -360, 360),
      elevation_deg: number('Angle above the horizon; negative looks from below.', -90, 90),
      zoom_percent: number('100 is the framed distance; larger is closer, with no upper limit.', 0.0001),
    })),
  tool('fit_view', 'Fit to view', 'Frame one object, or the whole model, keeping the current camera direction.', object({ object_id: objectId })),
  tool('set_shading_mode', 'Set shading', 'Show materials, wireframe or normals. Does not edit materials.', object({ mode: oneOf(['material', 'wireframe', 'normal'], 'Shading mode.') }, ['mode'])),
  tool('get_lighting', 'Get lighting', 'Current lighting, the saved default, the built-in default and user-added lights.', object(), READ),
  tool('set_lighting', 'Set lighting', 'Change any lighting values. They persist across launches like changes made in the UI; the reply includes the previous values.', object(lightingProperties)),
  tool('reset_lighting', 'Reset lighting', 'Return to the saved default lighting, or the built-in default when none is saved. The reply includes the previous values.'),
  tool('save_lighting_default', 'Save lighting as default', 'Make the current lighting what Reset lighting restores. Writes a settings file, so the user must approve it.'),
  tool('select_object', 'Select an object', 'Highlight an object in the viewer (selection only).', object({ object_id: objectId }, ['object_id'])),
  tool('set_object_transform', 'Transform an object', 'Set position, rotation (degrees) and/or scale. Undoable. Requires user approval.',
    object({ object_id: objectId, position: vector('Local position.'), rotation_deg: vector('Local Euler rotation in degrees.'), scale: vector('Local scale.') }, ['object_id'], { minProperties: 2 })),
  tool('set_object_visibility', 'Show or hide an object', 'Undoable. Requires user approval.', object({ object_id: objectId, visible: { type: 'boolean', description: 'Visible.' } }, ['object_id', 'visible'])),
  tool('rename_object', 'Rename an object', 'Undoable. Requires user approval.', object({ object_id: objectId, name: text('New name.', { minLength: 1, maxLength: 160 }) }, ['object_id', 'name'])),
  tool('duplicate_object', 'Duplicate an object', 'Copy an object and its children (geometry and materials are shared). Undoable. Requires user approval.', object({ object_id: objectId }, ['object_id'])),
  tool('delete_object', 'Delete an object', 'Remove an object and its children. Undoable. Requires user approval.', object({ object_id: objectId }, ['object_id']), { ...VIEW, destructiveHint: true }),
  tool('set_material', 'Edit a material', 'Change a material slot; shared materials affect every mesh using them. Undoable. Requires user approval.',
    object({
      object_id: objectId,
      material_index: { type: 'integer', minimum: 0, description: 'Material slot, default 0.' },
      properties: object({
        color: color('Base color.'), emissive: color('Emissive color.'),
        metalness: number('Metalness.', 0, 1), roughness: number('Roughness.', 0, 1), opacity: number('Opacity.', 0, 1),
        transparent: { type: 'boolean' },
      }, [], { minProperties: 1 }),
    }, ['object_id', 'properties'])),
  tool('undo', 'Undo', 'Undo the last scene edit. Requires user approval.'),
  tool('redo', 'Redo', 'Redo the last undone edit. Requires user approval.'),
  tool('export_glb', 'Export a GLB copy', 'Export the edited scene as a new GLB through the browser download folder. The original file is not changed. Requires user approval.',
    object({ compression: oneOf(['none', 'meshopt'], 'Geometry compression, default none.') })),
];

/** Checks the subset of JSON Schema the tool definitions use. */
function validate(schema, value, at = 'arguments') {
  const types = [].concat(schema.type);
  const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  const fits = types.includes(actual) || (actual === 'number' && Number.isInteger(value) && types.includes('integer'));
  if (!fits || (actual === 'number' && !Number.isFinite(value))) throw new Error(`${at} must be ${types.join(' or ')}.`);
  if (schema.enum && !schema.enum.includes(value)) throw new Error(`${at} must be one of: ${schema.enum.join(', ')}.`);
  if (actual === 'number') {
    if (value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)) {
      throw new Error(`${at} must be between ${schema.minimum ?? '-∞'} and ${schema.maximum ?? '∞'}.`);
    }
  } else if (actual === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) throw new Error(`${at} is not in the expected format.`);
    if (value.length < (schema.minLength ?? 0) || value.length > (schema.maxLength ?? Infinity)) throw new Error(`${at} has an invalid length.`);
  } else if (actual === 'array') {
    if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity)) throw new Error(`${at} has an invalid number of items.`);
    value.forEach((item, index) => validate(schema.items, item, `${at}[${index}]`));
  } else if (actual === 'object') {
    for (const key of schema.required || []) if (value[key] === undefined) throw new Error(`${at}.${key} is required.`);
    for (const [key, item] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties, key)) throw new Error(`${at}.${key} is not a known argument.`);
      validate(schema.properties[key], item, `${at}.${key}`);
    }
    if (Object.keys(value).length < (schema.minProperties ?? 0)) throw new Error(`${at} needs at least ${schema.minProperties} properties.`);
  }
}

// ───────────── viewer bridge ─────────────
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function isProcessAlive(pid) {
  if (!Number.isInteger(pid)) return true;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

function bridgeFetch(session, route, options = {}) {
  return fetch(`http://127.0.0.1:${session.port}${route}`, {
    ...options,
    headers: { 'X-GLB-Agent-Token': session.token, ...options.headers },
    signal: AbortSignal.timeout(options.timeout ?? 5000),
  });
}

async function isPageConnected(session) {
  const response = await bridgeFetch(session, '/__agent/status', { timeout: 2000 });
  if (!response.ok) throw new Error('status ' + response.status);
  return (await response.json()).pageConnected === true;
}

/** Live launchers, newest first. Descriptors of dead launchers are deleted. */
async function liveSessions() {
  let names;
  try { names = await fs.promises.readdir(SESSION_DIR); }
  catch { return []; }
  const sessions = [];
  await Promise.all(names.filter(name => name.endsWith('.json')).map(async name => {
    const file = path.join(SESSION_DIR, name);
    try {
      const session = JSON.parse(await fs.promises.readFile(file, 'utf8'));
      if (!Number.isInteger(session.port) || session.port < 1 || session.port > 65535 || typeof session.token !== 'string' || session.token.length !== 64) return;
      if (!isProcessAlive(session.pid)) return void await fs.promises.rm(file, { force: true });
      const { mtimeMs } = await fs.promises.stat(file);
      try { sessions.push({ ...session, mtime: mtimeMs, connected: await isPageConnected(session) }); }
      catch (error) {
        // Nothing listens there any more: the launcher died and its PID was reused.
        if (error.cause?.code === 'ECONNREFUSED') await fs.promises.rm(file, { force: true });
      }
    } catch {}
  }));
  return sessions.sort((a, b) => b.mtime - a.mtime);
}

/** The newest viewer with an open window, waiting briefly for one that is still starting. */
async function connectedSession(waitMs = 15000) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const sessions = await liveSessions();
    const ready = sessions.find(session => session.connected);
    if (ready) return ready;
    if (!sessions.length) throw new Error('No active GLB Viewer desktop session is available. Start GLB Viewer, or use open_model to launch it.');
    if (Date.now() >= deadline) throw new Error('GLB Viewer is running but no viewer window is connected. Open its browser tab again or relaunch it.');
    await sleep(250);
  }
}

async function callViewer(name, args, session) {
  session ??= await connectedSession();
  const requestId = randomUUID();
  const accepted = await bridgeFetch(session, '/__agent/command', {
    method: 'POST',
    headers: { 'X-GLB-Agent-Request-ID': requestId, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool: name, arguments: args }),
  });
  if (!accepted.ok) throw new Error(`Could not reach the GLB Viewer bridge (HTTP ${accepted.status}).`);
  // Large scenes can take minutes to load or export, and approvals wait for a person.
  const deadline = Date.now() + 300000;
  let missed = 0;
  while (Date.now() < deadline) {
    let response;
    try {
      response = await bridgeFetch(session, `/__agent/result?wait=5&id=${requestId}`, { timeout: 15000 });
      if (response.status === 204) missed = await isPageConnected(session) ? 0 : missed + 1;
    } catch {
      throw new Error('GLB Viewer closed before the request finished.');
    }
    if (response.status === 200) {
      const payload = await response.json();
      if (!payload.ok) throw new Error(payload.error || 'GLB Viewer rejected the request.');
      return payload.result;
    }
    if (response.status !== 204) throw new Error(`GLB Viewer returned HTTP ${response.status} while waiting for the result.`);
    if (missed >= 2) throw new Error('The GLB Viewer window was closed before the request finished.');
  }
  throw new Error('Timed out waiting for GLB Viewer. Check the window for a pending approval.');
}

async function openModel({ path: file }) {
  if (!path.isAbsolute(file)) throw new Error('path must be absolute.');
  if (!MODEL_FILE.test(file)) throw new Error('Only .glb, .gltf, .obj and .stl files can be opened.');
  const resolved = path.resolve(file);
  const stats = await fs.promises.stat(resolved).catch(() => null);
  if (!stats?.isFile()) throw new Error('No such file: ' + resolved);
  if ((await liveSessions()).length) return callViewer('open_model', { path: resolved });
  if (!fs.existsSync(LAUNCHER)) throw new Error('GLB Viewer is not running. Start it, then call open_model again.');
  spawn(LAUNCHER, [resolved], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  const deadline = Date.now() + 30000;
  while (!(await liveSessions()).length) {
    if (Date.now() >= deadline) throw new Error('GLB Viewer did not start. See %LOCALAPPDATA%\\GLBViewer\\launcher.log.');
    await sleep(250);
  }
  return callViewer('get_model_summary', {}, await connectedSession(30000));
}

// ───────────── protocol ─────────────
function write(message) { process.stdout.write(JSON.stringify(message) + '\n'); }
function rpcError(id, code, message) { write({ jsonrpc: '2.0', id, error: { code, message } }); }
function textResult(value, isError = false) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }], isError };
}
function imageResult(value) {
  if (!value || value.mimeType !== 'image/jpeg' || typeof value.data !== 'string' ||
      value.data.length > 2_800_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.data)) {
    throw new Error('GLB Viewer returned an invalid or oversized screenshot.');
  }
  const dimensions = Number.isInteger(value.width) && Number.isInteger(value.height) ? ` (${value.width}×${value.height})` : '';
  return { content: [
    { type: 'image', data: value.data, mimeType: value.mimeType },
    { type: 'text', text: (value.caption ? value.caption + ' ' : '') + 'Viewport screenshot captured locally' + dimensions + '.' },
  ], isError: false };
}

async function callTool({ name, arguments: args = {} }) {
  const definition = TOOLS.find(item => item.name === name);
  if (!definition) return textResult('Unknown tool: ' + name, true);
  try {
    validate(definition.inputSchema, args);
    const result = name === 'open_model' ? await openModel(args) : await callViewer(name, args);
    return name.startsWith('capture_') ? imageResult(result) : textResult(result);
  } catch (error) {
    return textResult(error.message || String(error), true);
  }
}

async function handle(message) {
  const { id, method, params = {} } = message || {};
  if (method === 'initialize') {
    write({ jsonrpc: '2.0', id, result: {
      protocolVersion: params.protocolVersion || PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'glb-viewer', title: 'GLB Viewer', version: '1.0.0' },
      instructions: 'Drives the local GLB Viewer desktop app: open models, inspect them, control camera, lighting and animation, and take screenshots. ' +
        'Start with open_model or get_viewer_status. Changes to model data, exports and saving a default require the user to approve them in the viewer window.',
    } });
    return;
  }
  if (method === 'ping') { write({ jsonrpc: '2.0', id, result: {} }); return; }
  if (method === 'tools/list') { write({ jsonrpc: '2.0', id, result: { tools: TOOLS } }); return; }
  if (method === 'resources/list') { write({ jsonrpc: '2.0', id, result: { resources: [] } }); return; }
  if (method === 'tools/call') { write({ jsonrpc: '2.0', id, result: await callTool(params) }); return; }
  if (method?.startsWith('notifications/')) return;
  if (id !== undefined) rpcError(id, -32601, 'Method not found: ' + method);
}

if (process.argv.includes('--self-test')) {
  process.stdout.write(JSON.stringify({ server: 'glb-viewer', toolCount: TOOLS.length, tools: TOOLS.map(item => item.name) }));
} else {
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  input.on('line', line => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); }
    catch { rpcError(null, -32700, 'Parse error'); return; }
    handle(message).catch(error => {
      if (message.id !== undefined) rpcError(message.id, -32603, error.message || 'Internal error');
    });
  });
}
