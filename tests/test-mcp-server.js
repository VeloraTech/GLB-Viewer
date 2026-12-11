const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const server = path.join(root, 'mcp-server.mjs');
const source = fs.readFileSync(server, 'utf8');
const manifest = spawnSync(process.execPath, [server, '--self-test'], { encoding:'utf8' });
assert.equal(manifest.status, 0, manifest.stderr);
const parsed = JSON.parse(manifest.stdout);
assert.equal(parsed.server, 'glb-viewer');
assert.equal(parsed.toolCount, 12);
assert.equal(new Set(parsed.tools).size, parsed.toolCount);
for (const name of [
  'get_viewer_status','get_scene_summary','list_scene_objects','select_scene_object',
  'set_camera_preset','set_shading_mode','set_object_transform','set_object_visibility',
  'rename_scene_object','undo_last_change','redo_last_change','export_glb_copy'
]) assert.ok(parsed.tools.includes(name), 'missing MCP tool: '+name);
assert.match(source, /readline\.createInterface/);
assert.match(source, /tools\/list/);
assert.match(source, /tools\/call/);
assert.match(source, /X-GLB-Agent-Token/);
assert.match(source, /127\.0\.0\.1/);
assert.doesNotMatch(source, /https?:\/\/[^'"]+\/mcp/);
const protocol = spawnSync(process.execPath, [server], {
  encoding:'utf8',
  input: JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}})+'\n'+
        JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list'})+'\n'
});
assert.equal(protocol.status, 0, protocol.stderr);
const messages=protocol.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line));
assert.equal(messages[0].result.serverInfo.name,'glb-viewer');
assert.equal(messages[0].result.capabilities.tools.listChanged,false);
assert.equal(messages[1].result.tools.length,12);
const viewerHtml=fs.readFileSync(path.join(root,'viewer.html'),'utf8');
const moduleScripts=[...viewerHtml.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
assert.ok(moduleScripts.length>0,'desktop viewer module script exists');
assert.match(viewerHtml,/new THREE\.Euler\(value\.x,value\.y,value\.z\)/,'MCP rotations must preserve Three.js Euler representation');
assert.match(viewerHtml,/new THREE\.Vector3\(value\.x,value\.y,value\.z\)/,'MCP position and scale vectors must be Three.js vectors');
for (const [index,match] of moduleScripts.entries()) {
  const syntax=spawnSync(process.execPath,['--input-type=module','--check'],{encoding:'utf8',input:match[1]});
  assert.equal(syntax.status,0,'viewer module '+index+' syntax error: '+syntax.stderr);
}
console.log('PASS: local MCP stdio initialization, tools/list, tool manifest, loopback security and desktop viewer module syntax checks');
