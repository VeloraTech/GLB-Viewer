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
const sameWindowsPath = (left, right) => typeof left === 'string' && typeof right === 'string'
  && path.win32.normalize(left).toLowerCase() === path.win32.normalize(right).toLowerCase();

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
      socket.write(`GET ${requestTarget} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`);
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
  const image = fs.readFileSync(exe);
  // IMAGE_OPTIONAL_HEADER.Subsystem: 2 is a windowed program, 3 opens a console.
  const subsystem = image.readUInt16LE(image.readUInt32LE(0x3c) + 24 + 68);
  if (subsystem === 2) pass('launcher opens no console window');
  else fail('launcher opens no console window', 'subsystem ' + subsystem);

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
      const tokenAssignment = pageHtml.match(/(window\.__GLB_VIEWER_AGENT_TOKEN__\s*=\s*"[^"]*";)/);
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
        '/app/viewer.js',
        '/app/viewer.css',
        '/three/examples/jsm/libs/draco/gltf/draco_decoder.wasm',
        '/three/examples/jsm/libs/basis/basis_transcoder.wasm',
        '/THIRD_PARTY_NOTICES.md'
      ];
      const missingAssets = [];
      for (const asset of requiredAssets) {
        const response = await get(port, asset);
        if (response.status !== 200 || response.body.length < 80) missingAssets.push(asset + ' (HTTP ' + response.status + ')');
      }
      if (!missingAssets.length) pass('the built viewer and its runtime assets are served');
      else fail('the built viewer and its runtime assets are served', missingAssets.join(', '));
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

  await testSettingsAndFiles();
  await testTabLifecycle();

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

async function startLauncher(localAppData) {
  const child = spawn(exe, [], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GLB_VIEWER_TEST: '1', LOCALAPPDATA: localAppData } });
  const output = { value: '' };
  child.stdout.on('data', chunk => { output.value += chunk.toString(); });
  const port = await waitForPort(child, output);
  if (!port) throw new Error('launcher did not start: ' + output.value);
  const { token } = JSON.parse(fs.readFileSync(path.join(localAppData, 'GLBViewer', 'mcp-sessions', port + '.json'), 'utf8'));
  return { child, port, headers: { 'X-GLB-Agent-Token': token } };
}

async function testSettingsAndFiles() {
  const localAppData = fs.mkdtempSync(path.join(os.tmpdir(), 'glb-viewer-settings-'));
  const modelDirectory = path.join(localAppData, 'models with space');
  fs.mkdirSync(modelDirectory);
  const model = path.join(modelDirectory, 'ring copy.glb');
  fs.copyFileSync(sample, model);
  fs.writeFileSync(path.join(modelDirectory, 'tex ture.png'), 'png');
  fs.writeFileSync(path.join(modelDirectory, 'secret.txt'), 'secret');
  let first = null;
  let second = null;
  try {
    first = await startLauncher(localAppData);
    const put = (key, value, headers = first.headers) => request(first.port, 'PUT', '/__settings/' + key, headers, JSON.stringify(value));
    const saved = await Promise.all([put('lighting.exposure', 1.35), put('lighting.keyColor', '#ff8800'), put('lights', [{ type: 'point', intensity: 3 }])]);
    const unauthorised = await put('lighting.exposure', 2, {});
    const traversal = await put('..%2Fevil', 1);
    if (saved.every(r => r.status === 204) && unauthorised.status === 403 && traversal.status === 400) pass('settings are written only with the session token and a safe key');
    else fail('settings are written only with the session token and a safe key', [...saved, unauthorised, traversal].map(r => r.status).join(','));

    const rejected = await request(first.port, 'POST', '/__open', first.headers, path.join(modelDirectory, 'secret.txt'));
    const relative = await request(first.port, 'POST', '/__open', first.headers, 'sample/ring.glb');
    const opened = await request(first.port, 'POST', '/__open', first.headers, model);
    let session = {};
    try { session = JSON.parse(opened.body.toString() || '{}'); } catch (error) {
      fail('opening files response is valid JSON', error.message);
    }
    const actualModelName = session.model?.name;
    const actualModelPath = session.model?.path;
    const actualRecentPath = session.recent?.[0]?.path;
    const nameMatches = actualModelName === 'ring copy.glb';
    const modelPathMatches = sameWindowsPath(actualModelPath, model);
    const recentPathMatches = sameWindowsPath(actualRecentPath, model);
    const statusesMatch = rejected.status === 400 && relative.status === 400 && opened.status === 200;
    if (statusesMatch && nameMatches && modelPathMatches && recentPathMatches) {
      pass('only absolute model files can be opened, and opening one records it as recent');
    } else {
      fail('opening files', JSON.stringify({
        statuses: { rejected: rejected.status, relative: relative.status, opened: opened.status, expected: '400/400/200' },
        checks: { nameMatches, modelPathMatches, recentPathMatches },
        expected: { name: 'ring copy.glb', path: model },
        actual: { modelName: actualModelName, modelPath: actualModelPath, recentPath: actualRecentPath },
        normalizedPaths: {
          expected: path.win32.normalize(model).toLowerCase(),
          model: typeof actualModelPath === 'string' ? path.win32.normalize(actualModelPath).toLowerCase() : null,
          recent: typeof actualRecentPath === 'string' ? path.win32.normalize(actualRecentPath).toLowerCase() : null
        },
        responseBody: opened.body.toString()
      }, null, 2));
    }
    const sibling = await get(first.port, '/__model/tex%20ture.png');
    const outside = await rawGet(first.port, '/__model/%2e%2e/%2e%2e/GLBViewer/recent.txt');
    const unrelated = await get(first.port, '/__model/secret.txt');
    if (sibling.status === 200 && outside.status === 404 && unrelated.status === 404) pass('serves companion assets of the opened model and nothing else from disk');
    else fail('companion assets', `${sibling.status}/${outside.status}/${unrelated.status}`);

    // Accepted sockets must block: a request that arrives late used to be dropped.
    const late = await new Promise(resolve => {
      const socket = net.connect(first.port, '127.0.0.1', () => setTimeout(() => socket.write(`GET /__heartbeat HTTP/1.1\r\nHost: 127.0.0.1:${first.port}\r\n\r\n`), 400));
      let response = '';
      socket.on('data', chunk => { response += chunk; });
      socket.on('close', () => resolve(response));
      socket.on('error', () => resolve(response));
    });
    if (late.startsWith('HTTP/1.1 204')) pass('a request sent after the connection settles is still answered');
    else fail('late request', JSON.stringify(late));
    const foreignHost = await request(first.port, 'GET', '/viewer.html', { Host: 'attacker.example' });
    if (foreignHost.status === 403) pass('pages are not served to foreign Host names');
    else fail('pages are not served to foreign Host names', 'HTTP ' + foreignHost.status);

    first.child.kill();
    second = await startLauncher(localAppData);
    const restored = JSON.parse((await request(second.port, 'GET', '/__settings', second.headers)).body.toString());
    if (second.port !== first.port && restored['lighting.exposure'] === 1.35 && restored['lighting.keyColor'] === '#ff8800' && restored.lights?.[0]?.intensity === 3) {
      pass('saved settings survive a relaunch on a different port');
    } else fail('settings persistence', `${first.port}->${second.port} ${JSON.stringify(restored)}`);
  } catch (error) {
    fail('settings and file routes', error.stack || error.message);
  } finally {
    first?.child.kill();
    second?.child.kill();
    try { fs.rmSync(localAppData, { recursive: true, force: true }); } catch {}
  }
}

async function testTabLifecycle() {
  const localAppData = fs.mkdtempSync(path.join(os.tmpdir(), 'glb-viewer-tabs-'));
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  let launcher = null;
  try {
    launcher = await startLauncher(localAppData);
    const { child, port, headers } = launcher;
    const exited = new Promise(resolve => child.once('exit', resolve));
    const open = tab => request(port, 'GET', '/__settings', { ...headers, 'X-GLB-Tab': tab });
    const close = tab => request(port, 'POST', '/__bye', { ...headers, 'X-GLB-Tab': tab });
    await get(port, '/viewer.html');
    await open('a');
    await open('b');
    await close('a');
    await wait(6500);
    if (child.exitCode === null) pass('closing one of two tabs keeps the server running');
    else fail('closing one of two tabs keeps the server running', 'exited');

    // Reload: goodbye, the page again, then a slow start before its script reports in.
    await close('b');
    await get(port, '/viewer.html');
    await open('b'); // a late write from the closed tab must not count as a new tab
    await wait(6500);
    if (child.exitCode === null) pass('a reload that is still loading keeps the server running');
    else fail('a reload that is still loading keeps the server running', 'exited');

    await open('c');
    await close('c');
    const started = Date.now();
    const code = await Promise.race([exited, wait(9000).then(() => 'still running')]);
    const session = path.join(localAppData, 'GLBViewer', 'mcp-sessions', port + '.json');
    if (code === 0 && !fs.existsSync(session)) pass(`closing the last tab stops the server (${Date.now() - started} ms)`);
    else fail('closing the last tab stops the server', `exit ${code}, session file ${fs.existsSync(session)}`);
  } catch (error) {
    fail('tab lifecycle', error.stack || error.message);
  } finally {
    launcher?.child.kill();
    try { fs.rmSync(localAppData, { recursive: true, force: true }); } catch {}
  }
}

function summary() {
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  if (passed !== results.length) process.exitCode = 1;
}
