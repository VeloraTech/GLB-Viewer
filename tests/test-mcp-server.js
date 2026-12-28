const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const server = path.join(root, 'mcp-server.mjs');
const source = fs.readFileSync(server, 'utf8');
const manifest = spawnSync(process.execPath, [server, '--self-test'], { encoding:'utf8' });
assert.equal(manifest.status, 0, manifest.stderr);
const parsed = JSON.parse(manifest.stdout);
assert.equal(parsed.server, 'glb-viewer');
assert.equal(parsed.toolCount, 20);
assert.equal(new Set(parsed.tools).size, parsed.toolCount);
for (const name of [
  'get_viewer_status','get_scene_summary','list_scene_objects','get_object_details','capture_screenshot','select_scene_object',
  'set_camera_preset','set_shading_mode','set_object_transform','set_object_visibility',
  'rename_scene_object','undo_last_change','redo_last_change','export_glb_copy',
  'get_animation_summary','list_materials','duplicate_scene_object','delete_scene_object','control_animation','set_material_properties'
]) assert.ok(parsed.tools.includes(name), 'missing MCP tool: '+name);
assert.match(source, /readline\.createInterface/);
assert.match(source, /tools\/list/);
assert.match(source, /tools\/call/);
assert.match(source, /X-GLB-Agent-Token/);
assert.match(source, /127\.0\.0\.1/);
assert.match(source, /type:'image'/);
assert.match(source, /capture_screenshot/);
assert.match(source, /const deadline=Date\.now\(\)\+300000/, 'local export calls allow enough time for large compressed models');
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
assert.equal(messages[1].result.tools.length,20);
const viewerHtml=fs.readFileSync(path.join(root,'viewer.html'),'utf8');
assert.match(viewerHtml,/id="duplicate-object-btn"/,'the scene hierarchy exposes object duplication');
assert.match(viewerHtml,/duplicateSceneObject\(object\.uuid\)/,'the duplicate action uses the shared undoable agent operation');
assert.match(viewerHtml,/deleteSceneObject\(object\.uuid\)/,'the delete action uses the shared undoable agent operation');
const approvalSetMatch=viewerHtml.match(/const approvalFreeTools=new Set\(\[([\s\S]*?)\]\);/);
assert.ok(approvalSetMatch,'viewer defines an explicit approval-free allowlist');
const approvalFreeTools=[...approvalSetMatch[1].matchAll(/'([^']+)'/g)].map(match=>match[1]);
assert.deepEqual(approvalFreeTools,[
  'get_viewer_status','get_scene_summary','list_scene_objects','get_object_details','capture_screenshot',
  'get_animation_summary','list_materials','control_animation','select_scene_object','set_camera_preset','set_shading_mode'
]);
for(const mutation of [
  'set_object_transform','set_object_visibility','rename_scene_object',
  'undo_last_change','redo_last_change','export_glb_copy','duplicate_scene_object','delete_scene_object','set_material_properties'
]) assert.ok(!approvalFreeTools.includes(mutation),'model mutation/history/export must require viewer approval: '+mutation);
assert.match(viewerHtml,/case 'export_glb_copy': result=await window\.glbViewerAgent\.exportGlbCopy\(args\.compression\); break;/,
  'MCP export must await the actual viewer export before reporting completion');
assert.match(viewerHtml,/return runGlbExport\(compression,\{throwOnError:true\}\)/,
  'MCP export must propagate export failures instead of returning a started-only result');
assert.match(viewerHtml,/if\(!approvalFreeTools\.has\(tool\)\)[\s\S]*?window\.confirm\(/,
  'every tool outside the read-only/view-only allowlist must pass through explicit viewer confirmation');

const moduleScripts=[...viewerHtml.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
assert.ok(moduleScripts.length>0,'desktop viewer module script exists');
assert.match(viewerHtml,/new THREE\.Euler\(value\.x,value\.y,value\.z\)/,'MCP rotations must preserve Three.js Euler representation');
assert.match(viewerHtml,/new THREE\.Vector3\(value\.x,value\.y,value\.z\)/,'MCP position and scale vectors must be Three.js vectors');
for (const [index,match] of moduleScripts.entries()) {
  const syntax=spawnSync(process.execPath,['--input-type=module','--check'],{encoding:'utf8',input:match[1]});
  assert.equal(syntax.status,0,'viewer module '+index+' syntax error: '+syntax.stderr);
}
console.log('PASS: local MCP stdio initialization, tools/list, tool manifest, loopback security and desktop viewer module syntax checks');


async function testStaleSessionDescriptor() {
  const sessionDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glb-viewer-stale-session-'));
  const probe = http.createServer();
  try {
    await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
    const stalePort = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    fs.writeFileSync(path.join(sessionDir, 'stale.json'), JSON.stringify({
      port: stalePort,
      token: crypto.randomBytes(32).toString('hex'),
      pid: 999999
    }));
    const input = [
      {jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}},
      {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'get_viewer_status',arguments:{}}}
    ].map(message => JSON.stringify(message)).join('\n') + '\n';
    const result = spawnSync(process.execPath, [server], {
      encoding:'utf8',
      input,
      timeout:5000,
      env:{...process.env,GLB_VIEWER_SESSION_DIR:sessionDir}
    });
    assert.equal(result.status, 0, result.stderr);
    const messages = result.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
    assert.equal(messages[0].id, 1);
    assert.equal(messages[1].id, 2);
    assert.equal(messages[1].result.isError, true);
    assert.match(messages[1].result.content[0].text, /No active GLB Viewer desktop session/);
    console.log('PASS: MCP server rejects stale session descriptors whose local viewer heartbeat is gone');
  } finally {
    try { probe.close(); } catch {}
    fs.rmSync(sessionDir, {recursive:true,force:true});
  }
}

async function testToolCallEndToEnd() {
  const sessionDir=fs.mkdtempSync(path.join(os.tmpdir(),'glb-viewer-mcp-test-'));
  const token=crypto.randomBytes(32).toString('hex');
  const results=new Map();
  let capturedCommand=null;
  const bridge=http.createServer((req,res)=>{
    if(req.method==='GET'&&req.url==='/__heartbeat'){res.writeHead(204);res.end();return;}
    if(req.method==='POST'&&req.url==='/__agent/command'){
      let body='';
      req.setEncoding('utf8');
      req.on('data',chunk=>body+=chunk);
      req.on('end',()=>{
        if(req.headers['x-glb-agent-token']!==token){res.writeHead(403);res.end();return;}
        capturedCommand={id:req.headers['x-glb-agent-request-id'],payload:JSON.parse(body)};
        const tool=capturedCommand.payload.tool;
        const result=tool==='capture_screenshot'
          ? {mimeType:'image/jpeg',data:Buffer.from('fake-jpeg').toString('base64'),width:320,height:180}
          : {running:true,modelLoaded:false};
        results.set(capturedCommand.id,JSON.stringify({ok:true,result}));
        res.writeHead(202,{'Content-Type':'application/json'});res.end('{"accepted":true}');
      });
      return;
    }
    if(req.method==='GET'&&req.url.startsWith('/__agent/result?id=')){
      const id=new URL(req.url,'http://127.0.0.1').searchParams.get('id');
      if(results.has(id)){const value=results.get(id);results.delete(id);res.writeHead(200,{'Content-Type':'application/json'});res.end(value);}
      else{res.writeHead(204);res.end();}
      return;
    }
    res.writeHead(404);res.end();
  });
  let child=null;
  try {
    await new Promise(resolve=>bridge.listen(0,'127.0.0.1',resolve));
    const port=bridge.address().port;
    fs.writeFileSync(path.join(sessionDir,String(port)+'.json'),JSON.stringify({port,token,pid:process.pid}));
    child=spawn(process.execPath,[server],{env:{...process.env,GLB_VIEWER_SESSION_DIR:sessionDir},stdio:['pipe','pipe','pipe']});
    let buffer='';
    const messages=[];
    let wake=null;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',chunk=>{
      buffer+=chunk;
      const rows=buffer.split(/\r?\n/);buffer=rows.pop()||'';
      for(const row of rows){if(!row.trim())continue;try{messages.push(JSON.parse(row));}catch{}}
      wake?.();wake=null;
    });
    const waitFor=async id=>{
      const deadline=Date.now()+7000;
      while(Date.now()<deadline){
        const found=messages.find(message=>message.id===id);
        if(found)return found;
        await new Promise(resolve=>{const timer=setTimeout(resolve,100);wake=()=>{clearTimeout(timer);resolve();};});
      }
      throw new Error('Timed out waiting for MCP JSON-RPC response '+id);
    };
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}})+'\n');
    const initialized=await waitFor(1);
    assert.equal(initialized.result.serverInfo.name,'glb-viewer');
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'get_viewer_status',arguments:{}}})+'\n');
    const response=await waitFor(2);
    assert.equal(response.result.isError,false);
    assert.deepEqual(JSON.parse(response.result.content[0].text),{running:true,modelLoaded:false});
    assert.equal(capturedCommand?.payload?.tool,'get_viewer_status');
    assert.equal(capturedCommand?.payload?.arguments && Object.keys(capturedCommand.payload.arguments).length,0);
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'capture_screenshot',arguments:{}}})+'\n');
    const screenshot=await waitFor(3);
    assert.equal(screenshot.result.isError,false);
    assert.equal(screenshot.result.content[0].type,'image');
    assert.equal(screenshot.result.content[0].mimeType,'image/jpeg');
    assert.equal(screenshot.result.content[0].data,Buffer.from('fake-jpeg').toString('base64'));
    assert.match(screenshot.result.content[1].text,/320×180/);
    assert.equal(capturedCommand?.payload?.tool,'capture_screenshot');
    console.log('PASS: MCP screenshot tool returns an image content block over the authenticated local bridge');
  } finally {
    child?.kill();
    await new Promise(resolve=>bridge.close(resolve));
    fs.rmSync(sessionDir,{recursive:true,force:true});
  }
}
Promise.resolve().then(testStaleSessionDescriptor).then(testToolCallEndToEnd).catch(error=>{
  console.error(error.stack||error.message);
  process.exitCode=1;
});
