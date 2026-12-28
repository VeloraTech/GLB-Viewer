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
4. Start GLB Viewer, open a model, and ask Copilot to call `get_viewer_status` and `list_scene_objects`.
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

## Available tools (20)

| Tool | Permission | Purpose |
|---|---|---|
| `get_viewer_status` | Read-only | Check viewer and model state |
| `get_scene_summary` | Read-only | Aggregate geometry and material counts |
| `list_scene_objects` | Read-only | Inspect the scene hierarchy |
| `get_object_details` | Read-only | Inspect an object's transform, geometry and material properties |
| `capture_screenshot` | Read-only | Return a bounded viewport screenshot on explicit request |
| `get_animation_summary` | Read-only | List clips, durations and track names |
| `list_materials` | Read-only | Inspect unique materials and texture slots |
| `select_scene_object` | View-only | Select an object |
| `set_camera_preset` | View-only | Change the camera preset |
| `set_shading_mode` | View-only | Change viewport shading |
| `control_animation` | View-only | Select, play, pause, stop, seek and adjust playback |
| `set_object_transform` | Approval | Change position, rotation or scale; undoable |
| `set_object_visibility` | Approval | Show or hide an object; undoable |
| `rename_scene_object` | Approval | Rename an object; undoable |
| `set_material_properties` | Approval | Edit supported PBR material properties; undoable |
| `duplicate_scene_object` | Approval | Duplicate an object hierarchy; undoable |
| `delete_scene_object` | Approval | Delete an object hierarchy; undoable |
| `undo_last_change` | Approval | Undo the most recent edit |
| `redo_last_change` | Approval | Redo the most recently undone edit |
| `export_glb_copy` | Approval | Export a new GLB copy with optional Meshopt compression |

Read-only inspection, screenshots, selection, camera/shading changes and animation playback do not require approval. Model mutations, material edits, hierarchy changes, undo/redo and exports require explicit approval in the GLB Viewer window. The MCP export call waits for the export workflow to finish before reporting its result.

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
