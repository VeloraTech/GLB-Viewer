const fs = require('fs');
const vm = require('vm');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');

const exe = process.env.GLB_VIEWER_EXE || path.join(__dirname, '..', 'launcher.exe');
const sample = process.env.GLB_VIEWER_SAMPLE || path.join(__dirname, '..', 'sample', 'ring.glb');
const results = [];
const pass = name => { results.push(true); console.log('PASS:', name); };
const fail = (name, error) => { results.push(false); console.error('FAIL:', name, error); };

async function waitForPort(child, outputRef, timeoutMs = 8000) {
  const started = Date.now();
  const marker = 'Server listening on http://127.0.0.1:';
  while (Date.now() - started <= timeoutMs && child.exitCode === null) {
    const position = outputRef.value.indexOf(marker);
    if (position !== -1) {
      const port = Number(outputRef.value.slice(position + marker.length).split(/[\r\n]/, 1)[0]);
      if (Number.isInteger(port) && port > 0) {
        // The startup banner is emitted immediately after bind, before the
        // accept loop is servicing requests. Wait for an actual HTTP response
        // so the first functional request cannot race server initialization.
        const health = await get(port, '/__heartbeat');
        if (health.status === 204) return port;
      }
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return null;
}

function get(port, route) {
  return new Promise(resolve => {
    http.get({ hostname: '127.0.0.1', port, path: route, timeout: 5000 }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, body: Buffer.concat(chunks) }));
    }).on('timeout', function () { this.destroy(new Error('Request timed out after 5000ms')); })
      .on('error', error => resolve({ status: 0, body: Buffer.alloc(0), error: error.message }));
  });
}

function request(port, method, route, headers = {}, body = '') {
  return new Promise(resolve => {
    const req = http.request({
      hostname:'127.0.0.1', port, method, path:route,
      headers:{...headers,'Content-Length':Buffer.byteLength(body)}
    }, response => {
      const chunks=[];
      response.on('data',chunk=>chunks.push(chunk));
      response.on('end',()=>resolve({status:response.statusCode,body:Buffer.concat(chunks)}));
    });
    req.on('error',error=>resolve({status:0,body:Buffer.alloc(0),error:error.message}));
    if(body)req.write(body);
    req.end();
  });
}

function rawGet(port, requestTarget) {
  return new Promise(resolve => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(`GET ${requestTarget} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`);
    });
    const chunks = [];
    socket.on('data', chunk => chunks.push(chunk));
    socket.on('end', () => {
      const response = Buffer.concat(chunks).toString('latin1');
      resolve({ status: Number(response.match(/^HTTP\/1\.1 (\d{3})/)?.[1] || 0), response });
    });
    socket.on('error', () => resolve({ status: 0, response: '' }));
  });
}

(async () => {
  if (!fs.existsSync(exe)) { fail('launcher executable exists', 'Build launcher.exe first'); return summary(); }
  if (fs.readFileSync(exe).subarray(0, 2).toString() !== 'MZ') { fail('valid Windows executable', 'Missing PE signature'); return summary(); }
  pass('launcher executable exists');

  // Canceling the native file picker must exit cleanly before a server/browser session starts.
  const pickerEnv = { ...process.env, GLB_VIEWER_TEST_CANCEL_FILE_PICKER: '1' };
  delete pickerEnv.GLB_VIEWER_TEST;
  const canceledPicker = spawn(exe, [], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: pickerEnv
  });
  const canceledOutput = { value: '' };
  canceledPicker.stdout.on('data', chunk => { canceledOutput.value += chunk.toString(); });
  canceledPicker.stderr.on('data', chunk => { canceledOutput.value += chunk.toString(); });
  const canceledExit = await new Promise(resolve => {
    const timer = setTimeout(() => { canceledPicker.kill(); resolve(null); }, 8000);
    canceledPicker.once('exit', code => { clearTimeout(timer); resolve(code); });
  });
  if (canceledExit === 0 && !canceledOutput.value.includes('Server listening on')) {
    pass('canceling the launch file picker exits without starting a viewer server');
  } else {
    fail('canceling the launch file picker exits without starting a viewer server',
      `Exit code: ${canceledExit}; output: ${canceledOutput.value}`);
  }

  // A legacy update bundle from an older installation must not override the newly installed viewer.
  const staleLocalAppData = fs.mkdtempSync(path.join(os.tmpdir(), 'glb-viewer-stale-update-'));
  const staleCommit = 'a'.repeat(40);
  const staleUpdates = path.join(staleLocalAppData, 'GLBViewer', 'updates');
  const staleBundle = path.join(staleUpdates, staleCommit);
  fs.mkdirSync(staleBundle, { recursive: true });
  fs.writeFileSync(path.join(staleUpdates, 'active-update.txt'), staleCommit);
  fs.writeFileSync(path.join(staleBundle, 'viewer.html'), '<!doctype html><title>STALE UPDATE BUNDLE</title>');

  // Test-mode standalone session: no model argument must still serve the installed viewer.
  const standalone = spawn(exe, [], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GLB_VIEWER_TEST: '1', LOCALAPPDATA: staleLocalAppData }
  });
  const standaloneOutput = { value: '' };
  standalone.stdout.on('data', chunk => { standaloneOutput.value += chunk.toString(); });
  standalone.stderr.on('data', chunk => { standaloneOutput.value += chunk.toString(); });
  let standaloneSessionFile = null;
  try {
    const port = await waitForPort(standalone, standaloneOutput);
    if (!port) fail('standalone launcher starts without a model', standaloneOutput.value || 'No startup message');
    else {
      pass('standalone launcher starts without a model');
      const page = await get(port, '/viewer.html');
      const pageHtml = page.body.toString();
      if (page.status === 200 && pageHtml.includes('GLB Viewer') && !pageHtml.includes('STALE UPDATE BUNDLE')) {
        pass('launcher ignores legacy update bundles without a matching version marker');
        pass('normal launch serves viewer page without standalone query');
      } else fail('launcher ignores legacy update bundles without a matching version marker', `HTTP ${page.status}; stale=${pageHtml.includes('STALE UPDATE BUNDLE')}; child exit=${standalone.exitCode}`);

      const sessionDir = path.join(staleLocalAppData, 'GLBViewer', 'mcp-sessions');
      standaloneSessionFile = path.join(sessionDir, String(port) + '.json');
      let session = null;
      try { session = JSON.parse(fs.readFileSync(standaloneSessionFile, 'utf8')); } catch {}
      const tokenAssignment = pageHtml.match(/<script>(window\.__GLB_VIEWER_AGENT_TOKEN__\s*=\s*"[^"]*";)<\/script>/);
      let tokenScriptParses = false;
      if (tokenAssignment) {
        try { new vm.Script(tokenAssignment[1]); tokenScriptParses = true; } catch {}
      }
      if (session && /^[a-f0-9]{64}$/.test(session.token)
        && pageHtml.includes('window.__GLB_VIEWER_AGENT_TOKEN__ = "' + session.token + '";')
        && tokenScriptParses) {
        pass('launcher creates a per-session secret and injects it only into the local viewer page');
        const denied = await request(port, 'GET', '/__agent/next');
        if (denied.status === 403) pass('MCP bridge rejects unauthenticated requests');
        else fail('MCP bridge rejects unauthenticated requests', 'HTTP ' + denied.status);
        const headers = {'X-GLB-Agent-Token':session.token};
        const staleToken = await request(port, 'GET', '/__agent/next', {'X-GLB-Agent-Token':'0'.repeat(64)});
        if (staleToken.status === 403) pass('MCP bridge rejects stale or incorrect session tokens');
        else fail('MCP bridge rejects stale or incorrect session tokens', 'HTTP ' + staleToken.status);
        const wrongHost = await request(port, 'GET', '/__agent/next', {...headers, Host:'attacker.example'});
        if (wrongHost.status === 403) pass('MCP bridge rejects unapproved Host headers');
        else fail('MCP bridge rejects unapproved Host headers', 'HTTP ' + wrongHost.status);
        const wrongOrigin = await request(port, 'GET', '/__agent/next', {...headers, Origin:'http://attacker.example'});
        if (wrongOrigin.status === 403) pass('MCP bridge rejects unapproved browser origins');
        else fail('MCP bridge rejects unapproved browser origins', 'HTTP ' + wrongOrigin.status);
        const emptyQueue = await request(port, 'GET', '/__agent/next', headers);
        if (emptyQueue.status === 204) pass('authenticated MCP poll returns an empty queue cleanly');
        else fail('authenticated MCP poll returns an empty queue cleanly', 'HTTP ' + emptyQueue.status);
        const requestId = 'test-' + Date.now();
        const commandBody = JSON.stringify({tool:'get_viewer_status',arguments:{}});
        const queued = await request(port, 'POST', '/__agent/command', {...headers,'X-GLB-Agent-Request-ID':requestId,'Content-Type':'application/json'}, commandBody);
        if (queued.status === 202) pass('MCP server can enqueue a viewer command');
        else fail('MCP server can enqueue a viewer command', 'HTTP ' + queued.status);
        const next = await request(port, 'GET', '/__agent/next', headers);
        let nextPayload = null;
        try { nextPayload = JSON.parse(next.body.toString()); } catch {}
        if (next.status === 200 && nextPayload?.requestId === requestId && nextPayload?.payload?.tool === 'get_viewer_status') pass('viewer receives the queued MCP command');
        else fail('viewer receives the queued MCP command', 'HTTP ' + next.status + '; ' + next.body.toString());
        const resultBody = JSON.stringify({ok:true,result:{running:true,modelLoaded:false}});
        const postedResult = await request(port, 'POST', '/__agent/result?id=' + requestId, {...headers,'Content-Type':'application/json'}, resultBody);
        const receivedResult = await request(port, 'GET', '/__agent/result?id=' + requestId, headers);
        if (postedResult.status === 202 && receivedResult.status === 200 && receivedResult.body.toString() === resultBody) pass('MCP server receives the viewer command result');
        else fail('MCP server receives the viewer command result', 'POST ' + postedResult.status + ', GET ' + receivedResult.status);
        const imageResultBody = JSON.stringify({ok:true,result:{mimeType:'image/jpeg',data:'A'.repeat(128 * 1024),width:640,height:360}});
        const imagePosted = await request(port, 'POST', '/__agent/result?id=' + requestId + '-image', {...headers,'Content-Type':'application/json'}, imageResultBody);
        const imageReceived = await request(port, 'GET', '/__agent/result?id=' + requestId + '-image', headers);
        if (imagePosted.status === 202 && imageReceived.status === 200 && imageReceived.body.toString() === imageResultBody) pass('MCP bridge supports bounded screenshot image payloads larger than text results');
        else fail('MCP bridge supports bounded screenshot image payloads larger than text results', 'POST ' + imagePosted.status + ', GET ' + imageReceived.status);
      } else {
        fail('launcher creates a per-session secret and injects it only into the local viewer page', 'Missing or invalid session descriptor/token.');
      }
      const bundledSample = await get(port, '/sample/ring.glb');
      if (bundledSample.status === 200 && bundledSample.body.equals(fs.readFileSync(sample))) pass('installed viewer serves the bundled sample model');
      else fail('installed viewer serves the bundled sample model', `HTTP ${bundledSample.status}, ${bundledSample.body.length} bytes`);
      const threeRuntime = await get(port, '/three/build/three.module.js');
      if (threeRuntime.status === 200 && threeRuntime.body.length > 100000) pass('installed viewer serves the local Three.js runtime');
      else fail('installed viewer serves the local Three.js runtime', `HTTP ${threeRuntime.status}, ${threeRuntime.body.length} bytes`);
      const requiredAssets = [
        '/mcp-server.mjs',
        '/mcp-http-server.mjs',
        '/three/examples/jsm/loaders/GLTFLoader.js',
        '/three/examples/jsm/controls/OrbitControls.js',
        '/three/examples/jsm/controls/TransformControls.js',
        '/three/examples/jsm/environments/RoomEnvironment.js',
        '/three/examples/jsm/exporters/GLTFExporter.js',
        '/src/core/ResourceDisposer.js',
        '/src/core/PerformanceMonitor.js',
        '/src/core/RenderLoopLifecycle.js',
        '/src/core/WebGLContextLifecycle.js',
        '/src/core/AdaptiveRendererController.js',
        '/src/editor/EditorStateStore.js',
        '/src/editor/ToolRegistry.js',
        '/src/editor/WorkspaceManager.js',
        '/src/editor/ViewportInteraction.js',
        '/src/editor/SceneRuntime.js',
        '/src/editor/CommandPalette.js',
        '/src/editor/OrbitPreview.js',
        '/src/editor/ViewportWorkspace.js',
        '/src/editor/MultiObjectTransform.js',
        '/src/editor/MaterialSlots.js',
        '/src/editor/ZoomLevel.js',
        '/src/core/HardwareProviders.js',
        '/src/core/AdaptiveQualityPolicy.js',
        '/src/core/ModelInspector.js',
        '/src/core/SceneStore.js',
        '/src/core/CommandHistory.js',
        '/src/core/SceneCommands.js',
        '/src/core/MeshoptCompression.js',
        '/src/core/MeshoptCompressionWorker.js',
        '/three/examples/jsm/libs/meshopt_encoder.module.js',
        '/three/examples/jsm/libs/meshopt_decoder.module.js',
        '/THIRD_PARTY_NOTICES.md'
      ];
      const missingAssets = [];
      for (const asset of requiredAssets) {
        const response = await get(port, asset);
        if (response.status !== 200 || response.body.length < 80) missingAssets.push(asset + ' (HTTP ' + response.status + ')');
      }
      if (!missingAssets.length) pass('all local viewer module dependencies are served');
      else fail('all local viewer module dependencies are served', missingAssets.join(', '));

      const editorShell = await get(port, '/src/editor/ViewerShell.js');
      if (editorShell.status === 200 && editorShell.body.toString().includes('__GLB_VIEWER_BOOTED__')) pass('installed viewer serves its editor bootstrap');
      else fail('installed viewer serves its editor bootstrap', `HTTP ${editorShell.status}`);
      const missingModel = await get(port, '/__model');
      if (missingModel.status === 404) pass('normal launch does not supply a selected model endpoint');
      else fail('normal launch model endpoint', `HTTP ${missingModel.status}`);
      const favicon = await get(port, '/favicon.ico');
      if (favicon.status === 204) pass('automatic favicon request is handled without a missing-asset error');
      else fail('automatic favicon request is handled without a missing-asset error', `HTTP ${favicon.status}`);
      const heartbeat = await get(port, '/__heartbeat');
      if (heartbeat.status === 204) pass('viewer heartbeat renews the session');
      else fail('viewer heartbeat renews the session', `HTTP ${heartbeat.status}`);
    }
  } finally {
    standalone.kill();
    if (standaloneSessionFile) { try { fs.rmSync(standaloneSessionFile, {force:true}); } catch {} }
    try { fs.rmSync(staleLocalAppData, { recursive: true, force: true }); } catch {}
  }

  // Open With: the selected model must be served byte-for-byte.
  const child = spawn(exe, [sample], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GLB_VIEWER_TEST: '1' } });
  const output = { value: '' };
  child.stdout.on('data', chunk => { output.value += chunk.toString(); });
  child.stderr.on('data', chunk => { output.value += chunk.toString(); });

  try {
    const port = await waitForPort(child, output);
    if (!port) {
      fail('local server starts for selected model', output.value || 'No startup message');
      return summary();
    }
    pass('local server starts on an available port');

    const page = await get(port, '/viewer.html?open=1');
    if (page.status === 200 && page.body.toString().includes('GLB Viewer')) pass('serves viewer page');
    else fail('serves viewer page', `HTTP ${page.status}${page.error ? `; ${page.error}` : ''}; child exit=${child.exitCode}`);

    const model = await get(port, '/__model');
    if (model.status === 200 && model.body.equals(fs.readFileSync(sample))) pass('serves exact selected model bytes');
    else fail('serves selected model', `HTTP ${model.status}, ${model.body.length} bytes`);

    const traversal = await rawGet(port, '/../launcher.rs');
    if (traversal.status === 403) pass('blocks literal parent-directory traversal');
    else fail('blocks literal parent-directory traversal', `HTTP ${traversal.status}`);

    const encodedTraversal = await rawGet(port, '/%2e%2e/launcher.rs');
    if (encodedTraversal.status !== 200) pass('does not expose files through encoded traversal');
    else fail('does not expose files through encoded traversal', `HTTP ${encodedTraversal.status}`);
  } finally {
    child.kill();
  }

  // In test mode the idle lease is deliberately short. No further heartbeat
  // should leave the process alive indefinitely after its viewer is gone.
  const expiring = spawn(exe, [], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GLB_VIEWER_TEST: '1' } });
  const expiryOutput = { value: '' };
  expiring.stdout.on('data', chunk => { expiryOutput.value += chunk.toString(); });
  expiring.stderr.on('data', chunk => { expiryOutput.value += chunk.toString(); });
  const expiryPort = await waitForPort(expiring, expiryOutput);
  if (!expiryPort) {
    fail('idle-session test server starts', expiryOutput.value || 'No startup message');
    expiring.kill();
  } else {
    const exitCode = await new Promise(resolve => {
      const timer = setTimeout(() => { expiring.kill(); resolve(null); }, 20000);
      expiring.once('exit', code => { clearTimeout(timer); resolve(code); });
    });
    if (exitCode === 0) pass('launcher exits after the viewer heartbeat expires');
    else fail('launcher exits after the viewer heartbeat expires', `Exit code: ${exitCode}`);
  }

  summary();
})().catch(error => {
  fail('launcher integration test', error.stack || error.message);
  summary();
});

function summary() {
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  if (passed !== results.length) process.exitCode = 1;
}
