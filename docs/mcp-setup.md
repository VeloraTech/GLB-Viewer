# Connect an AI client to GLB Viewer

GLB Viewer provides two **private, local-only** MCP transports for its Windows desktop viewer:

- **stdio:** recommended for local MCP clients such as Claude Desktop, VS Code and coding agents.
- **Streamable HTTP:** an optional authenticated endpoint on 127.0.0.1 for local clients that connect by URL.

Neither transport creates a cloud service or uploads model files. The HTTP listener is disabled until explicitly started and cannot bind to a LAN interface. Scene edits, undo/redo, exports and saving a lighting default still require confirmation in the viewer.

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
      "args": ["C:\\Program Files\\GLB Viewer\\mcp-server.mjs"]
    }
  }
}
~~~

Restart Claude Desktop after saving.

## Local MCP: Visual Studio Code (GitHub Copilot)

Use the current **Copilot harness** and the portable workspace-root `.mcp.json` format. The older `.vscode/mcp.json` file with a top-level `servers` object belongs to the deprecated editor-managed Local harness.

Create `.mcp.json` in the root of your workspace:

~~~json
{
  "mcpServers": {
    "glb-viewer": {
      "type": "stdio",
      "command": "node",
      "args": ["C:\\Program Files\\GLB Viewer\\mcp-server.mjs"],
      "tools": ["*"]
    }
  }
}
~~~

Then:

1. Open the Chat view and select the **Copilot** harness in the session/harness picker.
2. Run **Chat: Open Customizations**, open **MCP Servers**, and confirm that `glb-viewer` is listed.
3. Review and trust the local server when VS Code asks. A stdio MCP server runs a local process with your Windows-user permissions.
4. Start GLB Viewer, open a model, and ask Copilot to call `get_viewer_status` and `list_objects`.
5. Use the tools panel in the agent session to check which GLB Viewer tools are enabled.

For a user-wide configuration instead of a workspace file, use `%USERPROFILE%\\.copilot\\mcp-config.json` with the same `mcpServers` object.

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

## Available tools (27)

| Tool | Permission | Purpose |
|---|---|---|
| `get_viewer_status` | Read-only | Loaded file, loading state, unsaved edits, pending approval |
| `open_model` | View-only (approval if unsaved edits) | Open a .glb/.gltf/.obj/.stl by path, starting the viewer if needed |
| `get_model_summary` | Read-only | Geometry, material and clip counts and dimensions |
| `list_objects` / `get_object` | Read-only | Hierarchy; transform, geometry and materials of one object |
| `list_materials` | Read-only | Materials and texture slots |
| `list_animations` | Read-only | Clips, durations and tracks |
| `capture_screenshot` | Read-only | Viewport JPEG |
| `capture_animation_frame` | View-only | Seek a clip, then screenshot |
| `control_animation` | View-only | Select, play, pause, stop, seek, speed, loop |
| `set_camera` | View-only | Preset view or any azimuth/elevation and zoom |
| `fit_view` | View-only | Frame an object or the whole model |
| `set_shading_mode` | View-only | Material, wireframe or normals |
| `get_lighting` | Read-only | Current, saved-default and built-in lighting |
| `set_lighting` / `reset_lighting` | View-only, persisted | Change or reset lighting; replies include previous values |
| `save_lighting_default` | Approval | Make the current lighting the reset target |
| `select_object` | View-only | Select an object |
| `set_object_transform` | Approval | Position, rotation (degrees), scale |
| `set_object_visibility` / `rename_object` | Approval | Show, hide or rename |
| `duplicate_object` / `delete_object` | Approval | Copy or remove a hierarchy |
| `set_material` | Approval | Edit PBR material properties |
| `undo` / `redo` | Approval | Step through edit history |
| `export_glb` | Approval | Download a GLB copy, optionally Meshopt-compressed |

All model edits are undoable. Approval prompts appear inside the viewer window and count as denied after four minutes.

## Security boundaries

- The viewer bridge and optional HTTP MCP endpoint bind only to loopback.
- Every bridge request requires a cryptographically random per-session token and the expected Host header. Browser requests must also have the matching Origin.
- The HTTP MCP adapter is opt-in, requires a separate bearer token and cannot be configured to listen on a network interface.
- No hosted database, cloud relay, public MCP endpoint, arbitrary shell command or generic JavaScript execution is provided. File access is limited to opening model files (`.glb`, `.gltf`, `.obj`, `.stl`) and the companion assets beside them.
- Model bytes and texture/geometry buffers are not exposed to MCP; `get_viewer_status` reports the open file's path. Screenshots are returned only when a capture tool is requested.
- The viewer prompts before model mutations, undo/redo, exports and saving a lighting default.

## Troubleshooting

- No active session: start GLB Viewer and keep its viewer window open, or call `open_model`.
- Node not found: install Node.js 18.17+ and ensure `node` is on PATH.
- HTTP 401: verify the bearer token and restart the adapter after rotating it.
- HTTP 403: verify the Host header and any configured exact browser origin.
- HTTP 406: the client must send `Content-Type: application/json` and accept both `application/json` and `text/event-stream`.
- Request timeout: check that the viewer is open and respond to any approval prompt.
- A client on another device cannot connect; this endpoint is deliberately local-only.
