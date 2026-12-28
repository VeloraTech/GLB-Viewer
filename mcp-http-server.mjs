#!/usr/bin/env node
// Optional Streamable HTTP transport for GLB Viewer.
// The MCP protocol process remains the existing stdio server; this adapter
// exposes it over authenticated HTTP without changing the viewer bridge.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PORT = Number.parseInt(process.env.GLB_VIEWER_MCP_PORT || '8765', 10);
const HOST = '127.0.0.1'; // Private local-only listener; never bind to LAN interfaces.
const TOKEN = process.env.GLB_VIEWER_MCP_TOKEN || '';
const MAX_BODY = 1024 * 1024;
const ALLOWED_HOSTS = new Set(
  (process.env.GLB_VIEWER_MCP_ALLOWED_HOSTS || `127.0.0.1:${PORT},localhost:${PORT},[::1]:${PORT}`)
    .split(',').map(value => value.trim().toLowerCase()).filter(Boolean)
);
const ALLOWED_ORIGINS = new Set(
  (process.env.GLB_VIEWER_MCP_ALLOWED_ORIGINS || '')
    .split(',').map(value => value.trim()).filter(Boolean)
);
const MCP_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'mcp-server.mjs');

if (process.argv.includes('--self-test')) {
  process.stdout.write(JSON.stringify({
    transport: 'streamable-http',
    endpoint: '/mcp',
    defaultHost: '127.0.0.1',
    authentication: 'bearer',
    stateless: true
  }));
} else {
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error('GLB_VIEWER_MCP_PORT must be a valid TCP port.');
  }
  if (TOKEN.length < 32) {
    throw new Error('Set GLB_VIEWER_MCP_TOKEN to a random secret of at least 32 characters.');
  }

  const child = spawn(process.execPath, [MCP_SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'] });
  const pending = new Map();
  let stdoutBuffer = '';
  let childStderr = '';
  let childExitCode = null;
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { childStderr = (childStderr + chunk).slice(-2000); });
  child.on('error', error => { childExitCode = 'spawn-error'; for (const waiter of pending.values()) { clearTimeout(waiter.timer); waiter.reject(error); } pending.clear(); });

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    stdoutBuffer += chunk;
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      if (!Object.prototype.hasOwnProperty.call(message, 'id')) continue;
      const waiter = pending.get(String(message.id));
      if (!waiter) continue;
      pending.delete(String(message.id));
      clearTimeout(waiter.timer);
      waiter.resolve({ ...message, id: waiter.originalId });
    }
  });
  child.on('exit', code => {
    childExitCode = code;
    for (const waiter of pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('GLB Viewer MCP process exited (' + code + '). ' + childStderr));
    }
    pending.clear();
  });

  function sendRpc(message) {
    const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
    if (!hasId) {
      child.stdin.write(JSON.stringify(message) + '\n');
      return Promise.resolve(null);
    }
    // Each HTTP caller gets an isolated JSON-RPC ID namespace even though all
    // requests share one local stdio MCP process.
    const internalId = 'glb-http-' + randomUUID();
    const forwarded = { ...message, id: internalId };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(internalId);
        reject(new Error('Timed out waiting for the local GLB Viewer MCP process.'));
      }, 310000);
      pending.set(internalId, {
        originalId: message.id,
        resolve,
        reject,
        timer
      });
      if (childExitCode !== null || child.stdin.destroyed) {
        clearTimeout(timer);
        pending.delete(internalId);
        reject(new Error('GLB Viewer MCP process input is closed (exit=' + childExitCode + '). ' + childStderr));
        return;
      }
      child.stdin.write(JSON.stringify(forwarded) + '\n', error => {
        if (!error) return;
        clearTimeout(timer);
        pending.delete(internalId);
        reject(new Error(error.message + ' (MCP exit=' + childExitCode + '). ' + childStderr));
      });
    });
  }

  function authorized(req) {
    const header = req.headers.authorization || '';
    const supplied = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
    const expected = Buffer.from(TOKEN);
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }

  function sendJson(res, status, value, origin) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(origin ? {
        'Access-Control-Allow-Origin': origin,
        'Vary': 'Origin'
      } : {})
    });
    res.end(value === null ? '' : JSON.stringify(value));
  }

  const server = http.createServer(async (req, res) => {
    const requestHost = (req.headers.host || '').toLowerCase();
    if (!ALLOWED_HOSTS.has(requestHost)) {
      sendJson(res, 403, { error: 'Host is not allowed.' });
      return;
    }
    const origin = req.headers.origin;
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      sendJson(res, 403, { error: 'Origin is not allowed.' });
      return;
    }
    if (req.method === 'OPTIONS' && req.url === '/mcp') {
      if (!origin || !ALLOWED_ORIGINS.has(origin)) {
        sendJson(res, 403, { error: 'CORS origin is not allowed.' });
        return;
      }
      res.writeHead(204, {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, MCP-Protocol-Version',
        'Access-Control-Max-Age': '600',
        'Vary': 'Origin'
      });
      res.end();
      return;
    }
    if (req.url === '/health' && req.method === 'GET') {
      sendJson(res, 200, { ok: true, transport: 'streamable-http' });
      return;
    }
    if (req.url !== '/mcp' || req.method !== 'POST') {
      sendJson(res, 404, { error: 'Not found.' });
      return;
    }
    if (!authorized(req)) {
      sendJson(res, 401, { error: 'A valid bearer token is required.' }, origin);
      return;
    }
    const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const accept = req.headers.accept || '';
    if (contentType !== 'application/json' ||
        !(accept.includes('application/json') && accept.includes('text/event-stream'))) {
      sendJson(res, 406, { error: 'MCP clients must send application/json and accept application/json, text/event-stream.' }, origin);
      return;
    }

    let body = '';
    req.setEncoding('utf8');
    try {
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > MAX_BODY) {
          sendJson(res, 413, { error: 'Request body exceeds 1 MiB.' }, origin);
          res.once('finish', () => req.destroy());
          return;
        }
      }
      const message = JSON.parse(body);
      if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
        sendJson(res, 400, { error: 'Invalid JSON-RPC request.' }, origin);
        return;
      }
      const response = await sendRpc(message);
      if (response === null) {
        sendJson(res, 202, null, origin);
        return;
      }
      sendJson(res, 200, response, origin);
    } catch (error) {
      sendJson(res, 400, { error: error.message || 'Invalid request.' }, origin);
    }
  });

  server.listen(PORT, HOST, () => {
    process.stdout.write('GLB Viewer private local MCP listening at http://' + HOST + ':' + PORT + '/mcp\n');
  });

  function shutdown() {
    server.close();
    child.kill();
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
