# Connect an AI client to GLB Viewer

GLB Viewer provides two **private, local-only** MCP transports for its Windows desktop viewer:

- **stdio:** recommended for local MCP clients such as Claude Desktop, VS Code and coding agents.
- **Streamable HTTP:** an optional authenticated endpoint on 127.0.0.1 for local clients that connect by URL.

Neither transport creates a cloud service or uploads model files. The HTTP listener is disabled until explicitly started and cannot bind to a LAN interface. Scene edits, undo/redo and exports still require confirmation in the viewer.

## Requirements

- GLB Viewer for Windows installed.
- Node.js 18.17 or newer available on PATH.
- An MCP-compatible client.

## Local MCP: Claude Desktop

Open `%APPDATA%\\Claude\\claude_desktop_config.json` and add this entry under `mcpServers`, preserving any existing servers:

~~~json
{
  "mcpServers": {
    "glb-viewer": {
      "command": "node",
      "args": ["C:\\\\Program Files\\\\GLB Viewer\\\\mcp-server.mjs"]
    }
  }
}
~~~

Restart Claude Desktop after saving.

## Local MCP: Visual Studio Code

In `.vscode/mcp.json`, add:

~~~json
{
  "servers": {
    "glb-viewer": {
      "type": "stdio",
      "command": "node",
      "args": ["C:\\\\Program Files\\\\GLB Viewer\\\\mcp-server.mjs"]
    }
  }
}
~~~

## Optional local HTTP MCP

Use this only when your local agent accepts an MCP URL instead of launching a stdio process. The adapter runs on your computer and forwards requests to the same stdio MCP server and viewer approval flow.

In PowerShell:

~~~powershell
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 32
$rng.GetBytes($bytes)
$env:GLB_VIEWER_MCP_TOKEN = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
$rng.Dispose()
$env:GLB_VIEWER_MCP_PORT = '8765'
node "$env:ProgramFiles\\GLB Viewer\\mcp-http-server.mjs"
~~~

Configure the local MCP client with:

- Transport: Streamable HTTP
- URL: `http://127.0.0.1:8765/mcp`
- Authorization header: `Bearer YOUR_GLB_VIEWER_MCP_TOKEN`

The adapter requires a random bearer secret of at least 32 characters, validates Host and configured browser origins, compares tokens in constant time, limits request bodies and disables caching. It binds exclusively to loopback. Do not proxy, tunnel, port-forward or expose this endpoint to another device or the public internet.

## Available tools

- `get_viewer_status`
- `get_scene_summary`
- `list_scene_objects`
- `get_object_details`
- `capture_screenshot`
- `select_scene_object`
- `set_camera_preset`
- `set_shading_mode`
- `set_object_transform`
- `set_object_visibility`
- `rename_scene_object`
- `undo_last_change`
- `redo_last_change`
- `export_glb_copy`

Inspection, screenshots, selection, camera presets and viewport shading do not require approval. Model mutations, undo/redo and export require approval in the GLB Viewer window.

## Security boundaries

- The viewer bridge and optional HTTP MCP endpoint bind only to loopback.
- Every bridge request requires a cryptographically random per-session token and the expected Host header. Browser requests must also have the matching Origin.
- The HTTP MCP adapter is opt-in, requires a separate bearer token and cannot be configured to listen on a network interface.
- No hosted database, cloud relay, public MCP endpoint, arbitrary shell command, arbitrary file access or generic JavaScript execution is provided.
- Model bytes, local file paths and texture/geometry buffers are not exposed to MCP. A bounded screenshot is returned only when the screenshot tool is explicitly requested.
- The viewer prompts before model mutations, undo/redo and exports.

## Troubleshooting

- No active session: start GLB Viewer and keep its viewer window open.
- Node not found: install Node.js 18.17+ and ensure `node` is on PATH.
- HTTP 401: verify the bearer token and restart the adapter after rotating it.
- HTTP 403: verify the Host header and any configured exact browser origin.
- HTTP 406: the client must send `Content-Type: application/json` and accept both `application/json` and `text/event-stream`.
- Request timeout: check that the viewer is open and respond to any approval prompt.
- A client on another device cannot connect; this endpoint is deliberately local-only.
