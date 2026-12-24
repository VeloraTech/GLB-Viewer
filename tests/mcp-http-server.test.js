import os from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(root, '..', 'mcp-http-server.mjs');

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('Streamable HTTP MCP requires a token and serves MCP initialize/tools/list', async () => {
  const port = await freePort();
  const token = randomBytes(32).toString('hex');
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, GLB_VIEWER_MCP_HOST: '127.0.0.1', GLB_VIEWER_MCP_PORT: String(port), GLB_VIEWER_MCP_TOKEN: token, GLB_VIEWER_MCP_ALLOWED_ORIGINS: 'https://agent.example.com' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => { output += chunk; });
  const endpoint = 'http://127.0.0.1:' + port + '/mcp';
  const headers = {
    Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream'
  };
  try {
    const deadline = Date.now() + 5000;
    while (!output.includes('listening') && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.match(output, /127\.0\.0\.1/);

    const denied = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
    });
    assert.equal(denied.status, 401);

    const initialized = await fetch(endpoint, {
      method: 'POST', headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2025-11-25' } })
    });
    const initBody = await initialized.text();
    assert.equal(initialized.status, 200, initBody);
    const init = JSON.parse(initBody);
    assert.equal(init.result.serverInfo.name, 'glb-viewer');

    const listed = await fetch(endpoint, {
      method: 'POST', headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' })
    });
    assert.equal(listed.status, 200);
    const tools = (await listed.json()).result.tools;
    assert.ok(tools.some(tool => tool.name === 'capture_screenshot'));
    assert.equal(tools.length, 27);

    const wrongOrigin = await fetch(endpoint, {
      method: 'POST',
      headers: { ...headers, Origin: 'https://untrusted.example' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list' })
    });
    assert.equal(wrongOrigin.status, 403);

    const preflight = await fetch(endpoint, {
      method: 'OPTIONS',
      headers: { Origin: 'https://agent.example.com', 'Access-Control-Request-Method': 'POST' }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://agent.example.com');
  } finally {
    child.kill();
    await once(child, 'exit');
  }
});

test('Streamable HTTP transport refuses to start without a strong bearer token', async () => {
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, GLB_VIEWER_MCP_TOKEN: '' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const [code] = await once(child, 'exit');
  assert.notEqual(code, 0);
});

test('concurrent HTTP clients may reuse JSON-RPC IDs without response collisions', async () => {
  const port = await freePort();
  const token = randomBytes(32).toString('hex');
  const child = spawn(process.execPath, [script], {
    // An empty session directory keeps the test away from a viewer the developer has open.
    env: { ...process.env, GLB_VIEWER_SESSION_DIR: path.join(os.tmpdir(), 'glb-viewer-no-sessions'), GLB_VIEWER_MCP_HOST: '127.0.0.1', GLB_VIEWER_MCP_PORT: String(port), GLB_VIEWER_MCP_TOKEN: token },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => { output += chunk; });
  const endpoint = 'http://127.0.0.1:' + port + '/mcp';
  const headers = {
    Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream'
  };
  try {
    const deadline = Date.now() + 5000;
    while (!output.includes('listening') && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    const request = () => fetch(endpoint, {
      method: 'POST', headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'same-client-local-id',
        method: 'tools/call',
        params: { name: 'get_viewer_status', arguments: {} }
      })
    });
    const responses = await Promise.all([request(), request()]);
    const responseBodies = await Promise.all(responses.map(response => response.text()));
    assert.deepEqual(responses.map(response => response.status), [200, 200], responseBodies.join(' | '));
    const payloads = responseBodies.map(body => JSON.parse(body));
    assert.deepEqual(payloads.map(payload => payload.id), [
      'same-client-local-id',
      'same-client-local-id'
    ]);
    assert.ok(payloads.every(payload => payload.result?.isError === true));
  } finally {
    child.kill();
    await once(child, 'exit');
  }
});

test('HTTP MCP rejects an unapproved Host header', async () => {
  const port = await freePort();
  const token = randomBytes(32).toString('hex');
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, GLB_VIEWER_MCP_HOST: '127.0.0.1', GLB_VIEWER_MCP_PORT: String(port), GLB_VIEWER_MCP_TOKEN: token },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => { output += chunk; });
  try {
    const deadline = Date.now() + 5000;
    while (!output.includes('listening') && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    const response = await new Promise((resolve, reject) => {
      const request = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/mcp',
        method: 'POST',
        headers: {
          Host: 'attacker.example',
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream'
        }
      }, incoming => {
        incoming.resume();
        incoming.on('end', () => resolve(incoming.statusCode));
      });
      request.on('error', reject);
      request.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }));
    });
    assert.equal(response, 403);
  } finally {
    child.kill();
    await once(child, 'exit');
  }
});
