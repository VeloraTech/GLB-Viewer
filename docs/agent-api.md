# GLB Viewer MCP integration

Status: local stdio MCP server plus an optional authenticated Streamable HTTP adapter implemented for the Windows desktop viewer.

## What it enables

A compatible MCP client can connect to a running GLB Viewer desktop session and:
- Check viewer status and whether a model is loaded.
- Read aggregate scene statistics.
- List scene objects with transient IDs, names, types, visibility and parent relationships.
- Inspect an individual object's transform, geometry counts and material properties.
- Capture a bounded JPEG viewport screenshot, returned as an MCP image only when requested.
- Select an object and change camera presets or viewport shading without changing model data.
- Change object position, rotation and scale.
- Show or hide objects and rename them.
- Undo and redo scene edits.
- Export an edited GLB copy through the viewer's normal download flow.

The MCP server is a small Node.js script using only Node built-ins. Stdio is the default transport. The optional `mcp-http-server.mjs` adapter wraps that same process and exposes Streamable HTTP when explicitly started. No npm install or GLB Viewer cloud service is required. Node.js 18.17 or newer is required on the machine running the MCP host.

## Setup

1. Install GLB Viewer for Windows.
2. Install Node.js 18.17 or newer if it is not already installed.
3. Add the MCP server to your MCP client using the configuration in [mcp-setup.md](mcp-setup.md).
4. Start GLB Viewer and open a model.
5. Connect the MCP client. Inspection, screenshots and view-only navigation/shading run without a prompt. Operations that change model state, history or export a file require confirmation in the GLB Viewer window.

The server discovers the active viewer session through a per-session descriptor under %LOCALAPPDATA%\GLBViewer\mcp-sessions. The launcher creates a cryptographically random 256-bit token for each session and removes the descriptor on normal shutdown. The MCP server communicates with the desktop viewer over loopback only.

## Security boundaries

- The desktop launcher's viewer bridge binds only to 127.0.0.1 on an ephemeral port.
- The optional HTTP MCP adapter is disabled unless explicitly started; it binds to 127.0.0.1 by default and requires a bearer token of at least 32 characters.
- Remote MCP clients must connect through a private authenticated HTTPS tunnel with exact Host and CORS allowlists. GLB Viewer does not operate a centrally hosted public MCP endpoint.
- Every MCP bridge request requires the session token and the expected loopback Host header. Browser requests must also have the matching Origin.
- The token is injected only into the locally served viewer page; it is not placed in the URL, analytics, or logs.
- The default MCP server uses stdio with its host. The optional HTTP adapter proxies to that same server, preserving the same tool list and viewer approval flow.
- Inspection, screenshot capture and view-only navigation/shading do not prompt. Model-state changes, history operations and exports require approval in the viewer window.
- Object transforms, visibility and rename use the editor command history and can be undone.
- Export produces a new edited GLB download; it does not overwrite the source file.
- Original model bytes, local paths, file names, geometry buffers and texture bytes are not sent to the MCP server. A bounded viewport screenshot is returned to the requesting MCP client only when the capture tool is explicitly called; the app does not persist or upload it to a GLB Viewer service.
- The browser website demo still has its own experimental same-page API; this MCP server targets the installed Windows desktop viewer.

## Tool reference

| Tool | Permission | Purpose |
|---|---|---|
| get_viewer_status | Read-only | Check viewer and model state |
| get_scene_summary | Read-only | Aggregate geometry/material counts |
| list_scene_objects | Read-only | Read object hierarchy |
| get_object_details | Read-only | Read one object's transform, geometry counts and material properties |
| capture_screenshot | Read-only | Return a bounded JPEG viewport image |
| select_scene_object | View-only | Select an object; no model edit |
| set_camera_preset | View-only | Front/back/left/right/top/bottom |
| set_shading_mode | View-only | Material/wireframe/normal; no material edit |
| set_object_transform | Approval | Position/rotation/scale; undoable |
| set_object_visibility | Approval | Show/hide; undoable |
| rename_scene_object | Approval | Rename; undoable |
| undo_last_change | Approval | Undo last editor change |
| redo_last_change | Approval | Redo last editor change |
| export_glb_copy | Approval | Export an edited GLB copy |

Object IDs are transient. Ask the server for list_scene_objects again after replacing/reloading a model.

## Local protocol

The MCP process reads and writes JSON-RPC messages over stdin/stdout. It discovers the running desktop session from the session directory, then forwards a narrow, allowlisted tool request to the viewer's local command queue. The viewer executes the request and returns a JSON result. No generic JavaScript evaluation, arbitrary file access, shell execution, model upload, or arbitrary HTTP proxy tool is exposed.

## Limitations

- MCP integration targets the Windows desktop viewer, not the public browser demo.
- The optional HTTP adapter is not a hosted service; remote use requires the user to operate a private authenticated HTTPS tunnel.
- Node.js 18.17+ must be available to the MCP host.
- The MCP host must run under the same Windows user account as GLB Viewer so it can read the local session descriptor.
- If multiple viewer windows are open, the MCP server selects the most recently launched reachable session.
- Export relies on the browser's normal download behavior and may be subject to browser download settings.
