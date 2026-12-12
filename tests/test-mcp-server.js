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
        results.set(capturedCommand.id,JSON.stringify({ok:true,result:{running:true,modelLoaded:false}}));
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
    console.log('PASS: MCP tools/call discovers the active local session, authenticates, forwards a tool request and returns the viewer result');
  } finally {
    child?.kill();
    await new Promise(resolve=>bridge.close(resolve));
    fs.rmSync(sessionDir,{recursive:true,force:true});
  }
}
testToolCallEndToEnd().catch(error=>{
  console.error(error.stack||error.message);
  process.exitCode=1;
});
