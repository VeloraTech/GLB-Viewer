#!/usr/bin/env node
// GLB Viewer MCP server. Uses only Node built-ins; transport is stdio.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import { randomUUID } from 'node:crypto';

const PROTOCOL_VERSION = '2025-11-25';
const SESSION_DIR = process.env.GLB_VIEWER_SESSION_DIR ||
  path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'GLBViewer', 'mcp-sessions');
const TOOLS = [
  { name:'get_viewer_status', description:'Check whether GLB Viewer is running and whether a model is loaded. Read-only.', inputSchema:{type:'object',properties:{},additionalProperties:false}, annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false} },
  { name:'get_scene_summary', description:'Get aggregate counts for the currently loaded model: objects, meshes, vertices, triangles, groups, materials and textures. Read-only.', inputSchema:{type:'object',properties:{},additionalProperties:false}, annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false} },
  { name:'list_scene_objects', description:'List object names, transient scene IDs, node types, visibility and parent IDs for the currently loaded model. Read-only.', inputSchema:{type:'object',properties:{},additionalProperties:false}, annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false} },
  { name:'get_object_details', description:'Inspect one object: transform, geometry counts and material properties. Does not return geometry or texture bytes.', inputSchema:{type:'object',properties:{object_id:{type:'string',description:'Transient object ID from list_scene_objects.'}},required:['object_id'],additionalProperties:false}, annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false} },
  { name:'capture_screenshot', description:'Capture the current viewport and return a bounded JPEG preview. The image is returned only to the requesting MCP client.', inputSchema:{type:'object',properties:{},additionalProperties:false}, annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false} },
  { name:'select_scene_object', description:'Select an object in the viewer. This changes selection only and does not edit the model; no approval prompt is required.', inputSchema:{type:'object',properties:{object_id:{type:'string',description:'Transient object ID from list_scene_objects.'}},required:['object_id'],additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'set_camera_preset', description:'Change the viewport camera to front, back, left, right, top or bottom. This is a view-only action and does not edit the model.', inputSchema:{type:'object',properties:{preset:{type:'string',enum:['front','back','left','right','top','bottom']}},required:['preset'],additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'set_shading_mode', description:'Change viewport shading to material, wireframe or normal. This is a view-only action and does not edit model materials.', inputSchema:{type:'object',properties:{mode:{type:'string',enum:['material','wireframe','normal']}},required:['mode'],additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'set_object_transform', description:'Change an object transform in the current scene. Supply one or more position, rotation or scale vectors; rotation is in radians. Requires approval in the viewer and is undoable.', inputSchema:{type:'object',properties:{object_id:{type:'string'},position:{type:'object',properties:{x:{type:'number'},y:{type:'number'},z:{type:'number'}},required:['x','y','z'],additionalProperties:false},rotation:{type:'object',properties:{x:{type:'number'},y:{type:'number'},z:{type:'number'}},required:['x','y','z'],additionalProperties:false},scale:{type:'object',properties:{x:{type:'number'},y:{type:'number'},z:{type:'number'}},required:['x','y','z'],additionalProperties:false}},required:['object_id'],minProperties:2,additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'set_object_visibility', description:'Show or hide an object in the current scene. The change is undoable. Requires approval in the viewer.', inputSchema:{type:'object',properties:{object_id:{type:'string'},visible:{type:'boolean'}},required:['object_id','visible'],additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'rename_scene_object', description:'Rename an object in the current scene. The change is undoable. Requires approval in the viewer.', inputSchema:{type:'object',properties:{object_id:{type:'string'},name:{type:'string',minLength:1,maxLength:160}},required:['object_id','name'],additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'undo_last_change', description:'Undo the most recent scene edit. Requires approval in the viewer.', inputSchema:{type:'object',properties:{},additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'redo_last_change', description:'Redo the most recently undone scene edit. Requires approval in the viewer.', inputSchema:{type:'object',properties:{},additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'export_glb_copy', description:'Export the edited scene as a new GLB copy using the viewer download flow. Does not overwrite the original. Optional compression: none or meshopt. Requires approval in the viewer.', inputSchema:{type:'object',properties:{compression:{type:'string',enum:['none','meshopt']}},additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'get_animation_summary', description:'List animation clips and their durations and track counts. Read-only.', inputSchema:{type:'object',properties:{},additionalProperties:false}, annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false} },
  { name:'list_materials', description:'List unique materials used by the current model with core PBR properties and texture-slot names. Read-only; does not return texture bytes.', inputSchema:{type:'object',properties:{},additionalProperties:false}, annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false} },
  { name:'control_animation', description:'Control animation playback without changing model data. Select clips, play, pause, stop, seek, set speed or loop mode. View-only; no approval prompt.', inputSchema:{type:'object',properties:{action:{type:'string',enum:['select','play','pause','stop','seek','set_speed','set_loop']},clip_index:{type:'integer',minimum:0},time:{type:'number',minimum:0},speed:{type:'number',minimum:0.1,maximum:2},loop:{type:'string',enum:['repeat','once']}},required:['action'],additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'set_material_properties', description:'Edit a material slot using base/emissive hex color, metalness, roughness, opacity or transparency. Shared materials affect every mesh using that material. Requires viewer approval and is undoable.', inputSchema:{type:'object',properties:{object_id:{type:'string'},material_index:{type:'integer',minimum:0},properties:{type:'object',properties:{color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},emissive:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},metalness:{type:'number',minimum:0,maximum:1},roughness:{type:'number',minimum:0,maximum:1},opacity:{type:'number',minimum:0,maximum:1},transparent:{type:'boolean'}},minProperties:1,additionalProperties:false}},required:['object_id','material_index','properties'],additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'duplicate_scene_object', description:'Duplicate a scene object and its child hierarchy. Geometry and material resources are shared, not copied. Requires viewer approval and is undoable.', inputSchema:{type:'object',properties:{object_id:{type:'string'}},required:['object_id'],additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name:'delete_scene_object', description:'Remove a scene object and its child hierarchy from the current scene. The operation is undoable and requires viewer approval.', inputSchema:{type:'object',properties:{object_id:{type:'string'}},required:['object_id'],additionalProperties:false}, annotations:{readOnlyHint:false,destructiveHint:true,openWorldHint:false} }
];

function write(message) { process.stdout.write(JSON.stringify(message) + '\n'); }
function rpcError(id, code, message) { write({jsonrpc:'2.0',id,error:{code,message}}); }
function textResult(value, isError=false) {
  return {content:[{type:'text',text:typeof value==='string'?value:JSON.stringify(value,null,2)}],isError};
}
function screenshotResult(value) {
  if (!value || value.mimeType !== 'image/jpeg' || typeof value.data !== 'string' ||
      value.data.length > 2_800_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.data)) {
    throw new Error('GLB Viewer returned an invalid or oversized screenshot.');
  }
  const dimensions = Number.isInteger(value.width) && Number.isInteger(value.height)
    ? ` (${value.width}×${value.height})` : '';
  return {content:[
    {type:'image',data:value.data,mimeType:value.mimeType},
    {type:'text',text:'Viewport screenshot captured locally'+dimensions+'.'}
  ],isError:false};
}
async function discoverSession() {
  let entries;
  try { entries = await fs.promises.readdir(SESSION_DIR, {withFileTypes:true}); }
  catch { throw new Error('No GLB Viewer desktop session was found. Start GLB Viewer first.'); }
  const files=[];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const file=path.join(SESSION_DIR,entry.name);
    try { const stat=await fs.promises.stat(file); files.push({file,mtime:stat.mtimeMs}); } catch {}
  }
  files.sort((a,b)=>b.mtime-a.mtime);
  for (const item of files) {
    try {
      const session=JSON.parse(await fs.promises.readFile(item.file,'utf8'));
      if (!Number.isInteger(session.port) || session.port<1 || session.port>65535 ||
          typeof session.token!=='string' || session.token.length!==64) continue;
      const response=await fetch('http://127.0.0.1:'+session.port+'/__heartbeat',{signal:AbortSignal.timeout(700)});
      if (response.status===204) return session;
    } catch {}
  }
  throw new Error('No active GLB Viewer desktop session is available. Open the desktop viewer and try again.');
}
async function bridgeRequest(session, route, options={}) {
  return fetch('http://127.0.0.1:'+session.port+route,{
    ...options,
    headers:{'X-GLB-Agent-Token':session.token,...(options.headers||{})},
    signal:options.signal || AbortSignal.timeout(5000)
  });
}
async function callViewerTool(name,args) {
  const session=await discoverSession();
  const requestId=randomUUID();
  const accepted=await bridgeRequest(session,'/__agent/command',{
    method:'POST',
    headers:{'X-GLB-Agent-Request-ID':requestId,'Content-Type':'application/json'},
    body:JSON.stringify({tool:name,arguments:args||{}})
  });
  if(!accepted.ok) throw new Error('Could not reach GLB Viewer agent bridge (HTTP '+accepted.status+').');
  // Large local scenes may need several minutes for worker-based compression and GLB serialization.
  const deadline=Date.now()+300000;
  while(Date.now()<deadline) {
    const response=await bridgeRequest(session,'/__agent/result?id='+encodeURIComponent(requestId),{signal:AbortSignal.timeout(3000)});
    if(response.status===200) {
      const payload=await response.json();
      if(!payload.ok) throw new Error(payload.error || 'GLB Viewer rejected the request.');
      return payload.result;
    }
    if(response.status!==204) throw new Error('GLB Viewer returned HTTP '+response.status+' while waiting for the result.');
    await new Promise(resolve=>setTimeout(resolve,180));
  }
  throw new Error('Timed out waiting for GLB Viewer. Make sure its window is open and approve the pending action if prompted.');
}
async function handle(message) {
  const {id,method,params={}}=message||{};
  if(method==='initialize') {
    write({jsonrpc:'2.0',id,result:{
      protocolVersion:params.protocolVersion || PROTOCOL_VERSION,
      capabilities:{tools:{listChanged:false}},
      serverInfo:{name:'glb-viewer',version:'0.1.0'},
      instructions:'Connects only to a running local GLB Viewer desktop session. Inspection and viewport-only controls do not edit model data. Operations that change model state, history or exports require approval in the GLB Viewer window. Viewport screenshots are returned only when explicitly requested.'
    }});
    return;
  }
  if(method==='notifications/initialized' || method==='notifications/cancelled') return;
  if(method==='ping') { write({jsonrpc:'2.0',id,result:{}}); return; }
  if(method==='tools/list') { write({jsonrpc:'2.0',id,result:{tools:TOOLS}}); return; }
  if(method==='resources/list') { write({jsonrpc:'2.0',id,result:{resources:[]}}); return; }
  if(method==='tools/call') {
    const name=params.name;
    if(!TOOLS.some(item=>item.name===name)) { write({jsonrpc:'2.0',id,result:textResult('Unknown tool: '+name,true)}); return; }
    try {
      const result=await callViewerTool(name,params.arguments||{});
      write({jsonrpc:'2.0',id,result:name==='capture_screenshot'?screenshotResult(result):textResult(result)});
    } catch(error) {
      write({jsonrpc:'2.0',id,result:textResult(error.message||String(error),true)});
    }
    return;
  }
  if(method?.startsWith('notifications/')) return;
  if(id!==undefined) rpcError(id,-32601,'Method not found: '+method);
}
if(process.argv.includes('--self-test')) {
  process.stdout.write(JSON.stringify({server:'glb-viewer',toolCount:TOOLS.length,tools:TOOLS.map(tool=>tool.name)}));
} else {
  const input=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
  input.on('line',line=>{
    if(!line.trim()) return;
    let message;
    try { message=JSON.parse(line); }
    catch { rpcError(null,-32700,'Parse error'); return; }
    Promise.resolve(handle(message)).catch(error=>{
      if(message.id!==undefined) rpcError(message.id,-32603,error.message||'Internal error');
    });
  });
}
