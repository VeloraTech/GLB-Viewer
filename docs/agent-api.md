# GLB Viewer MCP integration

GLB Viewer provides a private local MCP integration for its Windows desktop viewer. It uses Node.js built-ins and does not require an npm install, hosted database, cloud relay or GLB Viewer account.

## Transports

- **stdio (recommended):** the MCP client launches `mcp-server.mjs` as a local process.
- **Optional Streamable HTTP:** `mcp-http-server.mjs` exposes the same MCP tools at `http://127.0.0.1:8765/mcp` after the user explicitly starts it and supplies a strong bearer token. It is hard-bound to loopback and cannot listen on LAN interfaces.

Both transports connect to the running Windows viewer through a cryptographically authenticated loopback bridge. The browser demo is not an MCP host.

## Tools

| Tool | Permission | Purpose |
|---|---|---|
| get_viewer_status | Read-only | Check viewer and model state |
| get_scene_summary | Read-only | Aggregate geometry and material counts |
| list_scene_objects | Read-only | Read object hierarchy |
| get_object_details | Read-only | Read one object's transform, geometry counts and material properties |
| capture_screenshot | Read-only | Return a bounded JPEG viewport image on explicit request |
| select_scene_object | View-only | Select an object; no model edit |
| set_camera_preset | View-only | Change camera preset |
| set_shading_mode | View-only | Change viewport shading |
| set_object_transform | Approval | Change position, rotation or scale; undoable |
| set_object_visibility | Approval | Show/hide an object; undoable |
| rename_scene_object | Approval | Rename an object; undoable |
| undo_last_change | Approval | Undo the last editor change |
| redo_last_change | Approval | Redo the last undone editor change |
| export_glb_copy | Approval | Export an edited GLB copy without overwriting the source; choose `none` or `meshopt` compression |
| control_animation | View-only | Select, play, pause, stop, seek and adjust clip speed/loop mode |
| set_material_properties | Approval | Edit supported PBR material properties in a selected material slot; shared materials affect all users |
| get_animation_summary | Read-only | List animation clips, durations, and track names |
| list_materials | Read-only | List unique materials and core PBR/texture-slot properties |
| duplicate_scene_object | Approval | Duplicate an object hierarchy; geometry/material resources are shared; undoable |
| delete_scene_object | Approval | Remove an object hierarchy; undoable |

## Security and data boundaries

- The viewer bridge binds only to `127.0.0.1` on an ephemeral port.
- Each viewer session receives a cryptographically random 256-bit token. The launcher stores its descriptor under `%LOCALAPPDATA%\\GLBViewer\\mcp-sessions` and removes it during normal shutdown.
- Every bridge request requires the session token and expected Host header. Browser-origin requests must also match the viewer origin.
- The optional HTTP MCP adapter is disabled unless explicitly started, requires a separate 256-bit bearer secret and binds only to `127.0.0.1`.
- No network-interface binding, LAN access, tunnel, public endpoint, cloud relay, hosted database, arbitrary shell command, arbitrary filesystem access or generic JavaScript execution is provided.
- Model bytes, local paths, geometry buffers and texture bytes are not returned by MCP. A bounded screenshot is returned only when explicitly requested.
- Model edits, undo/redo and exports require approval in the viewer window. Export creates a copy through the viewer's normal download flow.

## Requirements and setup

- Windows desktop installation of GLB Viewer.
- Node.js 18.17 or newer on PATH.
- An MCP-compatible local client.

See [mcp-setup.md](mcp-setup.md) for Claude Desktop, VS Code and optional local HTTP configuration.
