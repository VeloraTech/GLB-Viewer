# Connect an AI client to GLB Viewer

GLB Viewer supports two MCP transports for its Windows desktop application:

- **stdio (local):** recommended for Claude Desktop, VS Code and local agents.
- **Streamable HTTP (remote-capable):** an optional authenticated HTTP endpoint for MCP clients that connect by URL. It runs on the user's computer and reaches only that user's running viewer session.

Neither transport uploads the model to a GLB Viewer cloud service. Scene edits, undo/redo and exports still require confirmation in the viewer.

## Requirements

- GLB Viewer for Windows installed.
- Node.js 18.17 or newer available on PATH.
- An MCP-compatible client.

## Local MCP: Claude Desktop

Open the Claude Desktop developer configuration file. On Windows this is commonly:

%APPDATA%\Claude\claude_desktop_config.json

Add the following entry under mcpServers, preserving any existing servers:

~~~json
{
  "mcpServers": {
    "glb-viewer": {
      "command": "node",
      "args": [
        "C:\\Program Files\\GLB Viewer\\mcp-server.mjs"
      ]
    }
  }
}
~~~

Restart Claude Desktop after saving the file.

## Local MCP: Visual Studio Code

In your workspace .vscode/mcp.json, add:

~~~json
{
  "servers": {
    "glb-viewer": {
      "type": "stdio",
      "command": "node",
      "args": [
        "C:\\Program Files\\GLB Viewer\\mcp-server.mjs"
      ]
    }
  }
}
~~~

## Remote-capable MCP: Streamable HTTP

The optional HTTP adapter is `mcp-http-server.mjs`. It wraps the existing stdio MCP process, so both transports expose the same tool definitions and approval flow. Concurrent HTTP clients can reuse their own JSON-RPC request IDs safely; the adapter assigns unique internal IDs while forwarding requests.

### Start the endpoint

In PowerShell:

~~~powershell
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 32
$rng.GetBytes($bytes)
$env:GLB_VIEWER_MCP_TOKEN = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
$rng.Dispose()
$env:GLB_VIEWER_MCP_HOST = '127.0.0.1'
$env:GLB_VIEWER_MCP_PORT = '8765'
$adapter = Join-Path $env:ProgramFiles 'GLB Viewer\mcp-http-server.mjs'
$updateRoot = Join-Path $env:LOCALAPPDATA 'GLBViewer\updates'
$activeFile = Join-Path $updateRoot 'active-update.txt'
if (Test-Path -LiteralPath $activeFile) {
  $activeCommit = (Get-Content -LiteralPath $activeFile -Raw).Trim()
  $stagedAdapter = Join-Path $updateRoot ($activeCommit + '\mcp-http-server.mjs')
  if (Test-Path -LiteralPath $stagedAdapter) { $adapter = $stagedAdapter }
}
if (-not (Test-Path -LiteralPath $adapter)) { throw 'Remote MCP adapter not found. Install or update GLB Viewer first.' }
# For browser/tunnel access, set the exact external host and browser origin before starting:
# $env:GLB_VIEWER_MCP_ALLOWED_HOSTS = '127.0.0.1:8765,localhost:8765,viewer.example.com'
# $env:GLB_VIEWER_MCP_ALLOWED_ORIGINS = 'https://agent.example.com'
node $adapter
~~~

The endpoint is:

`http://127.0.0.1:8765/mcp`

The adapter requires a bearer token of at least 32 characters, binds to loopback by default, limits request bodies, uses constant-time token comparison, and has no permissive default CORS policy. It is stateless and supports JSON request/response MCP calls. The viewer must already be running.

### Connect a remote MCP client

A remote agent cannot reach your computer's loopback address directly. To connect from a browser-based agent service or another machine, expose the local port through a **private, authenticated HTTPS tunnel** (for example, a tunnel with access policies). Configure the remote MCP client with:

- Transport: Streamable HTTP
- URL: your tunnel's HTTPS URL ending in `/mcp`
- Authorization: `Bearer YOUR_GLB_VIEWER_MCP_TOKEN`

Do not publish the bearer token in a public repository, webpage, prompt, or shared screenshot. Do not expose port 8765 directly to the public internet. The token is a shared secret, not a substitute for OAuth or per-agent identity; use only trusted clients and revoke/rotate the token after sharing.

For a tunnel, also set `GLB_VIEWER_MCP_ALLOWED_HOSTS` to the exact external hostname (without scheme or path). This protects against DNS-rebinding Host headers. Example:

~~~powershell
$env:GLB_VIEWER_MCP_ALLOWED_HOSTS = 'viewer.example.com'
$env:GLB_VIEWER_MCP_ALLOWED_ORIGINS = 'https://agent.example.com'
~~~

Do not use wildcard origins. CORS is not authentication: the bearer token remains mandatory. Browser-agent products that do not let you configure an MCP URL and bearer header cannot connect through this transport yet.

### Security boundary

- The endpoint is disabled unless you explicitly start the adapter and provide a strong token.
- It binds to `127.0.0.1` by default; keep it there when using a tunnel.
- It exposes only the existing fixed MCP tool list, not arbitrary shell commands or filesystem access.
- The local viewer still prompts before model mutations, undo/redo and exports.
- A screenshot is returned only in response to an explicit screenshot tool call.
- Remote access is access to the active local viewer session. Anyone holding the bearer token can invoke the permitted tools, so protect it as a credential.

## Available tools

- get_viewer_status
- get_scene_summary
- list_scene_objects
- get_object_details
- capture_screenshot
- select_scene_object
- set_camera_preset
- set_shading_mode
- set_object_transform
- set_object_visibility
- rename_scene_object
- undo_last_change
- redo_last_change
- export_glb_copy

Inspection, screenshots, selection, camera presets and viewport shading do not require approval. Model mutations, undo/redo and export require approval in the GLB Viewer window.

## Troubleshooting

- No active session: start GLB Viewer and keep its viewer tab open before calling a tool.
- Node not found: install Node.js 18.17+ and make sure node is available on PATH.
- HTTP 401: check the bearer token; restart the adapter after rotating it.
- HTTP 403: check the exact origin against `GLB_VIEWER_MCP_ALLOWED_ORIGINS`.
- HTTP 406: the MCP client must send `Content-Type: application/json` and accept both `application/json` and `text/event-stream`.
- Request timeout: check that the viewer tab is open and respond to any approval prompt.
- A remote client cannot reach 127.0.0.1: configure a private authenticated HTTPS tunnel and use its URL; never expose the port directly.

The HTTP adapter is a remote-capable transport, not a centrally hosted public GLB Viewer service. The user's model and viewer remain local.
