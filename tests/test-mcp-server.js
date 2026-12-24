const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const server = path.join(root, 'mcp-server.mjs');
const manifest = spawnSync(process.execPath, [server, '--self-test'], { encoding:'utf8' });
assert.equal(manifest.status, 0, manifest.stderr);
const parsed = JSON.parse(manifest.stdout);
assert.equal(parsed.server, 'glb-viewer');
const readOnly = [
  'get_viewer_status','get_model_summary','list_objects','get_object','list_materials','list_animations','capture_screenshot','get_lighting'
];
const viewOnly = [
  'open_model','capture_animation_frame','control_animation','set_camera','fit_view','set_shading_mode',
  'set_lighting','reset_lighting','select_object'
];
const approvalGated = [
  'set_object_transform','set_object_visibility','rename_object','duplicate_object','delete_object','set_material',
  'undo','redo','export_glb','save_lighting_default'
];
assert.equal(new Set(parsed.tools).size, parsed.toolCount);
assert.deepEqual([...parsed.tools].sort(), [...readOnly, ...viewOnly, ...approvalGated].sort());

// Anything that changes model data or writes a file must prompt in the viewer.
const approvalSource = fs.readFileSync(path.join(root, 'ui/src/engine/approvals.js'), 'utf8');
const prompted = [...approvalSource.matchAll(/^ {2}([a-z_]+):/gm)].map(match => match[1]);
assert.deepEqual(prompted.sort(), [...approvalGated].sort());

function converse(messages, env) {
  const result = spawnSync(process.execPath, [server], {
    encoding:'utf8', timeout:20000,
    input: messages.map(message => JSON.stringify(message)).join('\n') + '\n',
    env: { ...process.env, ...env }
  });
  assert.equal(result.status, 0, result.stderr);
  return new Map(result.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line)).map(message => [message.id, message]));
}
const emptySessions = path.join(os.tmpdir(), 'glb-viewer-no-sessions');
const replies = converse([
  {jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}},
  {jsonrpc:'2.0',id:2,method:'tools/list'},
  {jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'open_model',arguments:{path:'relative.glb'}}},
  {jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'open_model',arguments:{path:path.join(root,'README.md')}}},
  {jsonrpc:'2.0',id:5,method:'tools/call',params:{name:'set_lighting',arguments:{exposure:9}}},
  {jsonrpc:'2.0',id:6,method:'tools/call',params:{name:'set_camera',arguments:{nope:1}}}
], { GLB_VIEWER_SESSION_DIR: emptySessions });
assert.equal(replies.get(1).result.serverInfo.name, 'glb-viewer');
assert.equal(replies.get(2).result.tools.length, parsed.toolCount);
for (const tool of replies.get(2).result.tools) {
  assert.equal(tool.inputSchema.additionalProperties, false, tool.name);
  assert.equal(Boolean(tool.annotations.readOnlyHint), readOnly.includes(tool.name), tool.name + ' read-only hint');
}
for (const [id, expected] of [[3,/absolute/],[4,/Only \.glb/],[5,/exposure must be between/],[6,/not a known argument/]]) {
  assert.equal(replies.get(id).result.isError, true);
  assert.match(replies.get(id).result.content[0].text, expected);
}
console.log('PASS: MCP tool manifest, approval boundary and argument validation');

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
    assert.equal(fs.existsSync(path.join(sessionDir, 'stale.json')), false, 'the dead descriptor is removed');
    console.log('PASS: MCP server rejects and removes descriptors of dead launchers');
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
    if(req.method==='GET'&&req.url==='/__agent/status'){res.writeHead(200,{'Content-Type':'application/json'});res.end('{"pageConnected":true}');return;}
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
    if(req.method==='GET'&&req.url.startsWith('/__agent/result?')){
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
