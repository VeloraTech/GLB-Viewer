# GLB Viewer MCP integration

GLB Viewer provides a private local MCP integration for its Windows desktop viewer. It uses Node.js built-ins and needs no npm install at run time, hosted database, cloud relay or GLB Viewer account.

## Transports

- **stdio (recommended):** the MCP client launches `mcp-server.mjs` as a local process.
- **Optional Streamable HTTP:** `mcp-http-server.mjs` exposes the same MCP tools at `http://127.0.0.1:8765/mcp` after the user explicitly starts it and supplies a strong bearer token. It is hard-bound to loopback and cannot listen on LAN interfaces.

Both transports connect to the running Windows viewer through a cryptographically authenticated loopback bridge. The browser demo is not an MCP host.

## Tools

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

## Security and data boundaries

- The viewer bridge binds only to `127.0.0.1` on an ephemeral port.
- Each viewer session receives a cryptographically random 256-bit token. The launcher stores its descriptor under `%LOCALAPPDATA%\\GLBViewer\\mcp-sessions` and removes it during normal shutdown.
- Every bridge request requires the session token and expected Host header. Browser-origin requests must also match the viewer origin.
- The optional HTTP MCP adapter is disabled unless explicitly started, requires a separate 256-bit bearer secret and binds only to `127.0.0.1`.
- No network-interface binding, LAN access, tunnel, public endpoint, cloud relay, hosted database, arbitrary shell command or generic JavaScript execution is provided. File access is limited to opening model files and their companion assets.
- Model bytes, geometry buffers and texture bytes are not returned by MCP; the open file's path is reported in the viewer status. Screenshots are returned only when a capture tool is requested.
- Model edits, undo/redo, exports and saving a lighting default require approval in the viewer window. Export creates a copy through the viewer's normal download flow.

## Requirements and setup

- Windows desktop installation of GLB Viewer.
- Node.js 18.17 or newer on PATH.
- An MCP-compatible local client.

See [mcp-setup.md](mcp-setup.md) for Claude Desktop, VS Code and optional local HTTP configuration.
